import { envoyeurEmailParDefaut } from '../../communication/agent-16-notification';

export interface EnvoyeurEmail {
  envoyer(email: string, message: string): Promise<void>;
}

export const SUJET_VERIFICATION_EMAIL = 'Confirmez votre adresse email Elite Job';

// Implémentation simulée, gardée pour les tests et le développement.
export const envoyeurEmailSimule: EnvoyeurEmail = {
  async envoyer(email, message) {
    console.log(`[Email simulé] à ${email} : ${message}`);
  },
};

// Envoi réel par Brevo (Agent #16, choisi le 17/12/2026) quand le serveur est réglé
// (BREVO_*) ; sinon simulé en développement, refusé en production.
export function envoyeurEmailNiveau1ParDefaut(): EnvoyeurEmail {
  const envoyeur = envoyeurEmailParDefaut();
  return { envoyer: (email, message) => envoyeur.envoyer(email, SUJET_VERIFICATION_EMAIL, message) };
}
