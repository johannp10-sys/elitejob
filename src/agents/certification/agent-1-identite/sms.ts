import {
  envoyeurCodeTelephoneParDefaut,
  envoyeurSmsSimule as simule,
} from '../../communication/agent-16-notification';

// Envoyeur du code de vérification du téléphone (numéro, texte du message).
export interface EnvoyeurSms {
  envoyer(telephone: string, message: string): Promise<void>;
}
export type EnvoyeurCodeTelephone = EnvoyeurSms;

export const envoyeurSmsSimule: EnvoyeurSms = simule;

// Depuis le 21/12/2026 (décision du fondateur), le code part par WhatsApp (Agent #16,
// Meta Cloud API, pas encore branché : simulé en développement, refusé en production).
// Le SMS par Orange reste une option du code, non branchée par défaut.
export function envoyeurCodeTelephoneNiveau1ParDefaut(): EnvoyeurCodeTelephone {
  return envoyeurCodeTelephoneParDefaut();
}
