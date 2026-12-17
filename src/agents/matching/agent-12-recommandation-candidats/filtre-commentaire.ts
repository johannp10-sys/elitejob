import type { StatutFiltreCommentaire } from '../../../shared/types';

export interface FiltreCommentaire {
  filtrer(texte: string): Promise<{ statut: StatutFiltreCommentaire }>;
}

// ⚠️ BOUCHON RÉSERVÉ AUX TESTS : il laisse passer tous les commentaires.
// Le filtre réel est celui de l'Agent #7 (verification/agent-7-anti-fraude,
// 17/12/2026), branché par défaut dans l'Agent #12.
export const filtreCommentaireSimule: FiltreCommentaire = {
  async filtrer() {
    return { statut: 'ok' };
  },
};
