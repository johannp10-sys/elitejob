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
   'analyse_deja_reglee', 'avoir_deja_utilise', 'double_paiement'));
alter table avoirs drop constraint avoirs_origine_check;
alter table avoirs add constraint avoirs_origine_check check (origine in
  ('palier_deja_depasse', 'delta_perime', 'revelation_deja_faite', 'profil_non_visible', 'quota_introuvable',
   'geste_commercial', 'double_paiement'));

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
  if new.nature in ('palier_deja_depasse', 'revelation_deja_faite', 'profil_non_visible') then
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
                         'fn_verifier_code_connexion')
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
