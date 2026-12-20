import type { DocumentSoumis, ResultatVerificationNiveau } from '../types';
import { DUREE_SUSPENSION_MS } from '../constants';
import { lireOuAttendre } from '../attente-ia';
import { normaliserTexte } from '../../../shared/normalisation';
import {
  VerificateurCasier,
  verificateurCasierSimule,
  type IdentiteExtraite,
} from './verificateur-casier';

export type {
  VerificateurCasier,
  LectureIdentiteCasier,
  LectureContenuCasier,
  IdentiteExtraite,
} from './verificateur-casier';
export { verificateurCasierSimule, creerVerificateurCasierSimule } from './verificateur-casier';

// Identité de la CNI déjà validée par Agent #1 (référence du croisement).
export interface IdentiteReference {
  nom: string;
  prenoms: string;
  dateNaissance: Date;
  lieuNaissance: string;
}

// Compare noms/prénoms : minuscules, sans accents, tirets et apostrophes traités
// comme des espaces, ordre des prénoms indifférent.
function jetons(texte: string | undefined): string {
  const normalise = normaliserTexte((texte ?? '').replace(/[-'’]/g, ' '));
  return normalise ? normalise.split(' ').sort().join(' ') : '';
}

// Lieu de naissance : même normalisation, mais l'ordre des mots compte.
function lieuNormalise(texte: string | undefined): string {
  return normaliserTexte((texte ?? '').replace(/[-'’]/g, ' ')) ?? '';
}

function jourIso(d: Date | undefined): string {
  return d ? d.toISOString().slice(0, 10) : '';
}

export function comparerIdentites(
  reference: IdentiteReference,
  casier: IdentiteExtraite | undefined
): { correspond: boolean; champsDifferents: string[] } {
  const champsDifferents: string[] = [];

  // Un champ absent du casier ne peut pas être confirmé : il compte comme différent.
  if (!casier?.nom || jetons(casier.nom) !== jetons(reference.nom)) champsDifferents.push('nom');
  if (!casier?.prenoms || jetons(casier.prenoms) !== jetons(reference.prenoms)) champsDifferents.push('prénoms');
  if (!casier?.dateNaissance || jourIso(casier.dateNaissance) !== jourIso(reference.dateNaissance)) {
    champsDifferents.push('date de naissance');
  }
  if (!casier?.lieuNaissance || lieuNormalise(casier.lieuNaissance) !== lieuNormalise(reference.lieuNaissance)) {
    champsDifferents.push('lieu de naissance');
  }

  return { correspond: champsDifferents.length === 0, champsDifferents };
}

// Agent #4 — casier judiciaire (niveau 4). DT-013 / DT-014, deux étapes dans cet ordre :
//
// ÉTAPE 1 — identité, AVANT tout examen du contenu : nom, prénoms, date et lieu
//   de naissance du casier croisés avec la CNI validée par Agent #1. Si l'identité
//   ne correspond pas (ou document illisible / suspect) : `suspendu` — c'est le
//   SEUL moment où une resoumission est autorisée. Le contenu n'est pas lu.
// ÉTAPE 2 — contenu, seulement si l'identité est confirmée ; plus aucune
//   resoumission possible : casier vierge -> `valide` ; toute mention
//   (contravention, délit ou crime, sans distinction) -> `rejete`, définitif.
//
// Sans CNI de référence : `en_attente`, rien n'est lu — on ne lit pas un casier
// qu'on ne peut pas rattacher à une identité.
export async function verifierIntegrite(
  documentCasier: DocumentSoumis,
  identiteReference: IdentiteReference | null,
  verificateur: VerificateurCasier = verificateurCasierSimule
): Promise<ResultatVerificationNiveau> {
  if (!identiteReference) {
    return {
      niveau: 4,
      statut: 'en_attente',
      motifBlocage: "Vérification d'identité impossible : CNI validée non disponible",
    };
  }

  const resoumissionPossible = (motif: string): ResultatVerificationNiveau => ({
    niveau: 4,
    statut: 'suspendu',
    motifBlocage: motif,
    suspenduJusquA: new Date(Date.now() + DUREE_SUSPENSION_MS),
    corrigible: false,
  });

  // Étape 1 — identité.
  // Lecture IA impossible pour l'instant : en attente, la resoumission n'est pas consommée.
  const lectureIdentite = await lireOuAttendre(4, () => verificateur.lireIdentite(documentCasier));
  if (!lectureIdentite.ok) return lectureIdentite.resultat;
  const lecture = lectureIdentite.valeur;
  if (!lecture.lisible) {
    return resoumissionPossible(lecture.motif ?? 'Casier judiciaire illisible');
  }
  if (lecture.suspicionFalsification) {
    return resoumissionPossible(lecture.motif ?? 'Indices de falsification');
  }
  const identite = comparerIdentites(identiteReference, lecture.identite);
  if (!identite.correspond) {
    return resoumissionPossible(
      `Identité du casier différente de la CNI validée (${identite.champsDifferents.join(', ')})`
    );
  }

  // Étape 2 — contenu. À partir d'ici, plus aucune resoumission possible.
  const lectureContenu = await lireOuAttendre(4, () => verificateur.lireContenu(documentCasier));
  if (!lectureContenu.ok) return lectureContenu.resultat;
  const contenu = lectureContenu.valeur;
  if (!contenu.lisible) {
    // Échec de lecture technique, pas une décision : vérification à relancer
    // sur le même document (pas une resoumission du candidat).
    return {
      niveau: 4,
      statut: 'en_attente',
      motifBlocage: 'Lecture du contenu du casier non concluante — vérification à relancer',
    };
  }
  if (contenu.mentionAuCasier) {
    return {
      niveau: 4,
      statut: 'rejete',
      motifBlocage: 'Casier judiciaire non vierge : rejet définitif, aucune resoumission possible',
    };
  }

  return { niveau: 4, statut: 'valide' };
}

// "Jamais après" : un niveau 4 rejeté ne doit plus jamais être réexaminé, même si
// un nouveau casier est envoyé. Utilisé par Agent #23 avant tout appel.
export function niveau4DefinitivementRejete(
  niveaux: Array<{ niveau: number; statut: string }>
): boolean {
  return niveaux.some((n) => n.niveau === 4 && n.statut === 'rejete');
}
