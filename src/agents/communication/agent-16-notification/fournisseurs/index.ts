import { ConfigurationManquanteError, estEnProduction } from '../../../../shared/configuration';
import { envoyeurEmailSimule, type EnvoyeurEmail } from '../email';
import { creerEnvoyeurEmailBrevo } from './brevo-email';
import { creerEnvoyeurSmsOrange, type EnvoyeurSmsReel } from './orange-sms';

export * from './orange-sms';
export * from './brevo-email';

// Choix du fournisseur à partir de l'environnement du serveur. Sans réglage : envoi simulé
// (affiché dans la console) en développement, et refus net en production, pour ne jamais
// faire croire qu'un code est parti alors qu'il n'a été envoyé nulle part.
//
// SMS (Orange) : ORANGE_SMS_CLIENT_ID, ORANGE_SMS_CLIENT_SECRET, ORANGE_SMS_INDICATIFS
//   (ex. « 226,225 »), ORANGE_SMS_NOM_EXPEDITEUR (facultatif, une fois validé par Orange).
// Email (Brevo) : BREVO_API_KEY, BREVO_EXPEDITEUR_EMAIL, BREVO_EXPEDITEUR_NOM (facultatif).

export const envoyeurSmsSimule: EnvoyeurSmsReel = {
  async envoyer(telephone, message) {
    console.log(`[SMS simulé] à ${telephone} : ${message}`);
  },
};

function lire(nom: string): string | undefined {
  const v = process.env[nom]?.trim();
  return v ? v : undefined;
}

export function envoyeurSmsParDefaut(fetchImpl: typeof fetch = fetch): EnvoyeurSmsReel {
  const clientId = lire('ORANGE_SMS_CLIENT_ID');
  const clientSecret = lire('ORANGE_SMS_CLIENT_SECRET');
  const indicatifs = lire('ORANGE_SMS_INDICATIFS');
  if (clientId && clientSecret && indicatifs) {
    return creerEnvoyeurSmsOrange(
      { clientId, clientSecret, indicatifs: indicatifs.split(','), nomExpediteur: lire('ORANGE_SMS_NOM_EXPEDITEUR') },
      fetchImpl
    );
  }
  if (estEnProduction()) throw new ConfigurationManquanteError('Envoi de SMS non configuré (Orange)');
  return envoyeurSmsSimule;
}

export function envoyeurEmailParDefaut(fetchImpl: typeof fetch = fetch): EnvoyeurEmail {
  const cleApi = lire('BREVO_API_KEY');
  const expediteurEmail = lire('BREVO_EXPEDITEUR_EMAIL');
  if (cleApi && expediteurEmail) {
    return creerEnvoyeurEmailBrevo(
      { cleApi, expediteurEmail, expediteurNom: lire('BREVO_EXPEDITEUR_NOM') ?? 'Elite Job' },
      fetchImpl
    );
  }
  if (estEnProduction()) throw new ConfigurationManquanteError("Envoi d'emails non configuré (Brevo)");
  return envoyeurEmailSimule;
}
