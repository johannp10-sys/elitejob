import { getSupabaseClient } from './client';

// Aide en ligne (Agents #13 et #14, DT-029) : fiches validées par le fondateur, questions
// restées sans réponse sûre (masquées, sans identifiant), prix lus dans la grille.

export type PublicAide = 'candidat' | 'recruteur';
export type PalierPays = 'palier_1' | 'palier_2';

export interface FicheAide {
  id: string;
  question: string;
  reponse: string;
  motsCles: string[];
}

export async function lireFichesAideValidees(pub: PublicAide): Promise<FicheAide[]> {
  const { data, error } = await getSupabaseClient()
    .from('faq_entrees')
    .select('id, question, reponse, mots_cles')
    .eq('statut', 'valide')
    .in('public', [pub, 'tous'])
    .returns<{ id: string; question: string; reponse: string; mots_cles: string[] | null }[]>();
  if (error) throw error;
  return (data ?? []).map((f) => ({ id: f.id, question: f.question, reponse: f.reponse, motsCles: f.mots_cles ?? [] }));
}

export async function noterQuestionOuverte(pub: PublicAide, questionMasquee: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('faq_questions_ouvertes')
    .insert({ public: pub, question: questionMasquee.slice(0, 600) });
  if (error) throw error;
}

export async function lirePrixParPalier(produit: string): Promise<Partial<Record<PalierPays, number>>> {
  const { data, error } = await getSupabaseClient()
    .from('grille_tarifaire')
    .select('palier_pays, prix')
    .eq('produit', produit)
    .returns<{ palier_pays: PalierPays; prix: number | string }[]>();
  if (error) throw error;
  const prix: Partial<Record<PalierPays, number>> = {};
  for (const l of data ?? []) prix[l.palier_pays] = Number(l.prix);
  return prix;
}
