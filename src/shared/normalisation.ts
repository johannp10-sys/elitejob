const ACCENTS_SOURCE = 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ';
const ACCENTS_CIBLE = 'aaaaaaceeeeiiiinooooouuuuyy';

// Miroir TypeScript de la fonction SQL fn_normaliser_texte (migration
// 20260925000000_matching.sql) : minuscules, accents retirés, espaces trimés et
// compactés. Un test vérifie que les deux implémentations donnent le même
// résultat.
export function normaliserTexte(texte: string | null | undefined): string | null {
  if (!texte) {
    return null;
  }

  let resultat = texte.toLowerCase();
  for (let i = 0; i < ACCENTS_SOURCE.length; i++) {
    resultat = resultat.split(ACCENTS_SOURCE[i]).join(ACCENTS_CIBLE[i]);
  }
  resultat = resultat.replace(/\s+/g, ' ').trim();

  return resultat === '' ? null : resultat;
}
