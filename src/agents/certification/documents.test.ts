import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentPourLecture } from './documents';
import { deposerPiece, PieceRefuseeError, type StockagePieces } from '../transversal/agent-21-supabase';
import { JPEG_MINIMAL } from '../../test-support/fichiers-de-test';

test('pièce déposée → document à lire : lien temporaire créé au moment de la lecture', async () => {
  const durees: number[] = [];
  const stockage: StockagePieces = {
    async deposer() {},
    async lienTemporaire(chemin, duree) {
      durees.push(duree);
      return `https://stockage.test/signe/${chemin}`;
    },
    async lienDepot(chemin) {
      return `https://stockage.test/depot/${chemin}?jeton=d`;
    },
    async telecharger() {
      return new Uint8Array();
    },
  };
  const piece = await deposerPiece(
    { candidatId: '0b6f8c1e-3f7a-4d2b-9c1e-5a6b7c8d9e0f', type: 'diplome', octets: JPEG_MINIMAL },
    stockage
  );
  const doc = await documentPourLecture(piece, stockage);
  assert.deepEqual(doc, { type: 'diplome', chemin: piece.chemin, url: `https://stockage.test/signe/${piece.chemin}` });
  assert.deepEqual(durees, [600]);
  await assert.rejects(() => documentPourLecture({ chemin: '../x', type: 'cv' }, stockage), PieceRefuseeError);
});
