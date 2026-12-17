-- ============================================================================
-- Agent #24 Sourcing d'offres (DT-034) — PROPOSITION DE SCHÉMA, à relire par
-- le fondateur avant `db push`.
--
-- 1. referentiel_offres : les 25 secteurs et 13 types de contrat (liste
--    proposée, modifiable) dans lesquels l'IA range chaque offre collectée.
-- 2. sources_offres : les flux d'offres (RSS/Atom) autorisés. Une source ne
--    peut être activée qu'après vérification de ses conditions d'utilisation
--    (date notée). Aucune source n'est fournie ici : le fondateur les choisit.
-- 3. sessions_sourcing : journal de chaque session (lundi et jeudi, DT-007),
--    nombres seulement, pour la supervision (#20).
-- 4. Dédoublonnage : une offre collectée par lien d'origine, au plus une fois.
-- 5. fn_purger_offres : suppression physique des offres dont la date limite
--    est passée (et des offres collectées sans date, 90 jours après leur
--    publication), à chaque session : 96 h au plus après l'expiration.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Référentiel des secteurs et types de contrat
-- ----------------------------------------------------------------------------

create table referentiel_offres (
  type        text not null check (type in ('secteur', 'type_contrat')),
  libelle     text not null check (length(trim(libelle)) between 2 and 80),
  ordre       integer not null default 0,
  actif       boolean not null default true,
  created_at  timestamptz not null default now(),
  primary key (type, libelle)
);

alter table referentiel_offres enable row level security;

insert into referentiel_offres (type, libelle, ordre) values
  ('secteur', 'BTP et génie civil', 1),
  ('secteur', 'Mines et carrières', 2),
  ('secteur', 'Pétrole et gaz', 3),
  ('secteur', 'Énergie et électricité', 4),
  ('secteur', 'Télécommunications', 5),
  ('secteur', 'Informatique et numérique', 6),
  ('secteur', 'Banque, finance et assurance', 7),
  ('secteur', 'Comptabilité et audit', 8),
  ('secteur', 'Agriculture et agro-industrie', 9),
  ('secteur', 'Industrie et production', 10),
  ('secteur', 'Logistique et transport', 11),
  ('secteur', 'Commerce et distribution', 12),
  ('secteur', 'Vente et marketing', 13),
  ('secteur', 'Ressources humaines', 14),
  ('secteur', 'Administration et secrétariat', 15),
  ('secteur', 'Juridique', 16),
  ('secteur', 'Santé et pharmacie', 17),
  ('secteur', 'Éducation et formation', 18),
  ('secteur', 'Hôtellerie, restauration et tourisme', 19),
  ('secteur', 'Sécurité et gardiennage', 20),
  ('secteur', 'Environnement, eau et assainissement', 21),
  ('secteur', 'ONG et développement', 22),
  ('secteur', 'Communication et médias', 23),
  ('secteur', 'Maintenance et services techniques', 24),
  ('secteur', 'Autre', 25),
  ('type_contrat', 'CDI', 1),
  ('type_contrat', 'CDD', 2),
  ('type_contrat', 'Stage', 3),
  ('type_contrat', 'Apprentissage', 4),
  ('type_contrat', 'Intérim', 5),
  ('type_contrat', 'Consultant', 6),
  ('type_contrat', 'Temps partiel', 7),
  ('type_contrat', 'Saisonnier', 8),
  ('type_contrat', 'Volontariat', 9),
  ('type_contrat', 'Contrat de projet', 10),
  ('type_contrat', 'Journalier', 11),
  ('type_contrat', 'Expatriation', 12),
  ('type_contrat', 'Autre', 13)
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- 2. Sources d'offres
-- ----------------------------------------------------------------------------

create table sources_offres (
  code                     text primary key check (code ~ '^[a-z0-9_-]{2,40}$'),
  nom                      text not null check (length(trim(nom)) between 2 and 120),
  url_flux                 text not null unique check (url_flux ~ '^https://[^\s]+$' and length(url_flux) <= 500),
  pays_defaut              text references pays(code),
  active                   boolean not null default false,
  -- Date à laquelle quelqu'un a vérifié que le site autorise la reprise de son flux.
  conditions_verifiees_le  timestamptz,
  max_offres_par_session   integer not null default 200 check (max_offres_par_session between 1 and 1000),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint chk_source_active_conditions check (not active or conditions_verifiees_le is not null)
);

alter table sources_offres enable row level security;

create trigger trg_sources_offres_updated_at before update on sources_offres
  for each row execute function fn_set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Journal des sessions
-- ----------------------------------------------------------------------------

create table sessions_sourcing (
  id               uuid primary key default gen_random_uuid(),
  debut            timestamptz not null default now(),
  fin              timestamptz,
  statut           text not null default 'en_cours' check (statut in ('en_cours', 'terminee', 'interrompue')),
  offres_lues      integer not null default 0 check (offres_lues >= 0),
  ajoutees         integer not null default 0 check (ajoutees >= 0),
  doublons         integer not null default 0 check (doublons >= 0),
  rejetees         integer not null default 0 check (rejetees >= 0),
  en_attente       integer not null default 0 check (en_attente >= 0),
  purgees          integer not null default 0 check (purgees >= 0),
  -- Codes des sources en erreur (aucun contenu, aucune adresse).
  sources_en_erreur text[] not null default '{}',
  constraint chk_session_fin check ((statut = 'en_cours') = (fin is null))
);

create index idx_sessions_sourcing_debut on sessions_sourcing (debut desc);

alter table sessions_sourcing enable row level security;

-- ----------------------------------------------------------------------------
-- 4. Dédoublonnage des offres collectées
-- ----------------------------------------------------------------------------

create unique index uq_offres_lien_collecte on offres (lien_externe)
  where source = 'agent_24' and lien_externe is not null;

-- ----------------------------------------------------------------------------
-- 5. Purge physique (DT-007)
-- ----------------------------------------------------------------------------
-- Supprime : toute offre dont la date limite est passée ; toute offre déjà
-- marquée expirée ou purgée ; une offre collectée sans date limite 90 jours
-- après sa publication. Une offre de la plateforme sans date limite ne
-- disparaît que par son statut. Rend le nombre d'offres supprimées.

create or replace function fn_purger_offres(p_jour date default current_date)
returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare v integer;
begin
  delete from offres
  where date_limite_soumission < p_jour
     or statut in ('expiree', 'purgee')
     or (source = 'agent_24' and date_limite_soumission is null
         and date_publication < (p_jour - 90)::timestamptz);
  get diagnostics v = row_count;
  return v;
end;
$$;

-- Route IA du tri des offres (texte public d'une annonce, aucune donnée de candidat).
insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('tri-offre', 'simple', false, 'deepseek-flash', 'deepseek-v4-pro', 900, 60000)
on conflict (tache) do nothing;
