// Coordonnées (courriels, téléphones, liens) masquées avant l'envoi d'un CV à l'IA quand
// elles sont inutiles à la tâche : analyse multi-CV (I3, audit du 19/12/2026) et extraction
// des compétences par l'Agent #8a (A1, contrôle des agents du 20/12/2026). Les dates restent.
/** Remplace courriels, liens et numéros de téléphone par « [coordonnée masquée] ». */
export function masquerCoordonneesCv(texte: string): string {
  return texte
    .replace(/[\p{L}\p{N}_.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}/gu, '[coordonnée masquée]')
    // Indicatif entre parenthèses : « (+225) 07 07 … », « (00226) 70… ».
    .replace(/\(\s*(?:\+|00)\d{1,3}\s*\)[\s.-]?(?:\d[\s.-]?){7,10}\d/g, '[coordonnée masquée]')
    .replace(/https?:\/\/\S+|www\.\S+|(?:linkedin|facebook|twitter|instagram)\.com\/\S*/gi, '[coordonnée masquée]')
    .replace(/(?:\+|\b00)\d{1,3}[\s.-]?(?:\d[\s.-]?){7,12}\d/g, '[coordonnée masquée]')
    .replace(/\b\d{2}(?:[\s.-]\d{2}){3,4}\b/g, '[coordonnée masquée]')
    .replace(/\b0\d{9}\b/g, '[coordonnée masquée]')
    // Groupes de 2 ou 3 chiffres sans indicatif : « 77 123 45 67 » (Sénégal), « 70 12 34 56 ».
    .replace(/\b\d{2,3}(?:[\s.-]\d{2,3}){3,4}\b/g, '[coordonnée masquée]')
    // 8 ou 9 chiffres collés sans indicatif : « 70123456 », « 771234567 ».
    .replace(/\b\d{8,9}\b/g, '[coordonnée masquée]');
}


// Nom et adresse masqués avant l'envoi d'un CV à l'IA par l'Agent #8a (contrôle des agents du
// 20/12/2026) : ils sont inutiles à l'extraction du parcours et des compétences. Le nom vient
// de l'inscription (nom, prénoms, nom complet, nom d'épouse). Une adresse écrite sans
// intitulé (« Abidjan, Cocody » seul sur une ligne) n'est pas reconnue.

const NOM_MASQUE = '[nom masqué]';
const ADRESSE_MASQUEE = '[adresse masquée]';

// Petits mots des noms composés (« De Souza », « Da Silva », « Le Gall ») : masqués seulement
// collés à un autre mot du nom, sinon « Gestion de projet » perdrait son « de ».
const PARTICULES = new Set([
  'de', 'da', 'das', 'do', 'dos', 'du', 'des', 'di', 'del', 'della', 'le', 'la', 'les', 'el', 'al',
  'van', 'von', 'der', 'den', 'ben', 'bin', 'ibn', 'ould', 'mc', 'mac', 'st', 'ste',
]);

function sansAccents(mot: string): string {
  return mot.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export interface MasquageIdentite {
  texte: string;
  /** Remet les mots masqués (« [nom masqué 1] ») dans un texte rendu par l'IA (employeur, école). */
  restaurer: (t: string) => string;
}

/**
 * Masque le nom du candidat, chaque mot distinct devenant « [nom masqué N] ». Un mot de 3 lettres
 * ou plus est toujours masqué ; un mot de 2 lettres (« Ba », « Sy ») ou une particule seulement
 * à côté d'un autre mot du nom. Accents et casse ignorés.
 */
export function masquerIdentiteCvReversible(texte: string, noms: (string | null | undefined)[]): MasquageIdentite {
  const motsNom = new Set(
    noms
      .flatMap((n) => (n ?? '').split(/[\s'’\-.,]+/))
      .map(sansAccents)
      .filter((m) => m.length >= 2)
  );
  const originaux: string[] = [];
  const restaurer = (t: string) =>
    t.replace(/\[nom masqué (\d+)\]/g, (tout, n: string) => originaux[Number(n) - 1] ?? tout);
  if (motsNom.size === 0) return { texte, restaurer };

  const mots = [...texte.normalize('NFC').matchAll(/[\p{L}\p{M}]+/gu)].map((m) => ({
    mot: m[0],
    debut: m.index ?? 0,
    fin: (m.index ?? 0) + m[0].length,
    norme: sansAccents(m[0]),
  }));
  const source = texte.normalize('NFC');
  const fort = (i: number) => {
    const m = mots[i];
    return m !== undefined && motsNom.has(m.norme) && m.norme.length >= 3 && !PARTICULES.has(m.norme);
  };
  const colle = (a: number, b: number) => /^[\s'’-]{1,3}$/.test(source.slice(mots[a].fin, mots[b].debut));
  const masquer = mots.map((m, i) => {
    if (!motsNom.has(m.norme)) return false;
    if (fort(i)) return true;
    return (i > 0 && fort(i - 1) && colle(i - 1, i)) || (i + 1 < mots.length && fort(i + 1) && colle(i, i + 1));
  });

  const numeros = new Map<string, number>();
  let sortie = '';
  let curseur = 0;
  mots.forEach((m, i) => {
    if (!masquer[i]) return;
    let n = numeros.get(m.norme);
    if (n === undefined) {
      originaux.push(m.mot);
      n = originaux.length;
      numeros.set(m.norme, n);
    }
    sortie += source.slice(curseur, m.debut) + `[nom masqué ${n}]`;
    curseur = m.fin;
  });
  return { texte: sortie + source.slice(curseur), restaurer };
}

/** Remplace le nom du candidat par « [nom masqué] » (sans retour possible). */
export function masquerIdentiteCv(texte: string, noms: (string | null | undefined)[]): string {
  return masquerIdentiteCvReversible(texte, noms).texte.replace(/\[nom masqué \d+\]/g, NOM_MASQUE);
}

// Intitulé d'adresse en début de ligne ou après un séparateur (« Tél : … | Adresse : … »).
const DEBUT = String.raw`(^|[|•·;])([ \t]*(?:[-*][ \t]*)?)`;
const INTITULES = String.raw`(?:adresse(?:[ \t]+(?:postale|g[ée]ographique|physique|personnelle))?|domicile|r[ée]sidence|lieu[ \t]+de[ \t]+r[ée]sidence|ville[ \t]+de[ \t]+r[ée]sidence|quartier)`;

/** Remplace les lignes d'adresse (« Adresse : … », « Domicile - … », « Résidant à … ») et les boîtes postales. */
export function masquerAdresseCv(texte: string): string {
  return texte
    .normalize('NFC')
    // Jusqu'au prochain séparateur ou à la fin de la ligne.
    .replace(new RegExp(`${DEBUT}${INTITULES}[ \\t]*[:\\-–][^\\n|•·;]*`, 'gimu'), `$1$2${ADRESSE_MASQUEE}`)
    .replace(new RegExp(`${DEBUT}(?:r[ée]sidant|demeurant|domicili[ée]e?|habitant)[ \\t]+(?:à|a|au)[ \\t][^\\n|•·;]*`, 'gimu'), `$1$2${ADRESSE_MASQUEE}`)
    // Boîtes postales : « 01 BP 1234 », « B.P. 1234 », « BP : 1234 », « BP 567 », « Boîte postale 567 ».
    // « BP » suivi d'une année (employeur, « BP 2015-2018 ») n'est pas touché.
    .replace(
      /(?:\b\d{2}[ \t]+B\.?[ \t]?P\.?|\bB\.[ \t]?P\.?|\bBP[ \t]*(?::|n°)|\bbo[iî]te[ \t]+postale)[ \t]*(?:n°[ \t]*)?\d{1,6}\b/giu,
      ADRESSE_MASQUEE
    )
    .replace(/\bBP[ \t]+(?!(?:19|20)\d{2}\b)\d{1,6}\b/gu, ADRESSE_MASQUEE);
}
