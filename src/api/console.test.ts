import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { traiterRequeteConsole, type BaseConsole } from './console';
import { handler } from './lambda';
import { signerJeton } from '../shared/jetons';
import { codeTotp, pasCourant } from '../shared/totp';
import type { FonctionConsole, ProfilConsole } from '../agents/transversal/agent-21-supabase';

// Console de l'équipe (DT-043) : code email, puis code de l'application d'authentification,
// session de 2 heures, acteur pris dans la session, droits vérifiés par la base.

const ADMIN = '11111111-1111-4111-8111-111111111111';
const AUTRE = '22222222-2222-4222-8222-222222222222';
const URL_API = 'https://elitejob.example/api/console';
const CLE = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const MAINTENANT = new Date('2026-12-18T10:00:00Z');

const sauve = { ...process.env };
beforeEach(() => {
  process.env.ELITEJOB_SECRET_JETONS = 's'.repeat(40);
  delete process.env.ELITEJOB_URL_PUBLIQUE;
  delete process.env.NODE_ENV;
});
afterEach(() => {
  for (const cle of ['ELITEJOB_SECRET_JETONS', 'ELITEJOB_URL_PUBLIQUE', 'NODE_ENV']) {
    if (sauve[cle] === undefined) delete process.env[cle];
    else process.env[cle] = sauve[cle];
  }
});

const PROFIL: ProfilConsole = { id: ADMIN, nom: 'Admin', email: 'admin@t.local', superAdmin: true, droits: ['prix.lire'] };

function environnement() {
  const codes: string[] = [];
  const appels: { f: FonctionConsole; acteur: string; params: Record<string, unknown> }[] = [];
  const etat = { secret: null as string | null, active: false, dernierPas: -1, actif: true };
  const base: BaseConsole = {
    demanderCodeConnexion: async ({ email }) => (email === 'admin@t.local' && etat.actif ? ADMIN : null),
    verifierCodeConnexion: async ({ email, empreinte }) =>
      email === 'admin@t.local' && empreinte.length === 64 && codes.length > 0 ? ADMIN : null,
    lireProfilConsole: async (id) => (id === ADMIN && etat.actif ? PROFIL : null),
    lireTotpConsole: async (id) => (id === ADMIN && etat.actif ? { secretChiffre: etat.secret, active: etat.active } : null),
    preparerTotpConsole: async (_id, s) => {
      etat.secret = s;
    },
    compterEssaiTotpConsole: async () => true,
    accepterTotpConsole: async (_id, pas, activer) => {
      if (pas <= etat.dernierPas || (!etat.active && !activer)) return false;
      etat.dernierPas = pas;
      etat.active = true;
      return true;
    },
    appeler: async (f, acteur, params = {}) => {
      appels.push({ f, acteur, params });
      if (f === 'fn_admin_lister_equipe') throw new Error(`${f} : Action réservée au super-administrateur`);
      if (f === 'fn_admin_modifier_prix') throw new Error(`${f} : Produit x / palier palier_1 introuvable dans la grille`);
      return [];
    },
  };
  const deps = {
    base,
    envoyerCode: async ({ code }: { code: string }) => {
      codes.push(code);
    },
    genererCode: () => '123456',
    genererCleTotp: () => CLE,
    maintenant: () => MAINTENANT,
  };
  const appeler = async (chemin: string, corps: unknown, jeton?: string) => {
    const r = await traiterRequeteConsole(
      new Request(`${URL_API}/${chemin}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: `Bearer ${jeton}` } : {}) },
        body: JSON.stringify(corps),
      }),
      deps
    );
    return { statut: r.status, corps: (await r.json()) as Record<string, unknown> };
  };
  return { appeler, codes, appels, etat };
}

test('console : code email, enrôlement de l\'application, puis session', async () => {
  const { appeler, codes, etat } = environnement();
  const inconnu = await appeler('code', { email: 'pirate@t.local' });
  const connu = await appeler('code', { email: 'admin@t.local' });
  assert.deepEqual(inconnu.corps, connu.corps);
  assert.deepEqual(codes, ['123456']);

  const v = await appeler('verifier', { email: 'admin@t.local', code: '123456' });
  assert.equal(v.statut, 200);
  assert.equal(v.corps.enrolement, true);
  assert.equal(v.corps.cle, CLE);
  assert.match(String(v.corps.adresse), /^otpauth:\/\/totp\/Elite%20Job/);
  assert.ok(etat.secret && !etat.secret.includes(CLE), 'clé gardée chiffrée');

  // Le jeton d'étape n'ouvre pas la console.
  assert.equal((await appeler('profil', {}, String(v.corps.etape))).statut, 401);

  const bon = codeTotp(CLE, pasCourant(MAINTENANT));
  assert.equal((await appeler('authentifier', { code: '000000' === bon ? '111111' : '000000' }, String(v.corps.etape))).statut, 401);
  const a = await appeler('authentifier', { code: bon }, String(v.corps.etape));
  assert.equal(a.statut, 200);
  assert.equal((a.corps.profil as ProfilConsole).nom, 'Admin');
  assert.equal(a.corps.expireLe, new Date(MAINTENANT.getTime() + 2 * 3600_000).toISOString());
  // Même code une seconde fois : refusé (rejeu).
  assert.equal((await appeler('authentifier', { code: bon }, String(v.corps.etape))).statut, 401);

  // Connexion suivante : pas de nouvelle clé montrée.
  const v2 = await appeler('verifier', { email: 'admin@t.local', code: '123456' });
  assert.equal(v2.corps.enrolement, false);
  assert.equal(v2.corps.cle, undefined);
});

test('console : acteur de la session, droits de la base, compte désactivé', async () => {
  const { appeler, appels, etat } = environnement();
  const session = signerJeton(ADMIN, 'session-console', new Date(MAINTENANT.getTime() + 3600_000));

  assert.equal((await appeler('prix', {}, session)).statut, 200);
  assert.equal(appels[0].acteur, ADMIN);
  // L'acteur fourni par le navigateur est ignoré.
  await appeler('avis-publier', { avis: AUTRE, publier: true, p_acteur: AUTRE, acteur: AUTRE }, session);
  assert.equal(appels[1].acteur, ADMIN);
  assert.deepEqual(appels[1].params, { p_avis: AUTRE, p_publier: true });

  const refuse = await appeler('equipe', {}, session);
  assert.equal(refuse.statut, 403);
  const introuvable = await appeler('prix-modifier', { produit: 'x', palierPays: 'palier_1', prix: 10 }, session);
  assert.equal(introuvable.statut, 422);
  assert.match(String(introuvable.corps.erreur), /introuvable dans la grille/);
  assert.equal((await appeler('prix-modifier', { produit: 'x', palierPays: 'palier_1', prix: -1 }, session)).statut, 400);
  assert.equal((await appeler('inconnue', {}, session)).statut, 404);

  const t = await appeler('tableau', { debut: '2026-12-01', fin: '2026-12-18' }, session);
  assert.equal(t.statut, 200);
  assert.equal((await appeler('tableau', { debut: '2025-01-01', fin: '2026-12-18' }, session)).statut, 400);

  const cgu = await appeler('cgu-publier', { public: 'candidat', version: '1.0', texte: 'Texte', clauseIa: true }, session);
  assert.equal(cgu.statut, 200);
  // E1 (DT-046) : le texte part avec la version ; la base calcule et contrôle son empreinte.
  assert.equal(appels.at(-1)?.f, 'fn_admin_publier_cgu_avec_texte');
  assert.equal(appels.at(-1)?.params.p_texte, 'Texte');

  // S4 (DT-049) : décision sur un commentaire en attente, motif facultatif borné.
  const ID = '55555555-5555-4555-8555-555555555555';
  assert.equal((await appeler('commentaire-decider', { commentaire: ID, transmettre: false, motif: 'Contact déguisé' }, session)).statut, 200);
  assert.equal(appels.at(-1)?.f, 'fn_admin_decider_commentaire');
  assert.deepEqual([appels.at(-1)?.params.p_reaction, appels.at(-1)?.params.p_transmettre, appels.at(-1)?.params.p_motif], [ID, false, 'Contact déguisé']);
  assert.equal((await appeler('commentaire-decider', { commentaire: ID, transmettre: 'oui' }, session)).statut, 400);
  assert.equal((await appeler('commentaire-prendre', { commentaire: ID }, session)).statut, 200);
  assert.equal(appels.at(-1)?.f, 'fn_admin_prendre_commentaire');

  etat.actif = false;
  assert.equal((await appeler('prix', {}, session)).statut, 401);
  assert.equal((await appeler('prix', {})).statut, 401);
});

test('console : la fonction Lambda envoie /api/console/ à la console', async () => {
  const r = await handler({
    rawPath: '/api/console/profil',
    headers: {},
    body: '{}',
    requestContext: { http: { method: 'POST', sourceIp: '10.0.0.1' } },
  });
  assert.equal(r.statusCode, 401);
});

test('console : listes de référence, lecture et fiche de métier transmises à la base (DT-063)', async () => {
  const { appeler, appels } = environnement();
  const s = signerJeton(ADMIN, 'session-console', new Date(MAINTENANT.getTime() + 3600_000));
  assert.equal((await appeler('referentiels', {}, s)).statut, 200);
  assert.equal(appels.at(-1)?.f, 'fn_admin_lire_referentiels');

  const metier = { liste: 'metier', nom: ' Fiscaliste ', synonymes: ['Tax specialist'], actif: true, citp: '241', secteurs: ['Juridique'],
    cadres: [{ code: 'cabinet', nom: 'Cabinet fiscal', plusRiche: true }, { code: 'entreprise' }] };
  assert.equal((await appeler('referentiel-enregistrer', metier, s)).statut, 200);
  assert.equal(appels.at(-1)?.f, 'fn_admin_enregistrer_terme');
  assert.equal(appels.at(-1)?.acteur, ADMIN);
  assert.deepEqual(appels.at(-1)?.params, {
    p_liste: 'metier', p_code: null, p_libelle: 'Fiscaliste', p_synonymes: ['Tax specialist'], p_actif: true, p_niveau: null, p_pays: null,
    p_citp: '241', p_secteurs: ['Juridique'],
    p_cadres: [{ code: 'cabinet', libelle: 'Cabinet fiscal', plusRiche: true }, { code: 'entreprise', libelle: null, plusRiche: false }], p_maj_le: null,
  });

  // Une compétence n'a ni secteur ni type d'expérience ; son code peut contenir « + » ou « # ».
  assert.equal((await appeler('referentiel-enregistrer', { liste: 'competence', code: 'c++', majLe: '2026-12-25T10:00:00.123456+00:00', nom: 'C++', synonymes: [], actif: true }, s)).statut, 200);
  assert.equal(appels.at(-1)?.params.p_code, 'c++');
  assert.equal(appels.at(-1)?.params.p_cadres, null);
  assert.equal(appels.at(-1)?.params.p_maj_le, '2026-12-25T10:00:00.123456+00:00');
});

test('console : fiche de référence mal remplie refusée avant la base', async () => {
  const { appeler, appels } = environnement();
  const s = signerJeton(ADMIN, 'session-console', new Date(MAINTENANT.getTime() + 3600_000));
  const bon = { liste: 'competence', nom: 'Essai', synonymes: [], actif: true };
  const n = appels.length;
  for (const faux of [{ nom: '' }, { liste: 'niveau_langue' }, { synonymes: 'Excel' }, { synonymes: Array(101).fill('x') }, { synonymes: [3] },
    { actif: 'oui' }, { citp: '24' }, { liste: 'metier', cadres: 'cabinet' }, { liste: 'metier', cadres: [null] }, { code: 'a b', majLe: '2026-12-25T10:00:00Z' }, { code: 'excel' }, { code: 'excel', majLe: 'hier' }]) {
    const r = await appeler('referentiel-enregistrer', { ...bon, ...faux }, s);
    assert.equal(r.statut, 400, JSON.stringify(faux));
  }
  assert.equal(appels.length, n);
  assert.equal((await appeler('referentiels', {})).statut, 401);
});
