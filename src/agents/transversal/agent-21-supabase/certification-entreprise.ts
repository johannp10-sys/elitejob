import { getSupabaseClient } from './client';

// Certification de l'entreprise depuis l'espace recruteur (R1, audit du 19/12/2026, DT-047)
// et historiques complets du recruteur (R2). Règles dans la base (fonctions fn_*).

async function appeler<T>(fonction: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fonction, params);
  if (error) throw new Error(`${fonction} : ${error.message}`);
  return data as T;
}

/** Ancien envoi RCCM + IFU (avant le 21/12/2026), gardé pour les anciennes demandes. */
export function ouvrirDemandeCertification(input: {
  entrepriseId: string;
  recruteurId: string;
  cheminRccm: string;
  cheminIfu: string;
}): Promise<string> {
  return appeler<string>('fn_ouvrir_demande_certification', {
    p_entreprise: input.entrepriseId,
    p_recruteur: input.recruteurId,
    p_chemin_rccm: input.cheminRccm,
    p_chemin_ifu: input.cheminIfu,
  });
}

export type TypeOrganisation = 'entreprise' | 'association_ong';

/**
 * Demande de certification selon le type de structure (DT-059, 21/12/2026) : IFU seul pour une
 * entreprise, agrément et statuts pour une ONG ou une association. La base refuse tant que le
 * responsable du compte n'a pas fait vérifier sa pièce, son numéro WhatsApp et son email.
 */
export function ouvrirDemandeCertificationStructure(input: {
  entrepriseId: string;
  recruteurId: string;
  type: TypeOrganisation;
  cheminIfu: string | null;
  cheminAgrement: string | null;
  cheminStatuts: string | null;
}): Promise<string> {
  return appeler<string>('fn_ouvrir_demande_certification_structure', {
    p_entreprise: input.entrepriseId,
    p_recruteur: input.recruteurId,
    p_type: input.type,
    p_chemin_ifu: input.cheminIfu,
    p_chemin_agrement: input.cheminAgrement,
    p_chemin_statuts: input.cheminStatuts,
  });
}

/** Numéro auquel envoyer le code WhatsApp (empreinte seule en base). Lève une erreur lisible sinon. */
export function demanderCodeTelephoneRecruteur(recruteurId: string, empreinte: string, dureeSecondes: number): Promise<string> {
  return appeler<string>('fn_demander_code_telephone_recruteur', {
    p_recruteur: recruteurId, p_empreinte: empreinte, p_duree_secondes: dureeSecondes,
  });
}

/** Vrai si le code est bon et le numéro toujours celui du compte (5 essais par code). */
export function confirmerCodeTelephoneRecruteur(recruteurId: string, empreinte: string): Promise<boolean> {
  return appeler<boolean>('fn_confirmer_code_telephone_recruteur', { p_recruteur: recruteurId, p_empreinte: empreinte });
}

/** Résultat de la lecture de la pièce d'identité du responsable (Agent #1a). */
export async function enregistrerIdentiteRecruteur(recruteurId: string, conforme: boolean): Promise<void> {
  await appeler<null>('fn_enregistrer_identite_recruteur', { p_recruteur: recruteurId, p_conforme: conforme });
}

export async function deciderDemandeCertification(
  demandeId: string,
  statut: 'certifiee' | 'a_corriger' | 'en_attente',
  motifs: string[]
): Promise<void> {
  await appeler<null>('fn_decider_demande_certification', { p_demande: demandeId, p_statut: statut, p_motifs: motifs });
}

export type TypeHistoriqueRecruteur = 'revelations' | 'offres' | 'commandes' | 'analyses';

export interface PageHistorique {
  total: number;
  decalage: number;
  limite: number;
  elements: Record<string, unknown>[];
}

export function lireHistoriqueRecruteur(
  recruteurId: string,
  type: TypeHistoriqueRecruteur,
  options: { recherche?: string | null; decalage?: number; limite?: number } = {}
): Promise<PageHistorique> {
  return appeler<PageHistorique>('fn_historique_recruteur', {
    p_recruteur: recruteurId,
    p_type: type,
    p_recherche: options.recherche ?? null,
    p_decalage: options.decalage ?? 0,
    p_limite: options.limite ?? 20,
  });
}
