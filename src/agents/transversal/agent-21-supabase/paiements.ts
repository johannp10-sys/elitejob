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
}

export interface LigneFacture {
  produit: string;
  montant: number;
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
  montantTotal: number;
  lignes: LigneFacture[];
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

async function appeler<T>(fonction: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fonction, params);
  if (error) {
    throw error;
  }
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
    p_lignes: input.lignes.map((l) => ({ produit: l.produit, cible_candidat_id: l.cibleCandidatId ?? null })),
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
  ligne_produit: string;
  ligne_montant: number | string;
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
    lignes: rows.map((r) => ({
      produit: r.ligne_produit,
      montant: Number(r.ligne_montant),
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
}): Promise<StatutCommande> {
  return appeler<StatutCommande>('fn_confirmer_paiement', {
    p_agregateur: input.agregateur,
    p_reference: input.reference,
    p_statut: input.statut,
    p_montant: input.montant,
    p_devise: input.devise,
    p_moyen: input.moyenPaiement ?? null,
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
