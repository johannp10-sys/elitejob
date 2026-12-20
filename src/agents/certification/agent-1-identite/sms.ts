import { envoyeurSmsParDefaut, envoyeurSmsSimule as simule } from '../../communication/agent-16-notification';

export interface EnvoyeurSms {
  envoyer(telephone: string, message: string): Promise<void>;
}

// Envoi réel par l'API SMS d'Orange (Agent #16, choisi le 17/12/2026) quand le serveur est
// réglé (ORANGE_SMS_*) ; sinon simulé en développement, refusé en production.
export const envoyeurSmsSimule: EnvoyeurSms = simule;

export function envoyeurSmsNiveau1ParDefaut(): EnvoyeurSms {
  return envoyeurSmsParDefaut();
}
