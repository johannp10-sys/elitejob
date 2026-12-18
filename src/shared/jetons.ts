import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ConfigurationManquanteError, estEnProduction } from './configuration';

// Jetons signés de la plateforme (HMAC-SHA256), sans base de données : un jeton dit pour quel
// candidat, pour quel usage et jusqu'à quand il vaut. Personne ne peut en fabriquer un sans le
// secret du serveur (ELITEJOB_SECRET_JETONS, 32 caractères au moins, défini par le fondateur).
// Premier usage (17/12/2026, DT-024) : le lien de dépôt des pièces envoyé au candidat.
// Sessions des espaces candidat et recruteur (18/12/2026, DT-040) : le jeton porte l'identifiant
// du compte (candidat ou recruteur) et vaut 12 heures.

// Console (18/12/2026, DT-043) : 'console-etape' (10 minutes, entre le code email et le code de
// l'application d'authentification) puis 'session-console' (2 heures).
export type UsageJeton =
  | 'depot-pieces'
  | 'desabonnement-marketing'
  | 'session-candidat'
  | 'session-recruteur'
  | 'console-etape'
  | 'session-console';

export class JetonInvalideError extends Error {}

const SECRET_MIN = 32;
let secretDeveloppement: Buffer | null = null;

function secret(): Buffer {
  const valeur = process.env.ELITEJOB_SECRET_JETONS?.trim();
  if (valeur) {
    if (valeur.length < SECRET_MIN) {
      throw new ConfigurationManquanteError(`ELITEJOB_SECRET_JETONS doit faire ${SECRET_MIN} caractères au moins`);
    }
    return Buffer.from(valeur, 'utf8');
  }
  if (estEnProduction()) throw new ConfigurationManquanteError('ELITEJOB_SECRET_JETONS doit être défini en production');
  // Développement : un secret au hasard, valable le temps du processus.
  secretDeveloppement ??= randomBytes(32);
  return secretDeveloppement;
}

function signature(charge: string): string {
  return createHmac('sha256', secret()).update(charge).digest('base64url');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function signerJeton(candidatId: string, usage: UsageJeton, expireLe: Date): string {
  if (!UUID.test(candidatId)) throw new JetonInvalideError('Identifiant de compte invalide');
  const charge = Buffer.from(JSON.stringify({ c: candidatId, u: usage, e: Math.floor(expireLe.getTime() / 1000) })).toString(
    'base64url'
  );
  return `${charge}.${signature(charge)}`;
}

/** Candidat du jeton ; JetonInvalideError s'il est faux, expiré ou d'un autre usage. */
export function verifierJeton(jeton: string, usage: UsageJeton, maintenant: Date = new Date()): string {
  const morceaux = jeton.split('.');
  if (morceaux.length !== 2) throw new JetonInvalideError('Lien invalide');
  const [charge, signe] = morceaux;
  const attendu = Buffer.from(signature(charge));
  const recu = Buffer.from(signe);
  if (attendu.length !== recu.length || !timingSafeEqual(attendu, recu)) throw new JetonInvalideError('Lien invalide');
  let contenu: { c?: unknown; u?: unknown; e?: unknown };
  try {
    contenu = JSON.parse(Buffer.from(charge, 'base64url').toString('utf8'));
  } catch {
    throw new JetonInvalideError('Lien invalide');
  }
  if (contenu.u !== usage || typeof contenu.c !== 'string' || !UUID.test(contenu.c) || typeof contenu.e !== 'number') {
    throw new JetonInvalideError('Lien invalide');
  }
  if (contenu.e * 1000 <= maintenant.getTime()) throw new JetonInvalideError('Lien expiré');
  return contenu.c;
}

/** Empreinte d'un code de connexion (HMAC du serveur) : la base ne garde jamais le code. */
export function empreinteCode(espace: string, email: string, code: string): string {
  return createHmac('sha256', secret()).update(`code-connexion:${espace}:${email.trim().toLowerCase()}:${code}`).digest('hex');
}

/** Clé de 32 octets dérivée du secret du serveur pour un usage donné (chiffrement des clés TOTP). */
export function cleDerivee(usage: string): Buffer {
  return createHmac('sha256', secret()).update(`cle-derivee:${usage}`).digest();
}
