export interface EnvoyeurEmail {
  envoyer(email: string, sujet: string, message: string): Promise<void>;
}

// Implémentation simulée, gardée pour les tests et le développement. L'envoi réel passe par
// Brevo (fournisseurs/brevo-email.ts) dès que le serveur est réglé.
export const envoyeurEmailSimule: EnvoyeurEmail = {
  async envoyer(email, sujet, message) {
    console.log(`[Email simulé] à ${email} — ${sujet}\n${message}`);
  },
};
