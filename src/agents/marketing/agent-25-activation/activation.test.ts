import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import { creerBaseDeTest, insererCandidat } from '../../../test-support/base-de-test';
import type { CampagneActivation, CibleActivation } from '../../transversal/agent-21-supabase';
import { executerCampagne, lienDesabonnement, preparerCampagne } from '.';
import { traiterRequeteDesabonnement } from '../../../api/desabonnement';
import { handler } from '../../../api/lambda';
import { signerJeton, verifierJeton } from '../../../shared/jetons';

const sauve = { ...process.env };
beforeEach(() => {
  process.env.ELITEJOB_SECRET_JETONS = 's'.repeat(40);
  process.env.ELITEJOB_URL_PUBLIQUE = 'https://elitejob.example';
});
afterEach(() => {
  for (const cle of ['ELITEJOB_SECRET_JETONS', 'ELITEJOB_URL_PUBLIQUE']) {
    if (sauve[cle] === undefined) delete process.env[cle];
    else process.env[cle] = sauve[cle];
  }
});

const CANDIDAT = '0b6f8c1e-3f7a-4d2b-9c1e-5a6b7c8d9e0f';

test('#25 : brouillon accepté, montant ou lien refusés, SMS trop long refusé', async () => {
  const bon = { sujet: 'Votre profil vous attend', message: 'Complétez votre profil en quelques minutes et faites le diagnostic gratuit de votre CV.', confiance: 0.9 };
  const creees: unknown[] = [];
  const r1 = await preparerCampagne('profil_incomplet', 'email', {
    routeur: creerRouteurDeTest([bon]).deps,
    creer: async (c) => { creees.push(c); return 'c-1'; },
  });
  assert.deepEqual(r1, { statut: 'brouillon', campagneId: 'c-1', sujet: bon.sujet, message: bon.message });

  for (const mauvais of [
    { ...bon, message: 'Passez au niveau Or pour seulement 16 900 F et soyez visible des recruteurs.' },
    { ...bon, message: 'Rendez-vous sur https://exemple.test pour compléter votre profil dès aujourd\'hui.' },
    { ...bon, message: 'Embauche garantie si vous complétez votre profil dès aujourd\'hui sur Elite Job.' },
  ]) {
    const r = await preparerCampagne('non_visible', 'email', { routeur: creerRouteurDeTest([mauvais]).deps, creer: async () => 'x' });
    assert.deepEqual(r, { statut: 'en_attente' });
  }
  const sms = await preparerCampagne('sans_palier', 'sms', {
    routeur: creerRouteurDeTest([{ ...bon, message: 'x'.repeat(161) }]).deps, creer: async () => 'x',
  });
  assert.deepEqual(sms, { statut: 'en_attente' });
  assert.equal(creees.length, 1, 'aucun brouillon enregistré pour un message refusé');
});

test('#25 : seule une campagne validée part ; désabonné ignoré ; lien de désabonnement joint', async () => {
  const brouillon: CampagneActivation = { id: 'c-1', segment: 'sans_palier', canal: 'email', sujet: 'Bonjour', message: 'Découvrez la certification.', statut: 'brouillon' };
  await assert.rejects(() => executerCampagne('c-1', { lire: async () => brouillon }), /validée/);

  const cibles: CibleActivation[] = ['a', 'b', 'c'].map((n) => ({ candidatId: n, email: `${n}@test.local`, telephone: '+22500000000' }));
  const envoyes: { email: string; message: string }[] = [];
  let cloture: [number, number] | null = null;
  const bilan = await executerCampagne('c-1', {
    lire: async () => ({ ...brouillon, statut: 'validee' }),
    cibles: async () => cibles,
    noter: async (_c, id) => id !== 'b',
    email: { envoyer: async (email, _s, message) => {
      if (email.startsWith('c')) throw new Error('panne');
      envoyes.push({ email, message });
    } },
    lienDesabonnement: (id) => `https://elitejob.example/desabonnement.html#jeton=${id}`,
    noterIssue: async () => undefined,
    cloturer: async (_id, e, f) => { cloture = [e, f]; },
  });
  assert.deepEqual(bilan, {
    campagneId: 'c-1', cibles: 3, envoyes: 1, ignores: 1, echecs: 1, simulations: 0,
    resultat: 'partielle', terminee: true, resultatFinal: 'partielle', aReprendre: 0,
  });
  assert.deepEqual(cloture, [1, 1]);
  assert.match(envoyes[0].message, /desabonnement\.html#jeton=a/);
});

test('#25 : lien de désabonnement signé et réservé à cet usage', () => {
  const lien = lienDesabonnement(CANDIDAT);
  const m = /^https:\/\/elitejob\.example\/desabonnement\.html#jeton=(.+)$/.exec(lien);
  assert.ok(m);
  assert.equal(verifierJeton(m[1], 'desabonnement-marketing'), CANDIDAT);
  assert.throws(() => verifierJeton(m[1], 'depot-pieces'));
});

test('#25 : la route de désabonnement retire l\'accord, refuse un lien d\'un autre usage', async () => {
  const notes: unknown[][] = [];
  const noter = async (...a: unknown[]) => { notes.push(a); };
  const appel = (jeton: string, methode = 'POST') => traiterRequeteDesabonnement(
    new Request('https://api.test/api/desabonnement', { method: methode, headers: { Authorization: `Bearer ${jeton}`, Origin: 'https://elitejob.example' } }),
    { noter: noter as never });
  const bon = signerJeton(CANDIDAT, 'desabonnement-marketing', new Date(Date.now() + 3600_000));
  const r = await appel(bon);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://elitejob.example');
  assert.deepEqual(notes, [[CANDIDAT, false, 'lien_desabonnement']]);

  assert.equal((await appel(signerJeton(CANDIDAT, 'depot-pieces', new Date(Date.now() + 3600_000)))).status, 401);
  assert.equal((await appel(bon, 'GET')).status, 405, 'ouvrir le lien ne désabonne pas');
  assert.equal(notes.length, 1);
});

test('#25 : la fonction Lambda aiguille /api/desabonnement', async () => {
  const r = await handler({
    rawPath: '/api/desabonnement', rawQueryString: '', headers: { origin: 'https://elitejob.example' },
    requestContext: { http: { method: 'OPTIONS' }, domainName: 'api.test' }, isBase64Encoded: false,
  } as never);
  assert.equal(r.statusCode, 204);
});

test('#25 (base) : CGU acceptées, désabonnement, segments, délai entre deux messages, campagne validée', async () => {
  const db = await creerBaseDeTest();
  const avec = await insererCandidat(db, 1);
  const sans = await insererCandidat(db, 2);
  const retire = await insererCandidat(db, 3);
  const visible = await insererCandidat(db, 4, { palierPaye: 'or', palierValide: 'or' });
  await db.query(`update candidats set email_verifie = true, created_at = now() - interval '10 days'`);
  const admin = (await db.query<{ id: string }>(`insert into utilisateurs_plateforme (email, nom) values ('admin@example.test', 'Admin') returning id`)).rows[0].id;
  const version = (await db.query<{ id: string }>(
    `insert into versions_cgu (public, version, empreinte_texte, clause_analyse_ia, publiee_par) values ('candidat', '1', $1, true, $2) returning id`,
    ['a'.repeat(64), admin])).rows[0].id;
  // CGU acceptées à l'inscription : les messages sont prévus, sans accord séparé.
  for (const id of [avec, retire, visible]) {
    await db.query(`insert into acceptations_cgu (candidat_id, version_id, adresse_ip) values ($1, $2, '127.0.0.1')`, [id, version]);
  }
  await db.query(`select fn_noter_consentement_marketing($1, false, 'lien_desabonnement')`, [retire]);
  void sans;

  const cibles = async (segment: string) =>
    (await db.query<{ candidat_id: string }>(`select candidat_id from fn_cibles_activation($1, 'email', 14, 500)`, [segment])).rows.map((r) => r.candidat_id);
  assert.deepEqual(await cibles('sans_palier'), [avec], 'CGU non acceptées ou désabonné : jamais ciblé');
  assert.deepEqual(await cibles('non_visible'), []);
  assert.deepEqual((await db.query(`select 1 from fn_cibles_activation('sans_palier', 'sms', 14, 500)`)).rows, [], 'téléphone non vérifié');

  const camp = async () => (await db.query<{ id: string }>(
    `insert into campagnes_activation (segment, canal, sujet, message) values ('sans_palier', 'email', 'Bonjour', 'Découvrez la certification Elite Job.') returning id`)).rows[0].id;
  const c1 = await camp();
  await assert.rejects(() => db.query(`select fn_noter_sollicitation($1, $2, 14)`, [c1, avec]), /non validée/);
  await db.query(`select fn_valider_campagne($1, $2)`, [c1, admin]);
  await assert.rejects(() => db.query(`update campagnes_activation set message = 'Autre message assez long pour passer.' where id = $1`, [c1]), /ne change plus/);

  const noter = async (c: string, id: string) =>
    (await db.query<{ ok: boolean }>(`select fn_noter_sollicitation($1, $2, 14) as ok`, [c, id])).rows[0].ok;
  assert.equal(await noter(c1, avec), true);
  assert.equal(await noter(c1, avec), false, 'pas deux fois');
  assert.equal(await noter(c1, retire), false, 'accord retiré');
  const c2 = await camp();
  await db.query(`select fn_valider_campagne($1, $2)`, [c2, admin]);
  assert.equal(await noter(c2, avec), false, 'moins de 14 jours depuis le dernier message');
  assert.deepEqual(await cibles('sans_palier'), []);

  await db.query(`select fn_cloturer_campagne($1, 1, 0)`, [c1]);
  assert.equal((await db.query<{ statut: string }>(`select statut from campagnes_activation where id = $1`, [c1])).rows[0].statut, 'envoyee');
  await assert.rejects(() => db.query(`update consentements_marketing set accepte = true`), /ajout seul/);
  await assert.rejects(() => db.query(`insert into campagnes_activation (segment, canal, message) values ('sans_palier', 'email', 'Message sans sujet pour un email.')`), /chk_campagne_sujet/);
  const route = await db.query<{ modele_principal: string }>(`select modele_principal from routes_ia where tache = 'message-activation'`);
  assert.equal(route.rows.length, 1);
});
