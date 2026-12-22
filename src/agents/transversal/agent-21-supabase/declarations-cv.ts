import { getSupabaseClient } from './client';

// Déclarations du CV (études, expériences) par version de CV lue (C2, audit du 19/12/2026,
// DT-046). Écrites par l'Agent #8 après la lecture « analyse-cv », lues par l'Agent #23
// pour comparer les pièces des niveaux 2 et 3, même déposées plus tard.

export interface DiplomeDeclare {
  intitule?: string;
  etablissement?: string;
  annee?: number;
}

export interface ExperienceDeclaree {
  poste?: string;
  entreprise?: string;
  debut?: string; // AAAA-MM
  fin?: string; // AAAA-MM ; absente si en cours ou non indiquée
  enCours: boolean;
}

export interface DeclarationsCv {
  cheminCv: string;
  diplomes: DiplomeDeclare[];
  experiences: ExperienceDeclaree[];
  luLe: string;
}

export async function enregistrerDeclarationsCv(
  candidatId: string,
  cheminCv: string,
  diplomes: DiplomeDeclare[],
  experiences: ExperienceDeclaree[]
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('fn_enregistrer_declarations_cv', {
    p_candidat: candidatId,
    p_chemin_cv: cheminCv,
    p_diplomes: diplomes,
    p_experiences: experiences,
  });
  if (error) throw new Error(`fn_enregistrer_declarations_cv : ${error.message}`);
}

/** Dernière lecture du CV du candidat ; null si aucun CV n'a encore été lu. */
export async function lireDernieresDeclarationsCv(candidatId: string): Promise<DeclarationsCv | null> {
  const { data, error } = await getSupabaseClient().rpc('fn_dernieres_declarations_cv', { p_candidat: candidatId });
  if (error) throw new Error(`fn_dernieres_declarations_cv : ${error.message}`);
  return (data as DeclarationsCv | null) ?? null;
}

export interface AnalyseCvPersistee {
  secteurs: string[];
  competences: string[];
  typesContrat: string[];
  localisations: string[];
  paysCibles: string[];
  scoreProfil: number;
  niveauSeniorite?: string;
  cheminCv?: string;
  diplomes: DiplomeDeclare[];
  experiences: ExperienceDeclaree[];
}

export type IssueEcritureAnalyse = 'enregistree' | 'depassee';

/**
 * A3 (contrôle des agents du 20/12/2026) : profil, score, séniorité et déclarations du CV écrits
 * en une seule transaction ; si une écriture échoue, rien ne change.
 * Contre-audit de la PR n° 10 : avec la version du dépôt, rien n'est écrit si un CV plus récent a
 * été déposé entre-temps (« depassee »).
 */
export async function enregistrerAnalyseCv(
  candidatId: string,
  a: AnalyseCvPersistee,
  versionCv?: number
): Promise<IssueEcritureAnalyse> {
  const params = {
    p_candidat: candidatId,
    p_secteurs: a.secteurs,
    p_competences: a.competences,
    p_types_contrat: a.typesContrat,
    p_localisations: a.localisations,
    p_pays_cibles: a.paysCibles,
    p_score_profil: a.scoreProfil,
    p_niveau_seniorite: a.niveauSeniorite ?? null,
    p_chemin_cv: a.cheminCv ?? null,
    p_diplomes: a.diplomes,
    p_experiences: a.experiences,
  };
  if (versionCv === undefined) {
    const { error } = await getSupabaseClient().rpc('fn_enregistrer_analyse_cv', params);
    if (error) throw new Error(`fn_enregistrer_analyse_cv : ${error.message}`);
    return 'enregistree';
  }
  const { data, error } = await getSupabaseClient().rpc('fn_enregistrer_analyse_cv_version', { ...params, p_version: versionCv });
  if (error) throw new Error(`fn_enregistrer_analyse_cv_version : ${error.message}`);
  if (data !== 'enregistree' && data !== 'depassee') throw new Error('fn_enregistrer_analyse_cv_version : issue illisible');
  return data;
}
