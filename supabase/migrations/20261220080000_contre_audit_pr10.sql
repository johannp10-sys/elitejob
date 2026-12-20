-- ============================================================================
-- Contre-audit de la PR n° 10 (20/12/2026, rapport docs/audits/2026-12-20-f9b0f1c/) —
-- PROPOSITION DE SCHÉMA, à relire par le fondateur avant application. Se joue après
-- 20261220060000 et 20261220070000 (déjà en base), sans les modifier.
--
-- 1. CV dépassé : chaque dépôt de CV reçoit une version (compteur par candidat). Le
--    résultat d'une analyse, son statut et ses déclarations ne sont écrits que si sa
--    version est encore la dernière ; sinon « depassee » et rien n'est écrit. Le dépôt et
--    l'écriture du résultat sont sérialisés par candidat (verrou de transaction).
--    Les anciennes fonctions gardent leur signature (compatibilité) et refusent aussi
--    l'écriture d'un CV qui n'est plus le CV courant.
-- 2. Campagnes (#25) : un destinataire en échec est repris au passage suivant, 3 essais
--    au plus, sans renvoi à ceux qui ont reçu le message (essais notés à part, ajout seul).
--    Le résultat d'une campagne close est noté : reussie, partielle, echec, simulee ou
--    aucune_cible ; ses compteurs sont recalculés depuis les sollicitations.
-- 4. Messagerie : boîte du candidat par pages, avec un curseur (date de dépôt, identifiant).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Version de chaque dépôt de CV
-- ----------------------------------------------------------------------------

alter table cv_certification add column if not exists version bigint not null default 1 check (version >= 1);
-- CV déjà en base : versions dans l'ordre de dépôt (le plus récent reste le CV courant).
update cv_certification c set version = r.n
  from (select id, row_number() over (partition by candidat_id order by depose_le, id) as n from cv_certification) r
 where c.id = r.id;
create index if not exists idx_cv_certification_version on cv_certification (candidat_id, version desc);

-- Verrou de transaction par candidat : dépôts et écritures de résultats passent l'un après l'autre.
create or replace function fn_verrou_cv_candidat(p_candidat uuid)
returns void
language sql
set search_path = public, pg_temp as $$
  select pg_advisory_xact_lock(hashtextextended('cv_certification:' || p_candidat::text, 0));
$$;

-- Dépose (ou redépose) un CV : il devient le CV courant, avec une nouvelle version.
create or replace function fn_deposer_cv_certification(p_candidat uuid, p_chemin_cv text)
returns bigint
language plpgsql
set search_path = public, pg_temp as $$
declare v_version bigint;
begin
  if p_chemin_cv is null or btrim(p_chemin_cv) = '' then
    raise exception 'Chemin du CV obligatoire';
  end if;
  perform fn_verrou_cv_candidat(p_candidat);
  select coalesce(max(version), 0) + 1 into v_version from cv_certification where candidat_id = p_candidat;
  insert into cv_certification (candidat_id, chemin_cv, version)
  values (p_candidat, p_chemin_cv, v_version)
  on conflict (candidat_id, chemin_cv) do update
     set version = v_version, depose_le = now(), maj_le = now(),
         statut = case when cv_certification.statut in ('analyse', 'illisible')
                       then cv_certification.statut else 'recu' end;
  return v_version;
end;
$$;

-- Ancienne signature (compatibilité) : même effet, version ignorée.
create or replace function fn_enregistrer_cv_certification(p_candidat uuid, p_chemin_cv text)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_deposer_cv_certification(p_candidat, p_chemin_cv);
end;
$$;

-- Version du CV courant du candidat (null : aucun CV déposé).
create or replace function fn_version_cv_courante(p_candidat uuid)
returns bigint
language sql stable
set search_path = public, pg_temp as $$
  select max(version) from cv_certification where candidat_id = p_candidat;
$$;

-- CV courant : la plus haute version (et non plus la date, égale dans une même transaction).
create or replace function fn_cv_certification_courant(p_candidat uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object('cheminCv', c.chemin_cv, 'statut', c.statut, 'deposeLe', c.depose_le,
                            'majLe', c.maj_le, 'version', c.version)
    from cv_certification c
   where c.candidat_id = p_candidat
   order by c.version desc, c.depose_le desc
   limit 1;
$$;

-- Statut d'un CV, écrit seulement si cette version est encore celle du CV courant.
create or replace function fn_statut_cv_certification_version(
  p_candidat uuid, p_chemin_cv text, p_version bigint, p_statut text
)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_verrou_cv_candidat(p_candidat);
  if p_version is distinct from fn_version_cv_courante(p_candidat) then
    return false;
  end if;
  update cv_certification set statut = p_statut, maj_le = now()
   where candidat_id = p_candidat and chemin_cv = p_chemin_cv and version = p_version;
  return found;
end;
$$;

-- Ancienne signature (compatibilité) : n'écrit plus le statut d'un CV qui n'est plus le courant.
create or replace function fn_statut_cv_certification(p_candidat uuid, p_chemin_cv text, p_statut text)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_verrou_cv_candidat(p_candidat);
  if not exists (select 1 from cv_certification where candidat_id = p_candidat and chemin_cv = p_chemin_cv) then
    raise exception 'CV inconnu pour ce candidat';
  end if;
  update cv_certification set statut = p_statut, maj_le = now()
   where candidat_id = p_candidat and chemin_cv = p_chemin_cv
     and version = fn_version_cv_courante(p_candidat);
end;
$$;

-- Écriture du résultat de l'analyse (corps de 20261220060000), sans contrôle de version.
create or replace function fn_ecrire_analyse_cv(
  p_candidat uuid,
  p_secteurs text[], p_competences text[], p_types_contrat text[], p_localisations text[], p_pays_cibles text[],
  p_score_profil integer, p_niveau_seniorite text,
  p_chemin_cv text, p_diplomes jsonb, p_experiences jsonb
)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  insert into profils_candidats (candidat_id, secteurs, competences, types_contrat, localisations, pays_cibles, score_profil)
  values (p_candidat, coalesce(p_secteurs, '{}'), coalesce(p_competences, '{}'), coalesce(p_types_contrat, '{}'),
          coalesce(p_localisations, '{}'), coalesce(p_pays_cibles, '{}'), p_score_profil)
  on conflict (candidat_id) do update
     set secteurs = excluded.secteurs, competences = excluded.competences, types_contrat = excluded.types_contrat,
         localisations = excluded.localisations, pays_cibles = excluded.pays_cibles, score_profil = excluded.score_profil;
  update candidats set niveau_seniorite = p_niveau_seniorite where id = p_candidat;
  if p_chemin_cv is not null then
    perform fn_enregistrer_declarations_cv(p_candidat, p_chemin_cv, p_diplomes, p_experiences);
  end if;
end;
$$;

-- Résultat d'une analyse de CV déposé (version connue) : 'enregistree', ou 'depassee' si un
-- CV plus récent a été déposé entre-temps (rien n'est écrit : profil, score, séniorité,
-- déclarations). Version null : CV hors certification, écrit comme avant.
create or replace function fn_enregistrer_analyse_cv_version(
  p_candidat uuid,
  p_secteurs text[], p_competences text[], p_types_contrat text[], p_localisations text[], p_pays_cibles text[],
  p_score_profil integer, p_niveau_seniorite text,
  p_chemin_cv text, p_version bigint, p_diplomes jsonb, p_experiences jsonb
)
returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_verrou_cv_candidat(p_candidat);
  if p_version is not null and not exists (
    select 1 from cv_certification
     where candidat_id = p_candidat and chemin_cv = p_chemin_cv and version = p_version
       and version = fn_version_cv_courante(p_candidat)
  ) then
    return 'depassee';
  end if;
  perform fn_ecrire_analyse_cv(p_candidat, p_secteurs, p_competences, p_types_contrat, p_localisations, p_pays_cibles,
                               p_score_profil, p_niveau_seniorite, p_chemin_cv, p_diplomes, p_experiences);
  return 'enregistree';
end;
$$;

-- Ancienne signature (compatibilité) : un CV déposé qui n'est plus le CV courant n'écrit rien.
create or replace function fn_enregistrer_analyse_cv(
  p_candidat uuid,
  p_secteurs text[], p_competences text[], p_types_contrat text[], p_localisations text[], p_pays_cibles text[],
  p_score_profil integer, p_niveau_seniorite text,
  p_chemin_cv text, p_diplomes jsonb, p_experiences jsonb
)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_verrou_cv_candidat(p_candidat);
  if p_chemin_cv is not null
     and exists (select 1 from cv_certification where candidat_id = p_candidat)
     and not exists (select 1 from cv_certification where candidat_id = p_candidat and chemin_cv = p_chemin_cv
                       and version = fn_version_cv_courante(p_candidat)) then
    return;
  end if;
  perform fn_ecrire_analyse_cv(p_candidat, p_secteurs, p_competences, p_types_contrat, p_localisations, p_pays_cibles,
                               p_score_profil, p_niveau_seniorite, p_chemin_cv, p_diplomes, p_experiences);
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Campagnes (#25) : reprise des destinataires en échec, résultat de la campagne
-- ----------------------------------------------------------------------------

-- Essais suivants d'une sollicitation en échec (le premier essai garde son issue dans
-- `sollicitations_issues`). Ajout seul : seule l'issue d'un essai en cours peut être notée, une fois.
create table sollicitations_essais (
  id                uuid primary key default gen_random_uuid(),
  sollicitation_id  uuid not null references sollicitations(id) on delete cascade,
  essai             integer not null check (essai >= 2),
  issue             text check (issue is null or issue in ('livree', 'simulee', 'echec')),
  created_at        timestamptz not null default now(),
  issue_le          timestamptz,
  constraint uq_sollicitations_essais unique (sollicitation_id, essai),
  constraint chk_sollicitations_essais_issue check ((issue is null) = (issue_le is null))
);

alter table sollicitations_essais enable row level security;

create or replace function fn_sollicitations_essais_garde()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if old.issue is not null
     or (new.sollicitation_id, new.essai, new.created_at) is distinct from (old.sollicitation_id, old.essai, old.created_at) then
    raise exception 'Un essai de sollicitation ne change plus (ajout seul)';
  end if;
  return new;
end;
$$;

create trigger trg_sollicitations_essais_garde before update on sollicitations_essais
  for each row execute function fn_sollicitations_essais_garde();
create trigger trg_sollicitations_essais_sans_vidage before truncate on sollicitations_essais
  for each statement execute function fn_immuable();
create trigger trg_sollicitations_essais_sans_suppression before delete on sollicitations_essais
  for each row execute function fn_immuable();

-- Nombre d'essais au plus par destinataire et par campagne (premier envoi compris).
create or replace function fn_essais_max_sollicitation()
returns integer
language sql immutable
set search_path = public, pg_temp as $$ select 3 $$;

create or replace function fn_essais_sollicitation(p_sollicitation uuid)
returns integer
language sql stable
set search_path = public, pg_temp as $$
  select 1 + (select count(*)::integer from sollicitations_essais where sollicitation_id = p_sollicitation)
$$;

-- Issue du dernier essai ; null tant qu'il est en cours.
create or replace function fn_derniere_issue_sollicitation(p_sollicitation uuid)
returns text
language sql stable
set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from sollicitations_essais where sollicitation_id = p_sollicitation)
      then (select issue from sollicitations_essais where sollicitation_id = p_sollicitation order by essai desc limit 1)
    else (select issue from sollicitations_issues where sollicitation_id = p_sollicitation)
  end
$$;

-- Moment du dernier essai (premier envoi ou reprise) : le délai entre deux campagnes part de là.
create or replace function fn_dernier_essai_le(p_sollicitation uuid)
returns timestamptz
language sql stable
set search_path = public, pg_temp as $$
  select coalesce((select max(created_at) from sollicitations_essais where sollicitation_id = p_sollicitation),
                  (select created_at from sollicitations where id = p_sollicitation))
$$;

-- Un destinataire est à reprendre si son dernier essai a échoué et qu'il reste un essai.
create or replace function fn_sollicitation_a_reprendre(p_sollicitation uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce(fn_derniere_issue_sollicitation(p_sollicitation) = 'echec', false)
     and fn_essais_sollicitation(p_sollicitation) < fn_essais_max_sollicitation()
$$;

-- Compte pour le délai de 14 jours : dernier essai livré ou encore en cours (comme avant).
create or replace function fn_sollicitation_compte(p_sollicitation uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce(fn_derniere_issue_sollicitation(p_sollicitation) = 'livree', true)
$$;

-- Cibles d'une campagne : les candidats du segment (mêmes règles que fn_cibles_activation :
-- accord, canal vérifié, aucun message compté dans le délai, depuis le dernier essai) qu'elle n'a
-- pas encore sollicités, plus ses destinataires à reprendre. La limite s'applique après ces
-- exclusions ; au-delà, la suite est prise au passage suivant.
create or replace function fn_cibles_campagne(p_campagne uuid, p_delai_jours integer default 14, p_limite integer default 500)
returns table (candidat_id uuid, email text, telephone text)
language sql stable
set search_path = public, pg_temp as $$
  select c.id, c.email, c.telephone
    from campagnes_activation k
    join candidats c on true
    left join profils_candidats p on p.candidat_id = c.id
   where k.id = p_campagne
     and fn_consentement_marketing_actuel(c.id)
     and (k.canal <> 'email' or c.email_verifie)
     and (k.canal <> 'sms' or c.telephone_verifie)
     and not exists (
       select 1 from sollicitations s
        where s.candidat_id = c.id and s.campagne_id <> p_campagne
          and fn_dernier_essai_le(s.id) > now() - make_interval(days => greatest(p_delai_jours, 1))
          and fn_sollicitation_compte(s.id))
     and not exists (
       select 1 from sollicitations s
        where s.campagne_id = p_campagne and s.candidat_id = c.id and not fn_sollicitation_a_reprendre(s.id))
     and case k.segment
       when 'profil_incomplet' then p.candidat_id is null or coalesce(p.score_profil, 0) < 50
       when 'sans_palier' then c.palier_paye is null and c.created_at < now() - interval '7 days'
       when 'certification_inachevee' then c.palier_paye is not null
         and (c.palier_valide_actuel is null or fn_palier_rank(c.palier_valide_actuel) < fn_palier_rank(c.palier_paye))
       when 'non_visible' then c.palier_valide_actuel in ('bronze', 'argent')
       else false
     end
   order by c.created_at, c.id
   limit least(greatest(coalesce(p_limite, 500), 1), 5000)
$$;

-- Note un envoi (premier essai ou reprise), sous verrou du candidat. Reprise : seulement un
-- destinataire de cette campagne dont le dernier essai a échoué, avec un essai restant.
create or replace function fn_noter_sollicitation(p_campagne uuid, p_candidat uuid, p_delai_jours integer default 14)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_canal text;
  v_sollicitation uuid;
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
     where s.candidat_id = p_candidat and s.campagne_id <> p_campagne
       and fn_dernier_essai_le(s.id) > now() - make_interval(days => greatest(p_delai_jours, 1)) and fn_sollicitation_compte(s.id)
  ) then
    return false;
  end if;
  select id into v_sollicitation from sollicitations where campagne_id = p_campagne and candidat_id = p_candidat;
  if v_sollicitation is null then
    insert into sollicitations (candidat_id, campagne_id, canal) values (p_candidat, p_campagne, v_canal);
    return true;
  end if;
  if not fn_sollicitation_a_reprendre(v_sollicitation) then
    return false;
  end if;
  insert into sollicitations_essais (sollicitation_id, essai)
  values (v_sollicitation, fn_essais_sollicitation(v_sollicitation) + 1);
  return true;
end;
$$;

-- Issue de l'essai en cours (premier essai ou reprise) ; une issue déjà notée ne change pas.
create or replace function fn_issue_sollicitation(p_campagne uuid, p_candidat uuid, p_issue text)
returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  select id into v_id from sollicitations where campagne_id = p_campagne and candidat_id = p_candidat;
  if v_id is null then
    raise exception 'Sollicitation inconnue';
  end if;
  if exists (select 1 from sollicitations_essais where sollicitation_id = v_id) then
    update sollicitations_essais set issue = p_issue, issue_le = now()
     where sollicitation_id = v_id and issue is null
       and essai = (select max(essai) from sollicitations_essais where sollicitation_id = v_id);
  else
    insert into sollicitations_issues (sollicitation_id, issue) values (v_id, p_issue)
    on conflict (sollicitation_id) do nothing;
  end if;
end;
$$;

alter table campagnes_activation
  add column if not exists resultat text
    check (resultat is null or resultat in ('reussie', 'partielle', 'echec', 'simulee', 'aucune_cible')),
  add constraint chk_campagne_resultat check (resultat is null or statut = 'envoyee');

-- État d'une campagne d'après ses sollicitations (dernier essai de chacune).
create or replace function fn_bilan_campagne(p_campagne uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'destinataires', count(*),
    'livrees', count(*) filter (where i = 'livree'),
    'echecs', count(*) filter (where i = 'echec'),
    'simulations', count(*) filter (where i = 'simulee'),
    'enCours', count(*) filter (where i is null),
    -- Envoi commencé depuis moins d'une heure, issue pas encore notée : la campagne attend.
    'enCoursRecents', count(*) filter (where i is null and d > now() - interval '1 hour'),
    'aReprendre', count(*) filter (where r))
    from (select fn_derniere_issue_sollicitation(s.id) as i, fn_sollicitation_a_reprendre(s.id) as r,
                 fn_dernier_essai_le(s.id) as d
            from sollicitations s where s.campagne_id = p_campagne) x
$$;

-- Clôt une campagne validée (ligne verrouillée d'abord) ; compteurs recalculés depuis ses
-- sollicitations ; rend le résultat. Un envoi resté sans issue compte comme un échec.
create or replace function fn_cloturer_campagne_bilan(p_campagne uuid)
returns text
language plpgsql
set search_path = public, pg_temp as $$
declare
  b jsonb;
  v_total integer;
  v_livrees integer;
  v_echecs integer;
  v_simulations integer;
  v_resultat text;
begin
  perform 1 from campagnes_activation where id = p_campagne and statut = 'validee' for update;
  if not found then
    raise exception 'Campagne non validée ou déjà close';
  end if;
  b := fn_bilan_campagne(p_campagne);
  v_total := (b->>'destinataires')::integer;
  v_livrees := (b->>'livrees')::integer;
  v_echecs := (b->>'echecs')::integer + (b->>'enCours')::integer;
  v_simulations := (b->>'simulations')::integer;
  v_resultat := case
    when v_total = 0 then 'aucune_cible'
    when v_livrees = v_total then 'reussie'
    when v_livrees = 0 and v_simulations = 0 then 'echec'
    when v_livrees = 0 and v_echecs = 0 and v_simulations = v_total then 'simulee'
    else 'partielle'
  end;
  update campagnes_activation
     set statut = 'envoyee', envoyee_le = now(), envoyes = v_livrees, echecs = v_echecs,
         simulations = v_simulations, resultat = v_resultat
   where id = p_campagne;
  return v_resultat;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Messagerie : boîte par pages (curseur date de dépôt + identifiant)
-- ----------------------------------------------------------------------------

create index if not exists idx_messages_internes_page on messages_internes (candidat_id, depose_le desc, id desc);

-- Une page de la boîte, du plus récent au plus ancien, strictement avant le curseur s'il est
-- donné ; `suite` est le curseur de la page suivante (null : plus rien avant). `nonLus` compte
-- tous les messages non lus du candidat.
create or replace function fn_messages_candidat_page(
  p_candidat uuid, p_limite integer default 50, p_avant_depose timestamptz default null, p_avant_id uuid default null
)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_messages jsonb;
  v_suite jsonb := null;
  v_nombre integer;
begin
  if (p_avant_depose is null) <> (p_avant_id is null) then
    raise exception 'Curseur incomplet';
  end if;
  with page as (
    select m.id, m.sujet, m.message, m.depose_le, m.lu_le
      from messages_internes m
     where m.candidat_id = p_candidat
       and (p_avant_depose is null or (m.depose_le, m.id) < (p_avant_depose, p_avant_id))
     order by m.depose_le desc, m.id desc
     limit v_limite + 1
  ), numerotee as (
    select p.*, row_number() over (order by p.depose_le desc, p.id desc) as rang from page p
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'sujet', n.sujet, 'message', n.message,
                                               'deposeLe', n.depose_le, 'luLe', n.lu_le)
                            order by n.depose_le desc, n.id desc) filter (where n.rang <= v_limite), '[]'::jsonb),
         count(*)
    into v_messages, v_nombre
    from numerotee n;
  if v_nombre > v_limite then
    v_suite := jsonb_build_object('deposeLe', v_messages -> (v_limite - 1) -> 'deposeLe',
                                  'id', v_messages -> (v_limite - 1) -> 'id');
  end if;
  return jsonb_build_object(
    'nonLus', (select count(*) from messages_internes where candidat_id = p_candidat and lu_le is null),
    'messages', v_messages,
    'suite', v_suite);
end;
$$;

-- ----------------------------------------------------------------------------
-- Droits : clé serveur seulement (DT-005)
-- ----------------------------------------------------------------------------

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.proname in ('fn_verrou_cv_candidat', 'fn_deposer_cv_certification', 'fn_enregistrer_cv_certification',
                         'fn_version_cv_courante', 'fn_cv_certification_courant', 'fn_statut_cv_certification_version',
                         'fn_statut_cv_certification', 'fn_ecrire_analyse_cv', 'fn_enregistrer_analyse_cv_version',
                         'fn_enregistrer_analyse_cv', 'fn_sollicitations_essais_garde', 'fn_essais_max_sollicitation',
                         'fn_essais_sollicitation', 'fn_derniere_issue_sollicitation', 'fn_sollicitation_a_reprendre',
                         'fn_sollicitation_compte', 'fn_cibles_campagne', 'fn_noter_sollicitation', 'fn_issue_sollicitation',
                         'fn_bilan_campagne', 'fn_cloturer_campagne_bilan', 'fn_messages_candidat_page',
                         'fn_dernier_essai_le')
  loop
    execute format('revoke execute on function %s from public', r.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function %s from anon, authenticated', r.sig);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on sollicitations_essais from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on sollicitations_essais to service_role';
    execute 'grant execute on all functions in schema public to service_role';
  end if;
end;
$$;
