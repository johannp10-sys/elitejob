import { getSupabaseClient } from './client';
import type { PaysCode } from '../../../shared/types';

export interface ProfilCandidatPersiste {
  secteurs: string[];
  typesContrat: string[];
  localisations: string[];
  paysCibles: PaysCode[];
  competences: string[];
  scoreProfil: number;
}

// Les colonnes *_norm sont calculées par trigger côté base : on n'écrit que
// les valeurs brutes.
export async function upsertProfilCandidat(
  candidatId: string,
  profil: ProfilCandidatPersiste
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('profils_candidats')
    .upsert(
      {
        candidat_id: candidatId,
        secteurs: profil.secteurs,
        types_contrat: profil.typesContrat,
        localisations: profil.localisations,
        pays_cibles: profil.paysCibles,
        competences: profil.competences,
        score_profil: profil.scoreProfil,
      },
      { onConflict: 'candidat_id' }
    );

  if (error) {
    throw error;
  }
}
