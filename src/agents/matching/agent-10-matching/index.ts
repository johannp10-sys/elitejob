import {
  getOffre,
  prefiltrerCandidatsPourOffre,
  type CandidatPreFiltre,
  type Offre,
  type OptionsPreFiltrage,
} from '../../transversal/agent-21-supabase';
import { ScoreurCompatibilite, scoreurCompatibiliteSimule } from './scoreur-ia';
import { creerScoreurCompatibiliteIA } from './scoreur-deepseek';
import { ConsentementAnalyseIAAbsentError, TacheIAEnAttenteError, estAnalyseIAEnAttente } from '../../transversal/agent-22-deepseek';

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
  /** Moteur qui a donné ce score (V3) : comparaison des compétences ou IA. */
  moteur: 'formule' | 'ia';
  /** Raison du repli vers la formule quand l'IA était demandée et n'a pas pu conclure. */
  repli?: string;
}

export interface DependancesMatching {
  chargerOffre: (offreId: string) => Promise<Offre | null>;
  prefiltrer: (offreId: string, options: OptionsPreFiltrage) => Promise<CandidatPreFiltre[]>;
  scoreur: ScoreurCompatibilite;
}

// V3 (audit du 19/12/2026, DT-047) : la formule (compétences retrouvées dans l'offre 70 %,
// score du profil 30 %) reste le classement par défaut tant que l'IA n'a pas été comparée sur
// des profils fictifs annotés (protocole dans DT-047). ELITEJOB_CLASSEMENT=ia branche le
// scoreur IA ; un candidat que l'IA ne peut pas noter retombe sur la formule, repli tracé.
const dependancesParDefaut: DependancesMatching = {
  chargerOffre: getOffre,
  prefiltrer: prefiltrerCandidatsPourOffre,
  get scoreur() {
    return process.env.ELITEJOB_CLASSEMENT === 'ia' ? creerScoreurCompatibiliteIA() : scoreurCompatibiliteSimule;
  },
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
  const scoreur = dependances.scoreur;
  const moteur = scoreur.moteur ?? 'formule';
  const resultats: ResultatMatching[] = [];
  for (const candidat of candidats) {
    try {
      resultats.push({ candidat, scoreCompatibilite: await scoreur.scorer(offre, candidat), moteur });
    } catch (erreur) {
      if (moteur !== 'ia' || !estAnalyseIAEnAttente(erreur)) throw erreur;
      resultats.push({
        candidat,
        scoreCompatibilite: await scoreurCompatibiliteSimule.scorer(offre, candidat),
        moteur: 'formule',
        repli: erreur instanceof ConsentementAnalyseIAAbsentError
          ? 'analyse IA non autorisée pour ce profil'
          : erreur instanceof TacheIAEnAttenteError && erreur.raison === 'reponse_insuffisante'
            ? 'réponse IA invalide (score absent ou hors de 0 à 100)'
            : 'IA indisponible',
      });
    }
  }
  const replis = resultats.filter((r) => r.repli).length;
  if (replis > 0) console.info(`[#10] classement : ${replis} profil(s) sur ${resultats.length} notés par la formule (repli)`);

  return resultats.sort((a, b) => b.scoreCompatibilite - a.scoreCompatibilite);
}
