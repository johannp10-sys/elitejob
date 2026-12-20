import {
  dependancesRouteurIAParDefaut,
  obtenirResultatTacheIA,
  PROMPT_COMPATIBILITE,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import type { ScoreurCompatibilite } from './scoreur-ia';

// Scoreur de compatibilité réel : tâche « score-compatibilite » du routeur IA de l'Agent
// #22 (Flash, escalade vers Pro si le score est absent ou invalide). NON branché par
// défaut : l'Agent #10 utilise le scoreur simulé tant que celui-ci n'est pas injecté.
// Sans la clause d'analyse IA acceptée (CGU) par le candidat, rien ne part. Ne transmet
// que des données non identifiantes (compétences, séniorité, description d'offre).
const LONGUEUR_MAX_DESCRIPTION = 2000;

function scoreValide(r: Record<string, unknown>): boolean {
  return typeof r.score === 'number' && Number.isFinite(r.score);
}

export function creerScoreurCompatibiliteIA(
  deps: DependancesRouteurIA = dependancesRouteurIAParDefaut()
): ScoreurCompatibilite {
  return {
    moteur: 'ia',
    async scorer(offre, candidat) {
      const texte =
        `OFFRE : ${offre.titre} — ${offre.secteur} — ${offre.typeContrat} — ${offre.pays}\n` +
        `${offre.description.slice(0, LONGUEUR_MAX_DESCRIPTION)}\n\n` +
        `PROFIL : compétences = ${candidat.competences.join(', ') || 'aucune'} ; ` +
        `séniorité = ${candidat.niveauSeniorite ?? 'inconnue'}`;

      // Score absent ou invalide : le routeur escalade, puis laisse la tâche en attente
      // (TacheIAEnAttenteError) — jamais un score inventé.
      const r = await obtenirResultatTacheIA(
        {
          tache: 'score-compatibilite',
          agent: '#10',
          candidatId: candidat.candidatId,
          prompt: PROMPT_COMPATIBILITE,
          contenu: { texte },
          suffisant: scoreValide,
        },
        deps
      );
      return Math.min(100, Math.max(0, Math.round(r.score as number)));
    },
  };
}
