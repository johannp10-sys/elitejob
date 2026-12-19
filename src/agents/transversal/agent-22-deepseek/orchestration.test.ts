import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executerEnParallele } from './orchestration';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('résultats dans l\'ordre des tâches, échecs isolés', async () => {
  const r = await executerEnParallele(
    [
      async () => {
        await pause(30);
        return 'a';
      },
      async () => {
        throw new Error('b en panne');
      },
      async () => 'c',
    ],
    { plafond: 3, delaiMs: 1000 }
  );
  assert.deepEqual(
    r.map((x) => x.statut),
    ['ok', 'echec', 'ok']
  );
  assert.equal(r[0].statut === 'ok' && r[0].valeur, 'a');
  assert.equal(r[2].statut === 'ok' && r[2].valeur, 'c');
});

test('plafond de tâches simultanées respecté', async () => {
  let enCours = 0;
  let maximum = 0;
  const tache = async () => {
    enCours++;
    maximum = Math.max(maximum, enCours);
    await pause(10);
    enCours--;
    return true;
  };
  const r = await executerEnParallele(Array.from({ length: 10 }, () => tache), { plafond: 3, delaiMs: 1000 });
  assert.equal(r.length, 10);
  assert.ok(maximum <= 3, `maximum ${maximum}`);
  assert.equal(maximum, 3);
});

test('délai dépassé : la tâche est notée en échec sans bloquer les autres', async () => {
  const r = await executerEnParallele(
    [async () => {
      await pause(200);
      return 'lent';
    }, async () => 'rapide'],
    { plafond: 2, delaiMs: 20 }
  );
  assert.equal(r[0].statut, 'echec');
  assert.match(String(r[0].statut === 'echec' && (r[0].erreur as Error).message), /délai/);
  assert.equal(r[1].statut === 'ok' && r[1].valeur, 'rapide');
});

test('paramètres invalides refusés', async () => {
  await assert.rejects(() => executerEnParallele([], { plafond: 0, delaiMs: 10 }), /plafond/);
  assert.deepEqual(await executerEnParallele([], { plafond: 2, delaiMs: 10 }), []);
});

test('I2 (DT-048) : plafond 1, tâche hors délai : place gardée jusqu\'à sa vraie fin, signal d\'annulation reçu', async () => {
  let enCours = 0;
  let maximum = 0;
  let annulee = false;
  const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const tache = (duree: number) => async (signal: AbortSignal) => {
    enCours++;
    maximum = Math.max(maximum, enCours);
    signal.addEventListener('abort', () => { annulee = true; });
    await attendre(duree);
    enCours--;
    return duree;
  };
  const r = await executerEnParallele([tache(45), tache(1)], { plafond: 1, delaiMs: 10 });
  assert.equal(r[0].statut, 'echec');
  assert.equal(r[1].statut, 'ok');
  assert.equal(maximum, 1, 'jamais deux tâches en même temps avec un plafond de 1');
  assert.equal(annulee, true);
});
