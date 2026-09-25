export interface EnvoyeurMessageInterne {
  envoyer(candidatId: string, sujet: string, message: string): Promise<void>;
}

// Implémentation simulée : la messagerie interne (stockage, lecture par le
// candidat) n'est pas encore construite. Même logique d'implémentation
// incrémentale que pour l'email et le SMS.
// TODO : brancher la vraie messagerie interne.
export const envoyeurMessageInterneSimule: EnvoyeurMessageInterne = {
  async envoyer(candidatId, sujet, message) {
    console.log(`[Message interne simulé] à candidat ${candidatId} — ${sujet}\n${message}`);
  },
};
