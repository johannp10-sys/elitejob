import type { Facture, LigneDemandee, StatutCommande, StatutPaiement } from '../agent-21-supabase';
import type { Agregateur } from './agregateur';

// Agent #17 — Paiement.
// 1. Le client (candidat ou recruteur inscrit) choisit ses services : l'Agent #17 fait calculer la
//    facture par la base (prix lus dans la grille, palier en delta) et l'affiche.
// 2. Le client valide son panier : l'agrégateur actif du pays ouvre sa page de paiement.
// 3. L'agrégateur notifie la plateforme : la notification est authentifiée (signature), puis la
//    base confirme la commande et active chaque service. Rien n'est activé sans cette confirmation.
// La plateforme n'encaisse jamais ; l'agrégateur verse plus tard, par lots (rapprochement).

export type { Agregateur, DemandePaiement, NotificationPaiement, PaiementOuvert } from './agregateur';
export { AgregateurNonConfigure } from './agregateur';
export { AgregateurSimule, ENTETE_SIGNATURE } from './adaptateur-simule';
export { AgregateurChariow } from './adaptateur-chariow';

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

function adaptateur(deps: DependancesPaiement, code: string): Agregateur {
  const a = deps.agregateurs[code];
  if (!a) {
    throw new Error(`Aucun adaptateur pour l'agrégateur ${code}`);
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
  moyenPaiement?: string
): Promise<{ urlPaiement: string }> {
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
  });
}

/**
 * Étape 3 : notification reçue de l'agrégateur (webhook). Signature vérifiée d'abord ; la base
 * confirme ensuite (montant et devise contrôlés, idempotent). Seule une confirmation de paiement
 * réussi change la commande : les autres notifications la laissent en attente.
 */
export async function recevoirNotification(
  deps: DependancesPaiement,
  codeAgregateur: string,
  corpsBrut: string,
  entetes: Record<string, string | undefined>
): Promise<StatutCommande> {
  const notification = adaptateur(deps, codeAgregateur).verifierNotification(corpsBrut, entetes);
  if (!notification) {
    throw new NotificationRejetee('signature absente ou invalide');
  }
  return deps.depot.confirmerPaiement({
    agregateur: codeAgregateur,
    reference: notification.reference,
    statut: notification.statut,
    montant: notification.montant,
    devise: notification.devise,
    moyenPaiement: notification.moyenPaiement,
  });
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
