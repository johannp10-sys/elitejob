-- ============================================================================
-- Elite Job — Correction CV corrigible (Agents #2/#3), CLAUDE.md
-- "Correction de cohérence CV/diplôme 1 000 F"
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Nouveau produit de grille tarifaire : correction_cv.
-- Le CHECK sur produit était anonyme (nommé automatiquement par Postgres à la
-- création) ; on le remplace par un CHECK incluant la nouvelle valeur.
-- ----------------------------------------------------------------------------

alter table grille_tarifaire drop constraint grille_tarifaire_produit_check;

alter table grille_tarifaire add constraint grille_tarifaire_produit_check check (
  produit in (
    'bronze', 'argent', 'or', 'diamant',
    'certif_entreprise', 'abonnement_bas', 'abonnement_haut',
    'correction_cv'
  )
);

-- ----------------------------------------------------------------------------
-- Extension de fn_check_grille_coherence : correction_cv doit avoir le même
-- prix dans palier_1 et palier_2 (contrairement aux produits paliers, qui
-- varient volontairement entre pays). Remplace la fonction existante ; le
-- trigger trg_grille_tarifaire_coherence (déjà créé) s'applique automatique-
-- ment à la nouvelle version, sans recréation.
-- ----------------------------------------------------------------------------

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
  v_correction_p1 numeric;
  v_correction_p2 numeric;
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

  select prix into v_correction_p1 from grille_tarifaire where palier_pays = 'palier_1' and produit = 'correction_cv';
  select prix into v_correction_p2 from grille_tarifaire where palier_pays = 'palier_2' and produit = 'correction_cv';
  if v_correction_p1 is not null and v_correction_p2 is not null and v_correction_p1 <> v_correction_p2 then
    raise exception 'Incohérence grille : correction_cv doit avoir le même prix dans palier_1 (%) et palier_2 (%)', v_correction_p1, v_correction_p2;
  end if;

  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- Table corrections_cv : suivi du flux "incohérence corrigible" (Agents #2/#3)
-- décidé pour la correction de cohérence CV/diplôme ou CV/attestation.
-- ----------------------------------------------------------------------------

create table corrections_cv (
  id             uuid primary key default gen_random_uuid(),
  candidat_id    uuid not null references candidats(id) on delete cascade,
  niveau         smallint not null check (niveau in (2, 3)),
  statut         text not null default 'en_attente_choix' check (statut in (
                   'en_attente_choix',      -- rapport envoyé, candidat n'a pas encore choisi
                   'en_attente_candidat',   -- voie gratuite choisie, on attend le document corrigé
                   'en_attente_paiement',   -- voie payante choisie, on attend la confirmation Agent #17
                   'en_attente_correction', -- payé, on attend la correction Agent #15
                   'corrige'                -- terminé, revérification faite
                 )),
  champ_corrige  text check (champ_corrige in (
                   'date', 'nom_etablissement', 'periode', 'lieu_travail', 'autre'
                 )),
  motif          text,
  transaction_id uuid references transactions(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index idx_corrections_cv_candidat on corrections_cv(candidat_id, niveau);

create trigger trg_corrections_cv_updated_at
  before update on corrections_cv
  for each row execute function fn_set_updated_at();

alter table corrections_cv enable row level security;
