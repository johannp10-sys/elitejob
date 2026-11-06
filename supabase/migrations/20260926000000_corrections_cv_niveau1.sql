-- ============================================================================
-- Elite Job — Confirmation du CV au niveau 1 : corrections_cv accepte le niveau 1
-- ============================================================================
-- DT-015 (règles A1 à A5) : le niveau 1 croise le CV avec l'identité (nom, contact,
-- date de naissance si mentionnée). Une incohérence est corrigible : elle ouvre le même
-- flux que les niveaux 2 et 3 (correction gratuite par le candidat, ou correction par la
-- plateforme pour 1 000 F, produit correction_cv). On étend donc :
--  * le niveau autorisé : 1, 2 ou 3 ;
--  * les libellés de champ : nom, contact, date de naissance, qualité du CV.
-- Aucune donnée existante n'est modifiée (les valeurs actuelles restent valides).

alter table corrections_cv drop constraint corrections_cv_niveau_check;
alter table corrections_cv add constraint corrections_cv_niveau_check
  check (niveau in (1, 2, 3));

alter table corrections_cv drop constraint corrections_cv_champ_corrige_check;
alter table corrections_cv add constraint corrections_cv_champ_corrige_check
  check (champ_corrige in (
    'date', 'nom_etablissement', 'periode', 'lieu_travail', 'autre',
    'nom', 'contact', 'date_naissance', 'qualite'
  ));
