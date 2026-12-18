import { getSupabaseClient } from './client';
import type { StatutFiltreCommentaire } from '../../../shared/types';
import type { Espace } from './espaces';

// Avis sur EliteJob (DT-042) : un avis par compte, publié seulement après relecture du
// super-administrateur ; l'avis publié ne montre ni nom ni entreprise.

export interface MonAvis {
  note: number;
  texte: string;
  publie: boolean;
  enRelecture: boolean;
  refuse: boolean;
  le: string;
}

export interface AvisPublies {
  moyenne: number | null;
  nombre: number;
  avis: { note: number; texte: string; auteur: Espace; pays: string | null; le: string }[];
}

async function appeler<T>(fonction: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fonction, params);
  if (error) throw new Error(`${fonction} : ${error.message}`);
  return data as T;
}

export function donnerAvis(input: {
  espace: Espace;
  compteId: string;
  note: number;
  texte: string;
  statutFiltre: StatutFiltreCommentaire;
}): Promise<string> {
  return appeler('fn_donner_avis', {
    p_espace: input.espace,
    p_compte: input.compteId,
    p_note: input.note,
    p_texte: input.texte,
    p_statut_filtre: input.statutFiltre,
  });
}

export function lireMonAvis(espace: Espace, compteId: string): Promise<MonAvis | null> {
  return appeler('fn_mon_avis', { p_espace: espace, p_compte: compteId });
}

export async function lireAvisPublies(limite = 12): Promise<AvisPublies> {
  const r = await appeler<AvisPublies>('fn_avis_publies', { p_limite: limite });
  return { ...r, moyenne: r.moyenne === null ? null : Number(r.moyenne), nombre: Number(r.nombre) };
}
