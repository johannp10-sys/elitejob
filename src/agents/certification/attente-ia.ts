import { estAnalyseIAEnAttente } from '../transversal/agent-22-deepseek';
import type { ResultatVerificationNiveau } from './types';

// Lecture IA impossible pour l'instant (clause d'analyse IA des CGU non acceptée, panne,
// route désactivée, réponse peu sûre) : le niveau reste `en_attente`, sans suspension ni
// pénalité, et pourra être relancé sur le même document. Toute autre erreur remonte.
export async function lireOuAttendre<T>(
  niveau: ResultatVerificationNiveau['niveau'],
  lecture: () => Promise<T>
): Promise<{ ok: true; valeur: T } | { ok: false; resultat: ResultatVerificationNiveau }> {
  try {
    return { ok: true, valeur: await lecture() };
  } catch (erreur) {
    if (!estAnalyseIAEnAttente(erreur)) throw erreur;
    return {
      ok: false,
      resultat: {
        niveau,
        statut: 'en_attente',
        motifBlocage: 'Analyse du document indisponible pour le moment : vérification à relancer, sans pénalité',
      },
    };
  }
}
