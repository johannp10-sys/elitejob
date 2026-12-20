import { getSupabaseClient } from './client';

// CV déposés pour la certification (contrôle des agents du 20/12/2026, A1, A2, A6). Chaque CV
// reçu par l'écran des pièces est noté avec son état ; le plus récent est le « CV courant ».
// Les niveaux 2 et 3 ne se comparent qu'aux déclarations de ce CV.

export type StatutCvCertification = 'recu' | 'en_attente_piece' | 'en_attente_analyse' | 'analyse' | 'illisible';

export interface CvCertification {
  cheminCv: string;
  statut: StatutCvCertification;
  deposeLe: string;
  majLe: string;
}

/** Un CV envoyé (ou renvoyé) devient le CV courant. */
export async function enregistrerCvCertification(candidatId: string, cheminCv: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('fn_enregistrer_cv_certification', {
    p_candidat: candidatId,
    p_chemin_cv: cheminCv,
  });
  if (error) throw new Error(`fn_enregistrer_cv_certification : ${error.message}`);
}

export async function statutCvCertification(
  candidatId: string,
  cheminCv: string,
  statut: StatutCvCertification
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('fn_statut_cv_certification', {
    p_candidat: candidatId,
    p_chemin_cv: cheminCv,
    p_statut: statut,
  });
  if (error) throw new Error(`fn_statut_cv_certification : ${error.message}`);
}

/** CV courant ; null si aucun CV n'a été envoyé par l'écran des pièces. */
export async function lireCvCertificationCourant(candidatId: string): Promise<CvCertification | null> {
  const { data, error } = await getSupabaseClient().rpc('fn_cv_certification_courant', { p_candidat: candidatId });
  if (error) throw new Error(`fn_cv_certification_courant : ${error.message}`);
  return (data as CvCertification | null) ?? null;
}
