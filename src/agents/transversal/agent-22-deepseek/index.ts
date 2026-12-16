import {
  appelerChatCompletion,
  AnalyseIAIndisponibleError,
  type ParametresAppel,
  type ReponseDeepSeek,
} from './client';
import {
  exigerConsentementAnalyseIA,
  verificateurConsentementRefusParDefaut,
  type VerificateurConsentementAnalyseIA,
} from './consentement-cgu';
import type { PromptVersionne } from './prompts';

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

// Agent #22 — point de passage unique de tout appel IA. Trois garanties :
//  1. refus par défaut tant que le consentement (clause CGU) n'est pas vérifié ;
//  2. prompts versionnés + journal d'usage (tokens, durée) SANS donnée personnelle
//     ni contenu de document ;
//  3. échec explicite si l'API est indisponible ou répond de façon inexploitable
//     (on ne pénalise jamais un candidat pour une panne technique).
// Routeur IA (DT-022) : `executerTacheIA` choisit le modèle selon la route de la
// tâche en base (difficulté, escalade, secours) et journalise en base sans contenu.
// `analyserDocumentIA` / `interrogerTexteIA` restent en place pour les vérificateurs
// actuels, qui seront basculés sur le routeur à l'étape 2.
// TODO : cache FAQ des chatbots #13/#14, files d'attente.

export interface UsageIA {
  promptId: string;
  promptVersion: number;
  modele: string;
  promptTokens: number;
  completionTokens: number;
  dureeMs: number;
}

export interface JournalUsageIA {
  enregistrer(usage: UsageIA): void;
}

export const journalUsageConsole: JournalUsageIA = {
  enregistrer(u) {
    console.log(
      `[IA] ${u.promptId}@v${u.promptVersion} ${u.modele} tokens=${u.promptTokens}+${u.completionTokens} ${u.dureeMs}ms`
    );
  },
};

export interface DependancesAgent22 {
  consentement: VerificateurConsentementAnalyseIA;
  appeler: (parametres: ParametresAppel) => Promise<ReponseDeepSeek>;
  journal: JournalUsageIA;
  modeleTexte: string;
  modeleVision: string;
}

// Modèles configurables (DEEPSEEK_MODEL_TEXTE / DEEPSEEK_MODEL_VISION) : noms
// tirés de la documentation DeepSeek, à confirmer sur le compte (lequel lit les
// images n'est pas clair dans la doc consultée).
export function dependancesAgent22ParDefaut(
  env: Record<string, string | undefined> = process.env
): DependancesAgent22 {
  return {
    consentement: verificateurConsentementRefusParDefaut,
    appeler: (parametres) => appelerChatCompletion(parametres),
    journal: journalUsageConsole,
    modeleTexte: env.DEEPSEEK_MODEL_TEXTE ?? 'deepseek-flash',
    modeleVision: env.DEEPSEEK_MODEL_VISION ?? 'deepseek-flash',
  };
}

async function executer(
  candidatId: string,
  prompt: PromptVersionne,
  modele: string,
  contenuUtilisateur: ParametresAppel['messages'][number]['content'],
  deps: DependancesAgent22
): Promise<Record<string, unknown>> {
  await exigerConsentementAnalyseIA(deps.consentement, candidatId);

  const debut = Date.now();
  const reponse = await deps.appeler({
    model: modele,
    messages: [
      { role: 'system', content: prompt.systeme },
      { role: 'user', content: contenuUtilisateur },
    ],
    jsonMode: true,
    temperature: 0,
  });

  deps.journal.enregistrer({
    promptId: prompt.id,
    promptVersion: prompt.version,
    modele,
    promptTokens: reponse.usage.promptTokens,
    completionTokens: reponse.usage.completionTokens,
    dureeMs: Date.now() - debut,
  });

  let resultat: unknown;
  try {
    resultat = JSON.parse(reponse.contenu);
  } catch {
    throw new AnalyseIAIndisponibleError('Réponse IA non JSON');
  }
  if (typeof resultat !== 'object' || resultat === null || Array.isArray(resultat)) {
    throw new AnalyseIAIndisponibleError('Réponse IA de forme inattendue');
  }
  return resultat as Record<string, unknown>;
}

// `imageUrl` doit être une URL que DeepSeek peut lire (URL signée de courte
// durée). TODO Agent #21 : fonction de création d'URL signée sur Supabase Storage.
export async function analyserDocumentIA(
  demande: { candidatId: string; prompt: PromptVersionne; imageUrl: string },
  deps: DependancesAgent22 = dependancesAgent22ParDefaut()
): Promise<Record<string, unknown>> {
  return executer(
    demande.candidatId,
    demande.prompt,
    deps.modeleVision,
    [
      { type: 'text', text: 'Analyse ce document.' },
      { type: 'image_url', image_url: { url: demande.imageUrl } },
    ],
    deps
  );
}

export async function interrogerTexteIA(
  demande: { candidatId: string; prompt: PromptVersionne; texte: string },
  deps: DependancesAgent22 = dependancesAgent22ParDefaut()
): Promise<Record<string, unknown>> {
  return executer(demande.candidatId, demande.prompt, deps.modeleTexte, demande.texte, deps);
}
