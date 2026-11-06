-- ============================================================================
-- Elite Job — Grille tarifaire : montants confirmés par le fondateur (26/09/2026)
-- ============================================================================
-- Seuls les produits déjà modélisés dans grille_tarifaire sont renseignés : les quatre
-- paliers candidat, la certification entreprise et la correction de cohérence du CV.
-- Les triggers de cohérence existants valident ces valeurs à l'insertion :
--   bronze < argent < or < diamant < certif_entreprise (par palier pays),
--   correction_cv identique dans les deux paliers pays.
--
-- Les produits restants (services, packs recruteurs) sont ajoutés par 20260926020000_grille_tarifaire_v2.sql.
-- Anciennement non couverts :
--   CV 4 900 · lettre 3 900 · mail recruteur 2 900 · pack complet 9 900 · simulation
--   d'entretien 14 900 · révélation hors quota 5 000 · abonnements 48 900 à 399 900 F/mois.
--
-- Idempotent : rejouer la migration remet les mêmes montants (unique produit, palier_pays).

insert into grille_tarifaire (produit, palier_pays, prix) values
  -- Palier 1 : CI + SN
  ('bronze',            'palier_1',  4900),
  ('argent',            'palier_1',  9900),
  ('or',                'palier_1', 16900),
  ('diamant',           'palier_1', 19900),
  ('certif_entreprise', 'palier_1', 24900),
  ('correction_cv',     'palier_1',  1000),
  -- Palier 2 : ML + BF + NE
  ('bronze',            'palier_2',  2900),
  ('argent',            'palier_2',  5900),
  ('or',                'palier_2', 10900),
  ('diamant',           'palier_2', 13900),
  ('certif_entreprise', 'palier_2', 15900),
  ('correction_cv',     'palier_2',  1000)
on conflict (produit, palier_pays) do update set prix = excluded.prix;
