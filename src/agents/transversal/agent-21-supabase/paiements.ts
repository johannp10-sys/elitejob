import { getSupabaseClient } from './client';

// Paiements (Agent #17) : commandes, confirmation par l'agrégateur, révélations du quota,
// console. Toute la logique (prix lus dans la grille, delta de palier, activation des services,
// droits d'administration) est dans la base (fonctions fn_*), jamais ici.

/** Statut annoncé par l'agrégateur dans une notification. */
export type StatutPaiement = 'en_attente' | 'reussi' | 'echoue' | 'expire';

/** Statut d'une commande : la plateforme ne voit que la confirmation de l'agrégateur (DT-020). */
export type StatutCommande = 'en_attente' | 'reussi';

/** Libellés affichés au client et dans la console (décision du fondateur, 08/12/2026). */
export const LIBELLES_STATUT_COMMANDE: Record<StatutCommande, string> = {
  en_attente: 'Commande en cours de traitement et de confirmation',
  reussi: 'Paiement confirmé par l\'agrégateur',
};

export interface LigneDemandee {
  produit: string;
  cibleCandidatId?: string;
  /** Analyse multi-CV payée par cette ligne (produit « analyse_multi_cv », DT-041). */
  analyseId?: string;
}

export interface LigneFacture {
  produit: string;
  /** Prix de la ligne (delta pour un palier), part réglée par avoir comprise. */
  montant: number;
  /** Part de la ligne réglée par avoir (DT-021). */
  montantAvoir: number;
  palierAvant: string | null;
  cibleCandidatId: string | null;
}

export interface Facture {
  commandeId: string;
  referencePaiement: string;
  agregateur: string;
  statut: StatutCommande;
  pays: string;
  devise: string;
  /** Montant à payer chez l'agrégateur (0 si les avoirs du client couvrent tout). */
  montantTotal: number;
  /** Part réglée par les avoirs du client, déduite d'office (DT-021). */
  montantAvoir: number;
  lignes: LigneFacture[];
}

/** Origine d'un avoir : paiement dont le service n'a pas pu être rendu, ou geste commercial. */
export type OrigineAvoir = NatureAnomaliePaiement | 'geste_commercial';

/** Avoir d'un client : 12 mois, utilisable sur tout service, jamais converti en argent (DT-021). */
export interface Avoir {
  avoirId: string;
  numero: string;
  origine: OrigineAvoir;
  devise: string;
  montant: number;
  solde: number;
  expireLe: string;
  creeLe: string;
}

export interface AvoirConsole {
  numero: string;
  horodatage: string;
  origine: OrigineAvoir;
  clientType: 'candidat' | 'recruteur';
  clientId: string;
  pays: string;
  devise: string;
  montant: number;
  solde: number;
  expireLe: string;
  simulee: boolean;
  motif: string | null;
  referenceOrigine: string | null;
}

export interface IndicateurConsole {
  indicateur: string;
  devise: string | null;
  nombre: number;
  montant: number | null;
}

export interface EvenementActivite {
  horodatage: string;
  categorie: 'inscription' | 'paiement' | 'abonnement';
  evenement: string;
  detail: string | null;
  reference: string | null;
  clientType: 'candidat' | 'recruteur';
  clientId: string;
  pays: string | null;
  montant: number | null;
  devise: string | null;
  simulee: boolean;
}

/** Paiement confirmé dont l'activation n'avait plus de sens (relecture SQL du 10/12/2026). */
export type NatureAnomaliePaiement =
  | 'palier_deja_depasse' | 'delta_perime' | 'revelation_deja_faite' | 'profil_non_visible' | 'quota_introuvable'
  | 'analyse_deja_reglee' | 'avoir_deja_utilise' | 'double_paiement' | 'entreprise_non_certifiee';

export interface AnomaliePaiement {
  horodatage: string;
  nature: NatureAnomaliePaiement;
  reference: string | null;
  clientType: 'candidat' | 'recruteur';
  clientId: string;
  produit: string;
  montant: number;
  devise: string;
  simulee: boolean;
  detail: Record<string, unknown>;
}

async function appeler<T>(fonction: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fonction, params);
  // Le client Supabase rend un objet simple : sans vraie erreur, le motif du refus était perdu (DT-062).
  if (error) throw new Error(`${fonction} : ${error.message}`);
  return data as T;
}

export async function creerCommande(input: {
  candidatId?: string;
  entrepriseId?: string;
  lignes: LigneDemandee[];
  moyenPaiement?: string;
}): Promise<string> {
  return appeler<string>('fn_creer_commande', {
    p_candidat: input.candidatId ?? null,
    p_entreprise: input.entrepriseId ?? null,
    p_lignes: input.lignes.map((l) => ({
      produit: l.produit,
      cible_candidat_id: l.cibleCandidatId ?? null,
      analyse_id: l.analyseId ?? null,
    })),
    p_moyen: input.moyenPaiement ?? null,
  });
}

interface LigneCommandeRow {
  commande_id: string;
  reference_paiement: string;
  agregateur: string;
  statut: StatutCommande;
  pays: string;
  devise: string;
  montant_total: number | string;
  montant_avoir: number | string;
  ligne_produit: string;
  ligne_montant: number | string;
  ligne_montant_avoir: number | string;
  palier_avant: string | null;
  cible_candidat_id: string | null;
}

export function mapFacture(rows: LigneCommandeRow[]): Facture {
  if (rows.length === 0) {
    throw new Error('Commande introuvable');
  }
  const t = rows[0];
  return {
    commandeId: t.commande_id,
    referencePaiement: t.reference_paiement,
    agregateur: t.agregateur,
    statut: t.statut,
    pays: t.pays,
    devise: t.devise,
    montantTotal: Number(t.montant_total),
    montantAvoir: Number(t.montant_avoir),
    lignes: rows.map((r) => ({
      produit: r.ligne_produit,
      montant: Number(r.ligne_montant),
      montantAvoir: Number(r.ligne_montant_avoir),
      palierAvant: r.palier_avant,
      cibleCandidatId: r.cible_candidat_id,
    })),
  };
}

export async function lireCommande(commandeId: string): Promise<Facture> {
  return mapFacture(await appeler<LigneCommandeRow[]>('fn_lire_commande', { p_commande: commandeId }));
}

export async function confirmerPaiement(input: {
  agregateur: string;
  reference: string;
  statut: StatutPaiement;
  montant: number;
  devise: string;
  moyenPaiement?: string;
  /** Jeton de la page réglée : un second jeton réglé pour la même commande est un double paiement. */
  jeton?: string;
}): Promise<StatutCommande> {
  return appeler<StatutCommande>('fn_confirmer_paiement', {
    p_agregateur: input.agregateur,
    p_reference: input.reference,
    p_statut: input.statut,
    p_montant: input.montant,
    p_devise: input.devise,
    p_moyen: input.moyenPaiement ?? null,
    p_jeton: input.jeton ?? null,
  });
}

export async function revelerProfilQuota(input: { entrepriseId: string; candidatId: string }): Promise<string> {
  return appeler<string>('fn_reveler_profil_quota', { p_entreprise: input.entrepriseId, p_candidat: input.candidatId });
}

export async function lireTableauDeBord(input: { acteurId: string; debut: string; fin: string }): Promise<IndicateurConsole[]> {
  const rows = await appeler<{ indicateur: string; devise: string | null; nombre: number | string; montant: number | string | null }[]>(
    'fn_admin_tableau_de_bord', { p_acteur: input.acteurId, p_debut: input.debut, p_fin: input.fin });
  return rows.map((r) => ({
    indicateur: r.indicateur,
    devise: r.devise,
    nombre: Number(r.nombre),
    montant: r.montant === null ? null : Number(r.montant),
  }));
}

export async function lireFilActivite(input: { acteurId: string; depuis: string; limite?: number }): Promise<EvenementActivite[]> {
  const rows = await appeler<{
    horodatage: string; categorie: EvenementActivite['categorie']; evenement: string; detail: string | null;
    reference: string | null; client_type: EvenementActivite['clientType']; client_id: string; pays: string | null;
    montant: number | string | null; devise: string | null; simulee: boolean;
  }[]>('fn_admin_fil_activite', { p_acteur: input.acteurId, p_depuis: input.depuis, p_limite: input.limite ?? 50 });
  return rows.map((r) => ({
    horodatage: r.horodatage,
    categorie: r.categorie,
    evenement: r.evenement,
    detail: r.detail,
    reference: r.reference,
    clientType: r.client_type,
    clientId: r.client_id,
    pays: r.pays,
    montant: r.montant === null ? null : Number(r.montant),
    devise: r.devise,
    simulee: r.simulee,
  }));
}

/** Console : anomalies de paiement, les plus récentes d'abord (droit console.lire). */
export async function lireAnomaliesPaiement(input: { acteurId: string; limite?: number }): Promise<AnomaliePaiement[]> {
  const rows = await appeler<{
    horodatage: string; nature: NatureAnomaliePaiement; reference: string | null; client_type: AnomaliePaiement['clientType'];
    client_id: string; produit: string; montant: number | string; devise: string; simulee: boolean; detail: Record<string, unknown>;
  }[]>('fn_admin_anomalies_paiement', { p_acteur: input.acteurId, p_limite: input.limite ?? 100 });
  return rows.map((r) => ({
    horodatage: r.horodatage,
    nature: r.nature,
    reference: r.reference,
    clientType: r.client_type,
    clientId: r.client_id,
    produit: r.produit,
    montant: Number(r.montant),
    devise: r.devise,
    simulee: r.simulee,
    detail: r.detail,
  }));
}

/** Avoirs d'un client, les plus récents d'abord (espace client). */
export async function lireAvoirsClient(input: { candidatId?: string; entrepriseId?: string }): Promise<Avoir[]> {
  const rows = await appeler<{
    avoir_id: string; numero: string; origine: OrigineAvoir; devise: string; montant: number | string;
    solde: number | string; expire_le: string; created_at: string;
  }[]>('fn_avoirs_client', { p_candidat: input.candidatId ?? null, p_entreprise: input.entrepriseId ?? null });
  return rows.map((r) => ({
    avoirId: r.avoir_id,
    numero: r.numero,
    origine: r.origine,
    devise: r.devise,
    montant: Number(r.montant),
    solde: Number(r.solde),
    expireLe: r.expire_le,
    creeLe: r.created_at,
  }));
}

/** Console : avoirs émis, les plus récents d'abord (droit console.lire). */
export async function lireAvoirsConsole(input: { acteurId: string; limite?: number }): Promise<AvoirConsole[]> {
  const rows = await appeler<{
    numero: string; horodatage: string; origine: OrigineAvoir; client_type: AvoirConsole['clientType']; client_id: string;
    pays: string; devise: string; montant: number | string; solde: number | string; expire_le: string; simulee: boolean;
    motif: string | null; reference_origine: string | null;
  }[]>('fn_admin_avoirs', { p_acteur: input.acteurId, p_limite: input.limite ?? 100 });
  return rows.map((r) => ({
    numero: r.numero,
    horodatage: r.horodatage,
    origine: r.origine,
    clientType: r.client_type,
    clientId: r.client_id,
    pays: r.pays,
    devise: r.devise,
    montant: Number(r.montant),
    solde: Number(r.solde),
    expireLe: r.expire_le,
    simulee: r.simulee,
    motif: r.motif,
    referenceOrigine: r.reference_origine,
  }));
}

/** Geste commercial (droit avoirs.emettre, motif de 5 caractères au moins). */
export async function emettreAvoirGeste(input: {
  acteurId: string; candidatId?: string; entrepriseId?: string; montant: number; motif: string;
}): Promise<string> {
  return appeler<string>('fn_admin_emettre_avoir', {
    p_acteur: input.acteurId,
    p_candidat: input.candidatId ?? null,
    p_entreprise: input.entrepriseId ?? null,
    p_montant: input.montant,
    p_motif: input.motif,
  });
}

/** Tâche quotidienne : éteint le solde des avoirs échus ; renvoie le nombre d'avoirs éteints. */
export async function expirerAvoirs(): Promise<number> {
  return Number(await appeler<number | string>('fn_expirer_avoirs', {}));
}

// --- Audit du 19/12/2026, lot 4 (DT-049) : jetons de l'agrégateur, relances, réservation d'avoir ---

/** Garde l'identifiant du paiement chez l'agrégateur dès l'ouverture (F2). */
export async function enregistrerOuverturePaiement(commandeId: string, jeton: string | null, urlPaiement: string): Promise<void> {
  await appeler<null>('fn_enregistrer_ouverture_paiement', { p_commande: commandeId, p_jeton: jeton, p_url: urlPaiement });
}

/**
 * Parmi ces commandes, celles dont un service payé par un avoir déjà utilisé n'a pas été livré, avec
 * l'argent rendu en avoir (DT-065) ; 0 si l'avoir payait tout ce service.
 */
export async function commandesNonLivrees(commandeIds: string[]): Promise<Record<string, number>> {
  if (commandeIds.length === 0) return {};
  return (await appeler<Record<string, number> | null>('fn_commandes_non_livrees', { p_commandes: commandeIds })) ?? {};
}

/** Jetons connus d'une commande, du plus récent au plus ancien. */
export async function jetonsPaiement(commandeId: string): Promise<string[]> {
  return (await appeler<string[] | null>('fn_jetons_paiement', { p_commande: commandeId })) ?? [];
}

/** Dernière page de paiement ouverte pour la commande, ou null. */
export async function derniereOuverturePaiement(commandeId: string): Promise<{ jeton: string | null; urlPaiement: string } | null> {
  return appeler<{ jeton: string | null; urlPaiement: string } | null>('fn_derniere_ouverture_paiement', { p_commande: commandeId });
}

/** Autres commandes payables du même service qui ont déjà une page (point 34), la plus récente d'abord. */
export async function pagesConcurrentes(commandeId: string): Promise<string[]> {
  return (await appeler<string[] | null>('fn_pages_concurrentes', { p_commande: commandeId })) ?? [];
}

/** L'avoir réservé suit le client vers l'autre commande ; faux s'il n'est plus libre. */
export async function basculerAvoirs(deCommandeId: string, versCommandeId: string): Promise<boolean> {
  return (await appeler<boolean | null>('fn_basculer_avoirs_commande', { p_de: deCommandeId, p_vers: versCommandeId })) === true;
}

/** Vrai si l'appelant est seul à ouvrir la page de cette commande (deux clics simultanés). */
export async function reserverOuverturePaiement(commandeId: string): Promise<boolean> {
  return (await appeler<boolean | null>('fn_reserver_ouverture_paiement', { p_commande: commandeId })) === true;
}

export async function libererOuverturePaiement(commandeId: string): Promise<void> {
  await appeler<null>('fn_liberer_ouverture_paiement', { p_commande: commandeId });
}

/** Commandes en attente ouvertes chez l'agrégateur, à relancer (5 min la première heure, puis 1 h). */
export async function commandesARelancer(limite = 100): Promise<string[]> {
  return (await appeler<string[] | null>('fn_commandes_a_relancer', { p_limite: limite })) ?? [];
}

export async function noterRelancePaiement(commandeId: string, statut: string): Promise<void> {
  await appeler<null>('fn_noter_relance_paiement', { p_commande: commandeId, p_statut: statut });
}

/** Avant une page de paiement : service déjà payé ou obtenu = erreur claire (DT-062) ; l'avoir libéré est repris s'il est encore libre, sinon erreur claire (F3). */
export async function preparerReprisePaiement(commandeId: string): Promise<void> {
  await appeler<null>('fn_preparer_reprise_paiement', { p_commande: commandeId });
}

/** Réservations d'avoirs plus anciennes que le délai, rendues aux clients (tâche planifiée). */
export async function libererReservationsEchues(dureeHeures: number): Promise<number> {
  return Number(await appeler<number>('fn_liberer_reservations_echues', { p_duree: `${dureeHeures} hours` }));
}
