import { getSupabaseClient } from './client';
import type { StatutFiltreCommentaire, TypeReaction } from '../../../shared/types';

export async function insertReactionProfil(input: {
  candidatId: string;
  recruteurId: string;
  type: TypeReaction;
  commentaireTexte?: string;
  commentaireFiltreStatut?: StatutFiltreCommentaire;
}): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('reactions_profil')
    .insert({
      candidat_id: input.candidatId,
      recruteur_id: input.recruteurId,
      type: input.type,
      commentaire_texte: input.commentaireTexte ?? null,
      commentaire_filtre_statut: input.commentaireFiltreStatut ?? null,
    });

  if (error) {
    throw error;
  }
}
