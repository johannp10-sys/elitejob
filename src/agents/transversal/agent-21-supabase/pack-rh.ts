import { getSupabaseClient } from './client';

// Pack RH (Agents #26a et #26b, DT-030).

export interface QuestionSimulation {
  question: string;
  attendu: string;
}

export interface ReponseSimulation {
  reponse: string;
  le: string;
}

export interface Simulation {
  id: string;
  candidatId: string;
  poste: string;
  questions: QuestionSimulation[];
  reponses: ReponseSimulation[];
  evaluation: Record<string, unknown> | null;
  statut: 'en_cours' | 'terminee';
}

interface SimulationRow {
  id: string;
  candidat_id: string;
  poste: string;
  questions: QuestionSimulation[];
  reponses: ReponseSimulation[];
  evaluation: Record<string, unknown> | null;
  statut: 'en_cours' | 'terminee';
}

function versSimulation(r: SimulationRow): Simulation {
  return {
    id: r.id,
    candidatId: r.candidat_id,
    poste: r.poste,
    questions: r.questions,
    reponses: r.reponses,
    evaluation: r.evaluation,
    statut: r.statut,
  };
}

// Fourniture « simulation_entretien » encore sans session, la plus ancienne d'abord.
export async function fournitureSimulationDisponible(candidatId: string): Promise<string | null> {
  const client = getSupabaseClient();
  const { data: fournitures, error } = await client
    .from('fournitures_service')
    .select('id')
    .eq('candidat_id', candidatId)
    .eq('produit', 'simulation_entretien')
    .order('created_at', { ascending: true })
    .returns<{ id: string }[]>();
  if (error) throw error;
  if (!fournitures?.length) return null;
  const { data: sessions, error: e2 } = await client
    .from('simulations_entretien')
    .select('fourniture_id')
    .eq('candidat_id', candidatId)
    .returns<{ fourniture_id: string }[]>();
  if (e2) throw e2;
  const prises = new Set((sessions ?? []).map((s) => s.fourniture_id));
  return fournitures.find((f) => !prises.has(f.id))?.id ?? null;
}

export async function creerSimulation(s: {
  candidatId: string;
  fournitureId: string;
  offreId?: string;
  poste: string;
  questions: QuestionSimulation[];
}): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .from('simulations_entretien')
    .insert({
      candidat_id: s.candidatId,
      fourniture_id: s.fournitureId,
      offre_id: s.offreId ?? null,
      poste: s.poste,
      questions: s.questions,
    })
    .select('id')
    .single<{ id: string }>();
  if (error) throw error;
  return data.id;
}

export async function lireSimulation(id: string): Promise<Simulation | null> {
  const { data, error } = await getSupabaseClient()
    .from('simulations_entretien')
    .select('id, candidat_id, poste, questions, reponses, evaluation, statut')
    .eq('id', id)
    .maybeSingle<SimulationRow>();
  if (error) throw error;
  return data ? versSimulation(data) : null;
}

// Ajout atomique d'une réponse (fn_ajouter_reponse_simulation) : rend le nombre de réponses.
export async function ajouterReponseSimulation(id: string, candidatId: string, reponse: string): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc('fn_ajouter_reponse_simulation', {
    p_simulation: id,
    p_candidat: candidatId,
    p_reponse: reponse,
  });
  if (error) throw error;
  return Number(data);
}

export async function terminerSimulation(id: string, evaluation: Record<string, unknown>): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('simulations_entretien')
    .update({ evaluation, statut: 'terminee', terminee_le: new Date().toISOString() })
    .eq('id', id)
    .eq('statut', 'en_cours');
  if (error) throw error;
}

export async function lireCompetencesProfil(
  candidatId: string
): Promise<{ secteurs: string[]; competences: string[] } | null> {
  const { data, error } = await getSupabaseClient()
    .from('profils_candidats')
    .select('secteurs, competences')
    .eq('candidat_id', candidatId)
    .maybeSingle<{ secteurs: string[]; competences: string[] }>();
  if (error) throw error;
  return data ?? null;
}
