// Comparaisons partagées par Agent #2 et Agent #3 pour croiser un document
// (diplôme, attestation) avec les données déclarées au CV. Chaque agent
// choisit lui-même quels champs comparer et quel `champCorrige` leur
// correspond — ces fonctions ne font que la comparaison brute.

// Tolérance non spécifiée par BACKEND_SPEC.md — choix raisonnable (~1 mois),
// à ajuster si besoin.
const TOLERANCE_JOURS_DATE = 31;

export function datesIncoherentes(
  a: Date,
  b: Date,
  toleranceJours: number = TOLERANCE_JOURS_DATE
): boolean {
  const ecartJours = Math.abs(a.getTime() - b.getTime()) / 86_400_000;
  return ecartJours > toleranceJours;
}

function normaliser(texte: string): string {
  return texte
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

export function textesIncoherents(a: string, b: string): boolean {
  return normaliser(a) !== normaliser(b);
}
