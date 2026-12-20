import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest } from './base-de-test';
import { clientRpcPglite } from './client-pglite';
import { remplacerClientSupabasePourTests } from '../agents/transversal/agent-21-supabase/client';
import { envoyerCampagnesValidees, executerCampagne } from '../agents/marketing/agent-25-activation';
import { envoyeurMessageInterneParDefaut } from '../agents/communication/agent-16-notification';

// Contre-audit de la PR n° 10, priorité haute : une campagne dont les envois échouent ne doit plus
// être annoncée envoyée. Tests de sortie demandés : 0/1, 1/2 et 2/2 succès, une simulation, un
// second passage et un lot de 501 cibles ; le bilan de la tâche, les messages réellement inscrits
// et l'état en base doivent concorder. Tout passe par la vraie base (cibles, sollicitations,
// reprises, clôture) et par le vrai dépôt dans la messagerie interne ; seul l'envoyeur est enveloppé
// pour faire échouer ou simuler certains destinataires. Une base neuve par test.

interface Banc {
  db: PGlite;
  candidats: string[];
  campagne: string;
  passage: (opts?: { echec?: Set<string>; simule?: boolean }) => ReturnType<typeof envoyerCampagnesValidees>;
  messages: () => Promise<number>;
  etat: () => Promise<{ statut: string; resultat: string | null; envoyes: number; echecs: number; simulations: number }>;
}

async function banc(n: number): Promise<Banc> {
  const db = await creerBaseDeTest();
  remplacerClientSupabasePourTests(clientRpcPglite(db) as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
  const candidats = (await db.query<{ id: string }>(
    `insert into candidats (nom, prenoms, date_naissance, lieu_naissance, nationalite, civilite, statut_matrimonial,
                            telephone, numero_whatsapp, email, created_at)
     select 'Test', 'Candidat', date '1990-01-01', 'Abidjan', 'CI', 'mr', 'celibataire',
            '+225' || lpad((100000 + s)::text, 8, '0'), '+225' || lpad((100000 + s)::text, 8, '0'),
            'candidat' || s || '@test.local', now() - interval '10 days' - make_interval(secs => s)
       from generate_series(1, $1::int) s
     returning id`, [n])).rows.map((r) => r.id);
  const admin = (await db.query<{ id: string }>(
    `insert into utilisateurs_plateforme (email, nom) values ('admin@example.test', 'Admin') returning id`)).rows[0].id;
  const version = (await db.query<{ id: string }>(
    `insert into versions_cgu (public, version, empreinte_texte, clause_analyse_ia, publiee_par)
     values ('candidat', '1', $1, true, $2) returning id`, ['a'.repeat(64), admin])).rows[0].id;
  await db.query(`insert into acceptations_cgu (candidat_id, version_id, adresse_ip)
                  select id, $1, '127.0.0.1' from candidats`, [version]);
  const campagne = (await db.query<{ id: string }>(
    `insert into campagnes_activation (segment, canal, sujet, message)
     values ('sans_palier', 'interne', 'Bonjour', 'Découvrez la certification Elite Job.') returning id`)).rows[0].id;
  await db.query(`select fn_valider_campagne($1, $2)`, [campagne, admin]);

  const passage: Banc['passage'] = (opts = {}) => envoyerCampagnesValidees({
    executer: (id) => executerCampagne(id, {
      lienDesabonnement: (c) => `https://elitejob.example/desabonnement.html#jeton=${c}`,
      interne: {
        envoyer: async (candidat, sujet, message, contexte) => {
          if (opts.echec?.has(candidat)) throw new Error('boîte indisponible');
          if (opts.simule) return 'simule';
          return envoyeurMessageInterneParDefaut.envoyer(candidat, sujet, message, contexte);
        },
      },
    }),
  });
  return {
    db, candidats, campagne, passage,
    messages: async () => (await db.query<{ n: number }>(
      `select count(*)::int as n from messages_internes where origine = 'activation'`)).rows[0].n,
    etat: async () => (await db.query<{ statut: string; resultat: string | null; envoyes: number; echecs: number; simulations: number }>(
      'select statut, resultat, envoyes, echecs, simulations from campagnes_activation where id = $1', [campagne])).rows[0],
  };
}

test('campagne 0/1 : bilan en échec, campagne gardée ouverte, destinataire repris au second passage', async () => {
  const b = await banc(1);
  const tous = new Set(b.candidats);
  const p1 = await b.passage({ echec: tous });
  assert.equal(p1.traitees, 1);
  assert.equal(p1.terminees, 0, 'jamais annoncée envoyée');
  assert.equal(p1.enEchec, 1);
  assert.equal(p1.messagesEnvoyes, 0);
  assert.equal(p1.messagesEnEchec, 1);
  assert.equal(await b.messages(), 0);
  assert.deepEqual(await b.etat(), { statut: 'validee', resultat: null, envoyes: 0, echecs: 0, simulations: 0 }, 'reste à reprendre');

  const p2 = await b.passage();
  assert.equal(p2.campagnes, 1, 'la campagne en échec est reprise');
  assert.equal(p2.terminees, 1);
  assert.equal(p2.reussies, 1);
  assert.equal(p2.messagesEnvoyes, 1);
  assert.equal(await b.messages(), 1);
  assert.deepEqual(await b.etat(), { statut: 'envoyee', resultat: 'reussie', envoyes: 1, echecs: 0, simulations: 0 });
  assert.equal((await b.passage()).campagnes, 0, 'close : plus jamais reprise');
  await b.db.close();
});

test('campagne 0/1 toujours en échec : 3 essais au plus, puis close « echec »', async () => {
  const b = await banc(1);
  const tous = new Set(b.candidats);
  for (let i = 1; i <= 3; i++) {
    const p = await b.passage({ echec: tous });
    assert.equal(p.messagesEnEchec, 1, `essai ${i}`);
    assert.equal(p.terminees, i === 3 ? 1 : 0);
  }
  assert.deepEqual(await b.etat(), { statut: 'envoyee', resultat: 'echec', envoyes: 0, echecs: 1, simulations: 0 });
  assert.equal(await b.messages(), 0);
  assert.equal((await b.passage({ echec: tous })).campagnes, 0);
  await b.db.close();
});

test('campagne 1/2 : partielle, seul le destinataire en échec est repris, jamais de double envoi', async () => {
  const b = await banc(2);
  const echec = new Set([b.candidats[1]]);
  const p1 = await b.passage({ echec });
  assert.equal(p1.partielles, 1);
  assert.equal(p1.messagesEnvoyes, 1);
  assert.equal(p1.messagesEnEchec, 1);
  assert.equal(p1.terminees, 0);
  assert.equal(await b.messages(), 1, 'bilan et messages inscrits concordent après le premier passage');
  assert.equal((await b.etat()).statut, 'validee');
  const p2 = await b.passage({ echec });
  assert.equal(p2.messagesEnvoyes, 0, 'le destinataire servi n’est pas resollicité');
  assert.equal(p2.messagesEnEchec, 1);
  assert.equal(await b.messages(), 1);
  const p3 = await b.passage({ echec });
  assert.equal(p3.terminees, 1);
  assert.equal(await b.messages(), 1);
  assert.deepEqual(await b.etat(), { statut: 'envoyee', resultat: 'partielle', envoyes: 1, echecs: 1, simulations: 0 });
  const recus = (await b.db.query<{ candidat_id: string }>(`select candidat_id from messages_internes`)).rows.map((r) => r.candidat_id);
  assert.deepEqual(recus, [b.candidats[0]]);
  await b.db.close();
});

test('campagne 2/2 : réussie et close en un passage', async () => {
  const b = await banc(2);
  const p = await b.passage();
  assert.equal(p.reussies, 1);
  assert.equal(p.terminees, 1);
  assert.equal(p.messagesEnvoyes, 2);
  assert.equal(await b.messages(), 2);
  assert.deepEqual(await b.etat(), { statut: 'envoyee', resultat: 'reussie', envoyes: 2, echecs: 0, simulations: 0 });
  await b.db.close();
});

test('campagne simulée : jamais comptée comme envoyée, close « simulee », aucun message inscrit', async () => {
  const b = await banc(1);
  const p = await b.passage({ simule: true });
  assert.equal(p.simulees, 1);
  assert.equal(p.messagesEnvoyes, 0);
  assert.equal(p.simulations, 1);
  assert.equal(await b.messages(), 0);
  assert.deepEqual(await b.etat(), { statut: 'envoyee', resultat: 'simulee', envoyes: 0, echecs: 0, simulations: 1 });
  assert.equal((await b.passage()).campagnes, 0, 'close : jamais reprise');
  await b.db.close();
});

test('campagne de 501 cibles : 500 au premier passage, la dernière au second, puis close', async () => {
  const b = await banc(501);
  const p1 = await b.passage();
  assert.equal(p1.messagesEnvoyes, 500);
  assert.equal(p1.terminees, 0, 'page pleine : la campagne continue au passage suivant');
  assert.equal((await b.etat()).statut, 'validee');
  assert.equal(await b.messages(), 500, 'bilan et messages inscrits concordent après le premier passage');
  const p2 = await b.passage();
  assert.equal(p2.messagesEnvoyes, 1);
  assert.equal(p2.terminees, 1);
  assert.equal(await b.messages(), 501);
  assert.deepEqual(await b.etat(), { statut: 'envoyee', resultat: 'reussie', envoyes: 501, echecs: 0, simulations: 0 });
  const doublons = (await b.db.query<{ n: number }>(
    `select count(*)::int as n from (select candidat_id from messages_internes group by candidat_id having count(*) > 1) d`)).rows[0].n;
  assert.equal(doublons, 0);
  await b.db.close();
});

test('destinataire en échec devenu injoignable (désabonné) : la campagne se clôt, elle ne reste pas bloquée', async () => {
  const b = await banc(1);
  const p1 = await b.passage({ echec: new Set(b.candidats) });
  assert.equal(p1.terminees, 0);
  await b.db.query(`select fn_noter_consentement_marketing($1, false, 'lien_desabonnement')`, [b.candidats[0]]);
  const p2 = await b.passage();
  assert.equal(p2.terminees, 1, 'plus personne à reprendre parmi les cibles : close');
  assert.equal(await b.messages(), 0, 'jamais envoyé à un désabonné');
  assert.deepEqual(await b.etat(), { statut: 'envoyee', resultat: 'echec', envoyes: 0, echecs: 1, simulations: 0 });
  assert.equal((await b.passage()).campagnes, 0);
  await b.db.close();
});

test('envoi commencé par un autre passage (moins d’une heure) : la campagne attend ; ancien, il compte en échec', async () => {
  const b = await banc(1);
  // Un autre passage a noté la sollicitation mais n'a pas encore noté son issue.
  await b.db.query(`select fn_noter_sollicitation($1, $2, 14)`, [b.campagne, b.candidats[0]]);
  const p1 = await b.passage();
  assert.equal(p1.terminees, 0, 'envoi en cours ailleurs : pas de clôture');
  // Deux heures plus tard (la table est en ajout seul : vieillie le temps du test seulement).
  await b.db.query(`alter table sollicitations disable trigger trg_sollicitations_immuable`);
  await b.db.query(`update sollicitations set created_at = now() - interval '2 hours' where campagne_id = $1`, [b.campagne]);
  await b.db.query(`alter table sollicitations enable trigger trg_sollicitations_immuable`);
  const p2 = await b.passage();
  assert.equal(p2.terminees, 1);
  assert.deepEqual(await b.etat(), { statut: 'envoyee', resultat: 'echec', envoyes: 0, echecs: 1, simulations: 0 });
  await b.db.close();
});
