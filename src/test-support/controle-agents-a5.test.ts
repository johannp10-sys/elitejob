import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat, insererOffre } from './base-de-test';
import { clientRpcPglite } from './client-pglite';
import { remplacerClientSupabasePourTests } from '../agents/transversal/agent-21-supabase/client';
import { lireMessagesCandidat } from '../agents/transversal/agent-21-supabase';
import { recommanderOffre } from '../agents/matching/agent-11-recommandation-offres';
import { executerCampagne } from '../agents/marketing/agent-25-activation';
import { envoyeurMessageInterneSimule, notifierRecommandationOffre } from '../agents/communication/agent-16-notification';
import { traiterRequeteEspaces } from '../api/espaces';
import { signerJeton } from '../shared/jetons';
import type { ResultatMatching } from '../agents/matching/agent-10-matching';

// Contrôle des agents du 20/12/2026 (PR #9), A5 : une simulation n'est jamais comptée comme un
// envoi et ne bloque pas la relance suivante ; un message réellement déposé arrive dans la
// boîte du candidat, lisible depuis son espace ; une offre n'est recommandée qu'une fois au
// même candidat.

let db: PGlite;
let index = 9800;
let admin: string;
let version: string;
const sauve = { ...process.env };

before(async () => {
  db = await creerBaseDeTest();
  remplacerClientSupabasePourTests(clientRpcPglite(db) as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
  admin = (await db.query<{ id: string }>(`insert into utilisateurs_plateforme (email, nom) values ('a5@example.test', 'Admin') returning id`)).rows[0].id;
  version = (await db.query<{ id: string }>(
    `insert into versions_cgu (public, version, empreinte_texte, clause_analyse_ia, publiee_par) values ('candidat', 'a5', $1, true, $2) returning id`,
    ['c'.repeat(64), admin])).rows[0].id;
});
after(async () => { await db.close(); });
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

async function candidatCible(): Promise<string> {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query(`update candidats set email_verifie = true, created_at = now() - interval '10 days' where id = $1`, [id]);
  await db.query(`insert into acceptations_cgu (candidat_id, version_id, adresse_ip) values ($1, $2, '127.0.0.1')`, [id, version]);
  return id;
}

async function campagne(): Promise<string> {
  const id = (await db.query<{ id: string }>(
    `insert into campagnes_activation (segment, canal, sujet, message) values ('sans_palier', 'interne', 'Bonjour', 'Découvrez la certification Elite Job dans votre espace.') returning id`)).rows[0].id;
  await db.query(`select fn_valider_campagne($1, $2)`, [id, admin]);
  return id;
}

async function campagneEnBase(id: string) {
  return (await db.query<{ envoyes: number; echecs: number; simulations: number; statut: string }>(
    'select envoyes, echecs, simulations, statut from campagnes_activation where id = $1', [id])).rows[0];
}

test('A5 : campagne interne simulée → 0 envoi, 1 simulation, relance suivante possible', async () => {
  const c = await candidatCible();
  const c1 = await campagne();
  const bilan = await executerCampagne(c1, {
    cibles: async () => [{ candidatId: c, email: 'x@test.local', telephone: '+22500000000' }],
    interne: envoyeurMessageInterneSimule,
    lienDesabonnement: () => 'https://elitejob.example/desabonnement.html',
  });
  assert.equal(bilan.envoyes, 0);
  assert.equal(bilan.simulations, 1);
  assert.deepEqual(await campagneEnBase(c1), { envoyes: 0, echecs: 0, simulations: 1, statut: 'envoyee' });
  const ciblesSuivantes = (await db.query<{ candidat_id: string }>(
    `select candidat_id from fn_cibles_activation('sans_palier', 'interne', 14, 500)`)).rows.map((r) => r.candidat_id);
  assert.ok(ciblesSuivantes.includes(c), 'une simulation ne bloque pas la relance suivante');
  assert.equal((await lireMessagesCandidat(c)).messages.length, 0, 'rien dans la boîte');
});

test('A5 : campagne interne réelle → message dans la boîte, 1 envoi, relance bloquée 14 jours', async () => {
  const c = await candidatCible();
  const c1 = await campagne();
  const bilan = await executerCampagne(c1, {
    cibles: async () => [{ candidatId: c, email: 'x@test.local', telephone: '+22500000000' }],
    lienDesabonnement: () => 'https://elitejob.example/desabonnement.html',
  });
  assert.equal(bilan.envoyes, 1);
  assert.equal(bilan.simulations, 0);
  const boite = await lireMessagesCandidat(c);
  assert.equal(boite.nonLus, 1);
  assert.equal(boite.messages[0].sujet, 'Bonjour');
  const c2 = await campagne();
  assert.equal((await db.query<{ ok: boolean }>(`select fn_noter_sollicitation($1, $2, 14) as ok`, [c2, c])).rows[0].ok, false);
});

test('A5 : envoi en échec → compté en échec, ne bloque pas la relance suivante', async () => {
  const c = await candidatCible();
  const c1 = await campagne();
  const bilan = await executerCampagne(c1, {
    cibles: async () => [{ candidatId: c, email: 'x@test.local', telephone: '+22500000000' }],
    interne: { envoyer: async () => { throw new Error('panne'); } },
    lienDesabonnement: () => 'https://elitejob.example/desabonnement.html',
  });
  assert.deepEqual([bilan.envoyes, bilan.echecs, bilan.simulations], [0, 1, 0]);
  const c2 = await campagne();
  assert.equal((await db.query<{ ok: boolean }>(`select fn_noter_sollicitation($1, $2, 14) as ok`, [c2, c])).rows[0].ok, true);
});

test('A5 : #11 appelé deux fois pour la même offre → une seule recommandation déposée', async () => {
  const c = await candidatCible();
  const offre = await insererOffre(db, { secteur: 'Finance', pays: 'BF', typeContrat: 'CDI', titre: 'Comptable', description: 'Excel.' });
  const dependances = {
    chargerOffre: async () => ({
      id: offre, source: 'plateforme', entrepriseId: null, nomEntrepriseExterne: null, titre: 'Comptable', secteur: 'Finance',
      typeContrat: 'CDI', pays: 'BF', localisation: null, description: 'Excel.', statut: 'active', lienExterne: null, dateLimiteSoumission: null,
    }) as never,
    matcher: async (): Promise<ResultatMatching[]> => [{ candidat: { candidatId: c, competences: [], niveauSeniorite: null, scoreProfil: 69 }, scoreCompatibilite: 91, moteur: 'formule' }],
    notifier: (n: Parameters<typeof notifierRecommandationOffre>[0]) => notifierRecommandationOffre(n),
  };
  assert.deepEqual(await recommanderOffre(offre, {}, dependances), [c]);
  assert.deepEqual(await recommanderOffre(offre, {}, dependances), [], 'déjà recommandée : rien de plus');
  const boite = await lireMessagesCandidat(c);
  assert.equal(boite.messages.length, 1);
  assert.match(boite.messages[0].message, /Date limite de soumission/);
});

test('A5 : le candidat lit ses messages depuis son espace et les marque lus ; le message d’un autre est refusé', async () => {
  const c = await candidatCible();
  const autre = await candidatCible();
  await db.query(`select fn_deposer_message_interne($1, 'plateforme', 'Bienvenue', 'Votre espace est prêt.', null)`, [c]);
  const idAutre = (await db.query<{ id: string }>(
    `insert into messages_internes (candidat_id, origine, sujet, message) values ($1, 'plateforme', 'Privé', 'Pour l’autre.') returning id`, [autre])).rows[0].id;
  const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${signerJeton(c, 'session-candidat', new Date(Date.now() + 3600_000))}` };
  const appel = async (chemin: string, corps: unknown) => {
    const r = await traiterRequeteEspaces(new Request(`https://elitejob.example/api${chemin}`, { method: 'POST', headers: auth, body: JSON.stringify(corps) }));
    return { statut: r.status, corps: (await r.json()) as Record<string, unknown> & { messages: { id: string; sujet: string; luLe: string | null }[]; nonLus: number } };
  };
  const r1 = await appel('/candidat/messages', {});
  assert.equal(r1.statut, 200);
  assert.equal(r1.corps.nonLus, 1);
  assert.deepEqual(r1.corps.messages.map((m) => m.sujet), ['Bienvenue'], 'jamais les messages d’un autre');
  assert.equal((await appel('/candidat/message-lu', { messageId: r1.corps.messages[0].id })).statut, 200);
  assert.equal((await appel('/candidat/messages', {})).corps.nonLus, 0);
  assert.equal((await appel('/candidat/message-lu', { messageId: idAutre })).statut, 400);
});
