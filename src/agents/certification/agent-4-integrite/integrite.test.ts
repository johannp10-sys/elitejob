import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  comparerIdentites,
  niveau4DefinitivementRejete,
  verifierIntegrite,
  type IdentiteExtraite,
  type IdentiteReference,
  type LectureContenuCasier,
  type LectureIdentiteCasier,
  type VerificateurCasier,
} from './index';

const DOC = { type: 'casier', url: 'https://signed.test/casier.jpg' };

const CNI: IdentiteReference = {
  nom: 'Kouassi',
  prenoms: 'Jean-Marc Éric',
  dateNaissance: new Date('1990-04-12T00:00:00Z'),
  lieuNaissance: 'Abidjan-Cocody',
};

const IDENTITE_OK: IdentiteExtraite = {
  nom: 'KOUASSI',
  prenoms: 'Eric Jean Marc',
  dateNaissance: new Date('1990-04-12T00:00:00Z'),
  lieuNaissance: 'ABIDJAN COCODY',
};

// Espion : enregistre les lectures, pour prouver l'ordre et que le contenu
// n'est jamais lu quand l'identité ne correspond pas.
function espion(
  identite: Partial<LectureIdentiteCasier>,
  contenu: Partial<LectureContenuCasier> = {}
): { verificateur: VerificateurCasier; lectures: string[] } {
  const lectures: string[] = [];
  return {
    lectures,
    verificateur: {
      async lireIdentite() {
        lectures.push('identite');
        return { lisible: true, suspicionFalsification: false, ...identite };
      },
      async lireContenu() {
        lectures.push('contenu');
        return { lisible: true, mentionAuCasier: false, ...contenu };
      },
    },
  };
}

test('identité correspond (casse, accents, ordre des prénoms, tirets) + casier vierge → validé', async () => {
  const { verificateur, lectures } = espion({ identite: IDENTITE_OK }, { mentionAuCasier: false });
  const r = await verifierIntegrite(DOC, CNI, verificateur);

  assert.deepEqual(r, { niveau: 4, statut: 'valide' });
  assert.deepEqual(lectures, ['identite', 'contenu'], 'identité lue AVANT le contenu');
});

test('identité correspond + mention → rejet définitif (statut rejete, sans resoumission)', async () => {
  const { verificateur } = espion({ identite: IDENTITE_OK }, { mentionAuCasier: true });
  const r = await verifierIntegrite(DOC, CNI, verificateur);

  assert.equal(r.statut, 'rejete');
  assert.match(r.motifBlocage ?? '', /rejet définitif, aucune resoumission/);
  assert.equal(r.suspenduJusquA, undefined, 'pas de délai : rien à resoumettre');
  assert.equal(r.corrigible, undefined, 'pas de flux de correction');
});

test('ORDRE : identité différente → resoumission possible, et le contenu n\'est JAMAIS lu', async () => {
  // Le casier porte une mention : si le contenu était lu en premier, on aurait un rejet.
  const { verificateur, lectures } = espion(
    { identite: { ...IDENTITE_OK, dateNaissance: new Date('1991-04-12T00:00:00Z') } },
    { mentionAuCasier: true }
  );
  const r = await verifierIntegrite(DOC, CNI, verificateur);

  assert.equal(r.statut, 'suspendu', 'seul moment où la resoumission est autorisée');
  assert.match(r.motifBlocage ?? '', /date de naissance/);
  assert.ok(r.suspenduJusquA instanceof Date);
  assert.deepEqual(lectures, ['identite'], 'contenu jamais lu (données pénales d\'un tiers possible)');
});

test('identité : champs manquants sur le casier → non confirmée, resoumission possible', async () => {
  const { verificateur, lectures } = espion({ identite: { nom: 'Kouassi' } });
  const r = await verifierIntegrite(DOC, CNI, verificateur);

  assert.equal(r.statut, 'suspendu');
  assert.match(r.motifBlocage ?? '', /prénoms, date de naissance, lieu de naissance/);
  assert.deepEqual(lectures, ['identite']);
});

test('identité : seul le lieu de naissance diffère → resoumission possible, contenu non lu', async () => {
  const { verificateur, lectures } = espion(
    { identite: { ...IDENTITE_OK, lieuNaissance: 'Bouaké' } },
    { mentionAuCasier: true }
  );
  const r = await verifierIntegrite(DOC, CNI, verificateur);

  assert.equal(r.statut, 'suspendu');
  assert.match(r.motifBlocage ?? '', /\(lieu de naissance\)/);
  assert.deepEqual(lectures, ['identite']);
});

test('document illisible ou suspect à l\'étape d\'identité → resoumission possible, contenu non lu', async () => {
  for (const lecture of [{ lisible: false }, { suspicionFalsification: true }]) {
    const { verificateur, lectures } = espion({ identite: IDENTITE_OK, ...lecture });
    const r = await verifierIntegrite(DOC, CNI, verificateur);
    assert.equal(r.statut, 'suspendu', JSON.stringify(lecture));
    assert.deepEqual(lectures, ['identite']);
  }
});

test('identité confirmée mais contenu illisible → en attente (échec technique), jamais suspendu ni rejeté', async () => {
  const { verificateur } = espion({ identite: IDENTITE_OK }, { lisible: false });
  const r = await verifierIntegrite(DOC, CNI, verificateur);
  assert.equal(r.statut, 'en_attente');
});

test('sans CNI de référence → en attente, aucune lecture du casier', async () => {
  const { verificateur, lectures } = espion({ identite: IDENTITE_OK }, { mentionAuCasier: true });
  const r = await verifierIntegrite(DOC, null, verificateur);
  assert.equal(r.statut, 'en_attente');
  assert.deepEqual(lectures, []);
});

test('bouchon simulé par défaut : aucune identité lue → jamais validé (fermé par défaut)', async () => {
  const r = await verifierIntegrite(DOC, CNI);
  assert.equal(r.statut, 'suspendu');
});

test('comparerIdentites : liste précisément les champs différents', () => {
  assert.deepEqual(comparerIdentites(CNI, IDENTITE_OK), { correspond: true, champsDifferents: [] });
  assert.deepEqual(
    comparerIdentites(CNI, { ...IDENTITE_OK, nom: 'Koffi' }),
    { correspond: false, champsDifferents: ['nom'] }
  );
  assert.deepEqual(
    comparerIdentites(CNI, undefined).champsDifferents,
    ['nom', 'prénoms', 'date de naissance', 'lieu de naissance']
  );
});

test('« jamais après » : un niveau 4 déjà rejeté est détecté pour bloquer tout réexamen', () => {
  assert.equal(niveau4DefinitivementRejete([{ niveau: 4, statut: 'rejete' }]), true);
  assert.equal(niveau4DefinitivementRejete([{ niveau: 4, statut: 'suspendu' }]), false);
  assert.equal(niveau4DefinitivementRejete([{ niveau: 3, statut: 'rejete' }]), false);
  assert.equal(niveau4DefinitivementRejete([]), false);
});
