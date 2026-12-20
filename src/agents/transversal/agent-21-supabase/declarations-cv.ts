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
