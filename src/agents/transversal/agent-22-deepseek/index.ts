export {
  DeepSeekNonConfigureError,
  AnalyseIAIndisponibleError,
} from './client';
export {
  ConsentementAnalyseIAAbsentError,
  verificateurConsentementRefusParDefaut,
  creerVerificateurConsentementCgu,
  type VerificateurConsentementAnalyseIA,
} from './consentement-cgu';
export {
  PROMPT_CNI,
  PROMPT_PIECE_IDENTITE,
  PROMPT_CV,
  PROMPT_ANALYSE_CV,
  PROMPT_FILTRE_COMMENTAIRE,
  PROMPT_RCCM,
  PROMPT_IFU,
  PROMPT_STRUCTURE,
  PROMPT_REDACTION_CV,
  PROMPT_REDACTION_LETTRE,
  PROMPT_REDACTION_MAIL,
  PROMPT_REPONSE_FAQ,
  PROMPT_CONSEILS_ENTRETIEN,
  PROMPT_ANALYSE_MULTI_CV,
  PROMPT_PRESENCE_ENTREPRISE,
  PROMPT_TRI_OFFRE,
  PROMPT_VERIFICATION_IFU,
  PROMPT_VERIFICATION_REGISTRE,
  PROMPT_EXTRACTION_OFFRES_PAGE,
  PROMPT_DECOUVERTE_SOURCES,
  PROMPT_CLASSEMENT_ARTICLES,
  PROMPT_ANALYSE_JURIDIQUE,
  PROMPT_REDACTION_JURIDIQUE,
  PROMPT_MESSAGE_ACTIVATION,
  PROMPT_SIMULATION_QUESTIONS,
  PROMPT_SIMULATION_EVALUATION,
  PROMPT_DIPLOME,
  PROMPT_ATTESTATION,
  PROMPT_CASIER_IDENTITE,
  PROMPT_CASIER_CONTENU,
  PROMPT_COMPATIBILITE,
  type PromptVersionne,
} from './prompts';

export {
  executerTacheIA,
  reponseSuffisanteParDefaut,
  SEUIL_CONFIANCE_PAR_DEFAUT,
  type DemandeTacheIA,
  type ResultatTacheIA,
  type RaisonEnAttente,
  type DependancesRouteurIA,
  type RouteIARouteur,
  type ContenuTacheIA,
} from './routeur';
export { executerEnParallele, DelaiTacheDepasseError, type ResultatParallele } from './orchestration';
export { dependancesRouteurIAParDefaut } from './routeur-par-defaut';

export {
  obtenirResultatTacheIA,
  estAnalyseIAEnAttente,
  lisibiliteRenseignee,
  analyseCvComplete,
  TacheIAEnAttenteError,
} from './tache';

// Agent #22 — point de passage unique de tout appel IA (DT-012). Garanties :
//  1. aucune donnée de candidat ne part sans la clause d'analyse IA des CGU acceptée ;
//  2. prompts versionnés, journal en base de chaque appel (jetons, durée, modèle) SANS
//     donnée personnelle ni contenu de document ;
//  3. panne, réponse inexploitable ou peu sûre : la tâche reste « en attente »
//     (on ne pénalise jamais un candidat pour une panne technique).
// Tous les agents passent par le routeur (DT-022) : `executerTacheIA` choisit le modèle
// selon la route de la tâche en base (difficulté, escalade, secours) ;
// `obtenirResultatTacheIA` l'utilise pour les vérificateurs (étape 2, 17/12/2026).
// TODO : cache FAQ des chatbots #13/#14, files d'attente, URL signées Storage (#21).
