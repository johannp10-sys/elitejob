import { getSupabaseClient } from './client';
import type { StatutCertificationNiveau } from '../../../shared/types';

export async function upsertCertificationNiveau(
  candidatId: string,
  input: {
    niveau: 1 | 2 | 3 | 4;
    statut: StatutCertificationNiveau;
    documentUrl?: string;
    motifBlocage?: string;
    suspenduJusquA?: Date;
  }
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('certifications_niveaux')
    .upsert(
      {
        candidat_id: candidatId,
        niveau: input.niveau,
        statut: input.statut,
        document_url: input.documentUrl ?? null,
        motif_blocage: input.motifBlocage ?? null,
        suspendu_jusqu_a: input.suspenduJusquA?.toISOString() ?? null,
        verifie_le: new Date().toISOString(),
      },
      { onConflict: 'candidat_id,niveau' }
    );

  if (error) {
    throw error;
  }
}

export async function getCertificationsNiveaux(
  candidatId: string
): Promise<Array<{ niveau: 1 | 2 | 3 | 4; statut: StatutCertificationNiveau; documentUrl?: string | null; motifBlocage?: string | null }>> {
  const { data, error } = await getSupabaseClient()
    .from('certifications_niveaux')
    .select('niveau, statut, documentUrl:document_url, motifBlocage:motif_blocage')
    .eq('candidat_id', candidatId);

  if (error) {
    throw error;
  }

  return (data ?? []) as Array<{ niveau: 1 | 2 | 3 | 4; statut: StatutCertificationNiveau; documentUrl?: string | null; motifBlocage?: string | null }>;
}
