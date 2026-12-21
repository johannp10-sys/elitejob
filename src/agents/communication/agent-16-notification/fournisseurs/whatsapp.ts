import type { EnvoyeurSmsReel } from './orange-sms';

// Code de vérification du téléphone par WhatsApp (décision du fondateur, 21/12/2026) :
// WhatsApp remplace le SMS comme canal principal, parce que l'API SMS d'Orange ne joint que
// les abonnés Orange. Fournisseur retenu : l'API Cloud de Meta (modèle de message
// « authentification »). Aucun compte ni clé Meta n'existe encore : seul ce point d'entrée
// est en place. Tant qu'il n'est pas branché, l'envoi est simulé en développement et refusé
// en production (fournisseurs/index.ts), comme pour les autres fournisseurs non réglés.
//
// Le SMS (orange-sms.ts) reste dans le code comme option, non branché par défaut ; son
// activation pays par pays depuis la console administrateur est prévue (non codée).
//
// Même forme que l'envoyeur SMS (numéro, texte du message) : l'adaptateur Meta, quand il sera
// écrit, enverra le modèle d'authentification avec le code contenu dans le message.
export type EnvoyeurWhatsApp = EnvoyeurSmsReel;

export const envoyeurWhatsAppSimule: EnvoyeurWhatsApp = {
  async envoyer(telephone, message) {
    console.log(`[WhatsApp simulé] à ${telephone} : ${message}`);
  },
};
