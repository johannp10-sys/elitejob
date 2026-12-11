-- ============================================================================
-- Elite Job — Avoirs (Agent #17), DT-021
-- ============================================================================
-- Décisions du fondateur (11/12/2026) :
-- - Une certification n'est jamais remboursable et ne donne JAMAIS droit à un avoir en cas
--   d'échec ou de rejet : le client paie un processus dont le résultat peut être négatif.
-- - L'avoir naît quand un client paie un service déjà acquis ou devenu impossible à rendre
--   (ex. déjà certifié, il paie encore la même certification par erreur) : la plateforme
--   encaisse, et le montant devient un avoir. Émission AUTOMATIQUE, sans intervention humaine.
--   Cas couverts : les anomalies de paiement de la migration 20261210010000.
-- - Un avoir est valable 12 mois, nominatif, jamais converti en argent (non-remboursement).
--   Il paie n'importe quel service ; s'il ne couvre pas tout, le client paie le complément.
-- - Un geste commercial manuel reste possible (droit avoirs.emettre, motif obligatoire).
-- Comptabilité : l'avoir est une dette envers le client jusqu'à son utilisation ou son
-- échéance. Le chiffre d'affaires reste l'argent réellement encaissé (la part réglée par avoir
-- n'est pas comptée une seconde fois). Le rapprochement ne porte que sur l'argent encaissé.
-- ============================================================================

insert into droits_plateforme (code, description) values
  ('avoirs.emettre', 'Accorder un avoir à titre de geste commercial (motif obligatoire)')
on conflict (code) do update set description = excluded.description;

-- ----------------------------------------------------------------------------
-- 1. Avoirs et mouvements (ajout seul)
-- ----------------------------------------------------------------------------

create sequence if not exists avoirs_numero_seq;

create table avoirs (
  id              uuid primary key default gen_random_uuid(),
  numero          text not null unique,
  candidat_id     uuid references candidats(id),
  entreprise_id   uuid references entreprises(id),
  pays            text not null references pays(code),
  devise          text not null check (devise ~ '^[A-Z]{3}$'),
  montant         numeric not null check (montant > 0),
  origine         text not null check (origine in ('palier_deja_depasse', 'delta_perime', 'revelation_deja_faite',
                    'profil_non_visible', 'quota_introuvable', 'geste_commercial')),
  anomalie_id     uuid unique references anomalies_paiement(id),
  transaction_id  uuid references transactions(id),
  motif           text,
  accorde_par     uuid references utilisateurs_plateforme(id),
  simulee         boolean not null default false,
  expire_le       timestamptz not null,
  created_at      timestamptz not null default now(),
  constraint chk_avoir_une_partie check ((candidat_id is not null) <> (entreprise_id is not null)),
  constraint chk_avoir_origine check (
    (origine = 'geste_commercial' and anomalie_id is null and accorde_par is not null
       and length(btrim(coalesce(motif, ''))) >= 5)
    or (origine <> 'geste_commercial' and anomalie_id is not null and transaction_id is not null)),
  constraint chk_avoir_validite check (expire_le > created_at)
);

alter table avoirs enable row level security;
create index idx_avoirs_candidat on avoirs (candidat_id) where candidat_id is not null;
create index idx_avoirs_entreprise on avoirs (entreprise_id) where entreprise_id is not null;
create index idx_avoirs_expire on avoirs (expire_le);
create index idx_avoirs_date on avoirs (created_at);
create index idx_avoirs_transaction on avoirs (transaction_id);

-- Numéro, date et échéance posés par la base, jamais par l'appelant. Validité : 12 mois
-- (décision du fondateur, 11/12/2026).
create or replace function fn_avoirs_avant_insertion()
returns trigger
language plpgsql as $$
begin
  new.created_at := now();
  new.expire_le := now() + interval '12 months';
  new.numero := 'AV-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('avoirs_numero_seq')::text, 6, '0');
  return new;
end;
$$;

create trigger trg_avoirs_avant_insertion before insert on avoirs
  for each row execute function fn_avoirs_avant_insertion();
create trigger trg_immuable_avoirs before update or delete on avoirs
  for each row execute function fn_immuable();
create trigger trg_truncate_avoirs before truncate on avoirs
  for each statement execute function fn_immuable();

-- Utilisation (sur une commande) ou extinction à l'échéance. Le solde se calcule ; il ne peut
-- jamais devenir négatif.
create table avoirs_mouvements (
  id           uuid primary key default gen_random_uuid(),
  avoir_id     uuid not null references avoirs(id),
  nature       text not null check (nature in ('utilisation', 'expiration')),
  montant      numeric not null check (montant > 0),
  commande_id  uuid references commandes(id),
  created_at   timestamptz not null default now(),
  constraint chk_mouvement_commande check ((nature = 'utilisation') = (commande_id is not null))
);

alter table avoirs_mouvements enable row level security;
create index idx_avoirs_mouvements_avoir on avoirs_mouvements (avoir_id);
create index idx_avoirs_mouvements_commande on avoirs_mouvements (commande_id) where commande_id is not null;
create index idx_avoirs_mouvements_date on avoirs_mouvements (created_at);

create trigger trg_immuable_avoirs_mouvements before update or delete on avoirs_mouvements
  for each row execute function fn_immuable();
create trigger trg_truncate_avoirs_mouvements before truncate on avoirs_mouvements
  for each statement execute function fn_immuable();

create or replace function fn_solde_avoir(p_avoir uuid)
returns numeric
language sql stable as $$
  select a.montant - coalesce((select sum(m.montant) from avoirs_mouvements m where m.avoir_id = a.id), 0)
    from avoirs a where a.id = p_avoir
$$;

create or replace function fn_avoirs_mouvement_garde()
returns trigger
language plpgsql as $$
declare a avoirs%rowtype;
begin
  select * into a from avoirs where id = new.avoir_id for update;  -- sérialise les mouvements d'un avoir
  if not found then
    raise exception 'Avoir inconnu';
  end if;
  if new.nature = 'utilisation' and a.expire_le <= now() then
    raise exception 'Avoir % expiré le %', a.numero, a.expire_le;
  end if;
  if new.montant > fn_solde_avoir(a.id) then
    raise exception 'Solde de l''avoir % insuffisant (% %)', a.numero, fn_solde_avoir(a.id), a.devise;
  end if;
  new.created_at := now();
  return new;
end;
$$;

create trigger trg_avoirs_mouvement_garde before insert on avoirs_mouvements
  for each row execute function fn_avoirs_mouvement_garde();

-- ----------------------------------------------------------------------------
-- 2. Émission automatique sur anomalie de paiement
-- ----------------------------------------------------------------------------
-- Montant : ce que le client a payé pour la ligne (montant_du, part d'avoir comprise), sauf
-- delta périmé (seul le trop-perçu) et abonnement dont un quota a pu être repris (service rendu :
-- aucun avoir). Sans prix dans la grille pour calculer le trop-perçu, l'anomalie reste seule
-- dans la console.

create or replace function fn_avoir_sur_anomalie()
returns trigger
language plpgsql as $$
declare
  t transactions%rowtype;
  v_montant numeric := 0; v_palier_pays text; v_prix_produit numeric; v_prix_actuel numeric;
begin
  select * into t from transactions where id = new.transaction_id;
  if new.nature in ('palier_deja_depasse', 'revelation_deja_faite', 'profil_non_visible') then
    v_montant := t.montant_du;
  elsif new.nature = 'quota_introuvable' then
    if (new.detail ->> 'quota_repris') is null and not coalesce((new.detail ->> 'illimite_repris')::boolean, false) then
      v_montant := t.montant_du;
    end if;
  elsif new.nature = 'delta_perime' then
    select palier_pays into v_palier_pays from pays where code = t.pays;
    select prix into v_prix_produit from grille_tarifaire
     where produit = t.produit and palier_pays = v_palier_pays and devise = t.devise;
    select prix into v_prix_actuel from grille_tarifaire
     where produit = new.detail ->> 'palier_a_la_confirmation' and palier_pays = v_palier_pays and devise = t.devise;
    if v_prix_produit is not null and v_prix_actuel is not null then
      v_montant := least(t.montant_du, greatest(t.montant_du - greatest(v_prix_produit - v_prix_actuel, 0), 0));
    end if;
  end if;

  if v_montant > 0 then
    insert into avoirs (candidat_id, entreprise_id, pays, devise, montant, origine, anomalie_id, transaction_id,
                        motif, simulee)
    values (t.candidat_id, t.entreprise_id, t.pays, t.devise, v_montant, new.nature, new.id, t.id,
            'Émis automatiquement : ' || new.nature, t.simulee);
  end if;
  return null;
end;
$$;

create trigger trg_avoir_sur_anomalie after insert on anomalies_paiement
  for each row execute function fn_avoir_sur_anomalie();

-- Extinction des soldes échus (tâche quotidienne). Idempotente ; renvoie le nombre d'avoirs éteints.
create or replace function fn_expirer_avoirs()
returns integer
language plpgsql as $$
declare v_n integer;
begin
  insert into avoirs_mouvements (avoir_id, nature, montant)
  select a.id, 'expiration', s.solde
    from avoirs a cross join lateral (select fn_solde_avoir(a.id) as solde) s
   where a.expire_le <= now() and s.solde > 0;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Commandes : part réglée par avoir, complément payé chez l'agrégateur
-- ----------------------------------------------------------------------------
-- montant_total = ce que l'agrégateur encaisse (0 si l'avoir couvre tout) ;
-- montant_avoir = part réglée par avoir. Le même partage existe ligne par ligne (transactions).

alter table commandes add column montant_avoir numeric not null default 0 check (montant_avoir >= 0);
alter table commandes drop constraint if exists commandes_montant_total_check;
alter table commandes add constraint commandes_montant_total_check check (montant_total >= 0);
alter table commandes add constraint chk_commande_non_vide check (montant_total + montant_avoir > 0);

alter table transactions add column montant_avoir numeric not null default 0;
alter table transactions add constraint chk_transactions_montant_avoir
  check (montant_avoir >= 0 and montant_avoir <= montant_du);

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
     or new.montant_avoir is distinct from old.montant_avoir
     or new.agregateur is distinct from old.agregateur
     or new.reference_paiement is distinct from old.reference_paiement
     or (old.moyen_paiement is not null and new.moyen_paiement is distinct from old.moyen_paiement)
     or (old.confirmee_le is not null and new.confirmee_le is distinct from old.confirmee_le) then
    raise exception 'Les champs financiers d''une commande ne sont pas modifiables';
  end if;
  if new.statut is distinct from old.statut and old.statut <> 'en_attente' then
    raise exception 'Le statut % est définitif', old.statut;
  end if;
  return new;
end;
$$;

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
     or new.montant_avoir is distinct from old.montant_avoir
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
    raise exception 'Le statut % est définitif', old.statut;
  end if;
  return new;
end;
$$;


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
  v_avoir_total numeric := 0; v_reste_avoir numeric; v_ligne_avoir numeric; v_a record; v_part numeric;
  v_usages jsonb := '[]'::jsonb; v_tx uuid;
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

  -- Avoirs du client (DT-021) : déduits d'office, le plus proche de l'échéance d'abord.
  -- Verrouillés : deux commandes simultanées ne peuvent pas consommer le même solde.
  for v_a in
    select a.id from avoirs a
     where a.candidat_id is not distinct from p_candidat and a.entreprise_id is not distinct from p_entreprise
       and a.devise = v_devise and a.expire_le > now()
       -- un avoir né d'un paiement simulé ne paie jamais un service réel (et inversement)
       and a.simulee = coalesce((select g.mode = 'demo' from agregateurs g where g.code = v_agregateur), false)
     order by a.expire_le, a.created_at
     for update
  loop
    exit when v_avoir_total >= v_total;
    v_part := least(fn_solde_avoir(v_a.id), v_total - v_avoir_total);
    if v_part > 0 then
      v_avoir_total := v_avoir_total + v_part;
      v_usages := v_usages || jsonb_build_object('avoir', v_a.id, 'montant', v_part);
    end if;
  end loop;

  v_ref := 'EJ-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  insert into commandes (candidat_id, entreprise_id, pays, devise, montant_total, montant_avoir, agregateur,
                         reference_paiement, moyen_paiement)
  values (p_candidat, p_entreprise, v_pays, v_devise, v_total - v_avoir_total, v_avoir_total, v_agregateur, v_ref,
          case when v_avoir_total = v_total then 'avoir' else lower(btrim(p_moyen)) end)
  returning id into v_commande;

  insert into avoirs_mouvements (avoir_id, nature, montant, commande_id)
  select (u ->> 'avoir')::uuid, 'utilisation', (u ->> 'montant')::numeric, v_commande
    from jsonb_array_elements(v_usages) u;

  -- Part de l'avoir répartie sur les lignes, dans l'ordre du panier.
  v_reste_avoir := v_avoir_total;

  for v_ligne in select * from jsonb_array_elements(v_calc) loop
    v_i := v_i + 1;
    v_produit := v_ligne ->> 'produit';
    v_ligne_avoir := least(v_reste_avoir, (v_ligne ->> 'montant')::numeric);
    v_reste_avoir := v_reste_avoir - v_ligne_avoir;
    insert into transactions (candidat_id, entreprise_id, type, montant_du, montant_avoir, statut, agregateur,
                              reference_paiement, pays, produit, commande_id, cible_candidat_id, palier_avant,
                              palier_apres, moyen_paiement)
    values (p_candidat, p_entreprise, fn_type_transaction(v_produit), (v_ligne ->> 'montant')::numeric, v_ligne_avoir,
            'en_attente',
            v_agregateur, v_ref || '-' || v_i, v_pays, v_produit, v_commande, (v_ligne ->> 'cible')::uuid,
            case when fn_palier_rank(v_produit) is not null then v_palier_paye end,
            case when fn_palier_rank(v_produit) is not null then v_produit end,
            case when v_avoir_total = v_total then 'avoir' else lower(btrim(p_moyen)) end);
  end loop;

  -- Entièrement réglée par avoir : rien à payer chez l'agrégateur, les services s'activent tout de suite.
  if v_avoir_total = v_total then
    perform set_config('app.source', 'plateforme', true);
    update commandes set statut = 'reussi', confirmee_le = now() where id = v_commande;
    update transactions set statut = 'reussi' where commande_id = v_commande;
    for v_tx in select id from transactions where commande_id = v_commande order by reference_paiement loop
      perform fn_activer_ligne(v_tx);
    end loop;
  end if;

  return v_commande;
end;
$$;

-- Facture : part réglée par avoir ajoutée (en-tête et lignes).
drop function if exists fn_lire_commande(uuid);
create function fn_lire_commande(p_commande uuid)
returns table (commande_id uuid, reference_paiement text, agregateur text, statut text, pays text, devise text,
               montant_total numeric, montant_avoir numeric, ligne_produit text, ligne_montant numeric,
               ligne_montant_avoir numeric, palier_avant text, cible_candidat_id uuid, created_at timestamptz,
               confirmee_le timestamptz)
language sql stable as $$
  select c.id, c.reference_paiement, c.agregateur, c.statut, c.pays, c.devise, c.montant_total, c.montant_avoir,
         t.produit, t.montant_du, t.montant_avoir, t.palier_avant, t.cible_candidat_id, c.created_at, c.confirmee_le
    from commandes c join transactions t on t.commande_id = c.id
   where c.id = p_commande
   order by t.reference_paiement
$$;

-- Avoirs disponibles d'un client (espace client et facture).
create or replace function fn_avoirs_client(p_candidat uuid, p_entreprise uuid)
returns table (avoir_id uuid, numero text, origine text, devise text, montant numeric, solde numeric,
               expire_le timestamptz, created_at timestamptz)
language sql stable as $$
  select a.id, a.numero, a.origine, a.devise, a.montant, fn_solde_avoir(a.id), a.expire_le, a.created_at
    from avoirs a
   where a.candidat_id is not distinct from p_candidat and a.entreprise_id is not distinct from p_entreprise
     and (p_candidat is not null or p_entreprise is not null)
   order by a.created_at desc
$$;

-- ----------------------------------------------------------------------------
-- 4. Rapprochement et états financiers : seul l'argent encaissé compte
-- ----------------------------------------------------------------------------

create or replace view v_ecarts_rapprochement with (security_invoker = true) as
with paiements as (
  select t.id, t.agregateur, t.reference_paiement, t.statut, t.montant_du as montant, t.devise, t.simulee
    from transactions t where t.commande_id is null
  union all
  select c.id, c.agregateur, c.reference_paiement, c.statut, c.montant_total, c.devise, c.simulee
    from commandes c
   where c.montant_total > 0  -- entièrement réglée par avoir : rien ne passe par l'agrégateur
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
         t.statut, t.agregateur, t.moyen_paiement, t.simulee, t.quantite, fr.encaisse,
         case when t.statut <> 'reussi' then null
              when fr.encaisse = 0 then 0
              when r.id is not null and r.statut = 'reussi' then fr.frais_ligne
              when b.taux_pct is not null then round(fr.encaisse * b.taux_pct / 100 + b.montant_fixe * fr.part, 2)
         end,
         case when t.statut <> 'reussi' then null
              when fr.encaisse = 0 then 0
              when r.id is not null and r.statut = 'reussi' then fr.encaisse - fr.frais_ligne
              when b.taux_pct is not null then fr.encaisse - round(fr.encaisse * b.taux_pct / 100 + b.montant_fixe * fr.part, 2)
         end,
         case when t.statut <> 'reussi' then null
              when fr.encaisse = 0 then 'regle_par_avoir'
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
    -- Chiffre d'affaires = argent réellement encaissé : la part réglée par avoir l'a déjà été avec le
    -- paiement d'origine (DT-021) ; frais répartis au prorata de la part encaissée de chaque ligne.
    cross join lateral (
      select t.montant_du - t.montant_avoir as encaisse,
             case when co.id is null then 1::numeric
                  when co.montant_total = 0 then 0::numeric
                  else (t.montant_du - t.montant_avoir) / co.montant_total end as part,
             case when co.id is null then r.frais
                  when co.montant_total = 0 then 0::numeric
                  -- la dernière ligne reçoit le reste des arrondis : la somme égale le relevé
                  when t.reference_paiement = (select max(t2.reference_paiement) from transactions t2 where t2.commande_id = co.id)
                    then r.frais - (select coalesce(sum(round(r.frais * (t2.montant_du - t2.montant_avoir) / co.montant_total, 2)), 0)
                                      from transactions t2 where t2.commande_id = co.id and t2.id <> t.id)
                  else round(r.frais * (t.montant_du - t.montant_avoir) / co.montant_total, 2) end as frais_ligne
    ) fr
    left join lateral fn_bareme_frais(t.agregateur, t.moyen_paiement, t.devise, d.date_p) b on true
   where t.created_at < p_fin  -- payé après sa création : permet l'index sur created_at
     and d.date_p >= p_debut and d.date_p < p_fin
$$;

-- ----------------------------------------------------------------------------
-- 5. Console : indicateurs, liste, geste commercial
-- ----------------------------------------------------------------------------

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
     where c.statut = 'reussi' and c.montant_total > 0 and c.confirmee_le >= p_debut and c.confirmee_le < p_fin
     group by c.simulee, c.devise
    union all
    select case when c.simulee then 'commandes_simulees_reglees_par_avoir' else 'commandes_reglees_par_avoir' end, c.devise,
           count(*), sum(c.montant_avoir)
      from commandes c
     where c.statut = 'reussi' and c.montant_total = 0 and c.confirmee_le >= p_debut and c.confirmee_le < p_fin
     group by c.simulee, c.devise
    union all
    select case when c.simulee then 'paiements_simules_en_attente' else 'paiements_en_attente' end, c.devise,
           count(*), sum(c.montant_total)
      from commandes c where c.statut = 'en_attente'
     group by c.simulee, c.devise
    union all
    select 'abonnements_actifs', null, count(*), null
      from abonnements_recruteurs a where a.debut <= now() and a.fin > now()
    union all
    select 'abonnements_expirant_7j', null, count(*), null
      from abonnements_recruteurs a where a.fin > now() and a.fin <= now() + interval '7 days'
    union all
    select case when t.simulee then 'anomalies_paiement_simulees' else 'anomalies_paiement' end, null, count(*), null
      from anomalies_paiement x join transactions t on t.id = x.transaction_id
     where x.created_at >= p_debut and x.created_at < p_fin
     group by t.simulee
    -- Avoirs (DT-021) : émis et consommés sur la période, encours (dette envers les clients) à date.
    union all
    select case when a.simulee then 'avoirs_simules_emis' else 'avoirs_emis' end, a.devise, count(*), sum(a.montant)
      from avoirs a where a.created_at >= p_debut and a.created_at < p_fin
     group by a.simulee, a.devise
    union all
    select case when a.simulee then 'avoirs_simules_' else 'avoirs_' end
           || case when m.nature = 'utilisation' then 'utilises' else 'expires' end,
           a.devise, count(*), sum(m.montant)
      from avoirs_mouvements m join avoirs a on a.id = m.avoir_id
     where m.created_at >= p_debut and m.created_at < p_fin
     group by a.simulee, a.devise, m.nature
    union all
    select case when a.simulee then 'avoirs_simules_en_cours' else 'avoirs_en_cours' end, a.devise, count(*), sum(s.solde)
      from avoirs a cross join lateral (select fn_solde_avoir(a.id) as solde) s
     where a.expire_le > now() and s.solde > 0
     group by a.simulee, a.devise;
end;
$$;

create or replace function fn_admin_avoirs(p_acteur uuid, p_limite integer default 100)
returns table (numero text, horodatage timestamptz, origine text, client_type text, client_id uuid, pays text,
               devise text, montant numeric, solde numeric, expire_le timestamptz, simulee boolean, motif text,
               reference_origine text)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'console.lire');
  return query
    select a.numero, a.created_at, a.origine,
           case when a.candidat_id is not null then 'candidat' else 'recruteur' end,
           coalesce(a.candidat_id, a.entreprise_id), a.pays, a.devise, a.montant, fn_solde_avoir(a.id), a.expire_le,
           a.simulee, a.motif, coalesce(co.reference_paiement, t.reference_paiement)
      from avoirs a
      left join transactions t on t.id = a.transaction_id
      left join commandes co on co.id = t.commande_id
     order by a.created_at desc
     limit least(greatest(coalesce(p_limite, 100), 1), 500);
end;
$$;

create or replace function fn_admin_emettre_avoir(
  p_acteur uuid, p_candidat uuid, p_entreprise uuid, p_montant numeric, p_motif text)
returns uuid
language plpgsql as $$
declare v_pays text; v_devise text; v_id uuid;
begin
  perform fn_exiger_droit(p_acteur, 'avoirs.emettre');
  if (p_candidat is null) = (p_entreprise is null) then
    raise exception 'Un avoir concerne un candidat OU une entreprise';
  end if;
  if length(btrim(coalesce(p_motif, ''))) < 5 then
    raise exception 'Motif obligatoire (5 caractères au moins)';
  end if;
  if p_montant is null or p_montant <= 0 then
    raise exception 'Le montant d''un avoir doit être positif';
  end if;
  if p_candidat is not null then
    select coalesce(tariff_country, pays_residence_declare) into v_pays from candidats where id = p_candidat;
  else
    select tariff_country into v_pays from entreprises where id = p_entreprise;
  end if;
  select devise into v_devise from pays where code = v_pays;
  if v_devise is null then
    raise exception 'Pays de facturation du client non déterminé';
  end if;
  insert into avoirs (candidat_id, entreprise_id, pays, devise, montant, origine, motif, accorde_par)
  values (p_candidat, p_entreprise, v_pays, v_devise, p_montant, 'geste_commercial', btrim(p_motif), p_acteur)
  returning id into v_id;
  return v_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. search_path fixe et accès réservé au backend (comme 20261210010000)
-- ----------------------------------------------------------------------------

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.proname in ('fn_avoirs_avant_insertion', 'fn_solde_avoir', 'fn_avoirs_mouvement_garde',
                         'fn_avoir_sur_anomalie', 'fn_expirer_avoirs', 'fn_commandes_garde', 'fn_transactions_garde',
                         'fn_creer_commande', 'fn_lire_commande', 'fn_avoirs_client', 'fn_transactions_financieres',
                         'fn_admin_tableau_de_bord', 'fn_admin_avoirs', 'fn_admin_emettre_avoir')
  loop
    execute format('alter function %s set search_path = public, pg_temp', r.sig);
    execute format('revoke execute on function %s from public', r.sig);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on avoirs, avoirs_mouvements from anon, authenticated';
    execute 'revoke all on sequence avoirs_numero_seq from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on avoirs, avoirs_mouvements to service_role';
    execute 'grant usage on sequence avoirs_numero_seq to service_role';
    execute 'grant execute on all functions in schema public to service_role';
  end if;
end;
$$;
