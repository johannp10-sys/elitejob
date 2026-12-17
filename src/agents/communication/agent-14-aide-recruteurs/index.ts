import { repondreQuestion, type DependancesAide, type IssueAide } from '../aide-en-ligne';
import type { PalierPays } from '../../transversal/agent-21-supabase';

// Agent #14 — Aide en ligne des recruteurs (DT-029) : même moteur que #13, fiches des recruteurs
// (et communes). Ne révèle jamais rien sur un candidat : il ne lit que les fiches d'aide.
export function repondreRecruteur(question: string, palier?: PalierPays, deps?: DependancesAide): Promise<IssueAide> {
  return repondreQuestion({ public: 'recruteur', question, palier }, deps);
}
