import { repondreQuestion, type DependancesAide, type IssueAide } from '../aide-en-ligne';
import type { PalierPays } from '../../transversal/agent-21-supabase';

// Agent #13 — Aide en ligne des candidats (DT-029) : répond à partir des fiches d'aide validées
// pour les candidats (et communes). Ne lit ni ne modifie aucun compte : il n'a pas besoin de savoir
// qui pose la question ; le palier tarifaire sert seulement à afficher le bon prix.
export function repondreCandidat(question: string, palier?: PalierPays, deps?: DependancesAide): Promise<IssueAide> {
  return repondreQuestion({ public: 'candidat', question, palier }, deps);
}

// Visiteur du site (sans compte) : mêmes fiches, mais réponse directe seulement, sans IA.
export function repondreVisiteur(question: string, deps?: DependancesAide): Promise<IssueAide> {
  return repondreQuestion({ public: 'candidat', question, sansIA: true }, deps);
}
