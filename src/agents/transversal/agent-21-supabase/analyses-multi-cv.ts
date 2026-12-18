import { getSupabaseClient } from './client';

// Analyse multi-CV des recruteurs (DT-041). Prix, inclusion dans l'abonnement, droits et
// résultats sont tenus par la base (fn_*) ; ici, seulement les appels.

export type ModeAnalyseMultiCv = 'classement' | 'diagnostic';
export type StatutAnalyseMultiCv = 'a_payer' | 'prete' | 'terminee';

export interface ResultatCvMultiEnregistre {
  numero: number;
  nom: string;
  statut: 'ok' | 'illisible';
  score: number | null;
  details: Record<string, unknown>;
}

export interface AnalyseMultiCv {
  id: string;
  mode: ModeAnalyseMultiCv;
  offreId: string | null;
  poste: string | null;
  description: string | null;
  criteres: string[];
  nbCv: number;
  montant: number;
  incluse: boolean;
  statut: StatutAnalyseMultiCv;
  commandeId: string | null;
  le: string;
  /** Rangés du meilleur score au plus faible ; les CV illisibles à la fin. */
  resultats: ResultatCvMultiEnregistre[];
}

async function appeler<T>(fonction: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(fonction, params);
  if (error) throw new Error(`${fonction} : ${error.message}`);
  return data as T;
}

export async function creerAnalyseMultiCv(input: {
  recruteurId: string;
  mode: ModeAnalyseMultiCv;
  offreId?: string | null;
  poste?: string | null;
  description?: string | null;
  criteres: string[];
  nbCv: number;
}): Promise<{ id: string; montant: number; incluse: boolean; statut: StatutAnalyseMultiCv }> {
  const r = await appeler<{ id: string; montant: number | string; incluse: boolean; statut: StatutAnalyseMultiCv }>(
    'fn_creer_analyse_multi_cv',
    {
      p_recruteur: input.recruteurId,
      p_mode: input.mode,
      p_offre: input.offreId ?? null,
      p_poste: input.poste ?? null,
      p_description: input.description ?? null,
      p_criteres: input.criteres,
      p_nb_cv: input.nbCv,
    }
  );
  return { ...r, montant: Number(r.montant) };
}

/** Analyse de l'entreprise de ce recruteur, ou null. */
export async function lireAnalyseMultiCv(recruteurId: string, analyseId: string): Promise<AnalyseMultiCv | null> {
  const r = await appeler<(Omit<AnalyseMultiCv, 'montant'> & { montant: number | string }) | null>('fn_lire_analyse_multi_cv', {
    p_recruteur: recruteurId,
    p_analyse: analyseId,
  });
  return r ? { ...r, montant: Number(r.montant), criteres: r.criteres ?? [], resultats: r.resultats ?? [] } : null;
}

/** Enregistre le résultat d'un CV (jamais réécrit) ; renvoie le statut de l'analyse. */
export async function enregistrerResultatAnalyseMultiCv(input: {
  analyseId: string;
  numero: number;
  nom: string;
  statut: 'ok' | 'illisible';
  score: number | null;
  details: Record<string, unknown>;
}): Promise<StatutAnalyseMultiCv> {
  return appeler<StatutAnalyseMultiCv>('fn_enregistrer_resultat_analyse_multi_cv', {
    p_analyse: input.analyseId,
    p_numero: input.numero,
    p_nom: input.nom,
    p_statut: input.statut,
    p_score: input.score,
    p_details: input.details,
  });
}
