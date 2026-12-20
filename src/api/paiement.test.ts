import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgregateurSimule, ENTETE_SIGNATURE } from '../agents/transversal/agent-17-paiement';
import type { DependancesPaiement } from '../agents/transversal/agent-17-paiement';
import { traiterRequetePaiement } from './paiement';
import { handler } from './lambda';

// Route des notifications de paiement : 200 traitée, 400 rejetée, 503 à renvoyer, 404 ailleurs.

const demo = new AgregateurSimule({ secret: 'secret-de-test-assez-long' });
const deps: DependancesPaiement = {
  depot: {
    creerCommande: async () => 'c',
    lireCommande: async () => { throw new Error('inutile'); },
    confirmerPaiement: async () => 'reussi',
  },
  agregateurs: { demo },
};
const URL_API = 'https://api.elitejob.example/api/paiement/notification';

function requete(code: string, corps: string, entetes: Record<string, string> = {}, methode = 'POST'): Request {
  return new Request(`${URL_API}/${code}`, { method: methode, headers: entetes, body: methode === 'GET' ? undefined : corps });
}

test('Notification signée : traitée (200)', async () => {
  const n = demo.notifier({ reference: 'EJ-1', statut: 'reussi', montant: 4900, devise: 'XOF' });
  const r = await traiterRequetePaiement(requete('demo', n.corpsBrut, n.entetes), { paiement: deps });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, statut: 'reussi' });
});

test('Signature fausse : rejetée (400) ; agrégateur inconnu : 503 ; GET : 405 ; autre adresse : 404', async () => {
  const n = demo.notifier({ reference: 'EJ-1', statut: 'reussi', montant: 4900, devise: 'XOF' });
  assert.equal((await traiterRequetePaiement(requete('demo', n.corpsBrut, { [ENTETE_SIGNATURE]: 'faux' }), { paiement: deps })).status, 400);
  assert.equal((await traiterRequetePaiement(requete('inconnu', n.corpsBrut, n.entetes), { paiement: deps })).status, 503);
  assert.equal((await traiterRequetePaiement(requete('demo', '', {}, 'GET'), { paiement: deps })).status, 405);
  assert.equal((await traiterRequetePaiement(new Request('https://api.elitejob.example/api/paiement/autre', { method: 'POST' }), { paiement: deps })).status, 404);
});

test('La fonction Lambda envoie /api/paiement/ à la route des notifications', async () => {
  const r = await handler({ rawPath: '/api/paiement/notification/demo', requestContext: { http: { method: 'GET' } } });
  assert.equal(r.statusCode, 405);
});
