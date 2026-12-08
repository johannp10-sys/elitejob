import type { StatutPaiement } from '../agent-21-supabase';

// Interface d'agrégateur unique (DT-018). L'Agent #17 ne connaît que cette interface ;
// chaque agrégateur (démonstration, Chariow, plus tard CinetPay ou LigdiCash) est un
// adaptateur séparé. Changer d'agrégateur = écrire un adaptateur et changer un réglage
// en base (agrégateur actif du pays), sans toucher au reste.
// La plateforme n'encaisse jamais : l'agrégateur ouvre sa page de paiement (choix du
// moyen, numéro, code OTP), débite le client, puis notifie la plateforme.

export interface DemandePaiement {
  reference: string;
  montant: number;
  devise: string;
  description: string;
  moyenPaiement?: string;
}

export interface PaiementOuvert {
  /** Page de paiement de l'agrégateur, où le client choisit son moyen et valide avec son code. */
  urlPaiement: string;
}

/** Notification de l'agrégateur, déjà authentifiée par l'adaptateur. */
export interface NotificationPaiement {
  reference: string;
  statut: StatutPaiement;
  montant: number;
  devise: string;
  moyenPaiement?: string;
}

export interface Agregateur {
  /** Code de l'agrégateur, identique à `agregateurs.code` en base. */
  readonly code: string;
  ouvrirPaiement(demande: DemandePaiement): Promise<PaiementOuvert>;
  /**
   * Vérifie la signature d'une notification reçue (corps brut + en-têtes) et la traduit.
   * Renvoie null si la signature est absente ou invalide : la notification est alors ignorée.
   */
  verifierNotification(corpsBrut: string, entetes: Record<string, string | undefined>): NotificationPaiement | null;
  /** Statut d'un paiement interrogé chez l'agrégateur (relance quand une notification se perd). */
  lireStatut(reference: string): Promise<NotificationPaiement | null>;
}

export class AgregateurNonConfigure extends Error {
  constructor(code: string, raison: string) {
    super(`Agrégateur ${code} non configuré : ${raison}`);
    this.name = 'AgregateurNonConfigure';
  }
}
