import { insertReactionProfil } from '../../transversal/agent-21-supabase';
import { matcherOffre, type OptionsMatching, type ResultatMatching } from '../agent-10-matching';
import type { FiltreCommentaire } from './filtre-commentaire';
import { creerFiltreCommentaireAntiFraude } from '../../verification/agent-7-anti-fraude';
import type { StatutFiltreCommentaire, TypeReaction } from '../../../shared/types';

export type { FiltreCommentaire } from './filtre-commentaire';
export { filtreCommentaireSimule } from './filtre-commentaire';

// Agent #12 — Recommandation Candidats (côté recruteur).
//  * filtre OBLIGATOIRE visible_recruteur = true (colonne générée en base) :
//    l'option n'est pas exposée à l'appelant, elle est toujours activée ;
//  * profils ANONYMISÉS : ni nom, ni téléphone, ni email — la requête SQL du
//    pré-filtre ne les renvoie même pas ; la révélation passe par Agent #17
//    (TODO : pas encore construit) ;
//  * réutilise le Matching (Agent #10), donc DT-001.

export interface CandidatAnonymise {
  // Identifiant opaque servant plus tard à demander la révélation (Agent #17).
  reference: string;
  competences: string[];
  niveauSeniorite: string | null;
  scoreProfil: number | null;
  scoreCompatibilite: number;
  moteur: 'formule' | 'ia';
  repli?: string;
}

export interface DependancesRecommandationCandidats {
  matcher: (offreId: string, options: OptionsMatching) => Promise<ResultatMatching[]>;
}

const dependancesParDefaut: DependancesRecommandationCandidats = {
  matcher: (offreId, options) => matcherOffre(offreId, options),
};

export async function recommanderCandidats(
  offreId: string,
  dependances: DependancesRecommandationCandidats = dependancesParDefaut
): Promise<CandidatAnonymise[]> {
  const resultats = await dependances.matcher(offreId, { visibleRecruteurUniquement: true });

  return resultats.map((r) => ({
    reference: r.candidat.candidatId,
    competences: r.candidat.competences,
    niveauSeniorite: r.candidat.niveauSeniorite,
    scoreProfil: r.candidat.scoreProfil,
    scoreCompatibilite: r.scoreCompatibilite,
    moteur: r.moteur,
    ...(r.repli ? { repli: r.repli } : {}),
  }));
}

export interface ReactionRecruteur {
  candidatId: string;
  recruteurId: string;
  type: TypeReaction;
  commentaireTexte?: string;
}

export interface DependancesReaction {
  filtre: FiltreCommentaire;
  inserer: typeof insertReactionProfil;
}

const dependancesReactionParDefaut: DependancesReaction = {
  // Filtre réel de l'Agent #7 (17/12/2026, DT-026) ; le bouchon ne sert plus qu'aux tests.
  filtre: creerFiltreCommentaireAntiFraude(),
  inserer: insertReactionProfil,
};

// Enregistre une vue / un like / un favori / un commentaire dans
// reactions_profil. Un commentaire passe d'abord par le filtre anti-fuite de
// contact (Agent #7) ; son statut est stocké avec lui. Seul « ok » peut être livré au candidat.
export async function enregistrerReaction(
  reaction: ReactionRecruteur,
  dependances: DependancesReaction = dependancesReactionParDefaut
): Promise<{ commentaireFiltreStatut?: StatutFiltreCommentaire }> {
  if (reaction.type !== 'commentaire') {
    await dependances.inserer({
      candidatId: reaction.candidatId,
      recruteurId: reaction.recruteurId,
      type: reaction.type,
    });
    return {};
  }

  if (!reaction.commentaireTexte) {
    throw new Error('Un commentaire doit contenir du texte');
  }

  const { statut } = await dependances.filtre.filtrer(reaction.commentaireTexte);

  await dependances.inserer({
    candidatId: reaction.candidatId,
    recruteurId: reaction.recruteurId,
    type: 'commentaire',
    commentaireTexte: reaction.commentaireTexte,
    commentaireFiltreStatut: statut,
  });

  return { commentaireFiltreStatut: statut };
}
