import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { LIMITE_MAX_CANDIDATS_IA, matcherOffre } from './index';
import type { ScoreurCompatibilite } from './scoreur-ia';
import type { CandidatPreFiltre } from '../../transversal/agent-21-supabase';
import {
  creerBaseDeTest,
  dependancesMatchingPglite,
  insererCandidat,
  insererOffre,
  insererProfil,
} from '../../../test-support/base-de-test';
import { normaliserTexte } from '../../../shared/normalisation';

// Preuve de DT-001 : sur une base de 1000 candidats, le scoring IA n'est appelé
// QUE sur le résultat du pré-filtrage SQL — jamais sur la base complète. Le
// pré-filtre exécuté ici est la vraie fonction SQL, rejouée dans un Postgres
// (PGlite) qui charge les vraies migrations.

class ScoreurEspion implements ScoreurCompatibilite {
  appels: CandidatPreFiltre[] = [];
  async scorer(_offre: unknown, candidat: CandidatPreFiltre): Promise<number> {
    this.appels.push(candidat);
    return 80;
  }
}

let db: PGlite;
const ciblesIds = new Set<string>();
const autresIds = new Set<string>();
let offreCibleId: string;

const SECTEURS_BRUIT = [
  'Mines', 'Télécoms', 'Énergie', 'Banque', 'Assurance',
  'Santé', 'Agro-industrie', 'Transport', 'Commerce', 'Éducation',
];
// Variantes d'écriture d'un même secteur : la comparaison doit être normalisée.
const VARIANTES_GENIE_CIVIL = ['GÉNIE CIVIL', 'genie civil ', '  Génie   civil'];

before(async () => {
  db = await creerBaseDeTest();
  let n = 0;

  // 12 candidats qui correspondent réellement à l'offre (variantes d'écriture,
  // profils sans préférence de contrat / pays / localisation).
  for (let i = 0; i < 12; i++) {
    const id = await insererCandidat(db, n++);
    await insererProfil(db, id, {
      secteurs: [VARIANTES_GENIE_CIVIL[i % 3]],
      typesContrat: i % 4 === 0 ? [] : [i % 2 === 0 ? 'cdi' : 'CDI '],
      paysCibles: i % 3 === 0 ? [] : ['CI'],
      localisations: i % 5 === 0 ? [] : [i % 2 === 0 ? 'Abidjan' : 'ABIDJAN'],
      competences: ['béton', 'topographie'],
    });
    ciblesIds.add(id);
  }

  // 400 candidats : mauvais secteur (tout le reste parfait).
  for (let i = 0; i < 400; i++) {
    const id = await insererCandidat(db, n++);
    await insererProfil(db, id, {
      secteurs: [SECTEURS_BRUIT[i % SECTEURS_BRUIT.length]],
      typesContrat: ['CDI'], paysCibles: ['CI'], localisations: ['Abidjan'],
    });
    autresIds.add(id);
  }
  // 200 : bon secteur, mauvais pays.
  for (let i = 0; i < 200; i++) {
    const id = await insererCandidat(db, n++);
    await insererProfil(db, id, {
      secteurs: ['Génie civil'], typesContrat: ['CDI'], paysCibles: ['SN'], localisations: ['Abidjan'],
    });
    autresIds.add(id);
  }
  // 200 : bon secteur et pays, mauvais type de contrat.
  for (let i = 0; i < 200; i++) {
    const id = await insererCandidat(db, n++);
    await insererProfil(db, id, {
      secteurs: ['Génie civil'], typesContrat: ['CDD'], paysCibles: ['CI'], localisations: ['Abidjan'],
    });
    autresIds.add(id);
  }
  // 100 : bon secteur, pays et contrat, mauvaise localisation.
  for (let i = 0; i < 100; i++) {
    const id = await insererCandidat(db, n++);
    await insererProfil(db, id, {
      secteurs: ['Génie civil'], typesContrat: ['CDI'], paysCibles: ['CI'], localisations: ['Dakar'],
    });
    autresIds.add(id);
  }
  // 88 : candidats sans aucun profil.
  for (let i = 0; i < 88; i++) {
    autresIds.add(await insererCandidat(db, n++));
  }

  assert.equal(ciblesIds.size + autresIds.size, 1000);

  offreCibleId = await insererOffre(db, {
    secteur: 'genie civil',
    typeContrat: 'cdi',
    pays: 'CI',
    localisation: 'abidjan',
    dateLimiteSql: 'current_date + 30',
  });
});

after(async () => {
  await db.close();
});

test('DT-001 : sur 1000 candidats, l\'IA ne score que les 12 pré-filtrés', async () => {
  const espion = new ScoreurEspion();
  const resultats = await matcherOffre(offreCibleId, {}, dependancesMatchingPglite(db, espion));

  assert.equal(espion.appels.length, 12, 'exactement les 12 candidats pré-filtrés');
  assert.ok(espion.appels.length < 1000 / 10, 'jamais un scoring sur la base complète');

  const appeles = new Set(espion.appels.map((c) => c.candidatId));
  assert.deepEqual(appeles, ciblesIds, 'ceux qui correspondent, et eux seuls');
  for (const id of appeles) {
    assert.ok(!autresIds.has(id), `candidat non correspondant scoré par l'IA : ${id}`);
  }
  assert.equal(resultats.length, 12);
});

test('DT-001 : comparaison normalisée (accents, casse, espaces) — variantes toutes retrouvées', async () => {
  const espion = new ScoreurEspion();
  await matcherOffre(offreCibleId, {}, dependancesMatchingPglite(db, espion));

  const secteursVus = await db.query<{ secteurs: string[] }>(
    'select secteurs from profils_candidats where candidat_id = any($1::uuid[])',
    [espion.appels.map((c) => c.candidatId)]
  );
  const variantes = new Set(secteursVus.rows.flatMap((r) => r.secteurs));
  assert.deepEqual(variantes, new Set(VARIANTES_GENIE_CIVIL));
});

test('DT-001 : plafond dur — 300 candidats correspondent, l\'IA n\'en score que 50', async () => {
  for (let i = 0; i < 300; i++) {
    const id = await insererCandidat(db, 10_000 + i);
    await insererProfil(db, id, { secteurs: ['Logistique'], typesContrat: ['CDI'], paysCibles: ['CI'] });
  }
  const offreId = await insererOffre(db, { secteur: 'Logistique', typeContrat: 'CDI', pays: 'CI' });

  const espion = new ScoreurEspion();
  await matcherOffre(offreId, {}, dependancesMatchingPglite(db, espion));

  assert.equal(espion.appels.length, LIMITE_MAX_CANDIDATS_IA);
  assert.ok(espion.appels.length < 300);
});

test('DT-001 : garde-fou — si le pré-filtre renvoyait trop de candidats, aucun appel IA', async () => {
  const espion = new ScoreurEspion();
  const trop: CandidatPreFiltre[] = Array.from({ length: LIMITE_MAX_CANDIDATS_IA + 1 }, (_, i) => ({
    candidatId: `c${i}`, competences: [], niveauSeniorite: null, scoreProfil: null,
  }));
  const dependances = {
    ...dependancesMatchingPglite(db, espion),
    prefiltrer: async () => trop,
  };

  await assert.rejects(() => matcherOffre(offreCibleId, {}, dependances), /DT-001/);
  assert.equal(espion.appels.length, 0);
});

test('offre expirée : exclue dès le jour même de l\'expiration, aucun appel IA', async () => {
  const base = { secteur: 'Génie civil', typeContrat: 'CDI', pays: 'CI' };
  const hier = await insererOffre(db, { ...base, dateLimiteSql: 'current_date - 1' });
  const aujourdhui = await insererOffre(db, { ...base, dateLimiteSql: 'current_date' });
  const sansLimite = await insererOffre(db, { ...base, dateLimiteSql: null });
  const statutExpire = await insererOffre(db, { ...base, dateLimiteSql: 'current_date + 30', statut: 'expiree' });

  const appelsPour = async (offreId: string): Promise<number> => {
    const espion = new ScoreurEspion();
    await matcherOffre(offreId, {}, dependancesMatchingPglite(db, espion));
    return espion.appels.length;
  };

  assert.equal(await appelsPour(hier), 0, 'date limite dépassée : 0 appel IA');
  assert.equal(await appelsPour(statutExpire), 0, 'statut expirée : 0 appel IA');
  assert.ok((await appelsPour(aujourdhui)) > 0, 'date limite = aujourd\'hui : encore valable');
  assert.ok((await appelsPour(sansLimite)) > 0, 'date limite NULL : jamais expirée par ce champ');
});

test('offre inexistante : aucun appel IA', async () => {
  const espion = new ScoreurEspion();
  const resultats = await matcherOffre(
    '00000000-0000-0000-0000-000000000000', {}, dependancesMatchingPglite(db, espion)
  );
  assert.deepEqual(resultats, []);
  assert.equal(espion.appels.length, 0);
});

test('normalisation : la version TypeScript et la fonction SQL donnent le même résultat', async () => {
  const echantillons = ['GÉNIE CIVIL', '  Génie   civil ', 'Télécoms', 'ÉNERGIE', 'CDI ', 'Abidjan', '   ', 'Côte d\'Ivoire', 'ÀÂÄ ÇÉÈÊË ÎÏ ÔÖ ÙÛÜ ÿ'];
  for (const texte of echantillons) {
    const sql = await db.query<{ n: string | null }>('select fn_normaliser_texte($1) as n', [texte]);
    assert.equal(sql.rows[0].n, normaliserTexte(texte), `divergence sur "${texte}"`);
  }
});
