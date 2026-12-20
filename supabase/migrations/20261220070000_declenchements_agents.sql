-- ============================================================================
-- Déclenchements automatiques des agents #5, #11 et #25 (contrôle des agents du
-- 20/12/2026, point hors périmètre « aucun déclenchement automatique trouvé ») —
-- PROPOSITION DE SCHÉMA, à relire par le fondateur avant `supabase db push`.
--
-- #5.  Présence de l'employeur : appelée par l'Agent #23 juste après un niveau 3 validé.
--      Le résultat est gardé ici (indicateur pour le recruteur, DT-033) ; il ne change
--      jamais le niveau 3. Une entreprise qui porte le nom du candidat n'est pas cherchée sur
--      le web (raison `nom_personnel`) : aucune donnée du candidat ne sort.
-- #11. Recommandation d'une offre : une tâche planifiée prend chaque offre active pas
--      encore traitée (publiée par un recruteur ou collectée par #24), la recommande une
--      fois, puis la note traitée. Une offre en échec est reprise au passage suivant, avec
--      3 essais au total au plus.
-- #25. Envoi des campagnes : une tâche planifiée envoie les campagnes validées par un
--      administrateur (statut `validee`), les plus anciennes d'abord.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- #5. Présence de l'employeur de l'attestation (niveau 3)
-- ----------------------------------------------------------------------------

create table presences_employeurs (
  id                  uuid primary key default gen_random_uuid(),
  candidat_id         uuid not null references candidats(id) on delete cascade,
  chemin_attestation  text,
  employeur           text not null check (btrim(employeur) <> ''),
  pays                text references pays(code),
  statut              text not null
                      check (statut in ('certifiee_elitejob', 'trouvee', 'introuvable', 'non_verifiee')),
  raison              text check (raison is null or raison in ('aucune_source', 'recherche_indisponible', 'ia_en_attente', 'nom_absent', 'nom_personnel')),
  sources             jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  verifiee_le         timestamptz not null default now(),
  constraint chk_presence_raison check ((statut = 'non_verifiee') = (raison is not null))
);

alter table presences_employeurs enable row level security;
-- Une ligne par attestation : une nouvelle vérification de la même attestation remplace l'ancienne.
create unique index uq_presences_employeurs on presences_employeurs (candidat_id, (coalesce(chemin_attestation, '')));

create or replace function fn_enregistrer_presence_employeur(
  p_candidat uuid, p_chemin_attestation text, p_employeur text, p_pays text,
  p_statut text, p_raison text, p_sources jsonb
)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  insert into presences_employeurs (candidat_id, chemin_attestation, employeur, pays, statut, raison, sources)
  values (p_candidat, p_chemin_attestation, btrim(p_employeur), p_pays, p_statut, p_raison, coalesce(p_sources, '[]'::jsonb))
  on conflict (candidat_id, (coalesce(chemin_attestation, ''))) do update
     set employeur = excluded.employeur, pays = excluded.pays, statut = excluded.statut,
         raison = excluded.raison, sources = excluded.sources, verifiee_le = now();
end;
$$;

-- Dernière vérification du candidat (null s'il n'y en a aucune).
create or replace function fn_presence_employeur_courante(p_candidat uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object('employeur', employeur, 'pays', pays, 'statut', statut,
                            'raison', raison, 'sources', sources, 'verifieeLe', verifiee_le)
    from presences_employeurs
   where candidat_id = p_candidat
   order by verifiee_le desc
   limit 1;
$$;

-- ----------------------------------------------------------------------------
-- #11. Offres à recommander
-- ----------------------------------------------------------------------------

create table recommandations_offres (
  offre_id     uuid primary key references offres(id) on delete cascade,
  tentatives   integer not null default 0 check (tentatives >= 0),
  deposes      integer check (deposes is null or deposes >= 0),
  traitee_le   timestamptz,
  maj_le       timestamptz not null default now()
);

alter table recommandations_offres enable row level security;

-- Offres actives, date limite non passée, pas encore traitées et retentées moins de
-- p_tentatives_max fois ; les plus anciennes d'abord.
create or replace function fn_offres_a_recommander(p_limite integer default 20, p_tentatives_max integer default 3)
returns setof uuid
language sql stable
set search_path = public, pg_temp as $$
  select o.id
    from offres o
    left join recommandations_offres r on r.offre_id = o.id
   where o.statut = 'active'
     and (o.date_limite_soumission is null or o.date_limite_soumission >= current_date)
     and r.traitee_le is null
     and coalesce(r.tentatives, 0) < greatest(p_tentatives_max, 1)
   order by o.date_publication, o.id
   limit greatest(least(p_limite, 200), 1);
$$;

create or replace function fn_noter_recommandation_offre(p_offre uuid, p_reussie boolean, p_deposes integer)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  insert into recommandations_offres (offre_id, tentatives, deposes, traitee_le)
  values (p_offre, 1, case when p_reussie then p_deposes end, case when p_reussie then now() end)
  on conflict (offre_id) do update
     set tentatives = recommandations_offres.tentatives + 1,
         deposes = case when p_reussie then p_deposes else recommandations_offres.deposes end,
         traitee_le = case when p_reussie then now() else recommandations_offres.traitee_le end,
         maj_le = now();
end;
$$;

-- ----------------------------------------------------------------------------
-- #25. Campagnes validées à envoyer
-- ----------------------------------------------------------------------------

create or replace function fn_campagnes_a_envoyer(p_limite integer default 10)
returns setof uuid
language sql stable
set search_path = public, pg_temp as $$
  select id
    from campagnes_activation
   where statut = 'validee'
   order by validee_le, id
   limit greatest(least(p_limite, 50), 1);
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
       and p.proname in ('fn_enregistrer_presence_employeur', 'fn_presence_employeur_courante',
                         'fn_offres_a_recommander', 'fn_noter_recommandation_offre', 'fn_campagnes_a_envoyer')
  loop
    execute format('revoke execute on function %s from public', r.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function %s from anon, authenticated', r.sig);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on presences_employeurs, recommandations_offres from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on presences_employeurs, recommandations_offres to service_role';
    execute 'grant execute on all functions in schema public to service_role';
  end if;
end;
$$;
