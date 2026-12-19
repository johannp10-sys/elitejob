import type { CandidatPreFiltre, Offre } from '../../transversal/agent-21-supabase';
import { normaliserTexte } from '../../../shared/normalisation';

// Scoring de compatibilité candidat ↔ offre par IA. Tout appel IA doit passer
// par Agent #22 (DeepSeek), qui n'existe pas encore : bouchon simulé, même
// principe que les vérificateurs d'Agent #1-#4.
// TODO : brancher Agent #22 ici quand il sera construit.
export interface ScoreurCompatibilite {
  /** Moteur réellement utilisé, montré au recruteur et tracé (V3, audit du 19/12/2026). */
  moteur?: 'formule' | 'ia';
  scorer(offre: Offre, candidat: CandidatPreFiltre): Promise<number>;
}

// Bouchon déterministe : part des compétences du candidat retrouvées dans la
// description de l'offre (70 %), mêlée au score de profil (30 %).
export const scoreurCompatibiliteSimule: ScoreurCompatibilite = {
  moteur: 'formule',
  async scorer(offre, candidat) {
    const description = normaliserTexte(`${offre.titre} ${offre.description}`) ?? '';
    const competences = candidat.competences
      .map((c) => normaliserTexte(c))
      .filter((c): c is string => c !== null);

    const trouvees = competences.filter((c) => description.includes(c)).length;
    const recouvrement = competences.length === 0 ? 0 : (trouvees / competences.length) * 100;

    return Math.round(0.7 * recouvrement + 0.3 * (candidat.scoreProfil ?? 50));
  },
};
