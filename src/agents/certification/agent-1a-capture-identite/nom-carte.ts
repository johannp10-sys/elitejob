import { normaliserTexte } from '../../../shared/normalisation';

// Sur une pièce d'identité, une femme mariée porte « xx epse yyy » (xx = nom de jeune
// fille, yyy = nom de famille de l'époux). Marqueurs reconnus (fondateur, 25/09/2026) :
// « epse » et « epouse », casse et accents ignorés. « Mme » n'est jamais écrit sur la
// pièce : la civilité se confirme par la présence de ce marqueur.
const MARQUEURS = new Set(['epse', 'epouse']);

function mots(texte: string): string[] {
  return texte.split(/\s+/).filter((m) => m !== '');
}

function estMarqueur(mot: string): boolean {
  return MARQUEURS.has(normaliserTexte(mot.replace(/[.,;:]/g, '')) ?? '');
}

export interface NomCarte {
  nomNaissance: string; // mots avant le marqueur (ou toute la ligne s'il n'y en a pas)
  nomEpoux?: string; // mots après le marqueur
  mentionEpouse: boolean;
}

// Décompose la ligne du nom telle que lue sur la pièce (OCR).
export function decomposerNomCarte(nomCarte: string): NomCarte {
  const liste = mots(nomCarte);
  const indice = liste.findIndex(estMarqueur);

  if (indice === -1) {
    return { nomNaissance: liste.join(' '), mentionEpouse: false };
  }
  const apres = liste.slice(indice + 1).join(' ');
  return {
    nomNaissance: liste.slice(0, indice).join(' '),
    nomEpoux: apres === '' ? undefined : apres,
    mentionEpouse: true,
  };
}

export interface DecompositionMme {
  nomJeuneFille: string;
  nomEpoux: string;
  prenoms: string;
}

// Suggestion pour le formulaire d'inscription d'une « Mme » : la candidate tape son nom
// complet dans l'ordre de la carte (« OUEDRAOGO epse KABORE Safiatou ») ; le système
// propose la décomposition et lui demande de la CONFIRMER ou de la corriger (nom de
// l'époux en plusieurs mots, prénoms placés autrement…). La suggestion prend le premier
// mot après le marqueur comme nom de l'époux. Retourne null si aucun marqueur.
export function suggererDecompositionMme(nomComplet: string): DecompositionMme | null {
  const liste = mots(nomComplet);
  const indice = liste.findIndex(estMarqueur);
  if (indice <= 0 || indice >= liste.length - 1) {
    return null;
  }

  return {
    nomJeuneFille: liste.slice(0, indice).join(' '),
    nomEpoux: liste[indice + 1],
    prenoms: liste.slice(indice + 2).join(' '),
  };
}
