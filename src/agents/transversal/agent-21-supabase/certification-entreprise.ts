import { getSupabaseClient } from './client';

// Certification de l'entreprise depuis l'espace recruteur (R1, audit du 19/12/2026, DT-047)
// et historiques complets du recruteur (R2). Règles dans la base (fonctions fn_*).

async function appeler<T>(fonction: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fonction, params);
  if (error) throw new Error(`${fonction} : ${error.message}`);
  return data as T;
}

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
