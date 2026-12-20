-- ============================================================================
-- Contrôle des agents du 20/12/2026 (PR #9, écarts A1, A2, A5, A6) — PROPOSITION DE
-- SCHÉMA, à relire par le fondateur avant `supabase db push`.
--
-- A1, A2, A6. CV déposés pour la certification : chaque CV reçu est noté avec son état
--     (reçu, en attente de la pièce, en attente de l'analyse IA, analysé, illisible). Le
--     plus récent est le « CV courant » : les niveaux 2 et 3 ne se comparent qu'aux
--     déclarations de CE CV (jamais à celles d'un ancien CV), un CV reçu avant une pièce
--     conforme est lu dès qu'elle l'est, et l'écran de dépôt montre l'état du CV.
-- A3. Analyse du CV : profil, score, séniorité et déclarations écrits ensemble (une seule
--     transaction) ; si une écriture échoue, le dernier profil valide reste en place.
-- A5. Messagerie interne réelle : un message déposé dans la boîte du candidat est une ligne
--     de `messages_internes`, lue depuis son espace. Une recommandation d'offre n'est
--     déposée qu'une fois par candidat et par offre. Pour les campagnes (#25), l'issue de
--     chaque sollicitation est notée (livrée, simulée, en échec) : seule une sollicitation
--     livrée (ou en cours d'envoi) écarte le candidat des relances pendant 14 jours.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- A1, A2, A6. CV déposés pour la certification
-- ----------------------------------------------------------------------------

create table cv_certification (
  id           uuid primary key default gen_random_uuid(),
  candidat_id  uuid not null references candidats(id) on delete cascade,
  chemin_cv    text not null,
  statut       text not null default 'recu'
               check (statut in ('recu', 'en_attente_piece', 'en_attente_analyse', 'analyse', 'illisible')),
  depose_le    timestamptz not null default now(),
  maj_le       timestamptz not null default now(),
  constraint uq_cv_certification unique (candidat_id, chemin_cv),
  constraint chk_cv_certification_chemin check (btrim(chemin_cv) <> '')
);

alter table cv_certification enable row level security;
create index idx_cv_certification_candidat on cv_certification (candidat_id, depose_le desc);

-- Un CV envoyé (ou renvoyé) devient le CV courant.
create or replace function fn_enregistrer_cv_certification(p_candidat uuid, p_chemin_cv text)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if p_chemin_cv is null or btrim(p_chemin_cv) = '' then
    raise exception 'Chemin du CV obligatoire';
  end if;
  insert into cv_certification (candidat_id, chemin_cv)
  values (p_candidat, p_chemin_cv)
  on conflict (candidat_id, chemin_cv) do update
     set depose_le = now(), maj_le = now(),
         statut = case when cv_certification.statut in ('analyse', 'illisible')
                       then cv_certification.statut else 'recu' end;
end;
$$;

create or replace function fn_statut_cv_certification(p_candidat uuid, p_chemin_cv text, p_statut text)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  update cv_certification set statut = p_statut, maj_le = now()
   where candidat_id = p_candidat and chemin_cv = p_chemin_cv;
  if not found then
    raise exception 'CV inconnu pour ce candidat';
  end if;
end;
$$;

-- CV courant (le plus récent envoyé) : NULL si aucun CV n'a été envoyé par l'écran des pièces.
create or replace function fn_cv_certification_courant(p_candidat uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object('cheminCv', c.chemin_cv, 'statut', c.statut, 'deposeLe', c.depose_le, 'majLe', c.maj_le)
    from cv_certification c
   where c.candidat_id = p_candidat
   order by c.depose_le desc
   limit 1;
$$;

-- ----------------------------------------------------------------------------
-- A3. Écriture groupée de l'analyse du CV
-- ----------------------------------------------------------------------------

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
  insert into profils_candidats (candidat_id, secteurs, competences, types_contrat, localisations, pays_cibles, score_profil)
  values (p_candidat, coalesce(p_secteurs, '{}'), coalesce(p_competences, '{}'), coalesce(p_types_contrat, '{}'),
          coalesce(p_localisations, '{}'), coalesce(p_pays_cibles, '{}'), p_score_profil)
  on conflict (candidat_id) do update
     set secteurs = excluded.secteurs, competences = excluded.competences, types_contrat = excluded.types_contrat,
         localisations = excluded.localisations, pays_cibles = excluded.pays_cibles, score_profil = excluded.score_profil;
  -- Séniorité du CV lu, même absente (aucune expérience datée) : jamais celle d'un ancien CV.
  update candidats set niveau_seniorite = p_niveau_seniorite where id = p_candidat;
  if p_chemin_cv is not null then
    perform fn_enregistrer_declarations_cv(p_candidat, p_chemin_cv, p_diplomes, p_experiences);
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- A5. Messagerie interne
-- ----------------------------------------------------------------------------

create table messages_internes (
  id           uuid primary key default gen_random_uuid(),
  candidat_id  uuid not null references candidats(id) on delete cascade,
  origine      text not null check (origine in ('recommandation_offre', 'activation', 'plateforme')),
  offre_id     uuid references offres(id) on delete set null,
  sujet        text not null check (char_length(btrim(sujet)) between 1 and 200),
  message      text not null check (char_length(btrim(message)) between 1 and 4000),
  depose_le    timestamptz not null default now(),
  lu_le        timestamptz
);

alter table messages_internes enable row level security;
create index idx_messages_internes_candidat on messages_internes (candidat_id, depose_le desc);
-- Une recommandation d'offre au plus par candidat et par offre (A5).
create unique index uq_messages_recommandation_offre on messages_internes (candidat_id, offre_id)
  where origine = 'recommandation_offre' and offre_id is not null;

-- Dépose un message ; 'deja_depose' si la même offre a déjà été recommandée à ce candidat.
create or replace function fn_deposer_message_interne(
  p_candidat uuid, p_origine text, p_sujet text, p_message text, p_offre uuid default null
)
returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if p_origine = 'recommandation_offre' and p_offre is null then
    raise exception 'Offre obligatoire pour une recommandation';
  end if;
  insert into messages_internes (candidat_id, origine, offre_id, sujet, message)
  values (p_candidat, p_origine, p_offre, p_sujet, p_message)
  on conflict (candidat_id, offre_id) where origine = 'recommandation_offre' and offre_id is not null do nothing;
  return case when found then 'depose' else 'deja_depose' end;
end;
$$;

-- Boîte du candidat, du plus récent au plus ancien, avec le nombre de messages non lus.
create or replace function fn_messages_candidat(p_candidat uuid, p_limite integer default 50)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'nonLus', (select count(*) from messages_internes where candidat_id = p_candidat and lu_le is null),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'sujet', m.sujet, 'message', m.message,
                                          'deposeLe', m.depose_le, 'luLe', m.lu_le) order by m.depose_le desc)
        from (select * from messages_internes where candidat_id = p_candidat
               order by depose_le desc limit least(greatest(coalesce(p_limite, 50), 1), 200)) m
    ), '[]'::jsonb))
$$;

create or replace function fn_marquer_message_lu(p_candidat uuid, p_message uuid)
returns boolean
language sql
set search_path = public, pg_temp as $$
  with maj as (
    update messages_internes set lu_le = coalesce(lu_le, now())
     where id = p_message and candidat_id = p_candidat
    returning 1
  )
  select exists (select 1 from maj)
$$;

-- ----------------------------------------------------------------------------
-- A5. Issue des sollicitations de campagne (#25)
-- ----------------------------------------------------------------------------

alter table campagnes_activation
  add column simulations integer not null default 0 check (simulations >= 0);

create table sollicitations_issues (
  sollicitation_id  uuid primary key references sollicitations(id) on delete cascade,
  issue             text not null check (issue in ('livree', 'simulee', 'echec')),
  created_at        timestamptz not null default now()
);

alter table sollicitations_issues enable row level security;

create trigger trg_sollicitations_issues_immuable before update on sollicitations_issues
  for each row execute function fn_immuable();
create trigger trg_sollicitations_issues_sans_vidage before truncate on sollicitations_issues
  for each statement execute function fn_immuable();

-- Une sollicitation compte pour le délai de 14 jours si elle est livrée ou encore en cours
-- d'envoi (pas encore d'issue) ; une simulation ou un échec ne bloque pas la relance suivante.
create or replace function fn_sollicitation_compte(p_sollicitation uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce((select issue = 'livree' from sollicitations_issues where sollicitation_id = p_sollicitation), true)
$$;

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
  insert into sollicitations_issues (sollicitation_id, issue) values (v_id, p_issue)
  on conflict (sollicitation_id) do nothing;
end;
$$;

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
        where s.candidat_id = c.id and s.created_at > now() - make_interval(days => greatest(p_delai_jours, 1))
          and fn_sollicitation_compte(s.id))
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
       and (s.campagne_id = p_campagne
            or (s.created_at > now() - make_interval(days => greatest(p_delai_jours, 1)) and fn_sollicitation_compte(s.id)))
  ) then
    return false;
  end if;
  insert into sollicitations (candidat_id, campagne_id, canal) values (p_candidat, p_campagne, v_canal);
  return true;
end;
$$;

create or replace function fn_cloturer_campagne(p_campagne uuid, p_envoyes integer, p_echecs integer, p_simulations integer)
returns void
language sql
set search_path = public, pg_temp as $$
  update campagnes_activation
     set statut = 'envoyee', envoyee_le = now(), envoyes = p_envoyes, echecs = p_echecs,
         simulations = greatest(coalesce(p_simulations, 0), 0)
   where id = p_campagne and statut = 'validee'
$$;

-- ----------------------------------------------------------------------------
-- Accès réservé au backend (comme 20261211010000 et 20261216010000)
-- ----------------------------------------------------------------------------
-- fn_cloturer_campagne à 3 paramètres (20261217080000) est gardée : rien n'est supprimé sans
-- l'accord du fondateur. Le code appelle désormais la version à 4 paramètres.

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.proname in ('fn_enregistrer_cv_certification', 'fn_statut_cv_certification', 'fn_cv_certification_courant',
                         'fn_enregistrer_analyse_cv', 'fn_deposer_message_interne', 'fn_messages_candidat',
                         'fn_marquer_message_lu', 'fn_sollicitation_compte', 'fn_issue_sollicitation',
                         'fn_cibles_activation', 'fn_noter_sollicitation', 'fn_cloturer_campagne')
  loop
    execute format('revoke execute on function %s from public', r.sig);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on cv_certification, messages_internes, sollicitations_issues from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on cv_certification, messages_internes, sollicitations_issues to service_role';
    execute 'grant execute on all functions in schema public to service_role';
  end if;
end;
$$;
