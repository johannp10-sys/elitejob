// Réglages lus dans l'environnement du serveur (jamais de valeur secrète dans le code).

/** Vrai sur le serveur de production : aucun envoi simulé n'y est permis. */
export function estEnProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

export class ConfigurationManquanteError extends Error {}

const URL_PUBLIQUE_DEVELOPPEMENT = 'https://elitejob.example';

/**
 * Adresse publique de la plateforme (liens envoyés par email), sans « / » final.
 * Variable ELITEJOB_URL_PUBLIQUE ; obligatoire en production, en https.
 */
export function urlPubliqueElitejob(): string {
  const valeur = process.env.ELITEJOB_URL_PUBLIQUE?.trim();
  if (!valeur) {
    if (estEnProduction()) throw new ConfigurationManquanteError('ELITEJOB_URL_PUBLIQUE doit être définie en production');
    return URL_PUBLIQUE_DEVELOPPEMENT;
  }
  const url = new URL(valeur);
  if (url.protocol !== 'https:') throw new ConfigurationManquanteError('ELITEJOB_URL_PUBLIQUE doit être en https');
  return url.origin;
}

/**
 * Plafond de dépense IA par jour, en dollars (variable ELITEJOB_PLAFOND_IA_JOUR_USD,
 * fixée par le fondateur). Absent ou invalide : pas de plafond.
 */
export function plafondIAJourUsd(env: Record<string, string | undefined> = process.env): number | null {
  const valeur = Number(env.ELITEJOB_PLAFOND_IA_JOUR_USD?.trim());
  return Number.isFinite(valeur) && valeur > 0 ? valeur : null;
}

/**
 * Adresse de l'API (fonction Lambda), sans « / » final : l'agrégateur y envoie ses notifications
 * de paiement. Variable ELITEJOB_URL_API, en https ; absente : null (paiement réel non branché).
 */
export function urlApiElitejob(env: Record<string, string | undefined> = process.env): string | null {
  const valeur = env.ELITEJOB_URL_API?.trim();
  if (!valeur) return null;
  const url = new URL(valeur);
  if (url.protocol !== 'https:') throw new ConfigurationManquanteError('ELITEJOB_URL_API doit être en https');
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}
