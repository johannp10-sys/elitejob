import type { ParametresAppel, ReponseDeepSeek, PartieContenu } from './client';
import type { VerificateurConsentementAnalyseIA } from './consentement-cgu';
import type { PromptVersionne } from './prompts';

// Routeur IA (DT-022, PLAN_RELANCE.md §7). Pour chaque tâche, la route en base dit
// quel modèle appeler selon la difficulté, vers quel modèle escalader UNE fois si la
// réponse est incomplète ou peu sûre, et quel modèle de secours utiliser en cas de
// panne. Garanties :
//  - aucune donnée de candidat ne part sans la clause d'analyse IA acceptée (CGU) ;
//  - une image ne passe jamais par un modèle qui ne lit pas les images ;
//  - chaque appel est journalisé SANS contenu (ni texte, ni image, ni réponse, ni candidat) ;
//  - en cas de doute ou de panne, la tâche reste « en attente » : jamais une validation
//    par défaut, jamais une pénalité pour le candidat.

export type DifficulteRoute = 'simple' | 'moyen' | 'difficile';

/** Route telle que la lit l'Agent #21 (fn_lire_route_ia) ; modèle null = désactivé. */
export interface RouteIARouteur {
  tache: string;
  difficulte: DifficulteRoute;
  avec_image: boolean;
  active: boolean;
  max_jetons_sortie: number;
  delai_ms: number;
  modele_principal: string | null;
  principal_lit_images: boolean;
  modele_escalade: string | null;
  escalade_lit_images: boolean | null;
  modele_secours: string | null;
  secours_lit_images: boolean | null;
}

export type RoleAppel = 'principal' | 'escalade' | 'secours';

export interface AppelJournalise {
  tache: string;
  agent: string;
  modele: string;
  role: RoleAppel;
  resultat: 'ok' | 'insuffisant' | 'erreur';
  jetonsEntree: number;
  jetonsSortie: number;
  dureeMs: number;
}

export interface DependancesRouteurIA {
  lireRoute: (tache: string) => Promise<RouteIARouteur | null>;
  consentement: VerificateurConsentementAnalyseIA;
  appeler: (parametres: ParametresAppel) => Promise<ReponseDeepSeek>;
  journaliser: (appel: AppelJournalise) => Promise<void>;
  /**
   * Supervision (#20, DT-032) : la tâche de cet agent peut-elle partir maintenant ?
   * Absente : toujours oui. Une erreur de la supervision ne bloque jamais l'appel.
   */
  admission?: (agent: string) => Promise<boolean>;
}

export type ContenuTacheIA = { texte: string } | { imageUrl: string; consigne?: string };

export interface DemandeTacheIA {
  tache: string;
  /** Agent appelant, ex. « #2 » (journal). */
  agent: string;
  /** Obligatoire dès que le contenu concerne un candidat ; null seulement sans donnée de candidat. */
  candidatId: string | null;
  prompt: PromptVersionne;
  contenu: ContenuTacheIA;
  /** Règle de suffisance propre à la tâche ; par défaut, voir `reponseSuffisanteParDefaut`. */
  suffisant?: (resultat: Record<string, unknown>) => boolean;
}

export type RaisonEnAttente =
  | 'route_absente'
  | 'route_inactive'
  | 'consentement_absent'
  | 'aucun_modele'
  | 'ia_indisponible'
  | 'reponse_insuffisante'
  | 'plateforme_chargee';

export type ResultatTacheIA =
  | { statut: 'ok'; resultat: Record<string, unknown>; modele: string; role: RoleAppel }
  | { statut: 'en_attente'; raison: RaisonEnAttente; dernierResultat?: Record<string, unknown> };

/** Seuil de confiance en dessous duquel une réponse est escaladée (à ajuster après les premiers essais). */
export const SEUIL_CONFIANCE_PAR_DEFAUT = 0.7;

export function reponseSuffisanteParDefaut(resultat: Record<string, unknown>): boolean {
  const confiance = resultat.confiance;
  if (confiance === undefined || confiance === null) return true;
  return typeof confiance === 'number' && confiance >= SEUIL_CONFIANCE_PAR_DEFAUT;
}

function lireObjetJson(contenu: string): Record<string, unknown> | null {
  try {
    const valeur: unknown = JSON.parse(contenu);
    return typeof valeur === 'object' && valeur !== null && !Array.isArray(valeur)
      ? (valeur as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function messageUtilisateur(contenu: ContenuTacheIA): string | PartieContenu[] {
  if ('texte' in contenu) return contenu.texte;
  return [
    { type: 'text', text: contenu.consigne ?? 'Analyse ce document.' },
    { type: 'image_url', image_url: { url: contenu.imageUrl } },
  ];
}

export async function executerTacheIA(
  demande: DemandeTacheIA,
  deps: DependancesRouteurIA
): Promise<ResultatTacheIA> {
  const route = await deps.lireRoute(demande.tache);
  if (!route) return { statut: 'en_attente', raison: 'route_absente' };
  if (!route.active) return { statut: 'en_attente', raison: 'route_inactive' };

  if (deps.admission) {
    const admise = await deps.admission(demande.agent).catch(() => true);
    if (!admise) return { statut: 'en_attente', raison: 'plateforme_chargee' };
  }

  if (demande.candidatId !== null && !(await deps.consentement.analyseIAAutorisee(demande.candidatId))) {
    return { statut: 'en_attente', raison: 'consentement_absent' };
  }

  const avecImage = route.avec_image || 'imageUrl' in demande.contenu;
  const utilisable = (modele: string | null, litImages: boolean | null): modele is string =>
    modele !== null && (!avecImage || litImages === true);

  const principal = utilisable(route.modele_principal, route.principal_lit_images) ? route.modele_principal : null;
  const secours = utilisable(route.modele_secours, route.secours_lit_images) ? route.modele_secours : null;
  const escalade = utilisable(route.modele_escalade, route.escalade_lit_images) ? route.modele_escalade : null;
  const suffisant = demande.suffisant ?? reponseSuffisanteParDefaut;
  const contenuUtilisateur = messageUtilisateur(demande.contenu);

  async function journaliser(appel: Omit<AppelJournalise, 'tache' | 'agent'>): Promise<void> {
    try {
      await deps.journaliser({ tache: demande.tache, agent: demande.agent, ...appel });
    } catch {
      // Le journal ne doit jamais bloquer une analyse ; rien de son contenu n'est affiché.
      console.error(`[IA] journal indisponible pour la tâche ${demande.tache}`);
    }
  }

  type Tentative =
    | { issue: 'ok'; resultat: Record<string, unknown> }
    | { issue: 'insuffisant'; resultat?: Record<string, unknown> }
    | { issue: 'erreur' };

  async function tenter(modele: string, role: RoleAppel): Promise<Tentative> {
    const debut = Date.now();
    try {
      const reponse = await deps.appeler({
        model: modele,
        messages: [
          { role: 'system', content: demande.prompt.systeme },
          { role: 'user', content: contenuUtilisateur },
        ],
        jsonMode: true,
        temperature: 0,
        maxJetons: route!.max_jetons_sortie,
        delaiMs: route!.delai_ms,
      });
      const resultat = lireObjetJson(reponse.contenu);
      const issue = resultat !== null && suffisant(resultat) ? 'ok' : 'insuffisant';
      await journaliser({
        modele,
        role,
        resultat: issue,
        jetonsEntree: reponse.usage.promptTokens,
        jetonsSortie: reponse.usage.completionTokens,
        dureeMs: Date.now() - debut,
      });
      return issue === 'ok' ? { issue, resultat: resultat! } : { issue, resultat: resultat ?? undefined };
    } catch (erreur) {
      // Seul le type d'erreur est affiché : jamais de contenu ni de clé.
      console.error(`[IA] appel en échec (${demande.tache}, ${modele}, ${role}) : ${erreur instanceof Error ? erreur.name : 'inconnue'}`);
      await journaliser({ modele, role, resultat: 'erreur', jetonsEntree: 0, jetonsSortie: 0, dureeMs: Date.now() - debut });
      return { issue: 'erreur' };
    }
  }

  // 1. Modèle principal ; en cas de panne, modèle de secours.
  let premier: Tentative | null = null;
  let premierModele: string | null = null;
  let premierRole: RoleAppel = 'principal';
  if (principal) {
    premier = await tenter(principal, 'principal');
    premierModele = principal;
  }
  if ((premier === null || premier.issue === 'erreur') && secours) {
    premier = await tenter(secours, 'secours');
    premierModele = secours;
    premierRole = 'secours';
  }
  if (premier === null || premierModele === null) return { statut: 'en_attente', raison: 'aucun_modele' };
  if (premier.issue === 'ok') return { statut: 'ok', resultat: premier.resultat, modele: premierModele, role: premierRole };

  // 2. Réponse incomplète, invalide ou peu sûre : une seule escalade.
  if (premier.issue === 'insuffisant' && escalade && escalade !== premierModele) {
    const second = await tenter(escalade, 'escalade');
    if (second.issue === 'ok') return { statut: 'ok', resultat: second.resultat, modele: escalade, role: 'escalade' };
    if (second.issue === 'insuffisant') {
      return { statut: 'en_attente', raison: 'reponse_insuffisante', dernierResultat: second.resultat ?? premier.resultat };
    }
    return { statut: 'en_attente', raison: 'reponse_insuffisante', dernierResultat: premier.resultat };
  }

  return premier.issue === 'erreur'
    ? { statut: 'en_attente', raison: 'ia_indisponible' }
    : { statut: 'en_attente', raison: 'reponse_insuffisante', dernierResultat: premier.resultat };
}
