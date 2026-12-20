import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';
import { clientRpcPglite } from './client-pglite';
import { remplacerClientSupabasePourTests } from '../agents/transversal/agent-21-supabase/client';
import { traiterRequeteEspaces, type DependancesEspaces } from '../api/espaces';
import { demarrerChangementContact } from '../agents/certification/agent-1-identite';
import { signerJeton } from '../shared/jetons';

// Modification du profil (décision du fondateur, 20/12/2026, DT-054), sur les vraies routes et la
// vraie base locale :
// - recruteur : email, téléphone, fonction et nom du responsable toujours modifiables (nouvel email
//   confirmé par un code) ; nom de l'entreprise et pays modifiables tant que l'entreprise n'est pas
//   certifiée (RCCM et IFU confirmés), figés ensuite : une autre entreprise = un autre compte ;
// - candidat : identité figée une fois vérifiée sur la pièce (DT-015) ; téléphone, WhatsApp et email
//   modifiables après confirmation du nouveau contact.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite;
let deps: DependancesEspaces;
const codes: { email: string; code: string }[] = [];
const sms: { numero: string; message: string }[] = [];
const emails: { email: string; message: string }[] = [];
let prochainCode = 200000;
const secretAvant = process.env.ELITEJOB_SECRET_JETONS;

async function un<T = Json>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0].v;
}

async function appel(chemin: string, corps: Json, session?: string): Promise<{ statut: number; corps: Json }> {
  const reponse = await traiterRequeteEspaces(new Request(`https://api.elitejob.test${chemin}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-elitejob-ip': '10.0.0.1', ...(session ? { authorization: `Bearer ${session}` } : {}) },
    body: JSON.stringify(corps),
  }), deps);
  return { statut: reponse.status, corps: (await reponse.json()) as Json };
}

async function connexionRecruteur(email: string): Promise<string | null> {
  const avant = codes.length;
  await appel('/api/connexion/code', { espace: 'recruteur', email });
  if (codes.length === avant) return null;
  const r = await appel('/api/connexion/verifier', { espace: 'recruteur', email, code: codes[codes.length - 1].code });
  return r.statut === 200 ? (r.corps.session as string) : null;
}

before(async () => {
  process.env.ELITEJOB_SECRET_JETONS = 's'.repeat(40);
  db = await creerBaseDeTest();
  remplacerClientSupabasePourTests(clientRpcPglite(db) as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
  const admin = await un<string>(`select fn_creer_super_admin('fondateur@elitejob.test', 'Fondateur') as v`);
  await db.query(`select fn_admin_publier_cgu_avec_texte($1, 'recruteur', null, '0.0-recette', 'CGU FICTIVES DE RECETTE', true, now() - interval '1 minute')`, [admin]);
  deps = {
    genererCode: () => String(prochainCode++),
    envoyerCode: async (n) => { codes.push({ email: n.email, code: n.code }); },
    services: {
      changerContact: (candidat, canal, valeur) => demarrerChangementContact(candidat, canal, valeur, {
        sms: { envoyer: async (numero, message) => { sms.push({ numero, message }); } },
        email: { envoyer: async (email, message) => { emails.push({ email, message }); } },
      }),
    },
  };
});

after(async () => {
  remplacerClientSupabasePourTests(null);
  if (secretAvant === undefined) delete process.env.ELITEJOB_SECRET_JETONS;
  else process.env.ELITEJOB_SECRET_JETONS = secretAvant;
  await db.close();
});

async function inscrire(email: string): Promise<{ session: string; entreprise: string }> {
  const cgu = await appel('/api/recruteur/cgu', { pays: 'BF' });
  const r = await appel('/api/recruteur/inscription', {
    entreprise: { nom: 'Société Bits Genius', pays: 'BF' },
    recruteur: { email, nom: 'Ouédraogo', prenoms: 'Awa', telephone: '+22670000000', fonction: 'Gérante' },
    versionCguId: cgu.corps.versionCguId,
  });
  assert.equal(r.statut, 201, JSON.stringify(r.corps));
  const session = await connexionRecruteur(email);
  assert.ok(session);
  const entreprise = await un<string>(`select entreprise_id as v from comptes_recruteurs where email = $1`, [email]);
  return { session, entreprise };
}

test('recruteur : responsable, téléphone et fonction modifiables, tracés', async () => {
  const { session } = await inscrire('awa@bitsgenius.bf');
  const r = await appel('/api/recruteur/profil', { nom: 'Kaboré', prenoms: 'Issa', telephone: '+22670111111', fonction: 'DRH' }, session);
  assert.equal(r.statut, 200, JSON.stringify(r.corps));
  const c = (await db.query(`select nom, prenoms, telephone, fonction from comptes_recruteurs where email = 'awa@bitsgenius.bf'`)).rows[0];
  assert.deepEqual(c, { nom: 'Kaboré', prenoms: 'Issa', telephone: '+22670111111', fonction: 'DRH' });
  assert.equal(Number(await un(`select count(*) as v from historique_profils_recruteurs where champ in ('nom', 'prenoms', 'telephone', 'fonction')`)), 4);
});

test('recruteur : nom de l’entreprise et pays modifiables avant la certification, figés après', async () => {
  const { session, entreprise } = await inscrire('rh@sahel.bf');
  const avant = await appel('/api/recruteur/profil', { entreprise: 'Sahel Routes SA', pays: 'CI' }, session);
  assert.equal(avant.statut, 200, JSON.stringify(avant.corps));
  const e = (await db.query(`select nom, tariff_country from entreprises where id = $1`, [entreprise])).rows[0];
  assert.deepEqual(e, { nom: 'Sahel Routes SA', tariff_country: 'CI' });
  await db.query(`update entreprises set certifiee = true where id = $1`, [entreprise]);
  for (const corps of [{ entreprise: 'Autre Société' }, { pays: 'BF' }]) {
    const apres = await appel('/api/recruteur/profil', corps, session);
    assert.equal(apres.statut, 409, JSON.stringify(apres.corps));
    assert.match(apres.corps.erreur, /autre compte/);
  }
  assert.equal((await appel('/api/recruteur/profil', { telephone: '+22507000000' }, session)).statut, 200, 'le contact reste modifiable');
  await assert.rejects(() => db.query(`update entreprises set tariff_country = 'SN' where id = $1`, [entreprise]), /figé/);
});

test('recruteur : nouvel email confirmé par un code ; on se connecte ensuite avec le nouvel email', async () => {
  const { session } = await inscrire('ancien@nord.bf');
  await inscrire('pris@nord.bf');
  const pris = await appel('/api/recruteur/email-code', { email: 'pris@nord.bf' }, session);
  assert.equal(pris.statut, 409, 'email d’un autre compte refusé');
  const avant = codes.length;
  assert.equal((await appel('/api/recruteur/email-code', { email: 'nouveau@nord.bf' }, session)).statut, 200);
  assert.equal(codes.length, avant + 1);
  assert.equal(codes[codes.length - 1].email, 'nouveau@nord.bf', 'code envoyé au NOUVEL email');
  const faux = await appel('/api/recruteur/email-confirmer', { email: 'nouveau@nord.bf', code: '000000' }, session);
  assert.equal(faux.statut, 422, JSON.stringify(faux.corps));
  const bon = await appel('/api/recruteur/email-confirmer', { email: 'nouveau@nord.bf', code: codes[codes.length - 1].code }, session);
  assert.equal(bon.statut, 200, JSON.stringify(bon.corps));
  assert.ok(await connexionRecruteur('nouveau@nord.bf'), 'connexion avec le nouvel email');
  assert.equal(await connexionRecruteur('ancien@nord.bf'), null, 'l’ancien email ne sert plus');
});

test('candidat : téléphone et email changés après confirmation ; identité figée une fois vérifiée', async () => {
  const candidat = await insererCandidat(db, 515151);
  const session = signerJeton(candidat, 'session-candidat', new Date(Date.now() + 3600_000));
  const r = await appel('/api/candidat/contact-changer', { canal: 'telephone', valeur: '+22670515151' }, session);
  assert.equal(r.statut, 200, JSON.stringify(r.corps));
  const code = /\b(\d{5})\b/.exec(sms[sms.length - 1].message)?.[1];
  assert.ok(code, 'code SMS envoyé au nouveau numéro');
  assert.equal(sms[sms.length - 1].numero, '+22670515151');
  const ok = await appel('/api/candidat/contact-confirmer', { canal: 'telephone', code }, session);
  assert.equal(ok.statut, 200, JSON.stringify(ok.corps));
  assert.equal(await un(`select telephone as v from candidats where id = $1`, [candidat]), '+22670515151');

  assert.equal((await appel('/api/candidat/contact-changer', { canal: 'email', valeur: 'nouveau515151@test.local' }, session)).statut, 200);
  const jeton = /token=([0-9a-f-]{36})/.exec(emails[emails.length - 1].message)?.[1];
  assert.ok(jeton, 'lien de confirmation envoyé au nouvel email');
  assert.equal((await appel('/api/connexion/verifier-email', { token: jeton }, undefined)).statut, 200);
  assert.equal(await un(`select email as v from candidats where id = $1`, [candidat]), 'nouveau515151@test.local');

  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide')`, [candidat]);
  await assert.rejects(() => db.query(`update candidats set nom = 'Autre' where id = $1`, [candidat]));
});

test('recruteur : pays figé dès que la certification est payée (payée au tarif du pays déclaré)', async () => {
  const { session, entreprise } = await inscrire('rh@ouaga.bf');
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('aggp', 'Test', 'reel', true) on conflict do nothing`);
  await db.query(`insert into transactions (entreprise_id, type, montant_du, statut, agregateur, reference_paiement, pays, produit)
                  values ($1, fn_type_transaction('certif_entreprise'), 1, 'reussi', 'aggp', 'PROFIL-CERT', 'BF', 'certif_entreprise')`, [entreprise]);
  const r = await appel('/api/recruteur/profil', { pays: 'CI' }, session);
  assert.equal(r.statut, 409, JSON.stringify(r.corps));
  assert.equal((await appel('/api/recruteur/profil', { entreprise: 'Ouaga Services SARL' }, session)).statut, 200, 'le nom reste modifiable avant la certification');
});

test('recruteur : confirmation sans code refusée par la base ; demandes de code limitées', async () => {
  const { session } = await inscrire('limite@nord.bf');
  const id = await un<string>(`select id as v from comptes_recruteurs where email = 'limite@nord.bf'`);
  assert.equal((await appel('/api/recruteur/email-code', { email: 'autre-limite@nord.bf' }, session)).statut, 200);
  assert.equal(await un(`select fn_confirmer_changement_email_recruteur($1, null) as v`, [id]), false, 'empreinte vide refusée');
  assert.equal((await appel('/api/recruteur/email-code', { email: 'autre-limite@nord.bf' }, session)).statut, 429, 'une demande par minute');
});

test('candidat : une demande de changement par minute et par canal', async () => {
  const candidat = await insererCandidat(db, 616161);
  const session = signerJeton(candidat, 'session-candidat', new Date(Date.now() + 3600_000));
  assert.equal((await appel('/api/candidat/contact-changer', { canal: 'telephone', valeur: '+22670616161' }, session)).statut, 200);
  assert.equal((await appel('/api/candidat/contact-changer', { canal: 'telephone', valeur: '+22670616162' }, session)).statut, 429);
});

test('point 9 : le téléphone du recruteur est rendu à son espace ; pré-filtre du matching à search_path figé', async () => {
  const { session } = await inscrire('tel@bitsgenius.bf');
  const e = await appel('/api/recruteur/espace', {}, session);
  assert.equal(e.statut, 200);
  assert.equal(e.corps.recruteur.telephone, '+22670000000');
  const config = await un<string[] | null>(`select proconfig as v from pg_proc where proname = 'prefiltrer_candidats_pour_offre'`);
  assert.ok((config ?? []).some((x) => x.startsWith('search_path=')), JSON.stringify(config));
});
