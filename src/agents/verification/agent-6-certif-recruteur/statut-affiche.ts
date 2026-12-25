import { normaliserTexte } from '../../../shared/normalisation';

// Statut d'une entreprise affiché par un site officiel (règle du fondateur, 25/12/2026, DT-066) :
// c'est le mot affiché qui décide, pas le site. « Inactif » ne bloque jamais : les impôts l'affichent
// souvent pour faire pression en cas d'impayé. Un terme clair de fin d'activité bloque. Un terme
// inconnu ne bloque pas : il est signalé à l'administrateur.
// Pour compléter une liste : ajouter le terme en minuscules et sans accents.

/** L'entreprise n'existe plus ou s'arrête : bloque la certification. */
export const TERMES_FIN_ACTIVITE: readonly string[] = [
  'radie', 'radiee', 'radies', 'radiees', 'radiation',
  'dissous', 'dissout', 'dissoute', 'dissolution',
  'liquidation', 'liquide', 'liquidee',
  'ferme', 'fermee', 'fermeture',
  'cessation', 'cesse', 'cessee', 'arret d activite', 'fin d activite',
  'cloture', 'cloturee', 'faillite',
];

/** Termes courants sans effet sur la certification, et qui n'ont pas à être signalés. */
export const TERMES_SANS_EFFET: readonly string[] = [
  'actif', 'active', 'inactif', 'inactive', 'en activite', 'en regle', 'a jour', 'valide',
  'immatricule', 'immatriculee', 'immatriculation', 'inscrit', 'inscrite', 'enregistre', 'enregistree',
];

export type ClasseStatut = 'fin_activite' | 'sans_effet' | 'inconnu';

const alternance = (termes: readonly string[]) => termes.map((t) => t.replace(/ /g, '\\s+')).join('|');
// « non radiée », « n'est pas en liquidation », « jamais dissoute » : le terme est nié. Seuls de petits
// mots peuvent séparer la négation du terme (« pas active, radiée » reste une radiation).
const NEGATION = String.raw`\b(?:non|pas|jamais|ni|aucune?|sans)(?:\s+(?:en|de|d|du|la|l|une?|ete|encore|fait|objet))*\s+`;
// « Radiée : non », « Date de cessation : néant ».
const REPONSE_NEGATIVE = String.raw`\s*:\s*(?:non|neant|aucune?)\b`;

const FIN = alternance(TERMES_FIN_ACTIVITE);
const FIN_NIEE = new RegExp(String.raw`${NEGATION}(?:${FIN})\b|\b(?:${FIN})${REPONSE_NEGATIVE}`, 'g');
const FIN_DITE = new RegExp(String.raw`\b(?:${FIN})\b`);
const SANS_EFFET = new RegExp(String.raw`\b(?:${alternance(TERMES_SANS_EFFET)})\b`);

export function classerStatut(statut: string): ClasseStatut {
  const t = (normaliserTexte(statut.replace(/['’_-]/g, ' ')) ?? '').replace(/\s+/g, ' ');
  const sansNegations = t.replace(FIN_NIEE, ' @ ');
  if (FIN_DITE.test(sansNegations)) return 'fin_activite';
  return sansNegations.includes('@') || SANS_EFFET.test(sansNegations) ? 'sans_effet' : 'inconnu';
}

// Termes sans autre sens possible sur une fiche (« ferme avicole », « savon liquide » sont des activités).
const FIN_SANS_AMBIGUITE = /\b(?:radie[es]*|radiation|dissou(?:s|t|te)|dissolution|liquidation|cessation|faillite)\b/;

/** Un passage de page parle d'une fin d'activité que l'IA n'a pas rapportée. */
export function mentionneFinActivite(passage: string): boolean {
  const t = (normaliserTexte(passage.replace(/['’_-]/g, ' ')) ?? '').replace(/\s+/g, ' ').replace(FIN_NIEE, ' @ ');
  return FIN_SANS_AMBIGUITE.test(t);
}
