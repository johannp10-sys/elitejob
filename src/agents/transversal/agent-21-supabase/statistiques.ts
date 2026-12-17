import { getSupabaseClient } from './client';

// Statistiques (Agent #18, DT-031) : des nombres seulement, jamais d'identité.

export interface StatistiquesCandidatBrutes {
  vues: number;
  likes: number;
  favoris: number;
  commentaires: number;
  recruteursDistincts: number;
}

interface StatistiquesRow {
  vues: number | string;
  likes: number | string;
  favoris: number | string;
  commentaires: number | string;
  recruteurs_distincts: number | string;
}

export async function lireStatistiquesCandidat(
  candidatId: string,
  depuis: Date | null
): Promise<StatistiquesCandidatBrutes> {
  const { data, error } = await getSupabaseClient()
    .rpc('fn_statistiques_candidat', { p_candidat: candidatId, p_depuis: depuis?.toISOString() ?? null });
  if (error) throw error;
  const r = (data as StatistiquesRow[] | null)?.[0];
  return {
    vues: Number(r?.vues ?? 0),
    likes: Number(r?.likes ?? 0),
    favoris: Number(r?.favoris ?? 0),
    commentaires: Number(r?.commentaires ?? 0),
    recruteursDistincts: Number(r?.recruteurs_distincts ?? 0),
  };
}

// Chiffres agrégés de la plateforme, tels que rendus par fn_tableau_de_bord.
export async function lireTableauDeBordBrut(debut: Date, fin: Date): Promise<Record<string, unknown>> {
  const { data, error } = await getSupabaseClient().rpc('fn_tableau_de_bord', {
    p_debut: debut.toISOString(),
    p_fin: fin.toISOString(),
  });
  if (error) throw error;
  return (data ?? {}) as Record<string, unknown>;
}
