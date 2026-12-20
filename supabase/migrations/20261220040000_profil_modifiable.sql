-- ============================================================================
-- Modification du profil (décision du fondateur, 20/12/2026, DT-054).
--
-- Recruteur : email (confirmé par un code envoyé au nouvel email), téléphone, fonction et nom du
-- responsable toujours modifiables. Nom de l'entreprise et pays modifiables tant que l'entreprise
-- n'est pas certifiée (RCCM et IFU confirmés) ; figés ensuite : une autre entreprise = un autre compte.
-- Le pays est figé dès que la certification est payée (elle l'est au tarif du pays déclaré, DT-053) :
-- un autre pays = une autre entreprise (un RCCM par pays) = un autre compte.
-- Le RCCM et l'IFU ne se modifient jamais à la main.
-- Candidat : aucune nouvelle table ; l'identité reste figée une fois vérifiée (DT-015) et les
-- changements de contact passent par verifications_contact (déjà en base).
-- Chaque changement du profil recruteur est tracé (ancien, nouveau, date).
-- ============================================================================

create table historique_profils_recruteurs (
  id            uuid primary key default gen_random_uuid(),
  recruteur_id  uuid not null references comptes_recruteurs(id),
  entreprise_id uuid not null references entreprises(id),
  champ         text not null,
  ancien        text,
  nouveau       text,
  le            timestamptz not null default now()
);
alter table historique_profils_recruteurs enable row level security;
create index idx_historique_profils_recruteurs on historique_profils_recruteurs (recruteur_id, le desc);
create index idx_historique_profils_entreprise on historique_profils_recruteurs (entreprise_id);

-- Pays et nom de l'entreprise : modifiables tant qu'elle n'est pas certifiée, figés ensuite.
create or replace function fn_verrou_entreprise_certifiee()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.tariff_country is distinct from old.tariff_country
     and (old.certifiee or fn_certification_entreprise_payee(old.id)) then
    raise exception 'Pays de l''entreprise figé : certification payée ou obtenue (%)', old.tariff_country;
  end if;
  if old.certifiee and new.nom is distinct from old.nom then
    raise exception 'Nom de l''entreprise figé : elle est certifiée';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_entreprises_lock_tariff_country on entreprises;
create trigger trg_entreprises_verrou_certifiee
  before update of tariff_country, nom on entreprises
  for each row execute function fn_verrou_entreprise_certifiee();

-- Modification du profil par le recruteur. Champs : nom, prenoms, telephone, fonction (responsable) ;
-- entreprise, pays (seulement avant la certification).
create or replace function fn_modifier_profil_recruteur(p_recruteur uuid, p_modifs jsonb)
returns void
language plpgsql
set search_path = public, pg_temp as $$
declare
  r comptes_recruteurs%rowtype;
  e entreprises%rowtype;
  v_cle text;
  v_val text;
begin
  if jsonb_typeof(p_modifs) is distinct from 'object' then
    raise exception 'Modification invalide';
  end if;
  select * into r from comptes_recruteurs where id = p_recruteur for update;
  if not found then raise exception 'Compte recruteur inconnu'; end if;
  select * into e from entreprises where id = r.entreprise_id for update;
  for v_cle in select jsonb_object_keys(p_modifs) loop
    if v_cle not in ('nom', 'prenoms', 'telephone', 'fonction', 'entreprise', 'pays') then
      raise exception 'Champ non modifiable : %', v_cle;
    end if;
  end loop;
  if (p_modifs ? 'entreprise' or p_modifs ? 'pays') and e.certifiee then
    raise exception 'Entreprise certifiée : son nom et son pays ne se modifient plus. Pour une autre entreprise, ouvrez un autre compte';
  end if;
  if p_modifs ? 'pays' and upper(btrim(p_modifs ->> 'pays')) is distinct from e.tariff_country
     and fn_certification_entreprise_payee(e.id) then
    raise exception 'Entreprise certifiée : son nom et son pays ne se modifient plus (certification déjà payée pour ce pays). Pour une autre entreprise, ouvrez un autre compte';
  end if;

  if p_modifs ? 'nom' then
    v_val := nullif(btrim(p_modifs ->> 'nom'), '');
    if v_val is null or length(v_val) > 100 then raise exception 'Nom du responsable obligatoire (100 caractères au plus)'; end if;
    if v_val is distinct from r.nom then
      insert into historique_profils_recruteurs (recruteur_id, entreprise_id, champ, ancien, nouveau) values (r.id, e.id, 'nom', r.nom, v_val);
      update comptes_recruteurs set nom = v_val where id = r.id;
    end if;
  end if;
  if p_modifs ? 'prenoms' then
    v_val := nullif(btrim(p_modifs ->> 'prenoms'), '');
    if v_val is null or length(v_val) > 150 then raise exception 'Prénoms du responsable obligatoires (150 caractères au plus)'; end if;
    if v_val is distinct from r.prenoms then
      insert into historique_profils_recruteurs (recruteur_id, entreprise_id, champ, ancien, nouveau) values (r.id, e.id, 'prenoms', r.prenoms, v_val);
      update comptes_recruteurs set prenoms = v_val where id = r.id;
    end if;
  end if;
  if p_modifs ? 'telephone' then
    v_val := nullif(btrim(p_modifs ->> 'telephone'), '');
    if v_val is not null and v_val !~ '^\+[1-9][0-9]{7,14}$' then
      raise exception 'Téléphone invalide : format international attendu (ex. +22670000000)';
    end if;
    if v_val is distinct from r.telephone then
      insert into historique_profils_recruteurs (recruteur_id, entreprise_id, champ, ancien, nouveau) values (r.id, e.id, 'telephone', r.telephone, v_val);
      update comptes_recruteurs set telephone = v_val where id = r.id;
    end if;
  end if;
  if p_modifs ? 'fonction' then
    v_val := nullif(btrim(p_modifs ->> 'fonction'), '');
    if v_val is not null and length(v_val) not between 2 and 100 then raise exception 'Fonction : 2 à 100 caractères'; end if;
    if v_val is distinct from r.fonction then
      insert into historique_profils_recruteurs (recruteur_id, entreprise_id, champ, ancien, nouveau) values (r.id, e.id, 'fonction', r.fonction, v_val);
      update comptes_recruteurs set fonction = v_val where id = r.id;
    end if;
  end if;
  if p_modifs ? 'entreprise' then
    v_val := nullif(btrim(p_modifs ->> 'entreprise'), '');
    if v_val is null or length(v_val) > 200 then raise exception 'Nom de l''entreprise obligatoire'; end if;
    if v_val is distinct from e.nom then
      insert into historique_profils_recruteurs (recruteur_id, entreprise_id, champ, ancien, nouveau) values (r.id, e.id, 'entreprise', e.nom, v_val);
      update entreprises set nom = v_val where id = e.id;
    end if;
  end if;
  if p_modifs ? 'pays' then
    v_val := nullif(upper(btrim(p_modifs ->> 'pays')), '');
    if v_val is null or not exists (select 1 from pays where code = v_val) then raise exception 'Pays inconnu'; end if;
    if v_val is distinct from e.tariff_country then
      -- Les CGU acceptées doivent valoir pour le nouveau pays.
      if not exists (select 1 from acceptations_cgu a
                      where a.compte_recruteur_id = r.id
                        and a.version_id = (fn_version_cgu_en_vigueur('recruteur', v_val)).id) then
        raise exception 'CGU du nouveau pays non acceptées';
      end if;
      insert into historique_profils_recruteurs (recruteur_id, entreprise_id, champ, ancien, nouveau) values (r.id, e.id, 'pays', e.tariff_country, v_val);
      update entreprises set tariff_country = v_val where id = e.id;
    end if;
  end if;
end;
$$;

-- Changement d'email du recruteur : code envoyé au NOUVEL email (empreinte seule en base),
-- 5 essais au plus, une demande par minute au plus.
create table changements_email_recruteur (
  recruteur_id uuid primary key references comptes_recruteurs(id) on delete cascade,
  email        text not null,
  empreinte    text not null,
  expire_le    timestamptz not null,
  essais       integer not null default 0,
  demandes     integer not null default 1,
  premiere_demande_le timestamptz not null default now(),
  demande_le   timestamptz not null default now()
);
alter table changements_email_recruteur enable row level security;

create or replace function fn_demander_changement_email_recruteur(
  p_recruteur uuid, p_email text, p_empreinte text, p_duree_minutes integer)
returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_email text := lower(btrim(p_email));
begin
  if not exists (select 1 from comptes_recruteurs where id = p_recruteur) then
    raise exception 'Compte recruteur inconnu';
  end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Email invalide';
  end if;
  if exists (select 1 from comptes_recruteurs where email = v_email) then
    raise exception 'Un compte recruteur existe déjà avec cette adresse email';
  end if;
  if p_empreinte is null or length(p_empreinte) < 32 then
    raise exception 'Empreinte du code invalide';
  end if;
  if exists (select 1 from changements_email_recruteur
              where recruteur_id = p_recruteur and demande_le > now() - interval '1 minute') then
    raise exception 'Un code vient d''être envoyé : attendez une minute avant d''en demander un autre';
  end if;
  -- 5 demandes par heure au plus ; les essais ne repartent pas de zéro dans cette heure.
  insert into changements_email_recruteur (recruteur_id, email, empreinte, expire_le)
  values (p_recruteur, v_email, p_empreinte, now() + make_interval(mins => least(greatest(coalesce(p_duree_minutes, 10), 1), 30)))
  on conflict (recruteur_id) do update
    set email = excluded.email, empreinte = excluded.empreinte, expire_le = excluded.expire_le,
        essais = case when changements_email_recruteur.premiere_demande_le > now() - interval '1 hour'
                      then changements_email_recruteur.essais else 0 end,
        demandes = case when changements_email_recruteur.premiere_demande_le > now() - interval '1 hour'
                        then changements_email_recruteur.demandes + 1 else 1 end,
        premiere_demande_le = case when changements_email_recruteur.premiere_demande_le > now() - interval '1 hour'
                                   then changements_email_recruteur.premiere_demande_le else now() end,
        demande_le = now();
  if (select demandes from changements_email_recruteur where recruteur_id = p_recruteur) > 5 then
    raise exception 'Un code vient d''être envoyé : trop de demandes, réessayez dans une heure';
  end if;
end;
$$;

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
  delete from changements_email_recruteur where recruteur_id = p_recruteur;
  return true;
end;
$$;
