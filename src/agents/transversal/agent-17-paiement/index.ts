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
    /** Page réglée chez l'agrégateur (détecte un double paiement). */
    jeton?: string;
  }): Promise<StatutCommande>;
  /** F2 : garde le jeton de l'agrégateur et la page ouverte (facultatif pour un dépôt simulé). */
  enregistrerOuverture?(commandeId: string, jeton: string | null, urlPaiement: string): Promise<void>;
  /** F2 : jetons connus de la commande, du plus récent au plus ancien. */
  jetonsPaiement?(commandeId: string): Promise<string[]>;
  /** DT-062 : dernière page ouverte, reprise tant qu'elle est payable. */
  derniereOuverture?(commandeId: string): Promise<{ jeton: string | null; urlPaiement: string } | null>;
  /** DT-062 : vrai si l'appelant est seul à ouvrir une page pour cette commande. */
  reserverOuverture?(commandeId: string): Promise<boolean>;
  libererOuverture?(commandeId: string): Promise<void>;
  /** Point 34 : autres commandes payables du même service qui ont déjà une page. */
  pagesConcurrentes?(commandeId: string): Promise<string[]>;
  /** Point 34 : l'avoir réservé suit le client vers l'autre commande ; faux s'il n'est plus libre. */
  basculerAvoirs?(deCommandeId: string, versCommandeId: string): Promise<boolean>;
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

/** La commande vient d'être réglée, ou l'est déjà chez l'agrégateur : rien à repayer. */
export class CommandeDejaReglee extends Error {
  constructor(reference: string) {
    super(`La commande ${reference} est déjà réglée`);
    this.name = 'CommandeDejaReglee';
  }
}

/** Une autre demande ouvre déjà la page de cette commande (double clic). */
export class OuvertureEnCours extends Error {
  constructor(reference: string) {
    super(`Page de paiement de la commande ${reference} en cours d'ouverture`);
    this.name = 'OuvertureEnCours';
  }
}

/**
 * Une page est déjà ouverte pour le même service, mais à un montant plus élevé que celui montré au
 * client, ou avec un avoir qui n'est plus disponible : ni renvoi silencieux, ni seconde page.
 */
export class PageOuverteAutreMontant extends Error {
  constructor(
    readonly montantOuvert: number,
    readonly montantDemande: number
  ) {
    super('Une page de paiement est déjà ouverte pour ce service, à un autre montant');
    this.name = 'PageOuverteAutreMontant';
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

/**
 * Étape 2 : le client valide son panier ; l'agrégateur ouvre sa page de paiement. `commandeId` est
 * la commande que cette page règle : une autre si elle paie déjà le même service (point 34).
 */
export async function ouvrirPaiement(
  deps: DependancesPaiement,
  facture: Facture,
  moyenPaiement?: string,
  espace?: 'candidat' | 'recruteur'
): Promise<{ urlPaiement: string; commandeId: string }> {
  if (facture.montantTotal === 0) {
    throw new Error(`La commande ${facture.referencePaiement} est entièrement réglée par avoir : rien à payer`);
  }
  if (facture.statut !== 'en_attente') {
    throw new Error(`La commande ${facture.referencePaiement} n'est plus payable (${facture.statut})`);
  }
  const agregateur = adaptateur(deps, facture.agregateur);
  // DT-062 : une seule page payable par commande, même pour deux clics simultanés.
  if (deps.depot.reserverOuverture && !(await deps.depot.reserverOuverture(facture.commandeId))) {
    throw new OuvertureEnCours(facture.referencePaiement);
  }
  try {
    const ouverte = await reprendrePage(deps, agregateur, facture);
    if (ouverte) return { urlPaiement: ouverte, commandeId: facture.commandeId };
    const autre = await reprendrePageConcurrente(deps, facture);
    if (autre) return autre;
    const ouvert = await agregateur.ouvrirPaiement({
      reference: facture.referencePaiement,
      montant: facture.montantTotal,
      devise: facture.devise,
      description: facture.lignes.map((l) => l.produit).join(', '),
      moyenPaiement,
      espace,
    });
    // F2 : le jeton est gardé avant de renvoyer le client chez l'agrégateur ; si l'écriture échoue,
    // le client n'est pas envoyé payer une commande qu'on ne saurait plus relire.
    await deps.depot.enregistrerOuverture?.(facture.commandeId, ouvert.jeton ?? null, ouvert.urlPaiement);
    return { urlPaiement: ouvert.urlPaiement, commandeId: facture.commandeId };
  } finally {
    // Sans effet sur le client si elle échoue : la réservation tombe d'elle-même après 60 secondes.
    await deps.depot.libererOuverture?.(facture.commandeId).catch(() => undefined);
  }
}

/**
 * Page déjà ouverte pour cette commande : reprise tant que l'agrégateur la dit en attente. Réglée
 * (notification perdue) : la commande est confirmée et le paiement refusé. Annulée, expirée ou
 * inconnue de l'agrégateur : null, une nouvelle page peut s'ouvrir. Agrégateur injoignable :
 * `StatutIndisponible`, jamais de seconde page à l'aveugle.
 */
async function reprendrePage(deps: DependancesPaiement, agregateur: Agregateur, facture: Facture): Promise<string | null> {
  const page = await deps.depot.derniereOuverture?.(facture.commandeId);
  if (!page) return null;
  const jeton = page.jeton ?? undefined;
  let lu: NotificationPaiement | null;
  try {
    lu = await agregateur.lireStatut(facture.referencePaiement, jeton);
  } catch (e) {
    throw new StatutIndisponible(facture.agregateur, e);
  }
  if (!lu || lu.reference !== facture.referencePaiement) return null;
  if (lu.statut === 'reussi') {
    await confirmer(deps, facture.agregateur, lu, jeton);
    throw new CommandeDejaReglee(facture.referencePaiement);
  }
  return lu.statut === 'en_attente' ? page.urlPaiement : null;
}

/** Même règle que `reprendrePage`, pour les autres commandes du client qui paient le même service. */
async function reprendrePageConcurrente(
  deps: DependancesPaiement,
  facture: Facture
): Promise<{ urlPaiement: string; commandeId: string } | null> {
  for (const id of (await deps.depot.pagesConcurrentes?.(facture.commandeId)) ?? []) {
    const autre = await deps.depot.lireCommande(id);
    // Agrégateur retiré depuis : son ancienne page ne bloque pas les nouvelles commandes. Encaissée
    // malgré tout, elle serait tracée comme double paiement (avoir).
    const agregateur = deps.agregateurs[autre.agregateur];
    if (!agregateur) continue;
    const url = await reprendrePage(deps, agregateur, autre);
    if (!url) continue;
    if (autre.montantTotal > facture.montantTotal || (await deps.depot.basculerAvoirs?.(facture.commandeId, id)) === false) {
      throw new PageOuverteAutreMontant(autre.montantTotal, facture.montantTotal);
    }
    return { urlPaiement: url, commandeId: id };
  }
  return null;
}

function confirmer(deps: DependancesPaiement, agregateur: string, n: NotificationPaiement, jeton?: string): Promise<StatutCommande> {
  return deps.depot.confirmerPaiement({
    agregateur,
    reference: n.reference,
    statut: n.statut,
    montant: n.montant,
    devise: n.devise,
    moyenPaiement: n.moyenPaiement,
    ...(jeton ? { jeton } : {}),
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
    return await confirmer(deps, codeAgregateur, notification, 'jeton' in recue ? recue.jeton : undefined);
  } catch (e) {
    if (e instanceof Error && e.message.includes('Commande inconnue')) {
      throw new NotificationRejetee(`aucune commande pour la référence ${notification.reference}`);
    }
    throw e;
  }
}

/**
 * Relance : interroge l'agrégateur quand une notification ne serait pas arrivée. Chaque jeton
 * gardé à l'ouverture est relu (le plus récent d'abord) ; un paiement réussi l'emporte (F2).
 * Sans jeton gardé, la relance par la seule référence reste tentée (agrégateurs qui la permettent).
 */
export async function relancerStatut(
  deps: DependancesPaiement,
  facture: Facture
): Promise<StatutCommande> {
  if (facture.statut === 'reussi') return facture.statut;
  const agregateur = adaptateur(deps, facture.agregateur);
  const jetons = (await deps.depot.jetonsPaiement?.(facture.commandeId)) ?? [];
  let n: NotificationPaiement | null = null;
  let jetonLu: string | undefined;
  for (const jeton of jetons.length ? jetons : [undefined]) {
    const lu = await agregateur.lireStatut(facture.referencePaiement, jeton);
    if (lu && lu.reference === facture.referencePaiement && lu.statut !== 'en_attente') {
      n = lu;
      jetonLu = jeton;
      if (lu.statut === 'reussi') break;
    }
  }
  if (!n) {
    return facture.statut;
  }
  return confirmer(deps, facture.agregateur, n, jetonLu);
}

/** Accès base de la tâche de relance (fournis par l'Agent #21 en production). */
export interface DepotRelances {
  commandesARelancer(limite?: number): Promise<string[]>;
  noterRelance(commandeId: string, statut: string): Promise<void>;
  libererReservationsEchues(dureeHeures: number): Promise<number>;
}

// Délai de réservation d'un avoir par une commande non payée (F3). Passé ce délai, l'avoir est
// rendu ; il est repris à la reprise du paiement s'il est encore libre.
/** Réservation d'un avoir par une commande non payée : 2 mois (décision du fondateur, 20/12/2026, DT-053). */
export const RESERVATION_AVOIR_HEURES = 61 * 24;

/**
 * Tâche planifiée (F2, F3) : relit chez l'agrégateur chaque commande ouverte restée en attente,
 * puis rend les avoirs des réservations échues. Une relance en échec n'arrête pas les autres.
 */
export async function relancerPaiementsEnAttente(
  deps: DependancesPaiement,
  relances: DepotRelances
): Promise<{ relancees: number; reglees: number; erreurs: number; avoirsRendus: number }> {
  let relancees = 0;
  let reglees = 0;
  let erreurs = 0;
  for (const id of await relances.commandesARelancer(100)) {
    try {
      const statut = await relancerStatut(deps, await deps.depot.lireCommande(id));
      relancees++;
      if (statut === 'reussi') reglees++;
      await relances.noterRelance(id, statut);
    } catch {
      erreurs++;
      await relances.noterRelance(id, 'erreur').catch(() => undefined);
    }
  }
  const avoirsRendus = await relances.libererReservationsEchues(RESERVATION_AVOIR_HEURES);
  return { relancees, reglees, erreurs, avoirsRendus };
}
