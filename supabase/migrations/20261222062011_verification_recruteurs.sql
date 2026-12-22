-- ============================================================================
-- Vérification des recruteurs (règles du fondateur du 21/12/2026, DT-059) — PROPOSITION DE
-- SCHÉMA, à relire par le fondateur avant application. Aucune table ni donnée supprimée.
--
-- 1. Papiers de la structure : une entreprise est prouvée par son numéro IFU vérifié sur le
--    site officiel (le RCCM n'est plus demandé) ; une ONG ou une association, qui n'a en
--    principe pas d'IFU, fournit son agrément (ou procès-verbal d'ouverture) et ses statuts.
-- 2. Responsable du compte, « non négociable » : pièce d'identité, téléphone (WhatsApp) et
--    email vérifiés tous les trois avant toute demande de certification de la structure.
--    L'email est confirmé par le code de connexion, comme pour le candidat. Le téléphone par
--    un code dont la base ne garde que l'empreinte. La pièce par la lecture de l'Agent #1a.
--    Un changement d'email, de téléphone, de nom ou de prénoms remet la case à faux.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Type de structure et pièces de la demande
-- ----------------------------------------------------------------------------

alter table entreprises
  add column type_organisation text check (type_organisation in ('entreprise', 'association_ong'));

alter table demandes_certification_entreprise
  alter column chemin_rccm drop not null,
  alter column chemin_ifu drop not null,
  add column type_organisation text check (type_organisation in ('entreprise', 'association_ong')),
  add column chemin_agrement text,
  add column chemin_statuts text;

-- Anciennes demandes (avant le 21/12/2026) : RCCM et IFU. Nouvelles : IFU pour une entreprise,
-- agrément et statuts pour une ONG ou une association.
alter table demandes_certification_entreprise
  add constraint chk_demande_pieces check (
    (type_organisation is null and chemin_rccm is not null and chemin_ifu is not null)
    or (type_organisation = 'entreprise' and chemin_ifu is not null)
    or (type_organisation = 'association_ong' and chemin_agrement is not null and chemin_statuts is not null)
  );

-- ----------------------------------------------------------------------------
-- 2. Vérifications du responsable
-- ----------------------------------------------------------------------------

alter table comptes_recruteurs
  add column email_verifie      boolean not null default false,
  add column telephone_verifie  boolean not null default false,
  add column identite_verifiee  boolean not null default false,
  add column identite_verifiee_le timestamptz;

-- Tout changement remet la vérification correspondante à faux.
create or replace function fn_reverifier_responsable()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.email is distinct from old.email then
    new.email_verifie := false;
  end if;
  if new.telephone is distinct from old.telephone then
    new.telephone_verifie := false;
  end if;
  if new.nom is distinct from old.nom or new.prenoms is distinct from old.prenoms then
    new.identite_verifiee := false;
    new.identite_verifiee_le := null;
  end if;
  return new;
end;
$$;

create trigger trg_reverifier_responsable
  before update on comptes_recruteurs
  for each row execute function fn_reverifier_responsable();

-- Email : confirmé par le code de connexion (le code n'est parti qu'à cette adresse), pour le
-- candidat comme pour le recruteur.
create or replace function fn_verifier_code_connexion(p_espace text, p_email text, p_empreinte text)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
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
    end if;
    return v_compte;
  end if;
  update codes_connexion
     set tentatives = tentatives + 1, consomme = (tentatives + 1 >= 5)
   where id = c.id;
  return null;
end;
$$;

-- Changement d'email confirmé par le code envoyé à la NOUVELLE adresse (DT-054) : elle est donc
-- vérifiée. Le déclencheur remet la case à faux au changement, puis elle est remise à vrai.
create or replace function fn_confirmer_changement_email_recruteur(p_recruteur uuid, p_empreinte text)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare c changements_email_recruteur%rowtype; r comptes_recruteurs%rowtype;
begin
  select * into c from changements_email_recruteur where recruteur_id = p_recruteur for update;
  if not found or c.expire_le < now() or c.essais >= 5 then
    return false;
  end if;
  if p_empreinte is null or c.empreinte is distinct from p_empreinte then
    update changements_email_recruteur set essais = essais + 1 where recruteur_id = p_recruteur;
    return false;
  end if;
  if exists (select 1 from comptes_recruteurs where email = c.email and id <> p_recruteur) then
    raise exception 'Un compte recruteur existe déjà avec cette adresse email';
  end if;
  select * into r from comptes_recruteurs where id = p_recruteur for update;
  insert into historique_profils_recruteurs (recruteur_id, entreprise_id, champ, ancien, nouveau)
  values (r.id, r.entreprise_id, 'email', r.email, c.email);
  begin
    update comptes_recruteurs set email = c.email where id = p_recruteur;
  exception when unique_violation then
    raise exception 'Un compte recruteur existe déjà avec cette adresse email';
  end;
  update comptes_recruteurs set email_verifie = true where id = p_recruteur;
  delete from changements_email_recruteur where recruteur_id = p_recruteur;
  return true;
end;
$$;

-- Téléphone : code envoyé par WhatsApp (DT-058), empreinte seule en base, lié au numéro.
create table verifications_telephone_recruteur (
  id            uuid primary key default gen_random_uuid(),
  recruteur_id  uuid not null references comptes_recruteurs(id) on delete cascade,
  cible         text not null,
  empreinte     text not null check (length(empreinte) between 32 and 128),
  expire_le     timestamptz not null,
  tentatives    smallint not null default 0 check (tentatives >= 0),
  consomme      boolean not null default false,
  created_at    timestamptz not null default now(),
  check (expire_le > created_at)
);

alter table verifications_telephone_recruteur enable row level security;
create index idx_verif_tel_recruteur on verifications_telephone_recruteur (recruteur_id, created_at desc);

-- Ouvre une vérification pour le numéro actuel du responsable et renvoie ce numéro (le
-- serveur y envoie le code). Une demande par minute, dix par jour.
create or replace function fn_demander_code_telephone_recruteur(
  p_recruteur uuid, p_empreinte text, p_duree_secondes integer default 120
)
returns text
language plpgsql
set search_path = public, pg_temp as $$
declare r comptes_recruteurs%rowtype;
begin
  select * into r from comptes_recruteurs where id = p_recruteur for update;
  if not found then
    raise exception 'Compte recruteur inconnu';
  end if;
  if r.telephone is null then
    raise exception 'Ajoutez d''abord votre numéro de téléphone dans votre profil';
  end if;
  if r.telephone_verifie then
    raise exception 'Numéro déjà confirmé';
  end if;
  if p_duree_secondes is null or p_duree_secondes < 30 or p_duree_secondes > 900 then
    raise exception 'Durée du code invalide';
  end if;
  if exists (select 1 from verifications_telephone_recruteur
              where recruteur_id = p_recruteur and created_at > now() - interval '1 minute') then
    raise exception 'Un code vient d''être envoyé : attendez une minute avant d''en demander un autre';
  end if;
  if (select count(*) from verifications_telephone_recruteur
       where recruteur_id = p_recruteur and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Trop de demandes aujourd''hui : réessayez demain';
  end if;
  update verifications_telephone_recruteur set consomme = true
   where recruteur_id = p_recruteur and not consomme;
  insert into verifications_telephone_recruteur (recruteur_id, cible, empreinte, expire_le)
  values (p_recruteur, r.telephone, p_empreinte, now() + make_interval(secs => p_duree_secondes));
  return r.telephone;
end;
$$;

-- Vérifie le code saisi ; vrai si le numéro est confirmé. Cinq essais par code. Le numéro
-- confirmé doit être encore celui du compte.
create or replace function fn_confirmer_code_telephone_recruteur(p_recruteur uuid, p_empreinte text)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v verifications_telephone_recruteur%rowtype;
begin
  select * into v from verifications_telephone_recruteur
   where recruteur_id = p_recruteur and not consomme and expire_le > now() and tentatives < 5
   order by created_at desc limit 1
   for update;
  if not found then
    return false;
  end if;
  if v.empreinte = p_empreinte then
    update verifications_telephone_recruteur set consomme = true where id = v.id;
    update comptes_recruteurs set telephone_verifie = true
     where id = p_recruteur and telephone = v.cible;
    return found;
  end if;
  update verifications_telephone_recruteur
     set tentatives = tentatives + 1, consomme = (tentatives + 1 >= 5)
   where id = v.id;
  return false;
end;
$$;

-- Pièce d'identité : résultat de la lecture (Agent #1a), écrit par le serveur.
create or replace function fn_enregistrer_identite_recruteur(p_recruteur uuid, p_conforme boolean)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  update comptes_recruteurs
     set identite_verifiee = coalesce(p_conforme, false),
         identite_verifiee_le = case when coalesce(p_conforme, false) then now() end
   where id = p_recruteur;
  if not found then
    raise exception 'Compte recruteur inconnu';
  end if;
end;
$$;

create or replace function fn_responsable_verifie(p_recruteur uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce((select email_verifie and telephone_verifie and identite_verifiee
                     from comptes_recruteurs where id = p_recruteur), false)
$$;

-- ----------------------------------------------------------------------------
-- 3. Demande de certification selon le type de structure
-- ----------------------------------------------------------------------------
-- Remplace, pour le code, fn_ouvrir_demande_certification (RCCM + IFU), qui n'est plus appelée.

create or replace function fn_ouvrir_demande_certification_structure(
  p_entreprise uuid, p_recruteur uuid, p_type text,
  p_chemin_ifu text, p_chemin_agrement text, p_chemin_statuts text
)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not exists (select 1 from comptes_recruteurs where id = p_recruteur and entreprise_id = p_entreprise) then
    raise exception 'Recruteur étranger à cette entreprise';
  end if;
  if not fn_certification_entreprise_payee(p_entreprise) then
    raise exception 'Certification de l''entreprise non réglée : payez-la avant d''envoyer vos pièces';
  end if;
  if not fn_responsable_verifie(p_recruteur) then
    raise exception 'Vérifiez d''abord votre identité, votre numéro WhatsApp et votre email';
  end if;
  if p_type = 'entreprise' then
    if nullif(btrim(p_chemin_ifu), '') is null then
      raise exception 'Attestation IFU manquante';
    end if;
  elsif p_type = 'association_ong' then
    if nullif(btrim(p_chemin_agrement), '') is null or nullif(btrim(p_chemin_statuts), '') is null then
      raise exception 'Agrément et statuts obligatoires';
    end if;
  else
    raise exception 'Type de structure inconnu';
  end if;
  update entreprises set type_organisation = p_type where id = p_entreprise;
  insert into demandes_certification_entreprise
    (entreprise_id, recruteur_id, statut, type_organisation, chemin_ifu, chemin_agrement, chemin_statuts)
  values (p_entreprise, p_recruteur, 'en_cours', p_type,
          case when p_type = 'entreprise' then p_chemin_ifu end,
          case when p_type = 'association_ong' then p_chemin_agrement end,
          case when p_type = 'association_ong' then p_chemin_statuts end)
  returning id into v_id;
  return v_id;
end;
$$;

-- Espace du recruteur : ajoute l'état des vérifications du responsable et le type de structure.
create or replace function fn_espace_recruteur(p_recruteur uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select x.base
      || jsonb_build_object(
           'recruteur', coalesce(x.base -> 'recruteur', '{}'::jsonb) || jsonb_build_object('telephone', r.telephone),
           'verification', jsonb_build_object(
             'emailVerifie', r.email_verifie,
             'telephoneVerifie', r.telephone_verifie,
             'identiteVerifiee', r.identite_verifiee,
             'typeOrganisation', e.type_organisation
           ),
           'certification', (
             select jsonb_build_object('statut', d.statut, 'motifs', d.motifs, 'le', d.created_at, 'decideLe', d.decide_le,
                                       'responsable', 'Vérification automatique Elite Job (Agent #6)')
               from demandes_certification_entreprise d
              where d.entreprise_id = r.entreprise_id
              order by d.created_at desc limit 1
           ),
           'totaux', jsonb_build_object(
             'revelations', (select count(*) from revelations_profil v where v.entreprise_id = r.entreprise_id),
             'offres', (select count(*) from offres o where o.entreprise_id = r.entreprise_id and o.source = 'plateforme' and o.statut <> 'purgee'),
             'commandes', (select count(*) from commandes c where c.entreprise_id = r.entreprise_id),
             'analyses', (select count(*) from analyses_multi_cv a where a.entreprise_id = r.entreprise_id)
           )
         )
  from comptes_recruteurs r
  join entreprises e on e.id = r.entreprise_id
  cross join lateral (select fn_espace_recruteur_base(p_recruteur) as base) x
  where r.id = p_recruteur;
$$;

-- ----------------------------------------------------------------------------
-- 4. Lecture IA de l'agrément et des statuts (Agent #6)
-- ----------------------------------------------------------------------------

insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('analyse-structure', 'moyen', true, 'deepseek-flash', null, 600, 60000)
on conflict (tache) do nothing;

-- ----------------------------------------------------------------------------
-- 5. Droits : serveur seulement
-- ----------------------------------------------------------------------------

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.proname in ('fn_reverifier_responsable', 'fn_verifier_code_connexion', 'fn_confirmer_changement_email_recruteur',
                         'fn_demander_code_telephone_recruteur', 'fn_confirmer_code_telephone_recruteur',
                         'fn_enregistrer_identite_recruteur', 'fn_responsable_verifie',
                         'fn_ouvrir_demande_certification_structure', 'fn_espace_recruteur')
  loop
    execute format('revoke execute on function %s from public', r.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function %s from anon, authenticated', r.sig);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on verifications_telephone_recruteur from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on verifications_telephone_recruteur to service_role';
    execute 'grant execute on all functions in schema public to service_role';
  end if;
end;
$$;
