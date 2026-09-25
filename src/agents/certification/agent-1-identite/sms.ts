export interface EnvoyeurSms {
  envoyer(telephone: string, message: string): Promise<void>;
}

// Implémentation simulée : aucun fournisseur SMS n'est encore choisi.
//
// TODO fournisseur réel : commencer par tester CinetPay SMS (même fournisseur
// déjà retenu comme candidat pour les paiements, cf. CLAUDE.md) ; si la
// délivrabilité vers CI/SN/ML/BF/NE n'est pas satisfaisante en pratique,
// essayer Twilio ou Infobip en alternative. C'est une décision fournisseur à
// valider avec de vrais envois — pas un choix technique tranché ici.
export const envoyeurSmsSimule: EnvoyeurSms = {
  async envoyer(telephone, message) {
    console.log(`[SMS simulé] à ${telephone} : ${message}`);
  },
};
