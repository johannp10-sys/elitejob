import { getSupabaseClient } from './client';

export type StatutCorrectionCv =
  | 'en_attente_choix'
  | 'en_attente_candidat'
  | 'en_attente_paiement'
  | 'en_attente_correction'
  | 'corrige';

export type ChampCorrigeCv = 'date' | 'nom_etablissement' | 'periode' | 'lieu_travail' | 'autre' | 'nom' | 'contact' | 'date_naissance' | 'qualite';

export interface CorrectionCv {
  id: string;
  candidatId: string;
  niveau: 1 | 2 | 3;
  statut: StatutCorrectionCv;
  champCorrige: ChampCorrigeCv | null;
  motif: string | null;
  transactionId: string | null;
}

interface CorrectionCvRow {
  id: string;
  candidat_id: string;
  niveau: 1 | 2 | 3;
  statut: StatutCorrectionCv;
  champ_corrige: ChampCorrigeCv | null;
  motif: string | null;
  transaction_id: string | null;
}

function mapRow(row: CorrectionCvRow): CorrectionCv {
  return {
    id: row.id,
    candidatId: row.candidat_id,
    niveau: row.niveau,
    statut: row.statut,
    champCorrige: row.champ_corrige,
    motif: row.motif,
    transactionId: row.transaction_id,
  };
}

export async function creerCorrectionCv(input: {
  candidatId: string;
  niveau: 1 | 2 | 3;
  champCorrige?: ChampCorrigeCv;
  motif?: string;
}): Promise<CorrectionCv> {
  const { data, error } = await getSupabaseClient()
    .from('corrections_cv')
    .insert({
      candidat_id: input.candidatId,
      niveau: input.niveau,
      champ_corrige: input.champCorrige ?? null,
      motif: input.motif ?? null,
    })
    .select('*')
    .returns<CorrectionCvRow[]>()
    .single();

  if (error) {
    throw error;
  }

  return mapRow(data);
}

// Une seule correction "ouverte" (non 'corrige') à la fois par candidat et
// niveau — garanti côté applicatif (vérifié avant creerCorrectionCv), pas par
// une contrainte DB.
export async function getCorrectionCvOuverte(
  candidatId: string,
  niveau: 1 | 2 | 3
): Promise<CorrectionCv | null> {
  const { data, error } = await getSupabaseClient()
    .from('corrections_cv')
    .select('*')
    .eq('candidat_id', candidatId)
    .eq('niveau', niveau)
    .neq('statut', 'corrige')
    .order('created_at', { ascending: false })
    .limit(1)
    .returns<CorrectionCvRow[]>()
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data ? mapRow(data) : null;
}

export async function getCorrectionCv(id: string): Promise<CorrectionCv> {
  const { data, error } = await getSupabaseClient()
    .from('corrections_cv')
    .select('*')
    .eq('id', id)
    .returns<CorrectionCvRow[]>()
    .single();

  if (error) {
    throw error;
  }

  return mapRow(data);
}

export async function setStatutCorrectionCv(
  id: string,
  statut: StatutCorrectionCv,
  transactionId?: string
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('corrections_cv')
    .update({
      statut,
      ...(transactionId ? { transaction_id: transactionId } : {}),
    })
    .eq('id', id);

  if (error) {
    throw error;
  }
}
