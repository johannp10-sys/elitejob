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
  /** Version du dépôt (contre-audit de la PR n° 10) : la plus haute est le CV courant. */
  version?: number;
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

// Contre-audit de la PR n° 10 : chaque dépôt reçoit une version ; le résultat d'une analyse et
// le statut ne sont écrits que si leur version est encore celle du CV courant.

/** Dépose (ou redépose) un CV : il devient le CV courant ; renvoie sa version. */
export async function deposerCvCertification(candidatId: string, cheminCv: string): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc('fn_deposer_cv_certification', {
    p_candidat: candidatId,
    p_chemin_cv: cheminCv,
  });
  if (error) throw new Error(`fn_deposer_cv_certification : ${error.message}`);
  const version = Number(data);
  if (!Number.isInteger(version) || version < 1) throw new Error('fn_deposer_cv_certification : version illisible');
  return version;
}

/** Statut d'un CV ; false si une version plus récente a été déposée entre-temps (rien n'est écrit). */
export async function statutCvCertificationVersion(
  candidatId: string,
  cheminCv: string,
  version: number,
  statut: StatutCvCertification
): Promise<boolean> {
  const { data, error } = await getSupabaseClient().rpc('fn_statut_cv_certification_version', {
    p_candidat: candidatId,
    p_chemin_cv: cheminCv,
    p_version: version,
    p_statut: statut,
  });
  if (error) throw new Error(`fn_statut_cv_certification_version : ${error.message}`);
  return data === true;
}

/** Version du CV courant du candidat ; null s'il n'a déposé aucun CV. */
export async function versionCvCourante(candidatId: string): Promise<number | null> {
  const { data, error } = await getSupabaseClient().rpc('fn_version_cv_courante', { p_candidat: candidatId });
  if (error) throw new Error(`fn_version_cv_courante : ${error.message}`);
  return data === null || data === undefined ? null : Number(data);
}
