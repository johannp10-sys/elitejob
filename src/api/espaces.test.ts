import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { traiterRequeteEspaces, type BaseEspaces, type DependancesEspaces } from './espaces';
import { handler, versRequete } from './lambda';
import { empreinteCode, signerJeton } from '../shared/jetons';
import type { DependancesPaiement } from '../agents/transversal/agent-17-paiement';
import type { Facture } from '../agents/transversal/agent-21-supabase';

// Espaces candidat et recruteur (DT-040) : routes de l'API, base et envois simulés.

const CANDIDAT = '0b6f8c1e-3f7a-4d2b-9c1e-5a6b7c8d9e0f';
const RECRUTEUR = '22222222-2222-4222-8222-222222222222';
const ENTREPRISE = '33333333-3333-4333-8333-333333333333';
const OFFRE = '44444444-4444-4444-8444-444444444444';
const VERSION = '55555555-5555-4555-8555-555555555555';
const COMMANDE = '66666666-6666-4666-8666-666666666666';
const URL_API = 'https://elitejob.example/api';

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

function facture(partiel: Partial<Facture> = {}): Facture {
  return {
    commandeId: COMMANDE, referencePaiement: 'EJ-1', agregateur: 'demo', statut: 'en_attente', pays: 'BF',
    devise: 'XOF', montantTotal: 1000, montantAvoir: 0,
    lignes: [{ produit: 'bronze', montant: 1000, montantAvoir: 0, palierAvant: null, cibleCandidatId: null }],
    ...partiel,
  };
}

function environnement(surcharge: Partial<BaseEspaces> = {}) {
  const codes: { email: string; code: string }[] = [];
  const appels: Record<string, unknown[]> = {};
  const note = (nom: string, v: unknown) => (appels[nom] ??= []).push(v);
  const empreintes = new Map<string, string>(); // empreinte -> compte
  const base: Partial<BaseEspaces> = {
    async demanderCodeConnexion(input) {
      note('demanderCode', input);
      const compte = input.email.startsWith('inconnu') ? null : input.espace === 'candidat' ? CANDIDAT : RECRUTEUR;
      if (compte) empreintes.set(input.empreinte, compte);
      return compte;
    },
    async verifierCodeConnexion(input) {
      return empreintes.get(input.empreinte) ?? null;
    },
    async lireVersionCguEnVigueur(publicCgu, pays) {
      return pays === 'XX' ? null : {
        id: VERSION, public: publicCgu, pays, version: '1.0', empreinte_texte: 'e'.repeat(64),
        clause_analyse_ia: true, en_vigueur_le: '2026-12-18',
      };
    },
    async creerCompteCandidat(input) {
      note('creerCandidat', input);
      return CANDIDAT;
    },
    async creerCompteRecruteur(input) {
      note('creerRecruteur', input);
      return { recruteurId: RECRUTEUR, entrepriseId: ENTREPRISE };
    },
    async lireEspaceCandidat() {
      return { candidat: { prenoms: 'Awa' }, tarifs: [] };
    },
    async lireEspaceRecruteur() {
      return { recruteur: { prenoms: 'Issa' }, entreprise: { certifiee: true } };
    },
    async lireOffresPourCandidat() {
      return [];
    },
    async lireReferentielOffres() {
      return { secteurs: ['BTP'], typesContrat: ['CDI'], pays: ['BF'], nomsPays: { BF: 'Burkina Faso' } };
    },
    async entrepriseDuRecruteur() {
      return ENTREPRISE;
    },
    async offreDuRecruteur(_r, offreId) {
      return offreId === OFFRE;
    },
    async candidatVisible(id) {
      return id === CANDIDAT;
    },
    async publierOffreRecruteur(_r, o) {
      note('publier', o);
      return OFFRE;
    },
    async revelerProfilQuota() {
      throw new Error('fn_reveler_profil_quota : Quota épuisé ou aucun abonnement actif : la révélation est payante');
    },
    async commandeDuCompte(_e, _c, commandeId) {
      return commandeId === COMMANDE;
    },
    ...surcharge,
  };
  const paiement: DependancesPaiement = {
    depot: {
      async creerCommande(input) {
        note('commande', input);
        return COMMANDE;
      },
      async lireCommande() {
        return facture();
      },
      async confirmerPaiement() {
        throw new Error('non utilisé');
      },
    },
    agregateurs: {},
  };
  const deps: DependancesEspaces = {
    base,
    paiement,
    envoyerCode: async (n) => {
      codes.push({ email: n.email, code: n.code });
    },
    statistiques: async () => ({ vues: 3 }) as never,
    recommander: async () => [{ reference: CANDIDAT, competences: ['AutoCAD'], niveauSeniorite: 'senior', scoreProfil: 80, scoreCompatibilite: 90 }],
    reagir: async (r) => ({ commentaireFiltreStatut: r.commentaireTexte?.includes('70') ? 'bloque' : 'ok' }),
  };
  return { deps, codes, appels };
}

function requete(chemin: string, corps: unknown, entetes: Record<string, string> = {}): Request {
  return new Request(`${URL_API}${chemin}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...entetes },
    body: JSON.stringify(corps),
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

async function corpsDe(r: Response): Promise<Json> {
  return (await r.json()) as Json;
}

test('connexion : le code part par email, seule son empreinte va en base ; session de 12 h', async () => {
  const { deps, codes, appels } = environnement();
  const r1 = await traiterRequeteEspaces(requete('/connexion/code', { espace: 'candidat', email: 'Awa@Test.BF' }), deps);
  assert.equal(r1.status, 200);
  assert.equal(codes.length, 1);
  assert.equal(codes[0].email, 'awa@test.bf');
  assert.match(codes[0].code, /^\d{6}$/);
  const demande = appels.demanderCode[0] as { empreinte: string; email: string };
  assert.ok(!JSON.stringify(demande).includes(codes[0].code));
  assert.equal(demande.empreinte, empreinteCode('candidat', 'awa@test.bf', codes[0].code));

  const faux = await traiterRequeteEspaces(requete('/connexion/verifier', { espace: 'candidat', email: 'awa@test.bf', code: '000000' === codes[0].code ? '111111' : '000000' }), deps);
  assert.equal(faux.status, 401);

  const bon = await traiterRequeteEspaces(requete('/connexion/verifier', { espace: 'candidat', email: 'awa@test.bf', code: codes[0].code }), deps);
  assert.equal(bon.status, 200);
  const { session, expireLe } = await corpsDe(bon);
  assert.ok(Math.abs(new Date(expireLe).getTime() - Date.now() - 12 * 3600 * 1000) < 60_000);

  const espace = await traiterRequeteEspaces(requete('/candidat/espace', {}, { Authorization: `Bearer ${session}` }), deps);
  assert.equal(espace.status, 200);
  const e = await corpsDe(espace);
  assert.equal(e.candidat.prenoms, 'Awa');
  assert.match(e.lienDepotPieces, /depot-pieces\.html#jeton=/);

  // La session candidat n'ouvre pas l'espace recruteur.
  const croise = await traiterRequeteEspaces(requete('/recruteur/espace', {}, { Authorization: `Bearer ${session}` }), deps);
  assert.equal(croise.status, 401);
});

test('connexion : adresse inconnue, même réponse et aucun envoi', async () => {
  const { deps, codes } = environnement();
  const connu = await corpsDe(await traiterRequeteEspaces(requete('/connexion/code', { espace: 'recruteur', email: 'rh@bati.bf' }), deps));
  const inconnu = await traiterRequeteEspaces(requete('/connexion/code', { espace: 'recruteur', email: 'inconnu@bati.bf' }), deps);
  assert.equal(inconnu.status, 200);
  assert.deepEqual(await corpsDe(inconnu), connu);
  assert.equal(codes.length, 1);
});

test('liste des pays : lue en base, sans session', async () => {
  const { deps } = environnement();
  const r = await corpsDe(await traiterRequeteEspaces(requete('/connexion/pays', {}), deps));
  assert.deepEqual(r.pays, [{ code: 'BF', nom: 'Burkina Faso' }]);
});

test('requêtes refusées : sans session, espace inconnu, code mal formé, méthode GET', async () => {
  const { deps } = environnement();
  assert.equal((await traiterRequeteEspaces(requete('/candidat/espace', {}), deps)).status, 401);
  assert.equal((await traiterRequeteEspaces(requete('/connexion/code', { espace: 'admin', email: 'a@b.cd' }), deps)).status, 400);
  assert.equal((await traiterRequeteEspaces(requete('/connexion/verifier', { espace: 'candidat', email: 'a@b.cd', code: '12ab' }), deps)).status, 400);
  assert.equal((await traiterRequeteEspaces(new Request(`${URL_API}/candidat/espace`), deps)).status, 405);
  assert.equal((await traiterRequeteEspaces(requete('/candidat/inconnu', {}, { Authorization: `Bearer ${signerJeton(CANDIDAT, 'session-candidat', new Date(Date.now() + 3600_000))}` }), deps)).status, 404);
});

test('inscription candidat : version des CGU en vigueur, IP vue par AWS, code envoyé', async () => {
  const { deps, codes, appels } = environnement();
  const cgu = await corpsDe(await traiterRequeteEspaces(requete('/candidat/cgu', { pays: 'bf' }), deps));
  assert.equal(cgu.versionCguId, VERSION);
  assert.match(cgu.lien, /\/cgu\/candidat-bf-1\.0\.html$/);
  assert.equal((await traiterRequeteEspaces(requete('/candidat/cgu', { pays: 'XX' }), deps)).status, 503);

  const identite = {
    telephone: '+22670000000', numero_whatsapp: '+22670000000', email: 'awa@test.bf', civilite: 'mme', nom: 'Ouédraogo',
    prenoms: 'Awa', date_naissance: '1995-04-02', lieu_naissance: 'Ouagadougou', nationalite: 'Burkinabè',
    statut_matrimonial: 'celibataire', pays_residence_declare: 'BF',
  };
  // Sans l'IP posée par l'adaptateur Lambda, rien n'est enregistré.
  assert.equal((await traiterRequeteEspaces(requete('/candidat/inscription', { identite, versionCguId: VERSION }), deps)).status, 500);
  const r = await traiterRequeteEspaces(
    requete('/candidat/inscription', { identite, versionCguId: VERSION }, { 'x-elitejob-ip': '41.1.2.3' }),
    deps
  );
  assert.equal(r.status, 201);
  assert.equal((appels.creerCandidat[0] as { adresseIp: string }).adresseIp, '41.1.2.3');
  assert.equal(codes.length, 1);
});

test('adaptateur Lambda : l’IP vient d’AWS, jamais de l’en-tête du navigateur', async () => {
  const evenement = {
    rawPath: '/api/candidat/cgu',
    headers: { 'x-elitejob-ip': '1.1.1.1' },
    requestContext: { http: { method: 'POST', sourceIp: '41.9.9.9' } },
  };
  assert.equal((await versRequete(evenement)).headers.get('x-elitejob-ip'), '41.9.9.9');
  const sansIp = { ...evenement, requestContext: { http: { method: 'POST' } } };
  assert.equal((await versRequete(sansIp)).headers.get('x-elitejob-ip'), null);
  // Les routes des espaces sont bien aiguillées.
  const r = await handler({
    rawPath: '/api/candidat/cgu',
    headers: { 'x-elitejob-ip': '1.1.1.1', 'content-type': 'application/json' },
    body: JSON.stringify({}),
    requestContext: { http: { method: 'POST', sourceIp: '41.9.9.9' } },
  });
  assert.equal(r.statusCode, 400); // pays manquant : la route des espaces a bien répondu
});

test('erreur de la base : message connu traduit, message inconnu caché', async () => {
  const doublon = environnement({
    async creerCompteRecruteur() {
      throw new Error('fn_creer_compte_recruteur : Un compte recruteur existe déjà avec cette adresse email');
    },
  });
  const corps = { entreprise: { nom: 'Bâtir SA', pays: 'BF' }, recruteur: { email: 'rh@bati.bf', nom: 'Sawadogo', prenoms: 'Issa' }, versionCguId: VERSION };
  const r = await traiterRequeteEspaces(requete('/recruteur/inscription', corps, { 'x-elitejob-ip': '41.1.2.3' }), doublon.deps);
  assert.equal(r.status, 409);

  const panne = environnement({
    async lireEspaceRecruteur() {
      throw new Error('connexion refusée par le serveur 10.0.0.5 : mot de passe xyz');
    },
  });
  const session = signerJeton(RECRUTEUR, 'session-recruteur', new Date(Date.now() + 3600_000));
  const r2 = await traiterRequeteEspaces(requete('/recruteur/espace', {}, { Authorization: `Bearer ${session}` }), panne.deps);
  assert.equal(r2.status, 500);
  assert.ok(!(await r2.text()).includes('10.0.0.5'));
});

test('recruteur : offre, candidats anonymes de ses seules offres, commentaire filtré, révélation hors quota payante', async () => {
  const { deps, appels } = environnement();
  const auth = { Authorization: `Bearer ${signerJeton(RECRUTEUR, 'session-recruteur', new Date(Date.now() + 3600_000))}` };

  const offre = await traiterRequeteEspaces(requete('/recruteur/offre', {
    titre: 'Chef de chantier', secteur: 'BTP', typeContrat: 'CDI', pays: 'bf', description: 'Encadrer les équipes sur le chantier.',
  }, auth), deps);
  assert.equal(offre.status, 201);
  assert.equal((appels.publier[0] as { pays: string }).pays, 'BF');

  assert.equal((await traiterRequeteEspaces(requete('/recruteur/candidats', { offreId: COMMANDE }, auth), deps)).status, 404);
  const liste = await corpsDe(await traiterRequeteEspaces(requete('/recruteur/candidats', { offreId: OFFRE }, auth), deps));
  assert.equal(liste.candidats[0].reference, CANDIDAT);
  assert.ok(!('nom' in liste.candidats[0]));

  const bloque = await corpsDe(await traiterRequeteEspaces(requete('/recruteur/reaction', { candidatId: CANDIDAT, type: 'commentaire', commentaire: 'Appelez le 70 00 00 00' }, auth), deps));
  assert.equal(bloque.statut, 'bloque');
  assert.equal((await traiterRequeteEspaces(requete('/recruteur/reaction', { candidatId: OFFRE, type: 'like' }, auth), deps)).status, 404);

  const rev = await corpsDe(await traiterRequeteEspaces(requete('/recruteur/reveler', { candidatId: CANDIDAT }, auth), deps));
  assert.equal(rev.revele, false);
  assert.equal(rev.facture.commandeId, COMMANDE);
  assert.deepEqual((appels.commande[0] as { lignes: unknown[]; entrepriseId: string }), {
    entrepriseId: ENTREPRISE, lignes: [{ produit: 'revelation_profil', cibleCandidatId: CANDIDAT }],
  });
});

test('paiement : sans agrégateur branché, la commande est gardée et un message clair est rendu', async () => {
  const { deps } = environnement();
  const auth = { Authorization: `Bearer ${signerJeton(CANDIDAT, 'session-candidat', new Date(Date.now() + 3600_000))}` };
  assert.equal((await traiterRequeteEspaces(requete('/candidat/commande', { produits: ['abonnement_or'] }, auth), deps)).status, 400);
  const f = await corpsDe(await traiterRequeteEspaces(requete('/candidat/commande', { produits: ['bronze'] }, auth), deps));
  assert.equal(f.facture.montantTotal, 1000);
  assert.equal((await traiterRequeteEspaces(requete('/candidat/payer', { commandeId: OFFRE }, auth), deps)).status, 404);
  const p = await traiterRequeteEspaces(requete('/candidat/payer', { commandeId: COMMANDE }, auth), deps);
  assert.equal(p.status, 503);
  assert.match((await corpsDe(p)).erreur, /pas encore ouvert/);
});
