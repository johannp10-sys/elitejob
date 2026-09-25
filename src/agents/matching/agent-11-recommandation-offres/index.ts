import { getOffre, type Offre } from '../../transversal/agent-21-supabase';
import { matcherOffre, type ResultatMatching } from '../agent-10-matching';
import {
  notifierRecommandationOffre,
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
  notifier: (notification: NotificationRecommandationOffre) => Promise<void>;
}

const dependancesParDefaut: DependancesRecommandationOffres = {
  chargerOffre: getOffre,
  matcher: (offreId) => matcherOffre(offreId),
  notifier: (notification) => notifierRecommandationOffre(notification),
};

// TODO : mémoriser les recommandations déjà envoyées pour ne pas renvoyer
// deux fois la même offre au même candidat (aucune table dédiée pour l'instant).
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

  for (const resultat of retenus) {
    await dependances.notifier({
      candidatId: resultat.candidat.candidatId,
      titre: offre.titre,
      secteur: offre.secteur,
      localisation: offre.localisation,
      pays: offre.pays,
      scoreCompatibilite: resultat.scoreCompatibilite,
      dateLimiteSoumission: offre.dateLimiteSoumission,
      lienExterne: offre.lienExterne,
    });
  }

  return retenus.map((r) => r.candidat.candidatId);
}
