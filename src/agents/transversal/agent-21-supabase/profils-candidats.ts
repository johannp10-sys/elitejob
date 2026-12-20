import { getSupabaseClient } from './client';
import type { NiveauSeniorite, PaysCode } from '../../../shared/types';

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

export interface PreferencesProfil {
  typesContrat: string[];
  localisations: string[];
  paysCibles: PaysCode[];
}

// Préférences déjà déclarées par le candidat (types de contrat, lieux, pays visés) : elles ne
// viennent pas du CV, et une nouvelle analyse de CV ne doit pas les effacer.
export async function lirePreferencesProfil(candidatId: string): Promise<PreferencesProfil | null> {
  const { data, error } = await getSupabaseClient()
    .from('profils_candidats')
    .select('types_contrat, localisations, pays_cibles')
    .eq('candidat_id', candidatId)
    .maybeSingle();

  if (error) {
    throw error;
  }
  if (!data) return null;
  return {
    typesContrat: data.types_contrat ?? [],
    localisations: data.localisations ?? [],
    paysCibles: data.pays_cibles ?? [],
  };
}

// Séniorité calculée par l'Agent #8a d'après les expériences du CV (colonne de `candidats`).
export async function enregistrerNiveauSeniorite(
  candidatId: string,
  niveau: NiveauSeniorite
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('candidats')
    .update({ niveau_seniorite: niveau })
    .eq('id', candidatId);

  if (error) {
    throw error;
  }
}
