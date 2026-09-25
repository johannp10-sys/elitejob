import {
  getOffre,
  prefiltrerCandidatsPourOffre,
  type CandidatPreFiltre,
  type Offre,
  type OptionsPreFiltrage,
} from '../../transversal/agent-21-supabase';
import { ScoreurCompatibilite, scoreurCompatibiliteSimule } from './scoreur-ia';

export type { ScoreurCompatibilite } from './scoreur-ia';
export { scoreurCompatibiliteSimule } from './scoreur-ia';

// Agent #10 — Matching, en 2 étapes strictement séparées (DT-001, non
// négociable) :
//   1. pré-filtrage SQL classique (secteur, contrat, pays, localisation,
//      statut actif, date limite non dépassée) via Agent #21 ;
//   2. scoring de compatibilité par IA, UNIQUEMENT sur le résultat filtré.
// Ce module n'a accès à aucune fonction qui renvoie "tous les candidats" : la
// seule source de candidats est le pré-filtre, plafonné.

// "Quelques dizaines de candidats maximum" par offre (DT-001).
export const LIMITE_MAX_CANDIDATS_IA = 50;

export interface ResultatMatching {
  candidat: CandidatPreFiltre;
  scoreCompatibilite: number;
}

export interface DependancesMatching {
  chargerOffre: (offreId: string) => Promise<Offre | null>;
  prefiltrer: (offreId: string, options: OptionsPreFiltrage) => Promise<CandidatPreFiltre[]>;
  scoreur: ScoreurCompatibilite;
}

const dependancesParDefaut: DependancesMatching = {
  chargerOffre: getOffre,
  prefiltrer: prefiltrerCandidatsPourOffre,
  scoreur: scoreurCompatibiliteSimule,
};

export interface OptionsMatching {
  visibleRecruteurUniquement?: boolean;
}

export async function matcherOffre(
  offreId: string,
  options: OptionsMatching = {},
  dependances: DependancesMatching = dependancesParDefaut
): Promise<ResultatMatching[]> {
  const offre = await dependances.chargerOffre(offreId);
  if (!offre) {
    return [];
  }

  // Étape 1 : pré-filtrage SQL. C'est le pré-filtre qui décide de l'activité
  // et de la date limite de l'offre : une offre expirée renvoie 0 candidat.
  const candidats = await dependances.prefiltrer(offreId, {
    visibleRecruteurUniquement: options.visibleRecruteurUniquement ?? false,
    limite: LIMITE_MAX_CANDIDATS_IA,
  });

  // Garde-fou DT-001 : même si le pré-filtre était contourné ou mal
  // configuré, on ne lance jamais l'IA sur plus que la limite.
  if (candidats.length > LIMITE_MAX_CANDIDATS_IA) {
    throw new Error(
      `DT-001 : le pré-filtrage a renvoyé ${candidats.length} candidats (> ${LIMITE_MAX_CANDIDATS_IA}) — ` +
        `scoring IA refusé.`
    );
  }
  if (candidats.length === 0) {
    return [];
  }

  // Étape 2 : scoring IA, uniquement sur les candidats pré-filtrés.
  const resultats: ResultatMatching[] = [];
  for (const candidat of candidats) {
    const scoreCompatibilite = await dependances.scoreur.scorer(offre, candidat);
    resultats.push({ candidat, scoreCompatibilite });
  }

  return resultats.sort((a, b) => b.scoreCompatibilite - a.scoreCompatibilite);
}
