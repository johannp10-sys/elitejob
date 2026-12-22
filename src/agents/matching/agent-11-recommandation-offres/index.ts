import { getOffre, noterRecommandationOffre, offresARecommander, type Offre } from '../../transversal/agent-21-supabase';
import { matcherOffre, type ResultatMatching } from '../agent-10-matching';
import {
  notifierRecommandationOffre,
  type IssueMessageInterne,
  type NotificationRecommandationOffre,
} from '../../communication/agent-16-notification';

// Agent #11 — Recommandation Offres : pousse les offres compatibles aux
// candidats en messagerie interne (Agent #16), avec leur date limite de
// soumission visible. GRATUIT pour tous les paliers, y compris Bronze/Argent :
// aucun filtre de palier ni de visibilité recruteur ici (contrairement à
// Agent #12).

// CLAUDE.md : seuil de compatibilité "70 % proposé", à valider avec le
// fondateur — configurable, pas figé.
export const SEUIL_COMPATIBILITE_DEFAUT = 70;

export interface DependancesRecommandationOffres {
  chargerOffre: (offreId: string) => Promise<Offre | null>;
  matcher: (offreId: string) => Promise<ResultatMatching[]>;
  notifier: (notification: NotificationRecommandationOffre) => Promise<IssueMessageInterne>;
}

const dependancesParDefaut: DependancesRecommandationOffres = {
  chargerOffre: getOffre,
  matcher: (offreId) => matcherOffre(offreId),
  notifier: (notification) => notifierRecommandationOffre(notification),
};

// Une offre n'est recommandée qu'une fois au même candidat (A5, contrôle des agents du
// 20/12/2026) : la messagerie interne refuse le doublon. Renvoie les candidats à qui l'offre
// a été déposée pendant cet appel (ni les doublons, ni les simulations).
export async function recommanderOffre(
  offreId: string,
  options: { seuil?: number } = {},
  dependances: DependancesRecommandationOffres = dependancesParDefaut
): Promise<string[]> {
  const seuil = options.seuil ?? SEUIL_COMPATIBILITE_DEFAUT;

  const offre = await dependances.chargerOffre(offreId);
  if (!offre) {
    return [];
  }

  const resultats = await dependances.matcher(offreId);
  const retenus = resultats.filter((r) => r.scoreCompatibilite >= seuil);

  const deposes: string[] = [];
  for (const resultat of retenus) {
    const issue = await dependances.notifier({
      candidatId: resultat.candidat.candidatId,
      offreId: offre.id,
      titre: offre.titre,
      secteur: offre.secteur,
      localisation: offre.localisation,
      pays: offre.pays,
      scoreCompatibilite: resultat.scoreCompatibilite,
      dateLimiteSoumission: offre.dateLimiteSoumission,
      lienExterne: offre.lienExterne,
    });
    if (issue === 'depose') deposes.push(resultat.candidat.candidatId);
  }

  return deposes;
}

// ---------------------------------------------------------------------------
// Déclenchement automatique (contrôle des agents du 20/12/2026) : la tâche planifiée
// `lancer.ts` prend les offres actives pas encore recommandées, qu'elles viennent d'un
// recruteur (publication dans son espace) ou du sourcing (#24), et recommande chacune une
// fois. Une offre en échec (base, IA) est reprise aux passages suivants : 3 essais au total au plus.
// ---------------------------------------------------------------------------

export interface DependancesTraitementOffres {
  offresATraiter?: (limite: number) => Promise<string[]>;
  noter?: (offreId: string, reussie: boolean, deposes: number) => Promise<void>;
  recommander?: (offreId: string) => Promise<string[]>;
}

export interface BilanRecommandations {
  offres: number;
  reussies: number;
  echecs: number;
  messagesDeposes: number;
}

async function noterSansArreter(
  noter: (offreId: string, reussie: boolean, deposes: number) => Promise<void>,
  offreId: string,
  reussie: boolean,
  deposes: number
): Promise<void> {
  try {
    await noter(offreId, reussie, deposes);
  } catch (e) {
    console.error('[#11] essai non noté :', e instanceof Error ? e.name : 'erreur');
  }
}

export async function recommanderOffresNouvelles(
  deps: DependancesTraitementOffres = {},
  limite = 20
): Promise<BilanRecommandations> {
  const offres = await (deps.offresATraiter ?? ((l: number) => offresARecommander(l)))(limite);
  const noter = deps.noter ?? noterRecommandationOffre;
  const recommander = deps.recommander ?? ((id: string) => recommanderOffre(id));
  const bilan: BilanRecommandations = { offres: offres.length, reussies: 0, echecs: 0, messagesDeposes: 0 };
  for (const offreId of offres) {
    let deposes: string[];
    try {
      deposes = await recommander(offreId);
    } catch (e) {
      bilan.echecs++;
      console.error('[#11] recommandation en échec :', e instanceof Error ? e.name : 'erreur');
      await noterSansArreter(noter, offreId, false, 0);
      continue;
    }
    bilan.reussies++;
    bilan.messagesDeposes += deposes.length;
    // Note perdue : l'offre repasse plus tard, sans double message (la messagerie refuse le doublon).
    await noterSansArreter(noter, offreId, true, deposes.length);
  }
  return bilan;
}
