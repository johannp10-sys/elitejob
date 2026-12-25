-- Corrections de l'audit du 25/12/2026 (DT-062). Plan : docs/plans/2026-12-25-corrections-audit.
-- À RELIRE PAR LE FONDATEUR AVANT TOUT ENVOI EN BASE. Rien n'est supprimé, aucun prix ni pays modifié.
--   Lot 1 : un service déjà payé ne se repaie pas ; une seule page de paiement par commande.
--   Lot 2 : console, 5 essais au plus pour le code de l'application d'authentification.
--   Lot 3 : seule une entreprise certifiée révèle un candidat.
--   Lot 4 : un même numéro IFU ne sert pas à plusieurs comptes.

-- ----------------------------------------------------------------------------
-- Lot 1. Paiement
-- ----------------------------------------------------------------------------

-- Page en cours d'ouverture : deux clics simultanés n'en créent qu'une.
alter table commandes add column ouverture_reservee_le timestamptz;
-- Page réglée chez l'agrégateur : une seconde page réglée est un double paiement.
alter table ouvertures_paiement add column regle_le timestamptz;

alter table anomalies_paiement drop constraint anomalies_paiement_nature_check;
alter table anomalies_paiement add constraint anomalies_paiement_nature_check check (nature in
  ('palier_deja_depasse', 'delta_perime', 'revelation_deja_faite', 'profil_non_visible', 'quota_introuvable',
   'analyse_deja_reglee', 'avoir_deja_utilise', 'double_paiement', 'entreprise_non_certifiee'));
alter table avoirs drop constraint avoirs_origine_check;
alter table avoirs add constraint avoirs_origine_check check (origine in
  ('palier_deja_depasse', 'delta_perime', 'revelation_deja_faite', 'profil_non_visible', 'quota_introuvable',
   'geste_commercial', 'double_paiement', 'entreprise_non_certifiee'));

-- Entreprise certifiée et IFU non désactivé : la condition déjà exigée pour publier une offre.
-- Une ONG certifiée sur ses papiers la remplit aussi (son statut IFU reste « actif » par défaut).
create or replace function fn_entreprise_certifiee_active(p_entreprise uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce((select certifiee and ifu_statut = 'actif' from entreprises where id = p_entreprise), false);
$$;

-- Raison de refuser le paiement d'une commande, ou null si elle est payable. Une commande créée
-- avant un autre paiement peut viser un service obtenu depuis : elle ne doit plus se payer.
create or replace function fn_refus_paiement_commande(p_commande uuid)
returns text
language plpgsql stable
set search_path = public, pg_temp as $$
declare c commandes%rowtype; t transactions%rowtype; v_palier text;
begin
  select * into c from commandes where id = p_commande;
  if not found then return 'Commande inconnue'; end if;
  if c.statut <> 'en_attente' then return 'Cette commande est déjà réglée'; end if;
  for t in select * from transactions where commande_id = c.id order by reference_paiement loop
    if fn_palier_rank(t.produit) is not null then
      select palier_paye into v_palier from candidats where id = t.candidat_id;
      if v_palier is not null and fn_palier_rank(t.produit) <= fn_palier_rank(v_palier) then
        return format('Le palier %s est déjà payé (palier actuel : %s)', t.produit, v_palier);
      end if;
      if v_palier is distinct from t.palier_avant then
        return 'Montant calculé avant un autre paiement : refaites votre commande';
      end if;
    elsif t.produit = 'certif_entreprise' then
      if fn_certification_entreprise_payee(t.entreprise_id) then
        return 'La certification de cette entreprise est déjà payée';
      end if;
    elsif t.produit = 'revelation_profil' then
      if exists (select 1 from revelations_profil
                  where entreprise_id = t.entreprise_id and candidat_id = t.cible_candidat_id) then
        return 'Ce profil est déjà révélé à cette entreprise';
      end if;
      if not fn_entreprise_certifiee_active(t.entreprise_id) then
        return 'Seule une entreprise certifiée peut révéler un profil';
      end if;
      if not fn_candidat_visible(t.cible_candidat_id) then
        return 'Ce profil n''est pas visible des recruteurs';
      end if;
    end if;
  end loop;
  return null;
end;
$$;

-- Appelée avant toute ouverture de page : le refus passe avant la reprise des avoirs.
create or replace function fn_preparer_reprise_paiement(p_commande uuid)
returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_refus text := fn_refus_paiement_commande(p_commande);
begin
  if v_refus is not null then
    raise exception '%', v_refus;
  end if;
  if not fn_reprendre_avoirs_commande(p_commande) then
    raise exception 'L''avoir prévu pour cette commande a déjà servi : refaites votre commande pour obtenir le bon montant';
  end if;
end;
$$;

-- Vrai si l'appelant peut ouvrir la page. Une réservation abandonnée (serveur arrêté) tombe après
-- 60 secondes, plus que les délais cumulés des deux appels à l'agrégateur (15 s chacun).
create or replace function fn_reserver_ouverture_paiement(p_commande uuid)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
begin
  update commandes set ouverture_reservee_le = clock_timestamp()
   where id = p_commande and statut = 'en_attente'
     and (ouverture_reservee_le is null or ouverture_reservee_le < clock_timestamp() - interval '60 seconds');
  return found;
end;
$$;

create or replace function fn_liberer_ouverture_paiement(p_commande uuid)
returns void
language sql
set search_path = public, pg_temp as $$
  update commandes set ouverture_reservee_le = null where id = p_commande;
$$;

create or replace function fn_derniere_ouverture_paiement(p_commande uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object('jeton', o.jeton, 'urlPaiement', o.url_paiement)
    from ouvertures_paiement o where o.commande_id = p_commande
   order by o.ouvert_le desc, o.id desc limit 1;
$$;

-- Confirmation : reçoit aussi le jeton de la page réglée. Le premier jeton réglé livre la commande ;
-- un autre jeton réglé ensuite est un second encaissement, tracé une seule fois. L'argent est déjà
-- pris par l'agrégateur : l'avoir automatique de DT-021 s'applique.
drop function fn_confirmer_paiement(text, text, text, numeric, text, text);
create function fn_confirmer_paiement(
  p_agregateur text, p_reference text, p_statut text, p_montant numeric, p_devise text,
  p_moyen text default null, p_jeton text default null)
returns text
language plpgsql
set search_path = public, pg_temp as $$
declare c commandes%rowtype; v_ecart boolean := false; v_res text; v_tx uuid;
begin
  select * into c from commandes where agregateur = p_agregateur and reference_paiement = p_reference for update;
  if found and p_statut = 'reussi' and p_jeton is not null then
    update ouvertures_paiement set regle_le = now()
     where commande_id = c.id and jeton = p_jeton and regle_le is null;
    if found and c.statut = 'reussi' and p_montant > 0 and p_devise = c.devise
       and exists (select 1 from ouvertures_paiement
                    where commande_id = c.id and jeton <> p_jeton and regle_le is not null) then
      select id into v_tx from transactions where commande_id = c.id order by reference_paiement limit 1;
      insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
      values (c.id, v_tx, 'double_paiement', jsonb_build_object('montant', p_montant, 'jeton', p_jeton));
    end if;
  end if;
  if c.statut = 'en_attente' and p_statut = 'reussi'
     and exists (select 1 from reservations_avoirs_liberees where commande_id = c.id) then
    v_ecart := not fn_reprendre_avoirs_commande(c.id);
  end if;
  v_res := fn_confirmer_paiement_base(p_agregateur, p_reference, p_statut, p_montant, p_devise, p_moyen);
  if v_ecart and v_res = 'reussi' then
    update reservations_avoirs_liberees set motif = 'avoir_deja_utilise' where commande_id = c.id;
    select id into v_tx from transactions where commande_id = c.id order by reference_paiement limit 1;
    insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
    values (c.id, v_tx, 'avoir_deja_utilise', jsonb_build_object('montantAvoirNonCouvert', c.montant_avoir));
  end if;
  return v_res;
end;
$$;

-- Avoir automatique : le double paiement rend le montant encaissé en trop.
create or replace function fn_avoir_sur_anomalie()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  t transactions%rowtype;
  v_montant numeric := 0; v_palier_pays text; v_prix_produit numeric; v_prix_actuel numeric;
begin
  select * into t from transactions where id = new.transaction_id;
  if new.nature in ('palier_deja_depasse', 'revelation_deja_faite', 'profil_non_visible', 'entreprise_non_certifiee') then
    v_montant := t.montant_du;
  elsif new.nature = 'double_paiement' then
    v_montant := coalesce((new.detail ->> 'montant')::numeric, 0);  -- encaissé une seconde fois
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

-- ----------------------------------------------------------------------------
-- Lot 2. Console : 5 essais au plus pour le code de l'application d'authentification
-- ----------------------------------------------------------------------------

alter table utilisateurs_plateforme add column totp_essais integer not null default 0;

-- Compte l'essai AVANT la vérification du code : des essais simultanés ne passent pas à côté.
-- Faux au-delà de 5 : seule une nouvelle connexion par le code reçu par email débloque.
create or replace function fn_console_totp_essai(p_acteur uuid)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
begin
  update utilisateurs_plateforme set totp_essais = totp_essais + 1
   where id = p_acteur and actif and totp_essais < 5;
  return found;
end;
$$;

create or replace function fn_console_totp_accepter(p_acteur uuid, p_pas bigint, p_activer boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare u utilisateurs_plateforme%rowtype;
begin
  select * into u from utilisateurs_plateforme where id = p_acteur and actif for update;
  if not found or u.totp_secret_chiffre is null then return false; end if;
  if u.totp_dernier_pas is not null and p_pas <= u.totp_dernier_pas then return false; end if;
  if not u.totp_active and not p_activer then return false; end if;
  update utilisateurs_plateforme
     set totp_dernier_pas = p_pas, totp_active = true, totp_essais = 0
   where id = p_acteur;
  insert into journal_admin (acteur_id, action, cible_id)
  values (p_acteur, case when u.totp_active then 'connexion_console' else 'authentification_activee' end, p_acteur);
  return true;
end;
$$;

create or replace function fn_verifier_code_connexion(p_espace text, p_email text, p_empreinte text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  v_compte uuid := fn_compte_par_email(p_espace, p_email);
  c codes_connexion%rowtype;
begin
  if v_compte is null then
    return null;
  end if;
  select * into c from codes_connexion
   where espace = p_espace and compte_id = v_compte and not consomme
     and expire_le > now() and tentatives < 5
   order by created_at desc limit 1
   for update;
  if not found then
    return null;
  end if;
  if c.empreinte = p_empreinte then
    update codes_connexion set consomme = true where id = c.id;
    -- Le code n'a été envoyé qu'à cette adresse : elle est donc confirmée (jamais le téléphone).
    if p_espace = 'candidat' then
      update candidats set email_verifie = true where id = v_compte and not email_verifie;
    elsif p_espace = 'recruteur' then
      update comptes_recruteurs set email_verifie = true where id = v_compte and not email_verifie;
    elsif p_espace = 'console' then
      -- Nouvelle connexion depuis le début : les essais du code de l'application repartent à zéro.
      update utilisateurs_plateforme set totp_essais = 0 where id = v_compte;
    end if;
    return v_compte;
  end if;
  update codes_connexion
     set tentatives = tentatives + 1, consomme = (tentatives + 1 >= 5)
   where id = c.id;
  return null;
end;
$$;

-- ----------------------------------------------------------------------------
-- Lot 3. Révélation réservée aux entreprises certifiées (les profils déjà révélés restent visibles)
-- ----------------------------------------------------------------------------

create or replace function fn_reveler_profil_quota(p_entreprise uuid, p_candidat uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v_id uuid; a abonnements_recruteurs%rowtype; v_pays_candidat text;
begin
  select id into v_id from revelations_profil where entreprise_id = p_entreprise and candidat_id = p_candidat;
  if v_id is not null then
    return v_id;
  end if;
  if not fn_entreprise_certifiee_active(p_entreprise) then
    raise exception 'Seule une entreprise certifiée peut révéler un profil';
  end if;
  select pays_residence_declare into v_pays_candidat from candidats where id = p_candidat and visible_recruteur;
  if not found then
    raise exception 'Ce profil n''est pas visible des recruteurs';
  end if;
  for a in
    select * from abonnements_recruteurs
     where entreprise_id = p_entreprise and debut <= now() and fin > now()
       -- R3 (DT-053) : un abonnement ne couvre que les candidats qui résident dans son pays.
       and pays = v_pays_candidat
     order by quota_illimite, fin
     for update
  loop
    if a.quota_illimite
       or (select count(*) from revelations_profil r where r.abonnement_id = a.id) < a.quota_cv then
      insert into revelations_profil (entreprise_id, candidat_id, abonnement_id)
      values (p_entreprise, p_candidat, a.id)
      on conflict (entreprise_id, candidat_id) do nothing
      returning id into v_id;
      if v_id is null then  -- appel simultané : la révélation existe déjà
        select id into v_id from revelations_profil where entreprise_id = p_entreprise and candidat_id = p_candidat;
      end if;
      return v_id;
    end if;
  end loop;
  raise exception 'Quota épuisé, aucun abonnement actif ou candidat hors du pays de l''abonnement : la révélation est payante';
end;
$$;

create or replace function fn_creer_commande(p_candidat uuid, p_entreprise uuid, p_lignes jsonb, p_moyen text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v_c uuid;
begin
  -- S1 : pas de vente sans parcours de restitution (la correction de CV par la plateforme n'est
  -- pas encore livrable) ; la correction gratuite par le candidat reste ouverte.
  if exists (select 1 from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) l where l ->> 'produit' = 'correction_cv') then
    raise exception 'Ce service n''est pas encore disponible';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) l where l ->> 'produit' = 'revelation_profil')
     and p_entreprise is not null and not fn_entreprise_certifiee_active(p_entreprise) then
    raise exception 'Seule une entreprise certifiée peut révéler un profil';
  end if;
  -- F3 : le nouveau panier remplace l'ancien pour la réservation des avoirs.
  for v_c in select id from commandes
              where statut = 'en_attente'
                and candidat_id is not distinct from p_candidat and entreprise_id is not distinct from p_entreprise
              for update loop
    perform fn_liberer_avoirs_commande(v_c, 'nouvelle_commande');
  end loop;
  return fn_creer_commande_base(p_candidat, p_entreprise, p_lignes, p_moyen);
end;
$$;

create or replace function fn_activer_ligne(p_transaction uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  t transactions%rowtype;
  v_palier_pays text; v_quota integer; v_illimite boolean; v_palier_actuel text;
  v_livre boolean := true;  -- faux si ce paiement ne rend pas le service : pas de fourniture
begin
  select * into t from transactions where id = p_transaction;

  if fn_palier_rank(t.produit) is not null then
    -- Le delta a été calculé à la commande depuis palier_avant. Si le palier payé a changé
    -- entre-temps (autre commande confirmée avant), le paiement est pris mais signalé.
    select palier_paye into v_palier_actuel from candidats where id = t.candidat_id for update;
    if v_palier_actuel is distinct from t.palier_avant then
      -- Palier déjà atteint ou dépassé : rien n'est rendu. Sinon la montée est appliquée mais
      -- le delta payé a été calculé sur un palier périmé (trop-perçu).
      if v_palier_actuel is not null and fn_palier_rank(v_palier_actuel) >= fn_palier_rank(t.produit) then
        v_livre := false;
      end if;
      insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
      values (t.commande_id, t.id, case when v_livre then 'delta_perime' else 'palier_deja_depasse' end,
              jsonb_build_object('palier_commande', t.produit, 'palier_avant_commande', t.palier_avant,
                                 'palier_a_la_confirmation', v_palier_actuel));
    end if;
    -- Palier payé : on ne redescend jamais (le plus haut palier payé fait foi).
    update candidats set palier_paye = t.produit
     where id = t.candidat_id
       and (palier_paye is null or fn_palier_rank(palier_paye) < fn_palier_rank(t.produit));
  elsif t.produit like 'abonnement\_%' then
    select p.palier_pays into v_palier_pays from pays p where p.code = t.pays;
    select g.quota_cv_30j, g.quota_illimite into v_quota, v_illimite
      from grille_tarifaire g where g.produit = t.produit and g.palier_pays = v_palier_pays and g.devise = t.devise;
    if not found then
      -- Ligne de grille disparue depuis la commande (palier du pays modifié) : on reprend le
      -- quota du même abonnement dans un autre palier, et on le signale. Sans aucun quota connu,
      -- l'abonnement n'est pas créé : l'anomalie attend la décision de l'administrateur.
      select g.quota_cv_30j, g.quota_illimite into v_quota, v_illimite
        from grille_tarifaire g where g.produit = t.produit and g.devise = t.devise order by g.palier_pays limit 1;
      insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
      values (t.commande_id, t.id, 'quota_introuvable',
              jsonb_build_object('produit', t.produit, 'palier_pays', v_palier_pays, 'devise', t.devise,
                                 'quota_repris', v_quota, 'illimite_repris', v_illimite));
      if v_quota is null and not coalesce(v_illimite, false) then
        v_livre := false;
      end if;
    end if;
    if v_livre then
      insert into abonnements_recruteurs (entreprise_id, pays, niveau, transaction_id, debut, fin, quota_cv, quota_illimite)
      values (t.entreprise_id, t.pays, t.produit, t.id, now(), now() + interval '30 days',
              case when coalesce(v_illimite, false) then null else v_quota end, coalesce(v_illimite, false));
    end if;
  elsif t.produit = 'revelation_profil' then
    -- Certification retirée depuis la commande : aucune identité livrée, le montant devient un avoir.
    if not fn_entreprise_certifiee_active(t.entreprise_id) then
      v_livre := false;
      insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
      values (t.commande_id, t.id, 'entreprise_non_certifiee', jsonb_build_object('candidat_id', t.cible_candidat_id));
    -- Anonymat : la visibilité est revérifiée à la confirmation (le profil a pu être rétrogradé).
    elsif not exists (select 1 from candidats where id = t.cible_candidat_id and visible_recruteur) then
      v_livre := false;
      insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
      values (t.commande_id, t.id, 'profil_non_visible', jsonb_build_object('candidat_id', t.cible_candidat_id));
    else
      insert into revelations_profil (entreprise_id, candidat_id, transaction_id)
      values (t.entreprise_id, t.cible_candidat_id, t.id)
      on conflict (entreprise_id, candidat_id) do nothing;
      if not found then
        v_livre := false;
        insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
        values (t.commande_id, t.id, 'revelation_deja_faite', jsonb_build_object('candidat_id', t.cible_candidat_id));
      end if;
    end if;
  end if;

  -- Fourniture : seulement si ce paiement a réellement rendu le service ; sinon le paiement
  -- apparaît aussi dans les contrôles « paiement sans service » en plus de l'anomalie.
  if v_livre then
    insert into fournitures_service (produit, candidat_id, entreprise_id, transaction_id)
    values (t.produit, t.candidat_id, t.entreprise_id, t.id);
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- Lot 4. Un même numéro IFU ne sert pas à plusieurs comptes
-- ----------------------------------------------------------------------------

-- Pays et numéro certifiés pour ce compte (majuscules, sans espace ni ponctuation). Posé par la base
-- à la certification et gardé si elle est retirée : le numéro reste celui de ce compte. Un numéro
-- envoyé mais non certifié n'y entre pas : il ne peut donc pas bloquer le vrai titulaire.
alter table entreprises add column ifu_certifie text;

create or replace function fn_entreprises_ifu_certifie()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_numero text := upper(regexp_replace(coalesce(new.ifu, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if new.certifiee and v_numero <> '' then
    new.ifu_certifie := coalesce(new.tariff_country, '') || ':' || v_numero;
  end if;
  return new;
end;
$$;

create trigger trg_entreprises_ifu_certifie before insert or update on entreprises
  for each row execute function fn_entreprises_ifu_certifie();

-- Entreprises déjà certifiées, s'il y en a. Un doublon existant arrête la migration : à trancher à la main.
update entreprises set ifu = ifu where certifiee and ifu is not null;
create unique index uq_entreprises_ifu_certifie on entreprises (ifu_certifie);

-- ----------------------------------------------------------------------------
-- Droits : serveur seulement
-- ----------------------------------------------------------------------------

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.proname in ('fn_refus_paiement_commande', 'fn_preparer_reprise_paiement', 'fn_reserver_ouverture_paiement',
                         'fn_liberer_ouverture_paiement', 'fn_derniere_ouverture_paiement', 'fn_confirmer_paiement',
                         'fn_avoir_sur_anomalie', 'fn_console_totp_essai', 'fn_console_totp_accepter',
                         'fn_verifier_code_connexion', 'fn_entreprise_certifiee_active', 'fn_reveler_profil_quota',
                         'fn_creer_commande', 'fn_activer_ligne', 'fn_entreprises_ifu_certifie')
  loop
    execute format('revoke execute on function %s from public', r.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function %s from anon, authenticated', r.sig);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', r.sig);
    end if;
  end loop;
end;
$$;
