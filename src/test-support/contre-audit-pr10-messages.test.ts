import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat } from './base-de-test';
import { clientRpcPglite } from './client-pglite';
import { remplacerClientSupabasePourTests } from '../agents/transversal/agent-21-supabase/client';
import { traiterRequeteEspaces } from '../api/espaces';
import { signerJeton } from '../shared/jetons';
import { installerDomFactice, type ElementFactice } from './dom-factice';

// Contre-audit de la PR n° 10, priorité moyenne :
// - le premier clic sur « Lire » ne doit plus refermer le message (texte visible, bouton
//   « Masquer », focus gardé, compteur baissé une seule fois) ;
// - au-delà de 50 messages, « Charger les messages précédents » donne accès aux plus anciens
//   (51 et 201 messages, dates identiques, message arrivé entre deux pages, lecture jusqu'à zéro,
//   sans doublon).
// Chaîne complète : écran web/boite-messages.js (DOM factice) → API des espaces → base PGlite.

interface Boite {
  charger: (suivante?: boolean) => Promise<void>;
  etat: { nonLus: number; affiches: Set<string>; suite: unknown };
}
type ModuleBoite = { creerBoiteMessages: (z: unknown) => Boite };

let db: PGlite;
let index = 9950;
let dom: ReturnType<typeof installerDomFactice>;
let module: ModuleBoite;
const sauve = { ...process.env };

before(async () => {
  db = await creerBaseDeTest();
  remplacerClientSupabasePourTests(clientRpcPglite(db) as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
  dom = installerDomFactice();
  module = (await import(pathToFileURL(resolve('web/boite-messages.js')).href)) as ModuleBoite;
});
after(async () => { dom.retirer(); await db.close(); });
beforeEach(() => { process.env.ELITEJOB_SECRET_JETONS = 's'.repeat(40); });
afterEach(() => { if (sauve.ELITEJOB_SECRET_JETONS === undefined) delete process.env.ELITEJOB_SECRET_JETONS; });

async function candidat(): Promise<string> {
  index += 1;
  return insererCandidat(db, index);
}

/** n messages ; `memeDate` : tous déposés au même instant (au microseconde près). */
async function messages(id: string, n: number, memeDate = false): Promise<void> {
  await db.query(
    `insert into messages_internes (candidat_id, origine, sujet, message, depose_le)
     select $1, 'plateforme', 'Message ' || s, repeat('x', 250),
            case when $3 then timestamptz '2026-12-20 10:00:00.123456+00' else now() - make_interval(mins => s) end
       from generate_series(1, $2::int) s`, [id, n, memeDate]);
}

interface OptionsEcran {
  /** Retient la réponse de « message-lu » jusqu'à ce que la promesse se résolve. */
  retarderLecture?: Promise<void>;
  /** Fait échouer « message-lu » (réponse non ok), sans rien envoyer au serveur. */
  echecLecture?: boolean;
}

function ecran(id: string, options: OptionsEcran = {}) {
  const document = dom.document;
  const liste = document.createElement('ul');
  const badge = document.createElement('span');
  const plus = document.createElement('button');
  plus.hidden = true;
  const jeton = signerJeton(id, 'session-candidat', new Date(Date.now() + 3600_000));
  const appels: { chemin: string; corps: unknown }[] = [];
  const appeler = async (chemin: string, corps: unknown) => {
    appels.push({ chemin, corps });
    if (chemin === 'candidat/message-lu') {
      if (options.echecLecture) return { ok: false, statut: 503, corps: { erreur: 'indisponible' } };
      if (options.retarderLecture) await options.retarderLecture;
    }
    const r = await traiterRequeteEspaces(new Request(`https://elitejob.example/api/${chemin}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jeton}` }, body: JSON.stringify(corps),
    }));
    return { ok: r.ok, statut: r.status, corps: await r.json() };
  };
  const boite = module.creerBoiteMessages({ liste, badge, plus, appeler });
  const lignes = () => liste.children.filter((li) => li.className !== 'vide');
  const sujets = () => lignes().map((li) => li.children[0].textContent.replace(' · nouveau', ''));
  const bouton = (li: ElementFactice) => li.children.find((e) => e.tagName === 'button') as ElementFactice;
  const corps = (li: ElementFactice) => li.children.find((e) => e.tagName === 'pre') as ElementFactice;
  return { liste, badge, plus, boite, lignes, sujets, bouton, corps, appels };
}

async function nonLusEnBase(id: string): Promise<number> {
  return (await db.query<{ n: number }>('select count(*)::int as n from messages_internes where candidat_id = $1 and lu_le is null', [id])).rows[0].n;
}

test('Lire : après la réponse du serveur, le texte reste visible, « Masquer », focus gardé, compteur baissé une fois', async () => {
  const id = await candidat();
  await messages(id, 3);
  const e = ecran(id);
  await e.boite.charger();
  assert.equal(e.badge.textContent, '3 non lus');
  const li = e.lignes()[0];
  const b = e.bouton(li);
  await b.cliquer();
  assert.equal(e.corps(li).hidden, false, 'texte visible après la confirmation');
  assert.equal(b.textContent, 'Masquer');
  assert.equal(b.getAttribute('aria-expanded'), 'true');
  assert.equal(dom.document.activeElement, b, 'focus gardé sur le bouton');
  assert.equal(e.lignes()[0], li, 'la liste n’est pas reconstruite');
  assert.ok(li.children.includes(b), 'le bouton qui a le focus est toujours dans sa ligne');
  assert.equal(li.className, '', 'ligne marquée lue sur place');
  assert.equal(e.badge.textContent, '2 non lus');
  assert.equal(await nonLusEnBase(id), 2);

  await b.cliquer(); // referme
  assert.equal(e.corps(li).hidden, true);
  await b.cliquer(); // rouvre un message déjà lu : pas de nouvel appel, compteur inchangé
  assert.equal(e.corps(li).hidden, false);
  assert.equal(e.badge.textContent, '2 non lus');
  assert.equal(e.appels.filter((a) => a.chemin === 'candidat/message-lu').length, 1);

  // Deux clics rapprochés sur un autre message : une seule lecture, compteur baissé une fois.
  const li2 = e.lignes()[1];
  await Promise.all([e.bouton(li2).cliquer(), e.bouton(li2).cliquer()]);
  assert.equal(e.badge.textContent, '1 non lu');
  assert.equal(await nonLusEnBase(id), 1);
  assert.equal(e.appels.filter((a) => a.chemin === 'candidat/message-lu').length, 2);
});

test('Lire : ouvrir, refermer, rouvrir avant la réponse du serveur → une seule lecture, compteur baissé une fois', async () => {
  const id = await candidat();
  await messages(id, 2);
  let repondre: () => void = () => {};
  const retard = new Promise<void>((r) => { repondre = r; });
  const e = ecran(id, { retarderLecture: retard });
  await e.boite.charger();
  const li = e.lignes()[0];
  const b = e.bouton(li);
  const premier = b.cliquer(); // ouvre, lecture en attente
  await b.cliquer(); // referme
  const troisieme = b.cliquer(); // rouvre pendant que la lecture attend
  repondre();
  await Promise.all([premier, troisieme]);
  assert.equal(e.appels.filter((a) => a.chemin === 'candidat/message-lu').length, 1, 'une seule demande de lecture');
  assert.equal(e.badge.textContent, '1 non lu');
  assert.equal(e.corps(li).hidden, false);
  assert.equal(b.textContent, 'Masquer');
  assert.equal(await nonLusEnBase(id), 1);
});

test('Lire : en cas d’échec du serveur, la ligne et le compteur ne changent pas', async () => {
  const id = await candidat();
  await messages(id, 2);
  const e = ecran(id, { echecLecture: true });
  await e.boite.charger();
  const li = e.lignes()[0];
  await e.bouton(li).cliquer();
  assert.equal(li.className, 'non-lu');
  assert.match(li.children[0].textContent, /· nouveau$/);
  assert.equal(e.badge.textContent, '2 non lus');
  assert.equal(await nonLusEnBase(id), 2);
});

test('rechargement demandé pendant « Charger les messages précédents » : fait juste après, jamais perdu', async () => {
  const id = await candidat();
  await messages(id, 55);
  const e = ecran(id);
  await e.boite.charger();
  const suite = e.plus.cliquer();
  await db.query(`insert into messages_internes (candidat_id, origine, sujet, message) values ($1, 'plateforme', 'Tout neuf', 'x')`, [id]);
  const rechargement = e.boite.charger();
  await Promise.all([suite, rechargement]);
  assert.equal(e.sujets()[0], 'Tout neuf', 'la liste a été rechargée');
  assert.equal(e.badge.textContent, '56 non lus');
});

test('51 messages : compteur 51, 50 lignes puis « Charger les messages précédents » donne le dernier', async () => {
  const id = await candidat();
  await messages(id, 51);
  const e = ecran(id);
  await e.boite.charger();
  assert.equal(e.badge.textContent, '51 non lus');
  assert.equal(e.lignes().length, 50);
  assert.equal(e.plus.hidden, false, 'bouton visible');
  await e.plus.cliquer();
  assert.equal(e.lignes().length, 51);
  assert.equal(e.plus.hidden, true, 'plus rien avant');
  assert.equal(new Set(e.sujets()).size, 51, 'aucun doublon');
  assert.equal(e.sujets()[50], 'Message 51', 'le plus ancien en dernier');
});

test('201 messages déposés au même instant : 5 pages, ordre stable, aucun doublon, lecture jusqu’à zéro', async () => {
  const id = await candidat();
  await messages(id, 201, true);
  const e = ecran(id);
  await e.boite.charger();
  let pages = 1;
  while (!e.plus.hidden) { await e.plus.cliquer(); pages += 1; }
  assert.equal(pages, 5);
  assert.equal(e.lignes().length, 201);
  assert.equal(new Set(e.sujets()).size, 201, 'aucun doublon malgré des dates identiques');
  const attendu = (await db.query<{ sujet: string }>(
    'select sujet from messages_internes where candidat_id = $1 order by depose_le desc, id desc', [id])).rows.map((r) => r.sujet);
  assert.deepEqual(e.sujets(), attendu, 'ordre stable d’une page à l’autre (date puis identifiant)');
  for (const li of e.lignes()) await e.bouton(li).cliquer();
  assert.equal(e.badge.hidden, true, 'compteur à zéro, masqué');
  assert.equal(e.badge.textContent, '0 non lus');
  assert.equal(await nonLusEnBase(id), 0);
  assert.equal(e.appels.filter((a) => a.chemin === 'candidat/message-lu').length, 201, 'une lecture par message');
});

test('message arrivé entre deux pages : aucun doublon ni trou, il apparaît au rechargement', async () => {
  const id = await candidat();
  await messages(id, 60);
  const e = ecran(id);
  await e.boite.charger();
  await db.query(`insert into messages_internes (candidat_id, origine, sujet, message) values ($1, 'plateforme', 'Nouveau', 'Arrivé entre deux pages.')`, [id]);
  await e.plus.cliquer();
  assert.equal(e.lignes().length, 60, 'la page suivante ne reprend aucune ligne et n’en saute aucune');
  assert.equal(new Set(e.sujets()).size, 60);
  assert.equal(e.badge.textContent, '61 non lus', 'le compteur suit le serveur');
  await e.boite.charger();
  assert.equal(e.sujets()[0], 'Nouveau');
  await e.plus.cliquer();
  assert.equal(e.lignes().length, 61);
  assert.equal(new Set(e.sujets()).size, 61);
});

test('API : curseur transmis tel quel, curseur incomplet ou invalide refusé', async () => {
  const id = await candidat();
  await messages(id, 51);
  const e = ecran(id);
  await e.boite.charger();
  await e.plus.cliquer();
  const suite = e.appels.filter((a) => a.chemin === 'candidat/messages')[1].corps as { avant: { deposeLe: string; id: string } };
  assert.match(suite.avant.id, /^[0-9a-f-]{36}$/);
  const jeton = signerJeton(id, 'session-candidat', new Date(Date.now() + 3600_000));
  const appel = (corps: unknown) => traiterRequeteEspaces(new Request('https://elitejob.example/api/candidat/messages', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jeton}` }, body: JSON.stringify(corps),
  }));
  assert.equal((await appel({ avant: { deposeLe: 'pas une date', id: suite.avant.id } })).status, 400);
  assert.equal((await appel({ avant: { deposeLe: suite.avant.deposeLe } })).status, 400);
  assert.equal((await appel({ avant: 'texte' })).status, 400);
});
