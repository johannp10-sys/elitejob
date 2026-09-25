import {
  dependancesAgent22ParDefaut,
  interrogerTexteIA,
  PROMPT_COMPATIBILITE,
  AnalyseIAIndisponibleError,
  type DependancesAgent22,
} from '../../transversal/agent-22-deepseek';
import type { ScoreurCompatibilite } from './scoreur-ia';

// Scoreur de compatibilité réel (via Agent #22). NON branché par défaut :
// Agent #10 continue d'utiliser le scoreur simulé tant que celui-ci n'est pas
// injecté. Même injecté, l'Agent #22 refuse tant que le consentement CGU n'est
// pas branché (DT-012). Ne transmet que des données non identifiantes
// (compétences, séniorité, description d'offre).
const LONGUEUR_MAX_DESCRIPTION = 2000;

export function creerScoreurCompatibiliteIA(
  deps: DependancesAgent22 = dependancesAgent22ParDefaut()
): ScoreurCompatibilite {
  return {
    async scorer(offre, candidat) {
      const texte =
        `OFFRE : ${offre.titre} — ${offre.secteur} — ${offre.typeContrat} — ${offre.pays}\n` +
        `${offre.description.slice(0, LONGUEUR_MAX_DESCRIPTION)}\n\n` +
        `PROFIL : compétences = ${candidat.competences.join(', ') || 'aucune'} ; ` +
        `séniorité = ${candidat.niveauSeniorite ?? 'inconnue'}`;

      const r = await interrogerTexteIA(
        { candidatId: candidat.candidatId, prompt: PROMPT_COMPATIBILITE, texte },
        deps
      );

      if (typeof r.score !== 'number' || Number.isNaN(r.score)) {
        throw new AnalyseIAIndisponibleError('Score de compatibilité absent ou invalide');
      }
      return Math.min(100, Math.max(0, Math.round(r.score)));
    },
  };
}
