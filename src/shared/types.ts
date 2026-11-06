// Types partagés entre agents — miroir des contraintes CHECK de la migration
// Supabase (supabase/migrations/20260916000000_init_schema.sql). Toute valeur
// hors de ces unions est rejetée à la compilation, avant même d'atteindre la
// contrainte DB correspondante.

export type PaysCode = 'CI' | 'SN' | 'ML' | 'BF' | 'NE';

export type PalierCandidat = 'bronze' | 'argent' | 'or' | 'diamant';

export type TariffSource = 'attestation' | 'n1_fallback';

export type NiveauSeniorite = 'junior' | 'confirme' | 'senior';

export type Genre = 'feminin' | 'masculin';

// Civilité choisie à l'inscription. Le genre en découle (Mr = masculin ; Mlle, Mme =
// féminin). « Mme » ne figure pas sur la pièce : elle se confirme par la mention epse.
export type Civilite = 'mr' | 'mlle' | 'mme';

// Valeurs neutres ; l'affichage s'accorde avec le genre (« Mariée » / « Marié »).
export type StatutMatrimonial = 'celibataire' | 'marie' | 'veuf' | 'divorce';

export type StatutCertificationNiveau =
  | 'valide'
  | 'suspendu'
  | 'rejete'
  | 'en_attente';

export type TypeStructureEntreprise = 'sarl_sa' | 'individuelle';

export type IfuStatut = 'actif' | 'desactive';

export type PalierPays = 'palier_1' | 'palier_2';

export type ProduitGrilleTarifaire =
  | PalierCandidat
  | 'certif_entreprise'
  | 'correction_cv'
  | 'cv_personnalise'
  | 'lettre_motivation'
  | 'mail_recruteur'
  | 'pack_complet'
  | 'simulation_entretien'
  | 'conseils_rh'
  | 'diagnostic_cv'
  | 'revelation_profil'
  | 'abonnement_bronze'
  | 'abonnement_argent'
  | 'abonnement_or'
  | 'abonnement_diamant'
  | 'abonnement_platinium';

export type TypeTransaction =
  | 'certification'
  | 'abonnement'
  | 'pack'
  | 'revelation_profil'
  | 'simulation_entretien'
  | 'correction'
  | 'analyse_multi_cv';

export type TypeReaction = 'vue' | 'like' | 'favori' | 'commentaire';

export type StatutFiltreCommentaire =
  | 'ok'
  | 'bloque'
  | 'en_attente_validation';
