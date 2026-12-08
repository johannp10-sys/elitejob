-- ============================================================================
-- Elite Job — Lot 2 Finance, phase 5 : commandes, confirmation par l'agrégateur,
-- activation des services, abonnements, révélations du quota (Agent #17)
-- ============================================================================
-- Décisions du fondateur (08/12/2026) :
-- - Seul un client inscrit (candidat ou recruteur) paie. L'Agent #17 calcule le coût et présente la
--   facture ; le client valide son panier (une COMMANDE de plusieurs lignes) ; l'agrégateur encaisse
--   (page de paiement, mobile money, OTP), puis CONFIRME à la plateforme le paiement du client pour
--   la commande. À cette confirmation, et seulement là, chaque service de la commande s'active.
-- - La plateforme n'encaisse jamais directement. La confirmation de l'agrégateur fait foi : une
--   commande marquée « expirée » ou « échouée » passe à « réussie » si l'agrégateur confirme plus tard.
-- - L'agrégateur verse l'argent plus tard, par lots (rapprochement : phases 1 à 4, inchangé).
-- - Les révélations de profil comprises dans le quota d'abonnement sont tracées à part
--   (revelations_profil), la table fournitures_service restant réservée aux services payés ou offerts.
-- Les prix sont toujours lus dans grille_tarifaire (jamais en dur) ; le palier se paie en delta.

insert into droits_plateforme (code, description) values
  ('console.lire', 'Consulter le tableau de bord et le fil d''activité de la console')
on conflict (code) do update set description = excluded.description;

-- ----------------------------------------------------------------------------
-- 1. Commandes : un paiement chez l'agrégateur = une commande (une ou plusieurs lignes)
-- ----------------------------------------------------------------------------

create table commandes (
  id                  uuid primary key default gen_random_uuid(),
  candidat_id         uuid references candidats(id),
  entreprise_id       uuid references entreprises(id),
  pays                text not null references pays(code),
  devise              text not null check (devise ~ '^[A-Z]{3}$'),
  montant_total       numeric not null check (montant_total > 0),
  agregateur          text not null references agregateurs(code),
  reference_paiement  text not null,
  moyen_paiement      text,
  statut              text not null default 'en_attente'
                        check (statut in ('en_attente', 'reussi', 'echoue', 'expire')),
  simulee             boolean not null default false,
  confirmee_le        timestamptz,
  created_at          timestamptz not null default now(),
  constraint chk_commande_une_partie check ((candidat_id is not null) <> (entreprise_id is not null)),
  constraint chk_commande_reussie_datee check (statut <> 'reussi' or confirmee_le is not null),
  unique (agregateur, reference_paiement)
);

alter table commandes enable row level security;

create index idx_commandes_candidat on commandes (candidat_id);
create index idx_commandes_entreprise on commandes (entreprise_id);
create index idx_commandes_statut_date on commandes (statut, created_at);
create index idx_commandes_confirmee on commandes (confirmee_le) where confirmee_le is not null;

-- Historique des statuts d'une commande (ajout seul) : alimente aussi le fil d'activité.
create table commandes_evenements (
  id           uuid primary key default gen_random_uuid(),
  commande_id  uuid not null references commandes(id),
  statut       text not null,
  source       text not null check (source in ('plateforme', 'agregateur', 'admin')),
  created_at   timestamptz not null default now()
);

alter table commandes_evenements enable row level security;
create index idx_commandes_evenements on commandes_evenements (commande_id, created_at);
create index idx_commandes_evenements_date on commandes_evenements (created_at);

create trigger trg_immuable_commandes_evenements before update or delete on commandes_evenements
  for each row execute function fn_immuable();
create trigger trg_truncate_commandes_evenements before truncate on commandes_evenements
  for each statement execute function fn_immuable();

-- Lignes : chaque ligne reste une transaction (un produit, un montant, une fourniture).
alter table transactions add column if not exists commande_id uuid references commandes(id);
alter table transactions add column if not exists cible_candidat_id uuid references candidats(id);
create index if not exists idx_transactions_commande on transactions (commande_id);

-- Révélation payante : la ligne désigne le candidat révélé ; jamais ailleurs.
alter table transactions add constraint chk_transactions_cible_revelation
  check ((produit = 'revelation_profil') = (cible_candidat_id is not null) or produit is null);

-- Simulée : dérivée de l'agrégateur, jamais fournie par l'appelant.
create or replace function fn_commandes_simulee()
returns trigger
language plpgsql as $$
declare v_mode text;
begin
  select mode into v_mode from agregateurs where code = new.agregateur;
  new.simulee := coalesce(v_mode = 'demo', false);
  return new;
end;
$$;

create trigger trg_commandes_simulee
  before insert or update of agregateur, simulee on commandes
  for each row execute function fn_commandes_simulee();

-- Confirmation tardive : autorisée seulement dans fn_confirmer_paiement (réglage de transaction).
create or replace function fn_confirmation_agregateur_en_cours()
returns boolean
language sql stable as $$
  select coalesce(current_setting('app.confirmation_agregateur', true), '') = 'on'
$$;

create or replace function fn_commandes_garde()
returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Une commande ne peut pas être supprimée';
  end if;
  if new.id is distinct from old.id
     or new.created_at is distinct from old.created_at
     or new.candidat_id is distinct from old.candidat_id
     or new.entreprise_id is distinct from old.entreprise_id
     or new.pays is distinct from old.pays
     or new.devise is distinct from old.devise
     or new.montant_total is distinct from old.montant_total
     or new.agregateur is distinct from old.agregateur
     or new.reference_paiement is distinct from old.reference_paiement
     or (old.moyen_paiement is not null and new.moyen_paiement is distinct from old.moyen_paiement)
     or (old.confirmee_le is not null and new.confirmee_le is distinct from old.confirmee_le) then
    raise exception 'Les champs financiers d''une commande ne sont pas modifiables';
  end if;
  if new.statut is distinct from old.statut and old.statut <> 'en_attente' then
    if not (old.statut in ('echoue', 'expire') and new.statut = 'reussi' and fn_confirmation_agregateur_en_cours()) then
      raise exception 'Le statut % est définitif', old.statut;
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_commandes_garde before update or delete on commandes
  for each row execute function fn_commandes_garde();
create trigger trg_truncate_commandes before truncate on commandes
  for each statement execute function fn_immuable();

create or replace function fn_commandes_evenement()
returns trigger
language plpgsql as $$
declare v_source text := coalesce(nullif(current_setting('app.source', true), ''), 'plateforme');
begin
  if tg_op = 'INSERT' or new.statut is distinct from old.statut then
    insert into commandes_evenements (commande_id, statut, source) values (new.id, new.statut, v_source);
  end if;
  return null;
end;
$$;

create trigger trg_commandes_evenement after insert or update on commandes
  for each row execute function fn_commandes_evenement();

-- Garde des transactions : mêmes règles qu'en phase 3, plus la confirmation tardive par
-- l'agrégateur (échoué/expiré -> réussi) et les nouvelles colonnes figées.
create or replace function fn_transactions_garde()
returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Une transaction ne peut pas être supprimée';
  end if;
  if new.id is distinct from old.id
     or new.created_at is distinct from old.created_at
     or new.montant_du is distinct from old.montant_du
     or new.type is distinct from old.type
     or new.candidat_id is distinct from old.candidat_id
     or new.entreprise_id is distinct from old.entreprise_id
     or new.pays is distinct from old.pays
     or new.devise is distinct from old.devise
     or new.quantite is distinct from old.quantite
     or new.produit is distinct from old.produit
     or new.palier_avant is distinct from old.palier_avant
     or new.palier_apres is distinct from old.palier_apres
     or new.commande_id is distinct from old.commande_id
     or new.cible_candidat_id is distinct from old.cible_candidat_id
     or (old.reference_paiement is not null and new.reference_paiement is distinct from old.reference_paiement)
     or (old.agregateur is not null and new.agregateur is distinct from old.agregateur)
     or (old.moyen_paiement is not null and new.moyen_paiement is distinct from old.moyen_paiement) then
    raise exception 'Les champs financiers d''une transaction ne sont pas modifiables';
  end if;
  if new.statut is distinct from old.statut and old.statut <> 'en_attente' then
    if not (old.statut in ('echoue', 'expire') and new.statut = 'reussi' and fn_confirmation_agregateur_en_cours()) then
      raise exception 'Le statut % est définitif', old.statut;
    end if;
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Abonnements souscrits et révélations de profil
-- ----------------------------------------------------------------------------

-- Un abonnement par pays (un RCCM par pays) ; 30 jours à partir de la confirmation du paiement.
-- Le quota est figé à la souscription (un changement de grille ne touche pas un abonnement en cours).
create table abonnements_recruteurs (
  id              uuid primary key default gen_random_uuid(),
  entreprise_id   uuid not null references entreprises(id),
  pays            text not null references pays(code),
  niveau          text not null check (niveau like 'abonnement\_%'),
  transaction_id  uuid not null unique references transactions(id),
  debut           timestamptz not null,
  fin             timestamptz not null,
  quota_cv        integer check (quota_cv > 0),
  quota_illimite  boolean not null default false,
  created_at      timestamptz not null default now(),
  check (fin > debut),
  check (quota_illimite = (quota_cv is null))
);

alter table abonnements_recruteurs enable row level security;
create index idx_abonnements_entreprise on abonnements_recruteurs (entreprise_id, fin);
create index idx_abonnements_fin on abonnements_recruteurs (fin);

create trigger trg_immuable_abonnements before update or delete on abonnements_recruteurs
  for each row execute function fn_immuable();
create trigger trg_truncate_abonnements before truncate on abonnements_recruteurs
  for each statement execute function fn_immuable();

-- Révélations : au titre du quota d'un abonnement OU payée (transaction réussie), jamais les deux.
create table revelations_profil (
  id              uuid primary key default gen_random_uuid(),
  entreprise_id   uuid not null references entreprises(id),
  candidat_id     uuid not null references candidats(id),
  abonnement_id   uuid references abonnements_recruteurs(id),
  transaction_id  uuid unique references transactions(id),
  created_at      timestamptz not null default now(),
  constraint chk_revelation_une_source check ((abonnement_id is not null) <> (transaction_id is not null)),
  unique (entreprise_id, candidat_id)
);

alter table revelations_profil enable row level security;
create index idx_revelations_abonnement on revelations_profil (abonnement_id);
create index idx_revelations_candidat on revelations_profil (candidat_id);

create trigger trg_immuable_revelations before update or delete on revelations_profil
  for each row execute function fn_immuable();
create trigger trg_truncate_revelations before truncate on revelations_profil
  for each statement execute function fn_immuable();

-- ----------------------------------------------------------------------------
-- 3. Création d'une commande (facture) : prix lus dans la grille, palier en delta
-- ----------------------------------------------------------------------------

create or replace function fn_type_transaction(p_produit text)
returns text
language sql immutable as $$
  select case
    when p_produit in ('bronze', 'argent', 'or', 'diamant', 'certif_entreprise') then 'certification'
    when p_produit like 'abonnement\_%' then 'abonnement'
    when p_produit = 'pack_complet' then 'pack'
    when p_produit in ('cv_personnalise', 'lettre_motivation', 'mail_recruteur') then 'redaction'
    when p_produit = 'correction_cv' then 'correction'
    when p_produit = 'simulation_entretien' then 'simulation_entretien'
    when p_produit = 'revelation_profil' then 'revelation_profil'
  end
$$;

-- p_lignes : tableau JSON [{"produit": "cv_personnalise"}, {"produit": "revelation_profil", "cible_candidat_id": "…"}].
-- Renvoie l'identifiant de la commande ; lire la facture avec fn_lire_commande.
create or replace function fn_creer_commande(
  p_candidat uuid, p_entreprise uuid, p_lignes jsonb, p_moyen text default null)
returns uuid
language plpgsql as $$
declare
  v_pays text; v_palier_pays text; v_devise text; v_etat text; v_agregateur text;
  v_ref text; v_commande uuid; v_total numeric := 0;
  v_ligne jsonb; v_produit text; v_cible uuid; v_prix numeric; v_montant numeric;
  v_palier_paye text; v_prix_paye numeric; v_nb_paliers integer := 0; v_nb_abos integer := 0;
  v_vus text[] := '{}'; v_i integer := 0;
  v_calc jsonb := '[]'::jsonb;
  c_produits_candidat constant text[] := array['bronze', 'argent', 'or', 'diamant', 'correction_cv',
    'cv_personnalise', 'lettre_motivation', 'mail_recruteur', 'pack_complet', 'simulation_entretien'];
  c_produits_entreprise constant text[] := array['certif_entreprise', 'revelation_profil',
    'abonnement_bronze', 'abonnement_argent', 'abonnement_or', 'abonnement_diamant', 'abonnement_platinium'];
begin
  if (p_candidat is null) = (p_entreprise is null) then
    raise exception 'Une commande concerne un candidat OU une entreprise';
  end if;
  if jsonb_typeof(p_lignes) is distinct from 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Le panier est vide';
  end if;
  if jsonb_array_length(p_lignes) > 20 then
    raise exception 'Le panier contient trop de lignes (20 au plus)';
  end if;

  -- Pays de facturation : tarif figé au profil (jamais l'IP ni le moyen de paiement).
  if p_candidat is not null then
    select coalesce(tariff_country, pays_residence_declare), palier_paye into v_pays, v_palier_paye
      from candidats where id = p_candidat;
    if not found then raise exception 'Candidat inconnu'; end if;
  else
    select tariff_country into v_pays from entreprises where id = p_entreprise;
    if not found then raise exception 'Entreprise inconnue'; end if;
  end if;
  if v_pays is null then
    raise exception 'Pays de facturation non déterminé : paiement impossible pour l''instant';
  end if;
  select palier_pays, devise, etat into v_palier_pays, v_devise, v_etat from pays where code = v_pays;
  if v_etat is distinct from 'ouvert' then
    raise exception 'Le pays % n''est pas ouvert à la vente', v_pays;
  end if;
  v_agregateur := fn_agregateur_actif_pour_pays(v_pays);
  if v_agregateur is null then
    raise exception 'Aucun agrégateur actif pour le pays %', v_pays;
  end if;

  -- Calcul de chaque ligne (rien n'est écrit tant que tout le panier n'est pas valide).
  for v_ligne in select * from jsonb_array_elements(p_lignes) loop
    v_produit := v_ligne ->> 'produit';
    v_cible := nullif(v_ligne ->> 'cible_candidat_id', '')::uuid;
    if p_candidat is not null and not (v_produit = any (c_produits_candidat)) then
      raise exception 'Produit % non proposé aux candidats', coalesce(v_produit, '(vide)');
    end if;
    if p_entreprise is not null and not (v_produit = any (c_produits_entreprise)) then
      raise exception 'Produit % non proposé aux recruteurs', coalesce(v_produit, '(vide)');
    end if;
    if v_produit <> 'revelation_profil' and v_produit = any (v_vus) then
      raise exception 'Le produit % figure deux fois dans le panier', v_produit;
    end if;
    v_vus := v_vus || v_produit;

    select prix into v_prix from grille_tarifaire
     where produit = v_produit and palier_pays = v_palier_pays and devise = v_devise;
    if v_prix is null then
      raise exception 'Prix de % non renseigné dans la grille (%, %)', v_produit, v_palier_pays, v_devise;
    end if;
    v_montant := v_prix;

    if fn_palier_rank(v_produit) is not null then
      v_nb_paliers := v_nb_paliers + 1;
      if v_nb_paliers > 1 then
        raise exception 'Un seul palier par commande';
      end if;
      if v_palier_paye is not null and fn_palier_rank(v_produit) <= fn_palier_rank(v_palier_paye) then
        raise exception 'Le palier % est déjà payé (palier actuel : %)', v_produit, v_palier_paye;
      end if;
      if exists (select 1 from transactions t join commandes c on c.id = t.commande_id
                  where c.candidat_id = p_candidat and c.statut = 'en_attente' and t.type = 'certification') then
        raise exception 'Un paiement de palier est déjà en attente de confirmation';
      end if;
      if v_palier_paye is not null then
        select prix into v_prix_paye from grille_tarifaire
         where produit = v_palier_paye and palier_pays = v_palier_pays and devise = v_devise;
        v_montant := v_prix - coalesce(v_prix_paye, 0);
      end if;
    end if;

    if v_produit like 'abonnement\_%' then
      v_nb_abos := v_nb_abos + 1;
      if v_nb_abos > 1 then
        raise exception 'Un seul abonnement par commande';
      end if;
    end if;

    if v_produit = 'revelation_profil' then
      if v_cible is null then
        raise exception 'Révélation : candidat à révéler manquant';
      end if;
      if not exists (select 1 from candidats where id = v_cible and visible_recruteur) then
        raise exception 'Ce profil n''est pas visible des recruteurs';
      end if;
      if exists (select 1 from revelations_profil where entreprise_id = p_entreprise and candidat_id = v_cible) then
        raise exception 'Ce profil est déjà révélé à cette entreprise';
      end if;
      if exists (select 1 from jsonb_array_elements(v_calc) x where (x ->> 'cible')::uuid = v_cible) then
        raise exception 'Le même profil figure deux fois dans le panier';
      end if;
    elsif v_cible is not null then
      raise exception 'Seule une révélation désigne un candidat';
    end if;

    if v_montant <= 0 then
      raise exception 'Le produit % est gratuit ou déjà réglé : aucun paiement', v_produit;
    end if;
    v_total := v_total + v_montant;
    v_calc := v_calc || jsonb_build_object('produit', v_produit, 'montant', v_montant, 'cible', v_cible);
  end loop;

  v_ref := 'EJ-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  insert into commandes (candidat_id, entreprise_id, pays, devise, montant_total, agregateur, reference_paiement, moyen_paiement)
  values (p_candidat, p_entreprise, v_pays, v_devise, v_total, v_agregateur, v_ref, lower(btrim(p_moyen)))
  returning id into v_commande;

  for v_ligne in select * from jsonb_array_elements(v_calc) loop
    v_i := v_i + 1;
    v_produit := v_ligne ->> 'produit';
    insert into transactions (candidat_id, entreprise_id, type, montant_du, statut, agregateur, reference_paiement,
                              pays, produit, commande_id, cible_candidat_id, palier_avant, palier_apres, moyen_paiement)
    values (p_candidat, p_entreprise, fn_type_transaction(v_produit), (v_ligne ->> 'montant')::numeric, 'en_attente',
            v_agregateur, v_ref || '-' || v_i, v_pays, v_produit, v_commande, (v_ligne ->> 'cible')::uuid,
            case when fn_palier_rank(v_produit) is not null then v_palier_paye end,
            case when fn_palier_rank(v_produit) is not null then v_produit end,
            lower(btrim(p_moyen)));
  end loop;

  return v_commande;
end;
$$;

-- Facture d'une commande : en-tête et lignes (pour l'affichage au client et la page de l'agrégateur).
create or replace function fn_lire_commande(p_commande uuid)
returns table (commande_id uuid, reference_paiement text, agregateur text, statut text, pays text, devise text,
               montant_total numeric, ligne_produit text, ligne_montant numeric, palier_avant text,
               cible_candidat_id uuid, created_at timestamptz, confirmee_le timestamptz)
language sql stable as $$
  select c.id, c.reference_paiement, c.agregateur, c.statut, c.pays, c.devise, c.montant_total,
         t.produit, t.montant_du, t.palier_avant, t.cible_candidat_id, c.created_at, c.confirmee_le
    from commandes c join transactions t on t.commande_id = c.id
   where c.id = p_commande
   order by t.reference_paiement
$$;

-- ----------------------------------------------------------------------------
-- 4. Confirmation par l'agrégateur et activation des services
-- ----------------------------------------------------------------------------

-- Activation d'une ligne payée : fourniture enregistrée, puis effet propre au produit.
create or replace function fn_activer_ligne(p_transaction uuid)
returns void
language plpgsql as $$
declare
  t transactions%rowtype;
  v_palier_pays text; v_quota integer; v_illimite boolean;
begin
  select * into t from transactions where id = p_transaction;
  insert into fournitures_service (produit, candidat_id, entreprise_id, transaction_id)
  values (t.produit, t.candidat_id, t.entreprise_id, t.id);

  if fn_palier_rank(t.produit) is not null then
    -- Palier payé : on ne redescend jamais (le plus haut palier payé fait foi).
    update candidats set palier_paye = t.produit
     where id = t.candidat_id
       and (palier_paye is null or fn_palier_rank(palier_paye) < fn_palier_rank(t.produit));
  elsif t.produit like 'abonnement\_%' then
    select p.palier_pays into v_palier_pays from pays p where p.code = t.pays;
    select g.quota_cv_30j, g.quota_illimite into v_quota, v_illimite
      from grille_tarifaire g where g.produit = t.produit and g.palier_pays = v_palier_pays and g.devise = t.devise;
    insert into abonnements_recruteurs (entreprise_id, pays, niveau, transaction_id, debut, fin, quota_cv, quota_illimite)
    values (t.entreprise_id, t.pays, t.produit, t.id, now(), now() + interval '30 days',
            case when coalesce(v_illimite, false) then null else v_quota end, coalesce(v_illimite, false));
  elsif t.produit = 'revelation_profil' then
    insert into revelations_profil (entreprise_id, candidat_id, transaction_id)
    values (t.entreprise_id, t.cible_candidat_id, t.id)
    on conflict (entreprise_id, candidat_id) do nothing;
  end if;
end;
$$;

-- Appelée par l'Agent #17 APRÈS vérification de la signature de la notification de l'agrégateur.
-- Idempotente : une commande réussie le reste, une notification répétée ne réactive rien.
-- Renvoie le statut de la commande après traitement.
create or replace function fn_confirmer_paiement(
  p_agregateur text, p_reference text, p_statut text, p_montant numeric, p_devise text, p_moyen text default null)
returns text
language plpgsql as $$
declare
  c commandes%rowtype;
  v_tx uuid;
begin
  if p_statut not in ('en_attente', 'reussi', 'echoue', 'expire') then
    raise exception 'Statut de paiement inconnu : %', p_statut;
  end if;
  select * into c from commandes where agregateur = p_agregateur and reference_paiement = p_reference for update;
  if not found then
    raise exception 'Commande inconnue : % / %', p_agregateur, p_reference;
  end if;
  if c.statut = 'reussi' or p_statut = 'en_attente' then
    return c.statut;
  end if;

  perform set_config('app.source', 'agregateur', true);

  if p_statut = 'reussi' then
    if p_montant is distinct from c.montant_total or p_devise is distinct from c.devise then
      raise exception 'Confirmation refusée : montant ou devise différents de la commande (% % attendus)',
        c.montant_total, c.devise;
    end if;
    perform set_config('app.confirmation_agregateur', 'on', true);
    update commandes
       set statut = 'reussi', confirmee_le = now(),
           moyen_paiement = coalesce(moyen_paiement, lower(btrim(p_moyen)))
     where id = c.id;
    update transactions
       set statut = 'reussi', moyen_paiement = coalesce(moyen_paiement, lower(btrim(p_moyen)))
     where commande_id = c.id;
    perform set_config('app.confirmation_agregateur', '', true);
    for v_tx in select id from transactions where commande_id = c.id order by reference_paiement loop
      perform fn_activer_ligne(v_tx);
    end loop;
    return 'reussi';
  end if;

  -- Échec ou expiration : seulement depuis « en attente » ; rien n'est activé.
  if c.statut = 'en_attente' then
    update commandes set statut = p_statut where id = c.id;
    update transactions set statut = p_statut where commande_id = c.id;
    return p_statut;
  end if;
  return c.statut;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Révélation au titre du quota d'abonnement
-- ----------------------------------------------------------------------------

create or replace function fn_reveler_profil_quota(p_entreprise uuid, p_candidat uuid)
returns uuid
language plpgsql as $$
declare v_id uuid; a abonnements_recruteurs%rowtype;
begin
  select id into v_id from revelations_profil where entreprise_id = p_entreprise and candidat_id = p_candidat;
  if v_id is not null then
    return v_id;
  end if;
  if not exists (select 1 from candidats where id = p_candidat and visible_recruteur) then
    raise exception 'Ce profil n''est pas visible des recruteurs';
  end if;
  for a in
    select * from abonnements_recruteurs
     where entreprise_id = p_entreprise and debut <= now() and fin > now()
     order by quota_illimite, fin
     for update
  loop
    if a.quota_illimite
       or (select count(*) from revelations_profil r where r.abonnement_id = a.id) < a.quota_cv then
      insert into revelations_profil (entreprise_id, candidat_id, abonnement_id)
      values (p_entreprise, p_candidat, a.id) returning id into v_id;
      return v_id;
    end if;
  end loop;
  raise exception 'Quota épuisé ou aucun abonnement actif : la révélation est payante';
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Rapprochement : l'agrégateur voit une commande (une référence), pas ses lignes
-- ----------------------------------------------------------------------------

create or replace view v_ecarts_rapprochement with (security_invoker = true) as
with paiements as (
  select t.id, t.agregateur, t.reference_paiement, t.statut, t.montant_du as montant, t.devise, t.simulee
    from transactions t where t.commande_id is null
  union all
  select c.id, c.agregateur, c.reference_paiement, c.statut, c.montant_total, c.devise, c.simulee
    from commandes c
)
select coalesce(t.agregateur, r.agregateur) as agregateur,
       coalesce(t.reference_paiement, r.reference_paiement) as reference_paiement,
       case
         when r.id is null then 'absent_agregateur'
         when t.id is null then 'absent_plateforme'
         when t.devise <> r.devise then 'devise_differente'
         when t.montant <> r.montant_brut then 'montant_different'
         else 'statut_different'
       end as type_ecart,
       t.statut as statut_plateforme, r.statut as statut_agregateur,
       t.montant as montant_plateforme, r.montant_brut as montant_agregateur
  from paiements t
  full join releves_agregateur r
    on r.agregateur = t.agregateur and r.reference_paiement = t.reference_paiement
 where (t.id is null and r.id is not null)
    or (r.id is null and t.id is not null and t.statut = 'reussi' and not t.simulee)
    or (t.id is not null and r.id is not null
        and (t.devise <> r.devise or t.montant <> r.montant_brut or t.statut <> r.statut));

create or replace view v_services_sans_paiement_valide with (security_invoker = true) as
select f.id as fourniture_id, f.produit, f.transaction_id, r.statut as statut_agregateur
  from fournitures_service f
  join transactions t on t.id = f.transaction_id
  left join commandes c on c.id = t.commande_id
  join releves_agregateur r
    on r.agregateur = t.agregateur
   and r.reference_paiement = coalesce(c.reference_paiement, t.reference_paiement)
 where not f.offert and r.statut <> 'reussi';

-- États financiers : les frais réels d'une commande sont répartis entre ses lignes au prorata.
create or replace function fn_transactions_financieres(p_debut timestamptz, p_fin timestamptz)
returns table (
  f_transaction_id uuid, f_date_paiement timestamptz, f_devise text, f_pays text, f_produit text,
  f_type_utilisateur text, f_client_id uuid, f_client_nom text, f_statut text, f_agregateur text,
  f_moyen_paiement text, f_simulee boolean, f_quantite integer, f_brut numeric, f_frais numeric,
  f_net numeric, f_source_frais text, f_reference text)
language sql stable as $$
  select t.id, d.date_p, t.devise, t.pays, t.produit,
         case when t.candidat_id is not null then 'candidat' else 'recruteur' end,
         coalesce(t.candidat_id, t.entreprise_id),
         coalesce(nullif(trim(coalesce(cd.prenoms, '') || ' ' || coalesce(cd.nom, '')), ''), e.nom),
         t.statut, t.agregateur, t.moyen_paiement, t.simulee, t.quantite, t.montant_du,
         case when t.statut <> 'reussi' then null
              when r.id is not null and r.statut = 'reussi' then fr.frais_ligne
              when b.taux_pct is not null then round(t.montant_du * b.taux_pct / 100 + b.montant_fixe * fr.part, 2)
         end,
         case when t.statut <> 'reussi' then null
              when r.id is not null and r.statut = 'reussi' then t.montant_du - fr.frais_ligne
              when b.taux_pct is not null then t.montant_du - round(t.montant_du * b.taux_pct / 100 + b.montant_fixe * fr.part, 2)
         end,
         case when t.statut <> 'reussi' then null
              when r.id is not null and r.statut = 'reussi' then 'reel'
              when b.taux_pct is not null then 'estime'
              else 'bareme_non_renseigne'
         end,
         coalesce(co.reference_paiement, t.reference_paiement)
    from transactions t
    left join commandes co on co.id = t.commande_id
    left join candidats cd on cd.id = t.candidat_id
    left join entreprises e on e.id = t.entreprise_id
    left join releves_agregateur r
      on r.agregateur = t.agregateur and r.reference_paiement = coalesce(co.reference_paiement, t.reference_paiement)
    left join lateral (
      select min(x.created_at) as date_reussi from transactions_evenements x
       where x.transaction_id = t.id and x.statut = 'reussi') ev on true
    cross join lateral (select coalesce(ev.date_reussi, t.created_at) as date_p) d
    cross join lateral (
      select case when co.id is null then 1::numeric else t.montant_du / co.montant_total end as part,
             case when co.id is null then r.frais else round(r.frais * t.montant_du / co.montant_total, 2) end as frais_ligne
    ) fr
    left join lateral fn_bareme_frais(t.agregateur, t.moyen_paiement, t.devise, d.date_p) b on true
   where d.date_p >= p_debut and d.date_p < p_fin
$$;

-- ----------------------------------------------------------------------------
-- 7. Console : tableau de bord et fil d'activité (lecture seule, droit console.lire)
-- ----------------------------------------------------------------------------
-- Les montants ne s'additionnent jamais entre devises ; les commandes simulées (agrégateur de
-- démonstration) sont comptées à part. Aucune donnée personnelle (identifiants internes seulement).

create or replace function fn_admin_tableau_de_bord(p_acteur uuid, p_debut timestamptz, p_fin timestamptz)
returns table (indicateur text, devise text, nombre bigint, montant numeric)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'console.lire');
  return query
    select 'inscriptions_candidats'::text, null::text, count(*), null::numeric
      from candidats where created_at >= p_debut and created_at < p_fin
    union all
    select 'inscriptions_recruteurs', null, count(*), null
      from entreprises where created_at >= p_debut and created_at < p_fin
    union all
    select case when c.simulee then 'paiements_simules_reussis' else 'paiements_reussis' end, c.devise,
           count(*), sum(c.montant_total)
      from commandes c
     where c.statut = 'reussi' and c.confirmee_le >= p_debut and c.confirmee_le < p_fin
     group by c.simulee, c.devise
    union all
    select 'paiements_en_attente', c.devise, count(*), sum(c.montant_total)
      from commandes c where c.statut = 'en_attente' and not c.simulee
     group by c.devise
    union all
    select 'paiements_echoues_ou_expires', c.devise, count(*), sum(c.montant_total)
      from commandes c
     where c.statut in ('echoue', 'expire') and not c.simulee and c.created_at >= p_debut and c.created_at < p_fin
     group by c.devise
    union all
    select 'abonnements_actifs', null, count(*), null
      from abonnements_recruteurs a where a.debut <= now() and a.fin > now()
    union all
    select 'abonnements_expirant_7j', null, count(*), null
      from abonnements_recruteurs a where a.fin > now() and a.fin <= now() + interval '7 days';
end;
$$;

-- Fil d'activité : événements postérieurs à p_depuis, les plus récents d'abord. La console
-- l'interroge avec la date du dernier événement reçu pour n'obtenir que les nouveaux.
create or replace function fn_admin_fil_activite(p_acteur uuid, p_depuis timestamptz, p_limite integer default 50)
returns table (horodatage timestamptz, categorie text, evenement text, detail text, reference text,
               client_type text, client_id uuid, pays text, montant numeric, devise text, simulee boolean)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'console.lire');
  return query
    select * from (
      select c.created_at, 'inscription'::text, 'candidat_inscrit'::text, null::text, null::text,
             'candidat'::text, c.id, coalesce(c.tariff_country, c.pays_residence_declare), null::numeric, null::text, false
        from candidats c where c.created_at > p_depuis
      union all
      select e.created_at, 'inscription', 'recruteur_inscrit', null, null,
             'recruteur', e.id, e.tariff_country, null, null, false
        from entreprises e where e.created_at > p_depuis
      union all
      select ev.created_at, 'paiement', 'commande_' || ev.statut,
             (select string_agg(t.produit, ', ' order by t.reference_paiement) from transactions t where t.commande_id = co.id),
             co.reference_paiement,
             case when co.candidat_id is not null then 'candidat' else 'recruteur' end,
             coalesce(co.candidat_id, co.entreprise_id), co.pays, co.montant_total, co.devise, co.simulee
        from commandes_evenements ev join commandes co on co.id = ev.commande_id
       where ev.created_at > p_depuis
      union all
      select a.created_at, 'abonnement', 'abonnement_active', a.niveau, null,
             'recruteur', a.entreprise_id, a.pays, null, null, false
        from abonnements_recruteurs a where a.created_at > p_depuis
    ) f
    order by 1 desc
    limit least(greatest(coalesce(p_limite, 50), 1), 200);
end;
$$;

-- Accès : backend seulement. Les privilèges par défaut posés par la migration de durcissement
-- (20260926050000) retirent tout droit à anon et authenticated sur les nouvelles tables et fonctions.

-- search_path fixe sur les fonctions fn_*.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'fn\_%' and p.prokind = 'f'
  loop
    execute format('alter function %s set search_path = public, pg_temp', r.sig);
  end loop;
end;
$$;
