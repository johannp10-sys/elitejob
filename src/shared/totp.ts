import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { cleDerivee } from './jetons';

// Double vérification de la console (DT-043) : codes à 6 chiffres d'une application
// d'authentification (Google Authenticator, Microsoft Authenticator…), norme TOTP (RFC 6238 :
// HMAC-SHA1, pas de 30 secondes). La clé est montrée une seule fois au membre (à saisir dans son
// application), puis gardée en base chiffrée par AES-256-GCM avec une clé dérivée du secret du
// serveur : ni la base ni un journal ne la voient en clair.

export const PAS_SECONDES = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(octets: Buffer): string {
  let bits = 0;
  let valeur = 0;
  let sortie = '';
  for (const o of octets) {
    valeur = (valeur << 8) | o;
    bits += 8;
    while (bits >= 5) {
      sortie += ALPHABET[(valeur >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) sortie += ALPHABET[(valeur << (5 - bits)) & 31];
  return sortie;
}

export function depuisBase32(texte: string): Buffer {
  const propre = texte.replace(/[\s=-]/g, '').toUpperCase();
  let bits = 0;
  let valeur = 0;
  const octets: number[] = [];
  for (const c of propre) {
    const i = ALPHABET.indexOf(c);
    if (i < 0) throw new Error('Clé TOTP invalide');
    valeur = (valeur << 5) | i;
    bits += 5;
    if (bits >= 8) {
      octets.push((valeur >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(octets);
}

/** Nouvelle clé (160 bits, en base 32, à saisir dans l'application). */
export function nouvelleCleTotp(): string {
  return base32(randomBytes(20));
}

export function pasCourant(maintenant: Date): number {
  return Math.floor(maintenant.getTime() / 1000 / PAS_SECONDES);
}

export function codeTotp(cle: string, pas: number): string {
  const compteur = Buffer.alloc(8);
  compteur.writeBigUInt64BE(BigInt(pas));
  const h = createHmac('sha1', depuisBase32(cle)).update(compteur).digest();
  const decalage = h[h.length - 1] & 15;
  const nombre = (h.readUInt32BE(decalage) & 0x7fffffff) % 1_000_000;
  return String(nombre).padStart(6, '0');
}

/**
 * Pas du code s'il est bon (un pas de décalage toléré de part et d'autre, horloge du
 * téléphone), sinon null. La base refuse ensuite un pas déjà utilisé (rejeu).
 */
export function verifierCodeTotp(cle: string, code: string, maintenant: Date): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const courant = pasCourant(maintenant);
  for (const pas of [courant, courant - 1, courant + 1]) {
    if (codeTotp(cle, pas) === code) return pas;
  }
  return null;
}

/** Adresse otpauth:// (que l'application peut lire) : émetteur « Elite Job », compte = email. */
export function adresseOtpauth(cle: string, email: string): string {
  const compte = encodeURIComponent(`Elite Job:${email}`);
  return `otpauth://totp/${compte}?secret=${cle}&issuer=${encodeURIComponent('Elite Job')}&digits=6&period=${PAS_SECONDES}`;
}

const USAGE_CLE = 'totp-console';

export function chiffrerCleTotp(cle: string): string {
  const iv = randomBytes(12);
  const chiffreur = createCipheriv('aes-256-gcm', cleDerivee(USAGE_CLE), iv);
  const corps = Buffer.concat([chiffreur.update(cle, 'utf8'), chiffreur.final()]);
  return ['v1', iv.toString('base64url'), corps.toString('base64url'), chiffreur.getAuthTag().toString('base64url')].join('.');
}

export function dechiffrerCleTotp(chiffre: string): string {
  const [version, iv, corps, etiquette] = chiffre.split('.');
  if (version !== 'v1' || !iv || !corps || !etiquette) throw new Error('Clé TOTP chiffrée illisible');
  const dechiffreur = createDecipheriv('aes-256-gcm', cleDerivee(USAGE_CLE), Buffer.from(iv, 'base64url'));
  dechiffreur.setAuthTag(Buffer.from(etiquette, 'base64url'));
  return Buffer.concat([dechiffreur.update(Buffer.from(corps, 'base64url')), dechiffreur.final()]).toString('utf8');
}
