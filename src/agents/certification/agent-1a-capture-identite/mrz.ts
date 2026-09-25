// Analyse de la MRZ (zone de lecture automatique, ICAO 9303) avec contrôle des
// chiffres de vérification. Formats gérés : TD3 (passeport, 2 lignes de 44) et TD1
// (carte d'identité, 3 lignes de 30). TD2 (2 × 36) non géré. Limite : un numéro de
// document de plus de 9 caractères (débordement sur le champ facultatif) n'est pas géré.

export interface MrzAnalysee {
  format: 'TD1' | 'TD3';
  typeDocument: string;
  paysEmetteur: string; // code ICAO alpha-3
  numeroDocument: string;
  nom: string;
  prenoms: string;
  nationalite: string; // code ICAO alpha-3
  dateNaissance: Date;
  sexe: 'F' | 'M' | null;
  dateExpiration: Date;
  controlesValides: boolean;
  controlesEchoues: string[];
}

const POIDS = [7, 3, 1];

function valeur(c: string): number {
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'A' && c <= 'Z') return c.charCodeAt(0) - 55;
  if (c === '<') return 0;
  return Number.NaN;
}

// Chiffre de contrôle ICAO : somme pondérée (7, 3, 1) modulo 10 ; -1 si caractère invalide.
export function chiffreControle(champ: string): number {
  let somme = 0;
  for (let i = 0; i < champ.length; i++) {
    const v = valeur(champ[i]);
    if (Number.isNaN(v)) return -1;
    somme += v * POIDS[i % 3];
  }
  return somme % 10;
}

function controleOk(champ: string, chiffre: string): boolean {
  return String(chiffreControle(champ)) === chiffre;
}

function nettoyer(texte: string): string {
  return texte.replace(/</g, ' ').replace(/\s+/g, ' ').trim();
}

function separerNoms(zone: string): { nom: string; prenoms: string } {
  const separateur = zone.indexOf('<<');
  if (separateur === -1) return { nom: nettoyer(zone), prenoms: '' };
  return { nom: nettoyer(zone.slice(0, separateur)), prenoms: nettoyer(zone.slice(separateur + 2)) };
}

function dateMrz(aammjj: string, siecle: 'naissance' | 'expiration', maintenant: Date): Date | null {
  if (!/^\d{6}$/.test(aammjj)) return null;
  const yy = Number(aammjj.slice(0, 2));
  const mois = Number(aammjj.slice(2, 4));
  const jour = Number(aammjj.slice(4, 6));
  if (mois < 1 || mois > 12 || jour < 1 || jour > 31) return null;

  const yyActuel = maintenant.getUTCFullYear() % 100;
  const annee = siecle === 'expiration' ? 2000 + yy : yy > yyActuel ? 1900 + yy : 2000 + yy;
  return new Date(Date.UTC(annee, mois - 1, jour));
}

function sexe(c: string): 'F' | 'M' | null {
  return c === 'F' || c === 'M' ? c : null;
}

export function analyserMrz(lignesBrutes: string[], maintenant: Date = new Date()): MrzAnalysee | null {
  const lignes = lignesBrutes.map((l) => l.toUpperCase().replace(/\s+/g, ''));

  if (lignes.length === 2 && lignes.every((l) => l.length === 44)) {
    return analyserTd3(lignes[0], lignes[1], maintenant);
  }
  if (lignes.length === 3 && lignes.every((l) => l.length === 30)) {
    return analyserTd1(lignes[0], lignes[1], lignes[2], maintenant);
  }
  return null;
}

function analyserTd3(l1: string, l2: string, maintenant: Date): MrzAnalysee | null {
  const naissance = dateMrz(l2.slice(13, 19), 'naissance', maintenant);
  const expiration = dateMrz(l2.slice(21, 27), 'expiration', maintenant);
  if (!naissance || !expiration) return null;

  const echoues: string[] = [];
  if (!controleOk(l2.slice(0, 9), l2[9])) echoues.push('numéro de document');
  if (!controleOk(l2.slice(13, 19), l2[19])) echoues.push('date de naissance');
  if (!controleOk(l2.slice(21, 27), l2[27])) echoues.push("date d'expiration");
  const facultatif = l2.slice(28, 42);
  if (!/^<*$/.test(facultatif) && !controleOk(facultatif, l2[42])) echoues.push('champ facultatif');
  if (!controleOk(l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 43), l2[43])) echoues.push('contrôle général');

  const { nom, prenoms } = separerNoms(l1.slice(5));
  return {
    format: 'TD3',
    typeDocument: nettoyer(l1.slice(0, 2)),
    paysEmetteur: l1.slice(2, 5).replace(/</g, ''),
    numeroDocument: l2.slice(0, 9).replace(/</g, ''),
    nom,
    prenoms,
    nationalite: l2.slice(10, 13).replace(/</g, ''),
    dateNaissance: naissance,
    sexe: sexe(l2[20]),
    dateExpiration: expiration,
    controlesValides: echoues.length === 0,
    controlesEchoues: echoues,
  };
}

function analyserTd1(l1: string, l2: string, l3: string, maintenant: Date): MrzAnalysee | null {
  const naissance = dateMrz(l2.slice(0, 6), 'naissance', maintenant);
  const expiration = dateMrz(l2.slice(8, 14), 'expiration', maintenant);
  if (!naissance || !expiration) return null;

  const echoues: string[] = [];
  if (!controleOk(l1.slice(5, 14), l1[14])) echoues.push('numéro de document');
  if (!controleOk(l2.slice(0, 6), l2[6])) echoues.push('date de naissance');
  if (!controleOk(l2.slice(8, 14), l2[14])) echoues.push("date d'expiration");
  if (!controleOk(l1.slice(5, 30) + l2.slice(0, 7) + l2.slice(8, 15) + l2.slice(18, 29), l2[29])) {
    echoues.push('contrôle général');
  }

  const { nom, prenoms } = separerNoms(l3);
  return {
    format: 'TD1',
    typeDocument: nettoyer(l1.slice(0, 2)),
    paysEmetteur: l1.slice(2, 5).replace(/</g, ''),
    numeroDocument: l1.slice(5, 14).replace(/</g, ''),
    nom,
    prenoms,
    nationalite: l2.slice(15, 18).replace(/</g, ''),
    dateNaissance: naissance,
    sexe: sexe(l2[7]),
    dateExpiration: expiration,
    controlesValides: echoues.length === 0,
    controlesEchoues: echoues,
  };
}
