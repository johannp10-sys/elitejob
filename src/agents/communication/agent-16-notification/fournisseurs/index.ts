import { ConfigurationManquanteError, estEnProduction } from '../../../../shared/configuration';
import { envoyeurEmailSimule, type EnvoyeurEmail } from '../email';
import { creerEnvoyeurEmailBrevo } from './brevo-email';
import { creerEnvoyeurSmsOrange, type EnvoyeurSmsReel } from './orange-sms';
import { envoyeurWhatsAppSimule, type EnvoyeurWhatsApp } from './whatsapp';

export * from './orange-sms';
export * from './brevo-email';
export * from './whatsapp';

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

// Code de vérification du téléphone (niveau 1 et changement de numéro) : WhatsApp, canal
// principal depuis le 21/12/2026 (décision du fondateur). Aucun fournisseur WhatsApp n'est
// encore branché (Meta Cloud API, compte à ouvrir) : simulé en développement, refusé en
// production. Le SMS (Orange) n'est plus utilisé par défaut pour ce code ; il reste disponible
// (envoyeurSmsParDefaut) pour une activation par pays depuis la console, à venir.
export function envoyeurCodeTelephoneParDefaut(): EnvoyeurWhatsApp {
  if (estEnProduction()) throw new ConfigurationManquanteError('Envoi du code par WhatsApp non configuré (Meta)');
  return envoyeurWhatsAppSimule;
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
