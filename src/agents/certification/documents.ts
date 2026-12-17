import {
  DUREE_LIEN_DEFAUT_SECONDES,
  lienTemporairePiece,
  stockagePiecesSupabase,
  type PieceDeposee,
  type StockagePieces,
} from '../transversal/agent-21-supabase';
import type { DocumentSoumis } from './types';

// Prépare une pièce déposée dans l'espace privé (Agent #21) pour sa lecture : un lien
// temporaire signé (10 minutes par défaut) que le modèle de vision peut ouvrir, et le chemin
// de la pièce pour les lectures faites sur place (texte du CV). Le lien est créé au moment
// de la lecture, jamais à l'avance ni conservé.
export async function documentPourLecture(
  piece: Pick<PieceDeposee, 'chemin' | 'type'>,
  stockage: StockagePieces = stockagePiecesSupabase(),
  dureeSecondes: number = DUREE_LIEN_DEFAUT_SECONDES
): Promise<DocumentSoumis> {
  return {
    type: piece.type,
    chemin: piece.chemin,
    url: await lienTemporairePiece(piece.chemin, dureeSecondes, stockage),
  };
}
