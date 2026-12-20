import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  candidatDeLaPiece,
  cheminPieceValide,
  deposerPiece,
  detecterFormat,
  lienTemporairePiece,
  PieceRefuseeError,
  stockagePiecesSupabase,
  TAILLE_MAX_PIECE,
  telechargerPiece,
  type StockagePieces,
} from './pieces';
import {
  DOC_ANCIEN,
  docxAvecTexte,
  JPEG_MINIMAL,
  pdfAvecTexte,
  PNG_MINIMAL,
  WEBP_MINIMAL,
  zipQuelconque,
} from '../../../test-support/fichiers-de-test';

const CANDIDAT = '0b6f8c1e-3f7a-4d2b-9c1e-5a6b7c8d9e0f';

function stockageEnMemoire() {
  const fichiers = new Map<string, { octets: Uint8Array; mime: string }>();
  const liens: Array<{ chemin: string; duree: number }> = [];
  const stockage: StockagePieces = {
    async deposer(chemin, octets, mime) {
      if (fichiers.has(chemin)) throw new Error('existe déjà');
      fichiers.set(chemin, { octets, mime });
    },
    async lienTemporaire(chemin, duree) {
      liens.push({ chemin, duree });
      return `https://stockage.test/signe/${chemin}?jeton=x`;
    },
    async lienDepot(chemin) {
      return `https://stockage.test/depot/${chemin}?jeton=d`;
    },
    async telecharger(chemin) {
      const f = fichiers.get(chemin);
      if (!f) throw new Error('introuvable');
      return f.octets;
    },
  };
  return { stockage, fichiers, liens };
}

test('format reconnu sur les octets, jamais sur le nom', async () => {
  assert.equal(detecterFormat(JPEG_MINIMAL), 'jpeg');
  assert.equal(detecterFormat(PNG_MINIMAL), 'png');
  assert.equal(detecterFormat(WEBP_MINIMAL), 'webp');
  assert.equal(detecterFormat(pdfAvecTexte([['Bonjour']])), 'pdf');
  assert.equal(detecterFormat(await docxAvecTexte(['Bonjour'])), 'docx');
  assert.equal(detecterFormat(await zipQuelconque()), null, 'un ZIP qui n\'est pas un Word');
  assert.equal(detecterFormat(DOC_ANCIEN), null, 'ancien Word .doc non lu');
  assert.equal(detecterFormat(new TextEncoder().encode('<html>')), null);
  assert.equal(detecterFormat(new Uint8Array()), null);
});

test('dépôt : chemin propre au candidat, nom unique, type MIME tiré du contenu', async () => {
  const { stockage, fichiers } = stockageEnMemoire();
  const a = await deposerPiece({ candidatId: CANDIDAT, type: 'cni_recto', octets: JPEG_MINIMAL }, stockage);
  const b = await deposerPiece({ candidatId: CANDIDAT, type: 'cni_recto', octets: JPEG_MINIMAL }, stockage);
  assert.match(a.chemin, new RegExp(`^${CANDIDAT}/cni_recto/[0-9a-f-]{36}\\.jpeg$`));
  assert.notEqual(a.chemin, b.chemin, 'une resoumission n\'écrase jamais');
  assert.equal(fichiers.get(a.chemin)?.mime, 'image/jpeg');
  assert.equal(a.taille, JPEG_MINIMAL.byteLength);

  const cv = await deposerPiece({ candidatId: CANDIDAT, type: 'cv', octets: await docxAvecTexte(['CV']) }, stockage);
  assert.equal(cv.format, 'docx');
  assert.equal(
    fichiers.get(cv.chemin)?.mime,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  assert.equal(candidatDeLaPiece(cv.chemin), CANDIDAT);
});

test('dépôt refusé : mauvais format pour le type, vide, trop lourd, candidat invalide', async () => {
  const { stockage, fichiers } = stockageEnMemoire();
  const cas: Array<[Parameters<typeof deposerPiece>[0], RegExp]> = [
    [{ candidatId: CANDIDAT, type: 'cv', octets: JPEG_MINIMAL }, /PDF ou un Word/],
    [{ candidatId: CANDIDAT, type: 'cv', octets: DOC_ANCIEN }, /PDF ou un Word/],
    [{ candidatId: CANDIDAT, type: 'diplome', octets: pdfAvecTexte([['x']]) }, /photo/],
    [{ candidatId: CANDIDAT, type: 'passeport', octets: new Uint8Array() }, /vide/],
    [{ candidatId: CANDIDAT, type: 'passeport', octets: new Uint8Array(TAILLE_MAX_PIECE + 1).fill(0xff) }, /trop lourd/],
    [{ candidatId: '../autre', type: 'passeport', octets: JPEG_MINIMAL }, /candidat invalide/],
    [{ candidatId: CANDIDAT, type: 'inconnu' as never, octets: JPEG_MINIMAL }, /inconnu/],
  ];
  for (const [entree, motif] of cas) {
    await assert.rejects(() => deposerPiece(entree, stockage), (e: unknown) => e instanceof PieceRefuseeError && motif.test(e.message));
  }
  assert.equal(fichiers.size, 0, 'rien n\'est déposé quand la pièce est refusée');
});

test('lien temporaire : 10 minutes par défaut, une heure au plus, chemin contrôlé', async () => {
  const { stockage, liens } = stockageEnMemoire();
  const piece = await deposerPiece({ candidatId: CANDIDAT, type: 'casier_judiciaire', octets: PNG_MINIMAL }, stockage);
  const url = await lienTemporairePiece(piece.chemin, undefined, stockage);
  assert.match(url, /^https:\/\//);
  assert.deepEqual(liens, [{ chemin: piece.chemin, duree: 600 }]);

  await assert.rejects(() => lienTemporairePiece(piece.chemin, 3601, stockage), PieceRefuseeError);
  await assert.rejects(() => lienTemporairePiece(piece.chemin, 0, stockage), PieceRefuseeError);
  for (const mauvais of [`${CANDIDAT}/../secret.pdf`, `${CANDIDAT}/cv/x.pdf`, 'autre-espace/fichier', '']) {
    assert.equal(cheminPieceValide(mauvais), false);
    await assert.rejects(() => lienTemporairePiece(mauvais, 600, stockage), PieceRefuseeError);
    await assert.rejects(() => telechargerPiece(mauvais, stockage), PieceRefuseeError);
  }
  assert.deepEqual(await telechargerPiece(piece.chemin, stockage), PNG_MINIMAL);
});

test('point 7 de la recette : l’espace des pièces est créé privé, et refusé s’il est public', async () => {
  const { remplacerClientSupabasePourTests } = await import('./client');
  const creations: unknown[] = [];
  let seau: { public: boolean } | null = { public: true };
  const faux = {
    storage: {
      async getBucket() {
        return seau ? { data: seau, error: null } : { data: null, error: { message: 'Bucket not found' } };
      },
      async createBucket(nom: string, options: unknown) {
        creations.push({ nom, options });
        return { data: { name: nom }, error: null };
      },
      from() {
        return { async createSignedUploadUrl(chemin: string) { return { data: { signedUrl: `https://stockage.test/${chemin}` }, error: null }; } };
      },
    },
  };
  remplacerClientSupabasePourTests(faux as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
  try {
    const stockage = stockagePiecesSupabase();
    const chemin = '11111111-1111-4111-8111-111111111111/cv/22222222-2222-4222-8222-222222222222.pdf';
    // Espace public : aucun lien d'envoi n'est donné.
    await assert.rejects(stockage.lienDepot(chemin), /est public : il doit être privé/);
    // Espace absent : il est créé privé, avec la taille et les formats limités.
    seau = null;
    assert.match(await stockage.lienDepot(chemin), /^https:\/\/stockage\.test\//);
    assert.equal(creations.length, 1);
    const options = (creations[0] as { nom: string; options: { public: boolean; fileSizeLimit: number } });
    assert.equal(options.nom, 'pieces-candidats');
    assert.equal(options.options.public, false);
    assert.equal(options.options.fileSizeLimit, 10 * 1024 * 1024);
  } finally {
    remplacerClientSupabasePourTests(null);
  }
});
