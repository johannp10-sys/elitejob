import { upsertProfilCandidat } from '../../transversal/agent-21-supabase';
import type { NiveauSeniorite, PaysCode } from '../../../shared/types';

// Agent #9 — Scoring : note 0-100 du profil (complétude + cohérence), à
// recalculer à chaque mise à jour du profil. Ne mesure PAS la compatibilité
// avec une offre (c'est le rôle d'Agent #10).
//
// Le profil normalisé provient d'Agent #8a, pas encore construit : il est
// fourni par l'appelant en attendant. TODO : appeler ce module automatiquement
// à chaque mise à jour du profil dès qu'Agent #8a existera.

export interface ExperienceProfil {
  entreprise?: string;
  debut?: Date;
  fin?: Date;
}

export interface DiplomeProfil {
  etablissement?: string;
  date?: Date;
}

export interface ProfilNormalise {
  secteurs: string[];
  typesContrat: string[];
  localisations: string[];
  paysCibles: PaysCode[];
  competences: string[];
  niveauSeniorite?: NiveauSeniorite;
  experiences?: ExperienceProfil[];
  diplomes?: DiplomeProfil[];
}

const COMPETENCES_POUR_SCORE_PLEIN = 5;
const POIDS_COMPLETUDE = 0.7;
const POIDS_COHERENCE = 0.3;
const PENALITE_PAR_INCOHERENCE = 25;

function pointsCompletude(profil: ProfilNormalise): number {
  let points = 0;
  if (profil.secteurs.length > 0) points += 15;
  points += 25 * Math.min(profil.competences.length, COMPETENCES_POUR_SCORE_PLEIN) / COMPETENCES_POUR_SCORE_PLEIN;
  if (profil.typesContrat.length > 0) points += 10;
  if (profil.localisations.length > 0) points += 10;
  if (profil.paysCibles.length > 0) points += 10;
  if (profil.niveauSeniorite) points += 10;
  if ((profil.experiences ?? []).length > 0) points += 10;
  if ((profil.diplomes ?? []).length > 0) points += 10;
  return points;
}

function compterIncoherences(profil: ProfilNormalise, maintenant: Date): number {
  let incoherences = 0;

  for (const experience of profil.experiences ?? []) {
    if (experience.debut && experience.fin && experience.fin < experience.debut) incoherences++;
    if (experience.debut && experience.debut > maintenant) incoherences++;
    if (experience.fin && experience.fin > maintenant) incoherences++;
  }
  for (const diplome of profil.diplomes ?? []) {
    if (diplome.date && diplome.date > maintenant) incoherences++;
  }

  return incoherences;
}

export function calculerScoreProfil(profil: ProfilNormalise, maintenant: Date = new Date()): number {
  const completude = pointsCompletude(profil);
  const coherence = Math.max(0, 100 - PENALITE_PAR_INCOHERENCE * compterIncoherences(profil, maintenant));
  const score = Math.round(POIDS_COMPLETUDE * completude + POIDS_COHERENCE * coherence);
  return Math.min(100, Math.max(0, score));
}

// Calcule le score et persiste profil + score (via Agent #21). À rappeler à
// chaque mise à jour du profil.
export async function enregistrerProfilEtScore(
  candidatId: string,
  profil: ProfilNormalise
): Promise<number> {
  const scoreProfil = calculerScoreProfil(profil);

  await upsertProfilCandidat(candidatId, {
    secteurs: profil.secteurs,
    typesContrat: profil.typesContrat,
    localisations: profil.localisations,
    paysCibles: profil.paysCibles,
    competences: profil.competences,
    scoreProfil,
  });

  return scoreProfil;
}
