import type { Agregateur, NotificationPaiement, PaiementOuvert } from './agregateur';
import { AgregateurNonConfigure } from './agregateur';

// Adaptateur Chariow (agrégateur du MVP, DT-018) : COQUILLE volontaire.
// Rien n'est supposé sur l'API : avant de le coder, confirmer dans la documentation officielle
// ou auprès du support (DT-018) :
//  - montant variable défini par l'API (delta de palier, panier de plusieurs services) ;
//  - mécanisme de signature des webhooks (en-tête, algorithme) ;
//  - environnement de test, frais, pays et moyens de paiement couverts, devises ;
//  - lecture du statut d'un paiement et export des relevés et versements.
// Les clés vont dans le coffre de secrets AWS, jamais dans le code ni le dépôt.

const RAISON = 'API à confirmer (montant variable, signature des webhooks, environnement de test) : voir DT-018';

export class AgregateurChariow implements Agregateur {
  readonly code = 'chariow';

  async ouvrirPaiement(): Promise<PaiementOuvert> {
    throw new AgregateurNonConfigure(this.code, RAISON);
  }

  verifierNotification(): NotificationPaiement | null {
    // Tant que la signature n'est pas documentée, aucune notification n'est acceptée.
    return null;
  }

  async lireStatut(): Promise<NotificationPaiement | null> {
    throw new AgregateurNonConfigure(this.code, RAISON);
  }
}
