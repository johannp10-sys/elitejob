import { getSupabaseClient } from './client';

// Équipe de la plateforme (Q-005) : le super-administrateur crée des comptes et leur affecte
// des droits ; les droits sont vérifiés dans la base (fonctions fn_admin_*), jamais ici.
// Toute modification de prix prend effet immédiatement et est tracée dans historique_prix.

export type DroitPlateforme =
  | 'prix.lire'
  | 'prix.modifier'
  | 'historique.lire'
  | 'cgu.publier'
  | 'ia.routes.modifier'
  | 'ia.journal.lire';

export interface HistoriquePrix {
  id: string;
  table_source: string;
  produit: string | null;
  palier_pays: string | null;
  tranche_min: number | null;
  ancien_prix: number | null;
  nouveau_prix: number | null;
  modifie_par: string | null;
  modifie_le: string;
}

async function appeler<T>(fonction: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fonction, params);
  if (error) {
    throw error;
  }
  return data as T;
}

export async function creerUtilisateurPlateforme(input: {
  acteurId: string;
  email: string;
  nom: string;
  droits: DroitPlateforme[];
}): Promise<string> {
  return appeler<string>('fn_admin_creer_utilisateur', {
    p_acteur: input.acteurId,
    p_email: input.email,
    p_nom: input.nom,
    p_droits: input.droits,
  });
}

export async function definirDroitsUtilisateur(input: {
  acteurId: string;
  utilisateurId: string;
  droits: DroitPlateforme[];
}): Promise<void> {
  await appeler<void>('fn_admin_definir_droits', {
    p_acteur: input.acteurId,
    p_cible: input.utilisateurId,
    p_droits: input.droits,
  });
}

export async function changerStatutUtilisateur(input: {
  acteurId: string;
  utilisateurId: string;
  actif: boolean;
}): Promise<void> {
  await appeler<void>('fn_admin_changer_statut_utilisateur', {
    p_acteur: input.acteurId,
    p_cible: input.utilisateurId,
    p_actif: input.actif,
  });
}

export async function modifierPrix(input: {
  acteurId: string;
  produit: string;
  palierPays: 'palier_1' | 'palier_2';
  prix: number;
}): Promise<void> {
  await appeler<void>('fn_admin_modifier_prix', {
    p_acteur: input.acteurId,
    p_produit: input.produit,
    p_palier_pays: input.palierPays,
    p_prix: input.prix,
  });
}

export async function modifierTrancheAnalyseMultiCv(input: {
  acteurId: string;
  minCv: number;
  prixParCv: number;
}): Promise<void> {
  await appeler<void>('fn_admin_modifier_tranche_analyse', {
    p_acteur: input.acteurId,
    p_min_cv: input.minCv,
    p_prix_par_cv: input.prixParCv,
  });
}

export async function lireHistoriquePrix(input: {
  acteurId: string;
  limite?: number;
}): Promise<HistoriquePrix[]> {
  return appeler<HistoriquePrix[]>('fn_admin_lire_historique', {
    p_acteur: input.acteurId,
    p_limite: input.limite ?? 100,
  });
}
