// Types partagés entre agents — miroir des contraintes CHECK de la migration
// Supabase (supabase/migrations/20260916000000_init_schema.sql). Toute valeur
// hors de ces unions est rejetée à la compilation, avant même d'atteindre la
// contrainte DB correspondante.

export type PaysCode = 'CI' | 'SN' | 'ML' | 'BF' | 'NE';

export type PalierCandidat = 'bronze' | 'argent' | 'or' | 'diamant';

export type TariffSource = 'attestation' | 'n1_fallback';

export type NiveauSeniorite = 'junior' | 'confirme' | 'senior';

export type Genre = 'feminin' | 'masculin';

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
  | 'abonnement_bas'
  | 'abonnement_haut'
  | 'correction_cv';

export type TypeTransaction =
  | 'certification'
  | 'abonnement'
  | 'pack'
  | 'revelation_profil'
  | 'pack_rh'
  | 'correction';

export type TypeReaction = 'vue' | 'like' | 'favori' | 'commentaire';

export type StatutFiltreCommentaire =
  | 'ok'
  | 'bloque'
  | 'en_attente_validation';
