-- ============================================================================
-- Elite Job — Migration initiale
-- Tables décrites dans BACKEND_SPEC.md §2, contraintes de BACKEND_SPEC.md §3
-- et CLAUDE.md (règles métier fondamentales).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Fonctions utilitaires (utilisées par les CHECK/triggers ci-dessous)
-- ----------------------------------------------------------------------------

-- Rang d'un palier candidat, pour comparer bronze < argent < or < diamant.
create or replace function fn_palier_rank(p text)
returns smallint
language sql immutable as $$
  select case p
    when 'bronze'  then 1
    when 'argent'  then 2
    when 'or'      then 3
    when 'diamant' then 4
    else null
  end
$$;

-- Regroupement pays -> palier_pays de la grille tarifaire.
-- CI + SN = palier_1 ; ML + BF + NE (AES) = palier_2.
-- (Cf. CLAUDE.md, grille tarifaire — mapping géographique fixe, pas un prix.)
create or replace function fn_palier_pays(country text)
returns text
language sql immutable as $$
  select case country
    when 'CI' then 'palier_1'
    when 'SN' then 'palier_1'
    when 'ML' then 'palier_2'
    when 'BF' then 'palier_2'
    when 'NE' then 'palier_2'
    else null
  end
$$;

create or replace function fn_set_updated_at()
returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- Table grille_tarifaire
-- ⚠️ Jamais de prix en dur ailleurs dans le code : tout passe par cette table.
-- ----------------------------------------------------------------------------

create table grille_tarifaire (
  id           uuid primary key default gen_random_uuid(),
  produit      text not null check (produit in (
                 'bronze', 'argent', 'or', 'diamant',
                 'certif_entreprise', 'abonnement_bas', 'abonnement_haut'
               )),
  palier_pays  text not null check (palier_pays in ('palier_1', 'palier_2')),
  prix         numeric not null check (prix >= 0),
  updated_at   timestamptz not null default now(),
  unique (produit, palier_pays)
);

create trigger trg_grille_tarifaire_updated_at
  before update on grille_tarifaire
  for each row execute function fn_set_updated_at();

-- Contrainte 3.5 : prix(diamant) < prix(certif_entreprise) par palier_pays.
-- Étendue à la monotonie bronze < argent < or < diamant (règle CLAUDE.md #3 :
-- "palier candidat < tarif entreprise, toujours").
create or replace function fn_check_grille_coherence()
returns trigger
language plpgsql as $$
declare
  v_palier_pays text := coalesce(new.palier_pays, old.palier_pays);
  v_bronze numeric;
  v_argent numeric;
  v_or     numeric;
  v_diamant numeric;
  v_certif  numeric;
begin
  select prix into v_bronze  from grille_tarifaire where palier_pays = v_palier_pays and produit = 'bronze';
  select prix into v_argent  from grille_tarifaire where palier_pays = v_palier_pays and produit = 'argent';
  select prix into v_or      from grille_tarifaire where palier_pays = v_palier_pays and produit = 'or';
  select prix into v_diamant from grille_tarifaire where palier_pays = v_palier_pays and produit = 'diamant';
  select prix into v_certif  from grille_tarifaire where palier_pays = v_palier_pays and produit = 'certif_entreprise';

  if v_bronze is not null and v_argent is not null and v_bronze >= v_argent then
    raise exception 'Incohérence grille (%): bronze (%) doit être < argent (%)', v_palier_pays, v_bronze, v_argent;
  end if;
  if v_argent is not null and v_or is not null and v_argent >= v_or then
    raise exception 'Incohérence grille (%): argent (%) doit être < or (%)', v_palier_pays, v_argent, v_or;
  end if;
  if v_or is not null and v_diamant is not null and v_or >= v_diamant then
    raise exception 'Incohérence grille (%): or (%) doit être < diamant (%)', v_palier_pays, v_or, v_diamant;
  end if;
  if v_diamant is not null and v_certif is not null and v_diamant >= v_certif then
    raise exception 'Incohérence grille (%): diamant (%) doit être < certif_entreprise (%)', v_palier_pays, v_diamant, v_certif;
  end if;

  return new;
end;
$$;

create trigger trg_grille_tarifaire_coherence
  after insert or update on grille_tarifaire
  for each row execute function fn_check_grille_coherence();

-- ----------------------------------------------------------------------------
-- Table candidats
-- ----------------------------------------------------------------------------

create table candidats (
  id                               uuid primary key default gen_random_uuid(),
  telephone                        text not null unique,          -- E.164 obligatoire
  email                            text not null unique,
  telephone_verifie                boolean not null default false,
  email_verifie                    boolean not null default false,
  pays_residence_declare           text check (pays_residence_declare in ('CI','SN','ML','BF','NE')),

  -- figé après vérification N3 ou repli N1 (cf. trigger d'immutabilité plus bas)
  tariff_country                   text check (tariff_country in ('CI','SN','ML','BF','NE')),
  tariff_source                    text check (tariff_source in ('attestation','n1_fallback')),

  palier_paye                      text check (palier_paye in ('bronze','argent','or','diamant')),
  palier_valide_actuel             text check (palier_valide_actuel in ('bronze','argent','or','diamant')),

  niveau_seniorite                 text check (niveau_seniorite in ('junior','confirme','senior')),

  -- 3.4 : visible seulement si palier_valide_actuel in ('or','diamant')
  visible_recruteur                boolean generated always as (
                                      palier_valide_actuel in ('or','diamant')
                                    ) stored,

  consentement_non_remboursement   boolean not null default false,
  consentement_non_remboursement_le timestamptz,

  created_at                       timestamptz not null default now(),
  updated_at                       timestamptz not null default now(),

  -- 3.2 : palier_valide_actuel ne peut jamais dépasser palier_paye
  constraint chk_palier_plafonne check (
    palier_valide_actuel is null
    or palier_paye is null
    or fn_palier_rank(palier_valide_actuel) <= fn_palier_rank(palier_paye)
  ),

  -- tariff_source ne devrait être renseigné que si tariff_country l'est
  constraint chk_tariff_source_coherent check (
    (tariff_country is null and tariff_source is null)
    or (tariff_country is not null and tariff_source is not null)
  )
);

create trigger trg_candidats_updated_at
  before update on candidats
  for each row execute function fn_set_updated_at();

-- 3.3 : tariff_country ne doit jamais être recalculé une fois posé.
create or replace function fn_lock_tariff_country()
returns trigger
language plpgsql as $$
begin
  if old.tariff_country is not null and new.tariff_country is distinct from old.tariff_country then
    raise exception 'tariff_country est figé au profil (%) : recalcul interdit', old.tariff_country;
  end if;
  return new;
end;
$$;

create trigger trg_candidats_lock_tariff_country
  before update of tariff_country on candidats
  for each row execute function fn_lock_tariff_country();

-- ----------------------------------------------------------------------------
-- Table certifications_niveaux
-- ----------------------------------------------------------------------------

create table certifications_niveaux (
  id            uuid primary key default gen_random_uuid(),
  candidat_id   uuid not null references candidats(id) on delete cascade,
  niveau        smallint not null check (niveau between 1 and 4),
  statut        text not null check (statut in ('valide','suspendu','rejete','en_attente')),
  document_url  text,
  motif_blocage text,
  verifie_le    timestamptz,
  created_at    timestamptz not null default now(),

  unique (candidat_id, niveau)
);

create index idx_certifications_niveaux_candidat on certifications_niveaux(candidat_id);

-- ----------------------------------------------------------------------------
-- Table entreprises
-- ----------------------------------------------------------------------------

create table entreprises (
  id                     uuid primary key default gen_random_uuid(),
  nom                    text not null,
  rccm                   text,
  ifu                    text,
  ifu_statut             text not null default 'actif' check (ifu_statut in ('actif','desactive')),
  ifu_derniere_verif     timestamptz,
  type_structure         text check (type_structure in ('sarl_sa','individuelle')),
  nom_signataire_extrait text,

  -- figé au siège social vérifié (même logique d'immutabilité que candidats)
  tariff_country         text check (tariff_country in ('CI','SN','ML','BF','NE')),

  certifiee              boolean not null default false,

  -- règle CLAUDE.md #2 (non-remboursement universel) : consentement explicite
  -- obligatoire avant tout paiement, y compris entreprise (certification,
  -- abonnement recruteur, révélation de profil...).
  consentement_non_remboursement    boolean not null default false,
  consentement_non_remboursement_le timestamptz,

  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create index idx_entreprises_ifu_derniere_verif on entreprises(ifu_derniere_verif);

create trigger trg_entreprises_updated_at
  before update on entreprises
  for each row execute function fn_set_updated_at();

create trigger trg_entreprises_lock_tariff_country
  before update of tariff_country on entreprises
  for each row execute function fn_lock_tariff_country();

-- ----------------------------------------------------------------------------
-- Table comptes_recruteurs
-- ----------------------------------------------------------------------------

create table comptes_recruteurs (
  id                                 uuid primary key default gen_random_uuid(),
  entreprise_id                      uuid not null references entreprises(id) on delete cascade,
  cnib_verifiee                      boolean not null default false,
  contrat_protection_donnees_signe   boolean not null default false,
  contrat_protection_donnees_signe_le timestamptz,
  abonnement_palier                  text,  -- cf. grille_tarifaire.produit ('abonnement_bas'/'abonnement_haut'/...)
  created_at                         timestamptz not null default now()
);

create index idx_comptes_recruteurs_entreprise on comptes_recruteurs(entreprise_id);

-- ----------------------------------------------------------------------------
-- Table transactions
-- ----------------------------------------------------------------------------

create table transactions (
  id             uuid primary key default gen_random_uuid(),
  candidat_id    uuid references candidats(id),
  entreprise_id  uuid references entreprises(id),
  type           text not null check (type in (
                   'certification','abonnement','pack','revelation_profil','pack_rh','correction'
                 )),
  montant_du     numeric not null check (montant_du >= 0),  -- toujours un delta, cf. §3.1 (calculé côté Agent #17)
  palier_avant   text,
  palier_apres   text,
  moyen_paiement text,   -- valeurs dépendantes du choix d'agrégateur (CLAUDE.md, encore ouvert)
  statut         text,   -- pas de valeurs autorisées données dans la spec
  created_at     timestamptz not null default now(),

  -- une transaction concerne un candidat OU une entreprise, jamais les deux / ni aucun
  constraint chk_transactions_une_seule_partie check (
    (candidat_id is not null and entreprise_id is null)
    or (candidat_id is null and entreprise_id is not null)
  )
);

create index idx_transactions_candidat on transactions(candidat_id);
create index idx_transactions_entreprise on transactions(entreprise_id);

-- Règle CLAUDE.md #2 : consentement explicite obligatoire avant tout paiement,
-- que la transaction concerne un candidat OU une entreprise (non-remboursement
-- universel : la règle ne distingue pas selon le type de payeur).
create or replace function fn_check_consentement_avant_paiement()
returns trigger
language plpgsql as $$
declare
  v_consentement boolean;
begin
  if new.candidat_id is not null then
    select consentement_non_remboursement into v_consentement
      from candidats where id = new.candidat_id;

    if v_consentement is not true then
      raise exception 'Consentement non-remboursement absent pour candidat % : paiement refusé', new.candidat_id;
    end if;
  elsif new.entreprise_id is not null then
    select consentement_non_remboursement into v_consentement
      from entreprises where id = new.entreprise_id;

    if v_consentement is not true then
      raise exception 'Consentement non-remboursement absent pour entreprise % : paiement refusé', new.entreprise_id;
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_transactions_consentement
  before insert on transactions
  for each row execute function fn_check_consentement_avant_paiement();

-- ----------------------------------------------------------------------------
-- Table reactions_profil
-- ----------------------------------------------------------------------------

create table reactions_profil (
  id                          uuid primary key default gen_random_uuid(),
  candidat_id                 uuid not null references candidats(id) on delete cascade,
  recruteur_id                 uuid not null references comptes_recruteurs(id) on delete cascade,
  type                          text not null check (type in ('vue','like','favori','commentaire')),
  commentaire_texte             text,
  commentaire_filtre_statut     text check (commentaire_filtre_statut in ('ok','bloque','en_attente_validation')),
  anonymise                     boolean not null default true,
  created_at                    timestamptz not null default now(),

  -- les champs "commentaire_*" n'ont de sens que pour type = 'commentaire'
  constraint chk_commentaire_coherent check (
    type = 'commentaire'
    or (commentaire_texte is null and commentaire_filtre_statut is null)
  )
);

create index idx_reactions_profil_candidat on reactions_profil(candidat_id);
create index idx_reactions_profil_recruteur on reactions_profil(recruteur_id);

-- ----------------------------------------------------------------------------
-- RLS : accès exclusivement via Agent #21 (clé service_role côté backend).
-- Aucune policy pour anon/authenticated => accès direct refusé par défaut.
-- ----------------------------------------------------------------------------

alter table grille_tarifaire       enable row level security;
alter table candidats               enable row level security;
alter table certifications_niveaux  enable row level security;
alter table entreprises             enable row level security;
alter table comptes_recruteurs      enable row level security;
alter table transactions            enable row level security;
alter table reactions_profil        enable row level security;
