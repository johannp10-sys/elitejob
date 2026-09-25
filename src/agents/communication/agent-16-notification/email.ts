export interface EnvoyeurEmail {
  envoyer(email: string, sujet: string, message: string): Promise<void>;
}

// Implémentation simulée : Agent #16 n'est pas encore construit dans son
// ensemble, et aucun fournisseur email n'est choisi. Même logique
// d'implémentation incrémentale que pour Agent #22 (DeepSeek) ou le SMS
// d'Agent #1 : le bouchon permet d'avancer sur la logique métier (DT-006)
// sans attendre ces décisions.
export const envoyeurEmailSimule: EnvoyeurEmail = {
  async envoyer(email, sujet, message) {
    console.log(`[Email simulé] à ${email} — ${sujet}\n${message}`);
  },
};
