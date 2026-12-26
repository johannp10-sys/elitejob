// Point d'entrée public de l'Agent #21. Les autres agents importent
// uniquement depuis ce fichier ('../agent-21-supabase'), jamais depuis les
// fichiers internes (client.ts, candidats.ts, ...) directement.

export { getSupabaseClient } from './client';

export {
  getConsentementCandidat,
  enregistrerConsentementCandidat,
  getConsentementEntreprise,
  enregistrerConsentementEntreprise,
  enregistrerVerificationEntreprise,
  IfuDejaUtiliseError,
  commiterTariffCountryEntrepriseSiAbsent,
} from './repository';
export type { VerificationEntreprisePersistee } from './repository';

export type { Candidat } from './candidats';
export {
  getCandidat,
  existsCandidatByTelephone,
  existsCandidatByEmail,
  marquerTelephoneVerifie,
  corrigerCiviliteCandidat,
  marquerEmailVerifie,
  appliquerChangementContact,
  commiterTariffCountrySiAbsent,
  recalculerPalierValide,
} from './candidats';

export type { DiplomeDeclare, ExperienceDeclaree, DeclarationsCv, AnalyseCvPersistee, IssueEcritureAnalyse } from './declarations-cv';
export { enregistrerDeclarationsCv, lireDernieresDeclarationsCv, enregistrerAnalyseCv } from './declarations-cv';
export type { StatutCvCertification, CvCertification } from './cv-certification';
export {
  enregistrerCvCertification,
  statutCvCertification,
  lireCvCertificationCourant,
  deposerCvCertification,
  statutCvCertificationVersion,
  versionCvCourante,
} from './cv-certification';
export type { OrigineMessageInterne, IssueDepotMessage, MessageInterne, BoiteMessages, CurseurMessages } from './messages-internes';
export { deposerMessageInterne, lireMessagesCandidat, marquerMessageLu } from './messages-internes';

export type { TypeHistoriqueRecruteur, PageHistorique, TypeOrganisation } from './certification-entreprise';
export {
  ouvrirDemandeCertification,
  ouvrirDemandeCertificationStructure,
  demanderCodeTelephoneRecruteur,
  confirmerCodeTelephoneRecruteur,
  commencerIdentiteRecruteur,
  enregistrerIdentiteRecruteur,
  enregistrerVerificationDemande,
  DemandeDepasseeError,
  deciderDemandeCertification,
  noterStatutSiteDemande,
  lireHistoriqueRecruteur,
} from './certification-entreprise';

export type { CanalVerification, VerificationContact } from './verifications-contact';
export {
  creerVerificationContact,
  invaliderVerificationsPrecedentes,
  getVerificationActive,
  getVerificationParValeur,
  marquerVerificationConsommee,
  marquerVerificationVerifiee,
  compterVerificationsDepuis,
  incrementerTentativesVerification,
} from './verifications-contact';

export { upsertCertificationNiveau, getCertificationsNiveaux } from './certifications-niveaux';

export type { Offre, StatutOffre, CandidatPreFiltre, OptionsPreFiltrage, OffrePublique, FiltresOffresPubliques } from './offres';
export {
  getOffre,
  prefiltrerCandidatsPourOffre,
  mapOffreRow,
  mapCandidatPreFiltreRow,
  lireOffresPubliques,
  mapOffrePubliqueRow,
  motifContient,
} from './offres';

export type { ProfilCandidatPersiste, PreferencesProfil } from './profils-candidats';
export { upsertProfilCandidat, lirePreferencesProfil, enregistrerNiveauSeniorite } from './profils-candidats';

export { insertReactionProfil } from './reactions-profil';

export type { CorrectionCv, StatutCorrectionCv, ChampCorrigeCv } from './corrections-cv';
export {
  creerCorrectionCv,
  getCorrectionCvOuverte,
  getCorrectionCv,
  setStatutCorrectionCv,
} from './corrections-cv';

export type { DroitPlateforme, HistoriquePrix } from './equipe-plateforme';
export {
  creerUtilisateurPlateforme,
  definirDroitsUtilisateur,
  changerStatutUtilisateur,
  modifierPrix,
  modifierTrancheAnalyseMultiCv,
  lireHistoriquePrix,
} from './equipe-plateforme';

export type {
  StatutPaiement,
  StatutCommande,
  LigneDemandee,
  LigneFacture,
  Facture,
  IndicateurConsole,
  EvenementActivite,
  NatureAnomaliePaiement,
  AnomaliePaiement,
  OrigineAvoir,
  Avoir,
  AvoirConsole,
} from './paiements';
export {
  LIBELLES_STATUT_COMMANDE,
  creerCommande,
  lireCommande,
  mapFacture,
  confirmerPaiement,
  enregistrerOuverturePaiement,
  jetonsPaiement,
  derniereOuverturePaiement,
  pagesConcurrentes,
  basculerAvoirs,
  reserverOuverturePaiement,
  libererOuverturePaiement,
  commandesARelancer,
  noterRelancePaiement,
  preparerReprisePaiement,
  libererReservationsEchues,
  revelerProfilQuota,
  lireTableauDeBord,
  lireFilActivite,
  lireAnomaliesPaiement,
  lireAvoirsClient,
  commandesNonLivrees,
  lireAvoirsConsole,
  emettreAvoirGeste,
  expirerAvoirs,
} from './paiements';

export type {
  PublicCgu,
  VersionCgu,
  TexteCgu,
  InscriptionCandidat,
  DifficulteIA,
  RoleAppelIA,
  ResultatAppelIA,
  RouteIA,
  AppelIAJournalise,
} from './cgu-ia';
export {
  lireVersionCguEnVigueur,
  lireTexteCgu,
  lireTexteCguEnVigueur,
  publierVersionCgu,
  creerCompteCandidat,
  analyseIAAutorisee,
  lireRouteIA,
  enregistrerAppelIA,
  modifierRouteIA,
} from './cgu-ia';

export type { TypePiece, FormatPiece, StockagePieces, PieceDeposee, DepotPrepare, PieceLue } from './pieces';

export {
  creerAnalyseMultiCv,
  lireAnalyseMultiCv,
  enregistrerResultatAnalyseMultiCv,
  preparerFichierAnalyse,
  reserverPositionAnalyse,
  libererPositionAnalyse,
  etatAnalyseMultiCv,
  marquerFichierAnalyseSupprime,
  fichiersAnalyseAPurger,
  commandeActiveAnalyse,
} from './analyses-multi-cv';
export { donnerAvis, lireMonAvis, lireAvisPublies } from './avis';
export type { MonAvis, AvisPublies } from './avis';
export type {
  AnalyseMultiCv,
  ModeAnalyseMultiCv,
  StatutAnalyseMultiCv,
  ResultatCvMultiEnregistre,
} from './analyses-multi-cv';
export {
  ESPACE_PIECES,
  TAILLE_MAX_PIECE,
  DUREE_LIEN_DEFAUT_SECONDES,
  FORMATS_ACCEPTES,
  PieceRefuseeError,
  detecterFormat,
  typeMime,
  cheminPieceValide,
  stockagePiecesSupabase,
  deposerPiece,
  lienTemporairePiece,
  telechargerPiece,
  candidatDeLaPiece,
  preparerDepotPiece,
  lirePieceDeposee,
} from './pieces';

export {
  fournitureRedactionDisponible,
  enregistrerRedaction,
  lireRedactionsCandidat,
  dernierCvCandidat,
  lireDocumentCandidat,
} from './redactions';
export type { ProduitRedaction, Redaction, DocumentRedige } from './redactions';

export { lireFichesAideValidees, noterQuestionOuverte, lirePrixParPalier } from './faq';
export type { FicheAide, PublicAide, PalierPays } from './faq';

export {
  fournitureSimulationDisponible,
  creerSimulation,
  lireSimulation,
  ajouterReponseSimulation,
  terminerSimulation,
  lireCompetencesProfil,
} from './pack-rh';
export type { QuestionSimulation, ReponseSimulation, Simulation } from './pack-rh';
export { lireStatistiquesCandidat, lireTableauDeBordBrut, lireSanteIA, entrepriseCertifieeNommee } from './statistiques';
export type { StatistiquesCandidatBrutes, SanteTacheIA } from './statistiques';
export {
  lireSourcesOffres,
  noterVerificationRobots,
  ajouterSourceDecouverte,
  lireReferentielOffres,
  liensDejaCollectes,
  insererOffreCollectee,
  ouvrirSessionSourcing,
  fermerSessionSourcing,
  purgerOffresExpirees,
} from './sourcing';
export type {
  SourceOffres,
  SourceDecouverte,
  TypeSourceOffres,
  StatutSourceOffres,
  ReferentielOffres,
  OffreCollectee,
  CompteursSession,
} from './sourcing';
export { lireServicesOfficiels, ajouterServiceOfficielDecouvert, lireNomPays } from './services-officiels';
export type { ServiceOfficiel, TypeServiceOfficiel } from './services-officiels';
export {
  importerSourceJuridique,
  lireArticlesDeSource,
  classerArticlesJuridiques,
  chercherArticlesJuridiques,
  lireReglesRelues,
  noterVerificationJuridique,
  enregistrerBrouillonJuridique,
  proposerRegleJuridique,
  relireRegleJuridique,
  changerStatutDocumentJuridique,
} from './juridique';
export type {
  SourceJuridique,
  ArticleAImporter,
  ArticleJuridique,
  RegleJuridique,
  TypeDocumentJuridique,
} from './juridique';
export {
  issueSollicitation,
  noterConsentementMarketing,
  creerCampagneActivation,
  lireCampagneActivation,
  validerCampagneActivation,
  ciblesActivation,
  noterSollicitation,
  cloturerCampagneActivation,
  ciblesCampagne,
  etatCampagne,
  cloturerCampagneBilan,
} from './activation';
export type {
  SegmentActivation,
  CanalActivation,
  CampagneActivation,
  CibleActivation,
  ResultatCampagne,
  EtatCampagne,
} from './activation';

export type { Espace, InscriptionRecruteur, OffrePourCandidat, OffreAPublier } from './espaces';
export {
  creerCompteRecruteur,
  demanderCodeConnexion,
  verifierCodeConnexion,
  lireEspaceCandidat,
  lireEspaceRecruteur,
  certificationEntreprisePayee,
  lireOffresPourCandidat,
  entrepriseDuRecruteur,
  offreDuRecruteur,
  candidatVisible,
  publierOffreRecruteur,
  commandeDuCompte,
  modifierProfilRecruteur,
  demanderChangementEmailRecruteur,
  confirmerChangementEmailRecruteur,
} from './espaces';

export type { EspaceConnexion, ModificationProfilRecruteur } from './espaces';
export type { FonctionConsole, ProfilConsole } from './console';
export {
  FONCTIONS_CONSOLE,
  appelerFonctionConsole,
  lireProfilConsole,
  lireTotpConsole,
  preparerTotpConsole,
  accepterTotpConsole,
  compterEssaiTotpConsole,
} from './console';
export {
  enregistrerPresenceEmployeur,
  lirePresenceEmployeur,
  offresARecommander,
  noterRecommandationOffre,
  campagnesAEnvoyer,
  TENTATIVES_RECOMMANDATION_MAX,
} from './declenchements';
export type {
  StatutPresenceEmployeur,
  RaisonPresenceNonVerifiee,
  PresenceEmployeurEnregistree,
} from './declenchements';
