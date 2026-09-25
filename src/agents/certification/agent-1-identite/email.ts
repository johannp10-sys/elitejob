export interface EnvoyeurEmail {
  envoyer(email: string, message: string): Promise<void>;
}

// Implémentation simulée : aucun fournisseur email n'est encore choisi.
// Même principe que sms.ts — abstraction prête, fournisseur réel à brancher
// plus tard sans toucher à la logique métier.
export const envoyeurEmailSimule: EnvoyeurEmail = {
  async envoyer(email, message) {
    console.log(`[Email simulé] à ${email} : ${message}`);
  },
};
