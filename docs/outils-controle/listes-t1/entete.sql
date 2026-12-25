-- ============================================================================
-- Elite Job — Lot T1 du Plan 2 du 25/12/2026 (DT-063) : contenu des listes
-- ============================================================================
-- À RELIRE PAR LE FONDATEUR avant tout envoi. Version lisible : docs/REFERENTIELS_A_VALIDER.md.
-- Tout se modifie ensuite depuis la console, sans migration.
--
-- * Diplômes : grille du fondateur du 25/12/2026.
-- * Métiers : liste de départ préparée pour le Sénégal et la Côte d'Ivoire. Chaque métier porte
--   son groupe de la classification internationale CITP-08, sur laquelle ESCO est construite :
--   l'import d'ESCO en français pourra s'y raccrocher.
-- * « Expérience plus riche » : dictée par le fondateur pour le juriste (cabinet) et
--   l'informaticien (société informatique) ; proposée pour les autres métiers sur la même règle
--   (travailler pour plusieurs clients).
-- ============================================================================

insert into referentiel_niveaux_diplome (code, rang, libelle, cite) values
  ('primaire', 1, 'Sans diplôme ou niveau primaire', 1),
  ('bepc',     2, 'Niveau BEPC', 2),
  ('bac',      3, 'Niveau BAC', 3),
  ('bac1',     4, 'BAC+1', 4),
  ('bac2',     5, 'BAC+2', 5),
  ('bac3',     6, 'BAC+3', 6),
  ('bac4',     7, 'BAC+4', 6),
  ('bac5',     8, 'BAC+5', 7),
  ('doctorat', 9, 'Doctorat', 8);

-- ----------------------------------------------------------------------------
-- Types d'expérience, diplômes, spécialités, compétences, certificats, langues, permis
-- ----------------------------------------------------------------------------
