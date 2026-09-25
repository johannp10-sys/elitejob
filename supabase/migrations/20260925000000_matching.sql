-- ============================================================================
-- Elite Job — Matching (Agents #9, #10, #11, #12) — DT-001
-- Table offres, table profils_candidats, pré-filtrage SQL du Matching.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Normalisation de texte (secteur, type de contrat, localisation) : minuscules,
-- accents retirés, espaces trimés et compactés. Ces champs viennent de sources
-- externes hétérogènes : une égalité stricte ferait rater des correspondances
-- valides. Immutable, donc utilisable dans des colonnes générées.
-- (Comparaison approximative type pg_trgm volontairement non incluse.)
-- ----------------------------------------------------------------------------

create or replace function fn_normaliser_texte(t text)
returns text
language sql immutable as $$
  select nullif(
    btrim(
      regexp_replace(
        translate(
          lower(coalesce(t, '')),
          'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ',
          'aaaaaaceeeeiiiinooooouuuuyy'
        ),
        '\s+', ' ', 'g'
      )
    ),
    ''
  )
$$;

-- ----------------------------------------------------------------------------
-- Table offres
-- ----------------------------------------------------------------------------

create table offres (
  id                      uuid primary key default gen_random_uuid(),
  source                  text not null check (source in ('plateforme', 'agent_24')),
  entreprise_id           uuid references entreprises(id),
  nom_entreprise_externe  text,
  titre                   text not null,
  secteur                 text not null,
  secteur_norm            text generated always as (fn_normaliser_texte(secteur)) stored,
  type_contrat            text not null,
  type_contrat_norm       text generated always as (fn_normaliser_texte(type_contrat)) stored,
  pays                    text not null check (pays in ('CI', 'SN', 'ML', 'BF', 'NE')),
  localisation            text,
  localisation_norm       text generated always as (fn_normaliser_texte(localisation)) stored,
  description             text not null,
  statut                  text not null default 'active' check (statut in ('active', 'expiree', 'purgee')),
  lien_externe            text,
  date_publication        timestamptz not null default now(),
  -- NULL = l'offre n'indique pas de date limite : elle n'expire jamais par ce
  -- champ (seul un changement de statut la retire).
  date_limite_soumission  date,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),

  -- une offre "plateforme" est postée par une entreprise inscrite
  constraint chk_offres_origine check (source <> 'plateforme' or entreprise_id is not null)
);

create index idx_offres_actives on offres(pays, secteur_norm) where statut = 'active';

create trigger trg_offres_updated_at
  before update on offres
  for each row execute function fn_set_updated_at();

alter table offres enable row level security;

-- ----------------------------------------------------------------------------
-- Table profils_candidats : profil normalisé (sortie d'Agent #8a) et score
-- Agent #9. Les tableaux *_norm sont calculés par trigger pour permettre des
-- index GIN et des comparaisons normalisées côté SQL.
-- ----------------------------------------------------------------------------

create table profils_candidats (
  candidat_id         uuid primary key references candidats(id) on delete cascade,
  secteurs            text[] not null default '{}',
  types_contrat       text[] not null default '{}',
  localisations       text[] not null default '{}',
  pays_cibles         text[] not null default '{}'
                        check (pays_cibles <@ array['CI', 'SN', 'ML', 'BF', 'NE']),
  competences         text[] not null default '{}',
  score_profil        smallint check (score_profil between 0 and 100),
  secteurs_norm       text[] not null default '{}',
  types_contrat_norm  text[] not null default '{}',
  localisations_norm  text[] not null default '{}',
  updated_at          timestamptz not null default now()
);

create or replace function fn_normaliser_tableau(t text[])
returns text[]
language sql immutable as $$
  select coalesce(
    array_agg(distinct n) filter (where n is not null),
    '{}'::text[]
  )
  from (select fn_normaliser_texte(x) as n from unnest(t) as x) s
$$;

create or replace function fn_profils_candidats_normaliser()
returns trigger
language plpgsql as $$
begin
  new.secteurs_norm := fn_normaliser_tableau(new.secteurs);
  new.types_contrat_norm := fn_normaliser_tableau(new.types_contrat);
  new.localisations_norm := fn_normaliser_tableau(new.localisations);
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_profils_candidats_normaliser
  before insert or update on profils_candidats
  for each row execute function fn_profils_candidats_normaliser();

create index idx_profils_secteurs_norm on profils_candidats using gin (secteurs_norm);
create index idx_profils_types_contrat_norm on profils_candidats using gin (types_contrat_norm);

alter table profils_candidats enable row level security;

-- ----------------------------------------------------------------------------
-- Pré-filtrage SQL du Matching (DT-001) : SEULE porte d'entrée vers la liste
-- de candidats à scorer par l'IA. Renvoie au plus p_limite candidats (défaut
-- 50, plafond dur 200) — jamais la base complète — et uniquement des champs
-- non identifiants (ni nom, ni téléphone, ni email).
--
-- Règles :
--  * offre inactive ou expirée (date_limite_soumission < current_date) : aucun
--    résultat, dès le jour même de l'expiration, indépendamment de la purge
--    physique (DT-007). Date limite NULL = jamais expirée par ce champ.
--  * secteur : obligatoire des deux côtés (un profil sans secteur ne matche
--    aucune offre, pour ne pas inonder les résultats).
--  * type de contrat, pays cibles, localisation : un profil sans préférence
--    (tableau vide) n'est pas contraint sur ce critère ; une offre sans
--    localisation n'est pas contrainte sur la localisation.
--  * p_visible_recruteur_uniquement = true (Agent #12) : filtre obligatoire
--    sur la colonne générée candidats.visible_recruteur.
-- ----------------------------------------------------------------------------

create or replace function prefiltrer_candidats_pour_offre(
  p_offre_id uuid,
  p_visible_recruteur_uniquement boolean default false,
  p_limite integer default 50
)
returns table (
  candidat_id uuid,
  competences text[],
  niveau_seniorite text,
  score_profil smallint
)
language sql stable as $$
  select c.id, p.competences, c.niveau_seniorite, p.score_profil
  from offres o
  join profils_candidats p on true
  join candidats c on c.id = p.candidat_id
  where o.id = p_offre_id
    and o.statut = 'active'
    and (o.date_limite_soumission is null or o.date_limite_soumission >= current_date)
    and p.secteurs_norm @> array[o.secteur_norm]
    and (cardinality(p.types_contrat_norm) = 0 or p.types_contrat_norm @> array[o.type_contrat_norm])
    and (cardinality(p.pays_cibles) = 0 or o.pays = any(p.pays_cibles))
    and (
      cardinality(p.localisations_norm) = 0
      or o.localisation_norm is null
      or p.localisations_norm @> array[o.localisation_norm]
    )
    and (not p_visible_recruteur_uniquement or c.visible_recruteur)
  order by p.score_profil desc nulls last, c.id
  limit least(greatest(p_limite, 0), 200)
$$;
