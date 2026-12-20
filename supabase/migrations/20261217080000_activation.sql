-- ============================================================================
-- Agent #25 Marketing & Activation (DT-036) — PROPOSITION DE SCHÉMA, à relire
-- par le fondateur avant `db push`.
--
-- Relances des candidats inscrits (ciblage interne). Les réseaux sociaux sont
-- confiés à l'agence IA du fondateur ; rien ici ne publie en ligne.
-- 1. Les messages de la plateforme sont prévus par les CGU acceptées à
--    l'inscription (décision du fondateur, 17/12/2026) : pas d'accord séparé.
--    consentements_marketing ne note que les retraits (lien de désabonnement,
--    espace candidat) et un éventuel retour ; ajout seul, le dernier fait foi.
--    Sans ligne : le candidat reçoit les messages s'il a accepté les CGU.
-- 2. campagnes_activation : un message par segment et par canal, rédigé en
--    brouillon, validé par un administrateur avant tout envoi.
-- 3. sollicitations : chaque message envoyé (ajout seul). Au plus une
--    sollicitation par candidat sur la période choisie (14 jours par défaut,
--    à valider), contrôlée par la base au moment de l'envoi.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Consentements
-- ----------------------------------------------------------------------------

create table consentements_marketing (
  id           uuid primary key default gen_random_uuid(),
  candidat_id  uuid not null references candidats(id) on delete cascade,
  accepte      boolean not null,
  source       text not null check (source in ('inscription', 'espace_candidat', 'lien_desabonnement', 'administration')),
  created_at   timestamptz not null default now()
);

create index idx_consentements_marketing_candidat on consentements_marketing (candidat_id, created_at desc);

alter table consentements_marketing enable row level security;

create trigger trg_consentements_marketing_immuable before update on consentements_marketing
  for each row execute function fn_immuable();
create trigger trg_consentements_marketing_sans_vidage before truncate on consentements_marketing
  for each statement execute function fn_immuable();

create or replace function fn_noter_consentement_marketing(p_candidat uuid, p_accepte boolean, p_source text)
returns void
language sql
set search_path = public, pg_temp as $$
  insert into consentements_marketing (candidat_id, accepte, source) values (p_candidat, p_accepte, p_source)
$$;

create or replace function fn_consentement_marketing_actuel(p_candidat uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce((
    select c.accepte from consentements_marketing c
     where c.candidat_id = p_candidat order by c.created_at desc, c.id desc limit 1
  ), exists (select 1 from acceptations_cgu a where a.candidat_id = p_candidat))
$$;

-- ----------------------------------------------------------------------------
-- 2. Campagnes
-- ----------------------------------------------------------------------------

create table campagnes_activation (
  id            uuid primary key default gen_random_uuid(),
  segment       text not null check (segment in ('profil_incomplet', 'sans_palier', 'certification_inachevee', 'non_visible')),
  canal         text not null check (canal in ('email', 'sms', 'interne')),
  sujet         text check (sujet is null or length(trim(sujet)) between 3 and 120),
  message       text not null check (length(trim(message)) between 20 and 2000),
  statut        text not null default 'brouillon' check (statut in ('brouillon', 'validee', 'envoyee', 'annulee')),
  validee_par   uuid references utilisateurs_plateforme(id),
  validee_le    timestamptz,
  envoyee_le    timestamptz,
  envoyes       integer not null default 0 check (envoyes >= 0),
  echecs        integer not null default 0 check (echecs >= 0),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint chk_campagne_sujet check (canal <> 'email' or sujet is not null),
  constraint chk_campagne_sms check (canal <> 'sms' or length(message) <= 300),
  constraint chk_campagne_validee check (statut not in ('validee', 'envoyee') or (validee_par is not null and validee_le is not null)),
  constraint chk_campagne_envoyee check ((statut = 'envoyee') = (envoyee_le is not null))
);

alter table campagnes_activation enable row level security;

-- Texte figé dès la validation ; chemins : brouillon → validée → envoyée,
-- brouillon/validée → annulée. Seul un brouillon se supprime.
create or replace function fn_campagne_garde()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    if old.statut <> 'brouillon' then
      raise exception 'Seul un brouillon de campagne se supprime';
    end if;
    return old;
  end if;
  if old.statut in ('envoyee', 'annulee') then
    raise exception 'Une campagne envoyée ou annulée ne change plus';
  end if;
  if old.statut <> 'brouillon'
     and (new.segment, new.canal, new.sujet, new.message) is distinct from (old.segment, old.canal, old.sujet, old.message) then
    raise exception 'Le message d''une campagne validée ne change plus';
  end if;
  if new.statut is distinct from old.statut and not (
       (old.statut = 'brouillon' and new.statut in ('validee', 'annulee'))
    or (old.statut = 'validee' and new.statut in ('envoyee', 'annulee'))
  ) then
    raise exception 'Passage de % à % interdit', old.statut, new.statut;
  end if;
  if new.statut = 'validee' and not exists (
    select 1 from utilisateurs_plateforme u where u.id = new.validee_par and u.actif
  ) then
    raise exception 'Validation par un administrateur actif seulement';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_campagnes_garde before update or delete on campagnes_activation
  for each row execute function fn_campagne_garde();

create or replace function fn_valider_campagne(p_campagne uuid, p_admin uuid)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  update campagnes_activation set statut = 'validee', validee_par = p_admin, validee_le = now()
   where id = p_campagne;
  if not found then
    raise exception 'Campagne inconnue';
  end if;
end;
$$;

create or replace function fn_cloturer_campagne(p_campagne uuid, p_envoyes integer, p_echecs integer)
returns void
language sql
set search_path = public, pg_temp as $$
  update campagnes_activation
     set statut = 'envoyee', envoyee_le = now(), envoyes = p_envoyes, echecs = p_echecs
   where id = p_campagne and statut = 'validee'
$$;

-- ----------------------------------------------------------------------------
-- 3. Sollicitations
-- ----------------------------------------------------------------------------

create table sollicitations (
  id           uuid primary key default gen_random_uuid(),
  candidat_id  uuid not null references candidats(id) on delete cascade,
  campagne_id  uuid not null references campagnes_activation(id),
  canal        text not null check (canal in ('email', 'sms', 'interne')),
  created_at   timestamptz not null default now(),
  constraint uq_sollicitation_campagne unique (campagne_id, candidat_id)
);

create index idx_sollicitations_candidat on sollicitations (candidat_id, created_at desc);

alter table sollicitations enable row level security;

create trigger trg_sollicitations_immuable before update on sollicitations
  for each row execute function fn_immuable();
create trigger trg_sollicitations_sans_vidage before truncate on sollicitations
  for each statement execute function fn_immuable();

-- Candidats du segment qui ont accepté les CGU et ne se sont pas désabonnés, joignables par ce canal
-- (adresse ou numéro vérifié) et non sollicités depuis p_delai_jours.
create or replace function fn_cibles_activation(p_segment text, p_canal text, p_delai_jours integer default 14, p_limite integer default 500)
returns table (candidat_id uuid, email text, telephone text)
language sql stable
set search_path = public, pg_temp as $$
  select c.id, c.email, c.telephone
    from candidats c
    left join profils_candidats p on p.candidat_id = c.id
   where fn_consentement_marketing_actuel(c.id)
     and (p_canal <> 'email' or c.email_verifie)
     and (p_canal <> 'sms' or c.telephone_verifie)
     and not exists (
       select 1 from sollicitations s
        where s.candidat_id = c.id and s.created_at > now() - make_interval(days => greatest(p_delai_jours, 1)))
     and case p_segment
       when 'profil_incomplet' then p.candidat_id is null or coalesce(p.score_profil, 0) < 50
       when 'sans_palier' then c.palier_paye is null and c.created_at < now() - interval '7 days'
       when 'certification_inachevee' then c.palier_paye is not null
         and (c.palier_valide_actuel is null or fn_palier_rank(c.palier_valide_actuel) < fn_palier_rank(c.palier_paye))
       when 'non_visible' then c.palier_valide_actuel in ('bronze', 'argent')
       else false
     end
   order by c.created_at
   limit least(greatest(coalesce(p_limite, 500), 1), 5000)
$$;

-- Note la sollicitation juste avant l'envoi, sous verrou du candidat :
-- faux si l'accord a été retiré ou si une autre sollicitation est récente.
create or replace function fn_noter_sollicitation(p_campagne uuid, p_candidat uuid, p_delai_jours integer default 14)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_canal text;
begin
  select canal into v_canal from campagnes_activation where id = p_campagne and statut = 'validee';
  if v_canal is null then
    raise exception 'Campagne non validée';
  end if;
  perform pg_advisory_xact_lock(hashtext('sollicitation:' || p_candidat::text));
  if not fn_consentement_marketing_actuel(p_candidat) then
    return false;
  end if;
  if exists (
    select 1 from sollicitations s
     where s.candidat_id = p_candidat
       and (s.campagne_id = p_campagne or s.created_at > now() - make_interval(days => greatest(p_delai_jours, 1)))
  ) then
    return false;
  end if;
  insert into sollicitations (candidat_id, campagne_id, canal) values (p_candidat, p_campagne, v_canal);
  return true;
end;
$$;

-- Route IA de rédaction des messages (Flash).
insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('message-activation', 'simple', false, 'deepseek-flash', 'deepseek-v4-pro', 800, 60000)
on conflict (tache) do nothing;
