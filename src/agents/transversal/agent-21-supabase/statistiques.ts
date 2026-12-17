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

// Santé des appels IA par tâche (Agent #20, DT-032).
export interface SanteTacheIA {
  tache: string;
  appels: number;
  echecs: number;
  dureeMoyenneMs: number;
  coutEstimeUsd: number;
}

interface SanteRow {
  tache: string;
  appels: number | string;
  echecs: number | string;
  duree_moyenne_ms: number | string | null;
  cout_estime_usd: number | string | null;
}

export async function lireSanteIA(depuis: Date): Promise<SanteTacheIA[]> {
  const { data, error } = await getSupabaseClient().rpc('fn_sante_ia', { p_depuis: depuis.toISOString() });
  if (error) throw error;
  return ((data as SanteRow[] | null) ?? []).map((r) => ({
    tache: r.tache,
    appels: Number(r.appels),
    echecs: Number(r.echecs),
    dureeMoyenneMs: Number(r.duree_moyenne_ms ?? 0),
    coutEstimeUsd: Number(r.cout_estime_usd ?? 0),
  }));
}

// Présence d'un employeur parmi les entreprises certifiées (Agent #5, DT-033).
export async function entrepriseCertifieeNommee(nom: string, pays: string | null): Promise<boolean> {
  const { data, error } = await getSupabaseClient().rpc('fn_entreprise_certifiee_nommee', {
    p_nom: nom,
    p_pays: pays,
  });
  if (error) throw error;
  return data === true;
}
