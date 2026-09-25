import { getSupabaseClient } from './client';

// Requêtes typées exposées par Agent #21. Pour l'instant : uniquement ce dont
// Agent #19 a besoin (consentement non-remboursement, CLAUDE.md règle #2).
// À étendre au fur et à mesure des agents suivants (§ordre de construction).

export async function getConsentementCandidat(
  candidatId: string
): Promise<boolean> {
  const { data, error } = await getSupabaseClient()
    .from('candidats')
    .select('consentement_non_remboursement')
    .eq('id', candidatId)
    .single();

  if (error) {
    throw error;
  }

  return data?.consentement_non_remboursement ?? false;
}

export async function enregistrerConsentementCandidat(
  candidatId: string
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('candidats')
    .update({
      consentement_non_remboursement: true,
      consentement_non_remboursement_le: new Date().toISOString(),
    })
    .eq('id', candidatId);

  if (error) {
    throw error;
  }
}

export async function getConsentementEntreprise(
  entrepriseId: string
): Promise<boolean> {
  const { data, error } = await getSupabaseClient()
    .from('entreprises')
    .select('consentement_non_remboursement')
    .eq('id', entrepriseId)
    .single();

  if (error) {
    throw error;
  }

  return data?.consentement_non_remboursement ?? false;
}

export async function enregistrerConsentementEntreprise(
  entrepriseId: string
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('entreprises')
    .update({
      consentement_non_remboursement: true,
      consentement_non_remboursement_le: new Date().toISOString(),
    })
    .eq('id', entrepriseId);

  if (error) {
    throw error;
  }
}
