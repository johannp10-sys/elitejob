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
  /** Numéros sans résultat, avec le nom du dernier fichier préparé pour chacun (M2, DT-048). */
  manquants?: { numero: number; nom: string | null }[];
  /** Commande encore en attente pour cette analyse (M4), à régler plutôt qu'en créer une autre. */
  commandeActive?: string | null;
}

export interface EtatAnalyseMultiCv {
  statut: StatutAnalyseMultiCv;
  faits: number;
  manquants: { numero: number; nom: string | null }[];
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

// --- Audit du 19/12/2026, lot 3 (DT-048) : numéros stables, réservation, suppression tracée ---

export async function preparerFichierAnalyse(analyseId: string, numero: number, chemin: string, nom: string | null): Promise<void> {
  await appeler<null>('fn_preparer_fichier_analyse', { p_analyse: analyseId, p_numero: numero, p_chemin: chemin, p_nom: nom });
}

/** Vrai si la position est réservée pour ce fichier : sinon, ne pas appeler l'IA. */
export async function reserverPositionAnalyse(analyseId: string, numero: number, chemin: string, dureeSecondes: number): Promise<boolean> {
  return (await appeler<boolean>('fn_reserver_position_analyse', {
    p_analyse: analyseId, p_numero: numero, p_chemin: chemin, p_duree_s: dureeSecondes,
  })) === true;
}

export async function libererPositionAnalyse(analyseId: string, chemin: string): Promise<void> {
  await appeler<null>('fn_liberer_position_analyse', { p_analyse: analyseId, p_chemin: chemin });
}

/** État lu sur les lignes enregistrées (jamais sur ce que l'appelant croit avoir fait). */
export async function etatAnalyseMultiCv(analyseId: string): Promise<EtatAnalyseMultiCv> {
  const r = await appeler<{ statut: StatutAnalyseMultiCv; faits: number | string; manquants: EtatAnalyseMultiCv['manquants'] }>(
    'fn_etat_analyse_multi_cv', { p_analyse: analyseId });
  return { statut: r.statut, faits: Number(r.faits), manquants: r.manquants ?? [] };
}

export async function marquerFichierAnalyseSupprime(chemin: string, reussi: boolean): Promise<void> {
  await appeler<null>('fn_marquer_fichier_analyse_supprime', { p_chemin: chemin, p_reussi: reussi });
}

export async function fichiersAnalyseAPurger(conservationJours: number, limite = 500): Promise<string[]> {
  return (await appeler<string[] | null>('fn_fichiers_analyse_a_purger', {
    p_conservation: `${conservationJours} days`, p_limite: limite,
  })) ?? [];
}

export async function commandeActiveAnalyse(analyseId: string): Promise<string | null> {
  return (await appeler<string | null>('fn_commande_active_analyse', { p_analyse: analyseId })) ?? null;
}
