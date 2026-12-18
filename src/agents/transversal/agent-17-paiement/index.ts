import type { Facture, LigneDemandee, StatutCommande, StatutPaiement } from '../agent-21-supabase';
import { AgregateurNonConfigure } from './agregateur';
import type { Agregateur, NotificationPaiement } from './agregateur';

// Agent #17 — Paiement.
// 1. Le client (candidat ou recruteur inscrit) choisit ses services : l'Agent #17 fait calculer la
//    facture par la base (prix lus dans la grille, palier en delta) et l'affiche.
// 2. Le client valide son panier : l'agrégateur actif du pays ouvre sa page de paiement.
// 3. L'agrégateur notifie la plateforme : la notification est authentifiée (signature), puis la
//    base confirme la commande et active chaque service. Rien n'est activé sans cette confirmation.
// La plateforme n'encaisse jamais ; l'agrégateur verse plus tard, par lots (rapprochement).
// Avoirs (DT-021) : la base déduit d'office les avoirs du client à la facture. S'ils couvrent
// tout, la commande est réglée sans l'agrégateur et les services sont déjà actifs ; sinon le
// client paie le complément (montantTotal) chez l'agrégateur.

export type { Agregateur, AvisPaiement, DemandePaiement, NotificationPaiement, PaiementOuvert } from './agregateur';
export { AgregateurNonConfigure } from './agregateur';
export { AgregateurSimule, ENTETE_SIGNATURE } from './adaptateur-simule';
export { AgregateurPayDunya, agregateursDuServeur } from './adaptateur-paydunya';
export type { ConfigurationPayDunya } from './adaptateur-paydunya';

/** Accès base nécessaires à l'Agent #17 (fournis par l'Agent #21 en production, simulés en test). */
export interface DepotPaiements {
  creerCommande(input: { candidatId?: string; entrepriseId?: string; lignes: LigneDemandee[]; moyenPaiement?: string }): Promise<string>;
  lireCommande(commandeId: string): Promise<Facture>;
  confirmerPaiement(input: {
    agregateur: string; reference: string; statut: StatutPaiement; montant: number; devise: string; moyenPaiement?: string;
  }): Promise<StatutCommande>;
}

export interface DependancesPaiement {
  depot: DepotPaiements;
  /** Adaptateurs disponibles, par code (`agregateurs.code`). */
  agregateurs: Record<string, Agregateur>;
}

export class NotificationRejetee extends Error {
  constructor(raison: string) {
    super(`Notification de paiement rejetée : ${raison}`);
    this.name = 'NotificationRejetee';
  }
}

/**
 * L'agrégateur n'a pas pu répondre (réseau, service indisponible) : rien n'est décidé.
 * La route du webhook répond par une erreur temporaire pour que l'agrégateur renvoie sa notification.
 */
export class StatutIndisponible extends Error {
  constructor(code: string, cause: unknown) {
    super(`Statut indisponible chez l'agrégateur ${code}`, { cause });
    this.name = 'StatutIndisponible';
  }
}

function adaptateur(deps: DependancesPaiement, code: string): Agregateur {
  const a = deps.agregateurs[code];
  if (!a) {
    throw new AgregateurNonConfigure(code, 'aucun adaptateur dans le code');
  }
  return a;
}

/** Étape 1 : facture calculée par la base, à présenter au client avant validation. */
export async function preparerFacture(
  deps: DependancesPaiement,
  input: { candidatId?: string; entrepriseId?: string; lignes: LigneDemandee[]; moyenPaiement?: string }
): Promise<Facture> {
  if ((input.candidatId === undefined) === (input.entrepriseId === undefined)) {
    throw new Error('Une commande concerne un candidat OU une entreprise');
  }
  const id = await deps.depot.creerCommande(input);
  return deps.depot.lireCommande(id);
}

/** Étape 2 : le client valide son panier ; l'agrégateur ouvre sa page de paiement. */
export async function ouvrirPaiement(
  deps: DependancesPaiement,
  facture: Facture,
  moyenPaiement?: string,
  espace?: 'candidat' | 'recruteur'
): Promise<{ urlPaiement: string }> {
  if (facture.montantTotal === 0) {
    throw new Error(`La commande ${facture.referencePaiement} est entièrement réglée par avoir : rien à payer`);
  }
  if (facture.statut !== 'en_attente') {
    throw new Error(`La commande ${facture.referencePaiement} n'est plus payable (${facture.statut})`);
  }
  const description = facture.lignes.map((l) => l.produit).join(', ');
  return adaptateur(deps, facture.agregateur).ouvrirPaiement({
    reference: facture.referencePaiement,
    montant: facture.montantTotal,
    devise: facture.devise,
    description,
    moyenPaiement,
    espace,
  });
}

/**
 * Étape 3 : notification reçue de l'agrégateur (webhook). Signature vérifiée d'abord ; la base
 * confirme ensuite (montant et devise contrôlés, idempotent). Seule une confirmation de paiement
 * réussi change la commande : les autres notifications la laissent en attente.
 * Si la notification ne porte pas le statut (CinetPay), la plateforme interroge l'agrégateur et
 * ne retient que sa réponse ; une référence qu'il ne connaît pas ne confirme rien.
 * Erreurs : `NotificationRejetee` (définitive, ne pas réessayer), `StatutIndisponible`
 * (temporaire, l'agrégateur doit renvoyer), `AgregateurNonConfigure` (aucun adaptateur).
 */
export async function recevoirNotification(
  deps: DependancesPaiement,
  codeAgregateur: string,
  corpsBrut: string,
  entetes: Record<string, string | undefined>
): Promise<StatutCommande> {
  const agregateur = adaptateur(deps, codeAgregateur);
  const recue = agregateur.verifierNotification(corpsBrut, entetes);
  if (!recue) {
    throw new NotificationRejetee('signature absente ou invalide');
  }
  let notification: NotificationPaiement;
  if (recue.statut === undefined) {
    let lue: NotificationPaiement | null;
    try {
      lue = await agregateur.lireStatut(recue.reference, recue.jeton);
    } catch (e) {
      throw new StatutIndisponible(codeAgregateur, e);
    }
    if (!lue || lue.reference !== recue.reference) {
      throw new NotificationRejetee(`référence ${recue.reference} inconnue de l'agrégateur`);
    }
    notification = lue;
  } else {
    notification = recue;
  }
  try {
    return await deps.depot.confirmerPaiement({
      agregateur: codeAgregateur,
      reference: notification.reference,
      statut: notification.statut,
      montant: notification.montant,
      devise: notification.devise,
      moyenPaiement: notification.moyenPaiement,
    });
  } catch (e) {
    if (e instanceof Error && e.message.includes('Commande inconnue')) {
      throw new NotificationRejetee(`aucune commande pour la référence ${notification.reference}`);
    }
    throw e;
  }
}

/** Relance : interroge l'agrégateur quand une notification ne serait pas arrivée. */
export async function relancerStatut(
  deps: DependancesPaiement,
  facture: Facture
): Promise<StatutCommande> {
  const n = await adaptateur(deps, facture.agregateur).lireStatut(facture.referencePaiement);
  if (!n || n.statut === 'en_attente') {
    return facture.statut;
  }
  return deps.depot.confirmerPaiement({
    agregateur: facture.agregateur,
    reference: n.reference,
    statut: n.statut,
    montant: n.montant,
    devise: n.devise,
    moyenPaiement: n.moyenPaiement,
  });
}
