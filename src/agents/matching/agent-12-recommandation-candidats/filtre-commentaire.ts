import type { StatutFiltreCommentaire } from '../../../shared/types';

export interface FiltreCommentaire {
  filtrer(texte: string): Promise<{ statut: StatutFiltreCommentaire }>;
}

// ⚠️ BOUCHON — TODO BLOQUANT AVANT LA MISE EN PRODUCTION.
// Tout commentaire d'un recruteur doit être filtré à 100 % par Agent #7
// (Anti-Fraude) avant livraison au candidat, pour bloquer toute fuite de
// contact (règle d'anonymat, CLAUDE.md). Agent #7 n'existe pas encore : ce
// bouchon LAISSE PASSER TOUS LES COMMENTAIRES TELS QUELS. Tant qu'il est
// utilisé, aucun commentaire ne doit être livré à un vrai candidat.
export const filtreCommentaireSimule: FiltreCommentaire = {
  async filtrer() {
    return { statut: 'ok' };
  },
};
