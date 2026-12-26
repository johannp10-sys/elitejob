import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { traiterRequeteEspaces, type BaseEspaces, type DependancesEspaces } from './espaces';
import { handler, versRequete } from './lambda';
import { empreinteCode, signerJeton } from '../shared/jetons';
import type { DependancesPaiement } from '../agents/transversal/agent-17-paiement';
import type { AnalyseMultiCv, Facture, StockagePieces } from '../agents/transversal/agent-21-supabase';
import { CodeResponsableInvalideError } from '../agents/verification/agent-6-certif-recruteur';
import { jpegDeTaille } from '../test-support/fichiers-de-test';

// Espaces candidat et recruteur (DT-040) : routes de l'API, base et envois simulés.

const CANDIDAT = '0b6f8c1e-3f7a-4d2b-9c1e-5a6b7c8d9e0f';
const RECRUTEUR = '22222222-2222-4222-8222-222222222222';
const ENTREPRISE = '33333333-3333-4333-8333-333333333333';
const OFFRE = '44444444-4444-4444-8444-444444444444';
const VERSION = '55555555-5555-4555-8555-555555555555';
const COMMANDE = '66666666-6666-4666-8666-666666666666';
const URL_API = 'https://elitejob.example/api';
const ANALYSE = '77777777-7777-4777-8777-777777777777';

function analyseFictive(p: Partial<AnalyseMultiCv> = {}): AnalyseMultiCv {
  return {
    id: ANALYSE, mode: 'classement', offreId: null, poste: 'Conducteur de travaux', description: null, criteres: [],
    nbCv: 3, montant: 1500, incluse: false, statut: 'a_payer', commandeId: null, le: '2026-12-18', resultats: [], ...p,
  };
}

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
    async preparerReprisePaiement() {},
    async commandesNonLivrees() { return {}; },
    async dernierCvCandidat() { return null; },
    async lireDocumentCandidat() { return null; },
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
    recommander: async () => [{ reference: CANDIDAT, competences: ['AutoCAD'], niveauSeniorite: 'senior', scoreProfil: 80, scoreCompatibilite: 90, moteur: 'formule' }],
    reagir: async (r) => ({ commentaireFiltreStatut: r.commentaireTexte?.includes('70') ? 'bloque' : 'ok' }),
    services: {
      lireMonAvis: async () => null,
      lireAvisPublies: async () => ({ moyenne: null, nombre: 0, avis: [] }),
      filtrerAvis: async (t) => ({ statut: /\d{2} \d{2}/.test(t) ? 'bloque' : 'ok' }),
      donnerAvis: async (input) => { note('avis', input); return input.statutFiltre; },
      preparerDepotCv: async (candidatId, format) => ({
        chemin: `${candidatId}/cv/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.${format}`, type: 'cv', format,
        urlDepot: 'https://stockage.example/depot', typeMime: 'application/pdf',
      }),
      documentCv: async (chemin) => ({ type: 'cv', chemin, url: 'https://stockage.example/lien' }),
      diagnostic: async (candidatId, document) => {
        note('diagnostic', { candidatId, document });
        return { statut: 'ok', diagnostic: { professionnalisme: 7, presentation: [], fautes: [], incoherencesDates: [], pointsARevoir: ['Ajouter les dates'] } } as never;
      },
      conseils: async (candidatId, poste) => {
        note('conseils', { candidatId, poste });
        return { statut: 'ok', conseils: ['Préparez vos chantiers récents'], questionsProbables: [], aPreparer: [] };
      },
      demarrerSimulation: async (d) => {
        note('simulation', d);
        return { statut: 'demarree', simulationId: VERSION, question: 'Présentez-vous.', numero: 1, total: 6 };
      },
      repondreSimulation: async (id, c, r) => {
        note('reponse', { id, c, r });
        return { statut: 'question', question: 'Un chantier difficile ?', numero: 2, total: 6 };
      },
      reprendreSimulation: async () => ({ statut: 'evaluation_en_attente' }),
      aideCandidat: async (q, palier) => { note('aideCandidat', { q, palier }); return { statut: 'repondu', reponse: 'Réponse', fiches: ['f'], parIA: false }; },
      aideRecruteur: async () => { throw new Error('panne'); },
      aideVisiteur: async (q) => { note('aideVisiteur', q); return { statut: 'sans_reponse', reponse: 'Pas de réponse sûre' }; },
      creerAnalyse: async (input) => {
        note('creerAnalyse', input);
        return analyseFictive({ nbCv: input.nbCv, statut: input.nbCv > 100 ? 'prete' : 'a_payer', incluse: input.nbCv > 100 });
      },
      lireAnalyse: async (_r, id) => (id === ANALYSE ? analyseFictive({ statut: 'prete' }) : null),
      preparerEnvoisAnalyse: async (_a, f) => f.map((x) => ({ numero: x.numero, chemin: `${ANALYSE}/cv/x.${x.format}`, urlDepot: 'https://stockage.example/d', typeMime: 'application/pdf' })),
      analyserLot: async (_a, lot) => { note('lot', lot); return { issues: lot.map((c) => ({ numero: c.numero, statut: 'ok' as const, score: 70, details: {} })), statut: 'prete' as const, faits: lot.length, manquants: [] }; },
    },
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

test('recherche publique : listes lues en base, filtres contrôlés, offre de la plateforme anonyme', async () => {
  const filtres: unknown[] = [];
  const { deps } = environnement({
    async lireOffresPubliques(f) {
      filtres.push(f);
      return {
        total: 2,
        offres: [
          { id: OFFRE, titre: 'Conducteur de travaux', secteur: 'BTP', typeContrat: 'CDI', pays: 'BF', localisation: 'Ouagadougou',
            dateLimite: null, publieeLe: '2026-12-17', source: 'plateforme', entreprise: null, lien: null },
        ],
      };
    },
  });
  const ref = await corpsDe(await traiterRequeteEspaces(requete('/connexion/referentiel', {}), deps));
  assert.deepEqual(ref, { pays: [{ code: 'BF', nom: 'Burkina Faso' }], secteurs: ['BTP'], typesContrat: ['CDI'] });

  const r = await traiterRequeteEspaces(requete('/connexion/offres', { recherche: ' conducteur ', pays: 'BF', secteur: 'BTP' }), deps);
  assert.equal(r.status, 200);
  const corps = await corpsDe(r);
  assert.equal(corps.total, 2);
  assert.equal(corps.offres[0].entreprise, null);
  assert.deepEqual(filtres[0], { recherche: 'conducteur', pays: 'BF', secteur: 'BTP', typeContrat: null, limite: 24 });

  for (const mauvais of [{ pays: 'burkina' }, { recherche: 'x'.repeat(81) }, { limite: 500 }, { secteur: 12 }]) {
    assert.equal((await traiterRequeteEspaces(requete('/connexion/offres', mauvais), deps)).status, 400);
  }
  assert.equal(filtres.length, 1);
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
  assert.match(cgu.lien, new RegExp(`/cgu\\.html\\?version=${VERSION}$`));
  const sansVersion = await traiterRequeteEspaces(requete('/candidat/cgu', { pays: 'XX' }), deps);
  assert.equal(sansVersion.status, 503);
  assert.match(String((await corpsDe(sansVersion)).erreur), /pas encore publiées/, 'motif compréhensible');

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
  // S1 : la correction de CV par la plateforme n'est pas commandable.
  assert.equal((await traiterRequeteEspaces(requete('/candidat/commande', { produits: ['correction_cv'] }, auth), deps)).status, 400);
});

test('F2, F3 (DT-049) : statut relu au retour de paiement ; avoir déjà servi = refus clair avant l’ouverture', async () => {
  let reprise = async (): Promise<void> => {};
  const { deps } = environnement({ async preparerReprisePaiement() { return reprise(); } });
  const lus: (string | undefined)[] = [];
  const confirmes: unknown[] = [];
  const depotInitial = deps.paiement!.depot;
  deps.paiement = {
    depot: {
      ...depotInitial,
      lireCommande: async () => ({ ...(await depotInitial.lireCommande(COMMANDE)), agregateur: 'agg', statut: 'en_attente' as const }),
      jetonsPaiement: async () => ['tok_recent', 'tok_ancien'],
      confirmerPaiement: async (x) => { confirmes.push(x); return 'reussi'; },
    },
    agregateurs: {
      agg: {
        code: 'agg',
        ouvrirPaiement: async () => ({ urlPaiement: 'https://pay.example/x' }),
        verifierNotification: () => null,
        lireStatut: async (reference, jeton) => {
          lus.push(jeton);
          return jeton === 'tok_ancien' ? { reference, statut: 'reussi' as const, montant: 1000, devise: 'XOF' } : { reference, statut: 'en_attente' as const, montant: 1000, devise: 'XOF' };
        },
      },
    },
  };
  const auth = { Authorization: `Bearer ${signerJeton(CANDIDAT, 'session-candidat', new Date(Date.now() + 3600_000))}` };
  const appel = (chemin: string, corps: unknown) => traiterRequeteEspaces(requete(chemin, corps, auth), deps);
  assert.equal((await appel('/candidat/paiement-verifier', { commandeId: OFFRE })).status, 404);
  const v = await corpsDe(await appel('/candidat/paiement-verifier', { commandeId: COMMANDE }));
  assert.equal(v.statut, 'reussi');
  assert.deepEqual(lus, ['tok_recent', 'tok_ancien'], 'chaque jeton gardé est relu');
  assert.equal(confirmes.length, 1);
  reprise = async () => { throw new Error('fn_preparer_reprise_paiement : L\'avoir prévu pour cette commande a déjà servi : refaites votre commande'); };
  const refus = await appel('/candidat/payer', { commandeId: COMMANDE });
  assert.equal(refus.status, 409);
  assert.match((await corpsDe(refus)).erreur, /refaites votre commande/);
});

test('S1 (DT-049) : document rédigé depuis le dernier CV lu, retrouvé ensuite ; sans CV, message clair', async () => {
  const CHEMIN = `${CANDIDAT}/cv/44444444-4444-4444-8444-444444444444.pdf`;
  let cv: string | null = null;
  const { deps } = environnement({
    async dernierCvCandidat() { return cv; },
    async lireDocumentCandidat(c, id) {
      return c === CANDIDAT && id === COMMANDE ? { id, produit: 'lettre_motivation' as const, offre: null, contenu: 'Objet : candidature', le: '2026-12-19' } : null;
    },
  });
  const demandes: unknown[] = [];
  deps.services = {
    ...deps.services,
    documentCv: async (chemin) => ({ type: 'cv', chemin, url: 'https://stockage.example/l' }),
    rediger: async (d) => { demandes.push(d); return { statut: 'livre' as const, redactionId: COMMANDE, contenu: 'Objet : candidature' }; },
  };
  const auth = { Authorization: `Bearer ${signerJeton(CANDIDAT, 'session-candidat', new Date(Date.now() + 3600_000))}` };
  const appel = (chemin: string, corps: unknown) => traiterRequeteEspaces(requete(chemin, corps, auth), deps);
  assert.equal((await appel('/candidat/redaction', { produit: 'correction_cv' })).status, 400);
  const sansCv = await appel('/candidat/redaction', { produit: 'lettre_motivation' });
  assert.equal(sansCv.status, 409);
  assert.match((await corpsDe(sansCv)).erreur, /écran des pièces/);
  cv = CHEMIN;
  const fait = await appel('/candidat/redaction', { produit: 'lettre_motivation' });
  assert.equal(fait.status, 201);
  assert.equal((await corpsDe(fait)).document.id, COMMANDE);
  assert.equal((demandes[0] as { cv: { chemin: string } }).cv.chemin, CHEMIN);
  assert.equal((await corpsDe(await appel('/candidat/document', { documentId: COMMANDE }))).document.contenu, 'Objet : candidature');
  assert.equal((await appel('/candidat/document', { documentId: OFFRE })).status, 404);
});

test('candidat : diagnostic CV gratuit et simulation sur son seul CV, conseils RH, aide au prix de son palier', async () => {
  const { deps, appels } = environnement({
    async lireEspaceCandidat() {
      return { candidat: { prenoms: 'Awa', paysTarif: 'SN' }, tarifs: [] };
    },
  });
  const auth = { Authorization: `Bearer ${signerJeton(CANDIDAT, 'session-candidat', new Date(Date.now() + 3600_000))}` };
  const appel = (chemin: string, corps: unknown) => traiterRequeteEspaces(requete(chemin, corps, auth), deps);

  assert.equal((await appel('/candidat/cv', { format: 'png' })).status, 400);
  const depot = await corpsDe(await appel('/candidat/cv', { format: 'pdf' }));
  assert.ok(depot.chemin.startsWith(`${CANDIDAT}/cv/`));

  // Un chemin d'un autre compte ou d'un autre type est refusé avant tout appel.
  assert.equal((await appel('/candidat/diagnostic', { chemin: `${RECRUTEUR}/cv/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf` })).status, 400);
  assert.equal((await appel('/candidat/diagnostic', { chemin: `${CANDIDAT}/cni_recto/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg` })).status, 400);
  const diag = await corpsDe(await appel('/candidat/diagnostic', { chemin: depot.chemin }));
  assert.equal(diag.statut, 'ok');
  assert.equal(appels.diagnostic.length, 1);

  const c = await corpsDe(await appel('/candidat/conseils', { titre: 'Conducteur de travaux' }));
  assert.equal(c.statut, 'ok');
  assert.deepEqual((appels.conseils[0] as { poste: unknown }).poste, { titre: 'Conducteur de travaux', description: undefined });

  const sim = await corpsDe(await appel('/candidat/simulation', { chemin: depot.chemin, offreId: OFFRE }));
  assert.equal(sim.statut, 'demarree');
  assert.deepEqual((appels.simulation[0] as { poste: unknown }).poste, { offreId: OFFRE });
  const q2 = await corpsDe(await appel('/candidat/simulation-reponse', { simulationId: sim.simulationId, reponse: 'Je suis ingénieure.' }));
  assert.equal(q2.numero, 2);
  assert.equal((await corpsDe(await appel('/candidat/simulation-suite', { simulationId: sim.simulationId }))).statut, 'evaluation_en_attente');

  const a = await corpsDe(await appel('/candidat/aide', { question: 'Combien coûte le Bronze ?' }));
  assert.equal(a.statut, 'repondu');
  assert.deepEqual(appels.aideCandidat[0], { q: 'Combien coûte le Bronze ?', palier: 'palier_1' });
});

test('avis et aide : avis filtré (contact = non publiable), visiteur sans session, aide en panne = message calme', async () => {
  const { deps, appels } = environnement();
  const authC = { Authorization: `Bearer ${signerJeton(CANDIDAT, 'session-candidat', new Date(Date.now() + 3600_000))}` };
  const authR = { Authorization: `Bearer ${signerJeton(RECRUTEUR, 'session-recruteur', new Date(Date.now() + 3600_000))}` };

  assert.equal((await traiterRequeteEspaces(requete('/candidat/avis', { note: 6, texte: 'Très bonne plateforme' }, authC), deps)).status, 400);
  assert.equal((await traiterRequeteEspaces(requete('/candidat/avis', { note: 5, texte: 'Court' }, authC), deps)).status, 400);
  const ok = await corpsDe(await traiterRequeteEspaces(requete('/candidat/avis', { note: 5, texte: 'Certification claire et rapide' }, authC), deps));
  assert.equal(ok.statut, 'ok');
  const bloque = await corpsDe(await traiterRequeteEspaces(requete('/recruteur/avis', { note: 4, texte: 'Écrivez-moi au 70 00 00 00' }, authR), deps));
  assert.equal(bloque.statut, 'bloque');
  assert.deepEqual(appels.avis.map((x) => (x as { espace: string }).espace), ['candidat', 'recruteur']);

  const visiteur = await corpsDe(await traiterRequeteEspaces(requete('/connexion/aide', { question: 'Comment ça marche ?' }), deps));
  assert.equal(visiteur.statut, 'sans_reponse');
  assert.equal((await traiterRequeteEspaces(requete('/connexion/avis', {}), deps)).status, 200);

  const panne = await traiterRequeteEspaces(requete('/recruteur/aide', { question: 'Comment publier ?' }, authR), deps);
  assert.equal(panne.status, 200);
  assert.match((await corpsDe(panne)).reponse, /momentanément indisponible/);
});

test('recruteur : analyse multi-CV facturée par la base, incluse sans facture, envois et lots bornés', async () => {
  const { deps, appels } = environnement();
  const auth = { Authorization: `Bearer ${signerJeton(RECRUTEUR, 'session-recruteur', new Date(Date.now() + 3600_000))}` };
  const appel = (chemin: string, corps: unknown) => traiterRequeteEspaces(requete(chemin, corps, auth), deps);

  assert.equal((await appel('/recruteur/analyse', { mode: 'autre', nbCv: 3 })).status, 400);
  assert.equal((await appel('/recruteur/analyse', { mode: 'classement', nbCv: 3, offreId: COMMANDE })).status, 404);
  const payante = await corpsDe(await appel('/recruteur/analyse', { mode: 'classement', poste: 'Conducteur', criteres: ['BTP'], nbCv: 3 }));
  assert.equal(payante.facture.commandeId, COMMANDE);
  assert.deepEqual(appels.commande[0], { entrepriseId: ENTREPRISE, lignes: [{ produit: 'analyse_multi_cv', analyseId: ANALYSE }] });
  const incluse = await corpsDe(await appel('/recruteur/analyse', { mode: 'diagnostic', nbCv: 200 }));
  assert.equal(incluse.facture, undefined);
  assert.equal(appels.commande.length, 1);

  assert.equal((await appel('/recruteur/analyse-resultats', { analyseId: OFFRE })).status, 404);
  const envois = await corpsDe(await appel('/recruteur/analyse-fichiers', { analyseId: ANALYSE, fichiers: [{ numero: 1, format: 'pdf' }] }));
  assert.equal(envois.envois.length, 1);
  const trop = Array.from({ length: 11 }, (_, i) => ({ numero: i + 1, nom: `cv${i}.pdf`, chemin: `${ANALYSE}/cv/x.pdf` }));
  assert.equal((await appel('/recruteur/analyse-lancer', { analyseId: ANALYSE, fichiers: trop })).status, 400);
  const lot = await corpsDe(await appel('/recruteur/analyse-lancer', { analyseId: ANALYSE, fichiers: trop.slice(0, 2) }));
  assert.equal(lot.issues.length, 2);
});

test('M1 (DT-048) : une analyse restée à régler se règle depuis l’espace, une commande payable à la fois', async () => {
  let analyse = analyseFictive({ statut: 'a_payer' });
  const { deps, appels } = environnement();
  deps.services!.lireAnalyse = async (_r, id) => (id === ANALYSE ? analyse : null);
  const auth = { Authorization: `Bearer ${signerJeton(RECRUTEUR, 'session-recruteur', new Date(Date.now() + 3600_000))}` };
  const appel = (chemin: string, corps: unknown) => traiterRequeteEspaces(requete(chemin, corps, auth), deps);
  const ouvert = await appel('/recruteur/analyse-payer', { analyseId: ANALYSE });
  assert.equal(ouvert.status, 201);
  assert.equal((await corpsDe(ouvert)).facture.commandeId, COMMANDE);
  assert.equal(appels.commande.length, 1);
  analyse = analyseFictive({ statut: 'a_payer', commandeActive: COMMANDE });
  // Recette du 20/12/2026 : le paiement déjà ouvert est repris (même commande), au lieu d'un refus sans issue.
  const deja = await appel('/recruteur/analyse-payer', { analyseId: ANALYSE });
  assert.equal(deja.status, 200);
  const reprise = await corpsDe(deja);
  assert.equal(reprise.facture.commandeId, COMMANDE);
  assert.equal(reprise.reprise, true);
  analyse = analyseFictive({ statut: 'prete' });
  assert.equal((await appel('/recruteur/analyse-payer', { analyseId: ANALYSE })).status, 409);
  assert.equal(appels.commande.length, 1, 'aucune seconde commande');
  // Le nom du fichier part avec le numéro (reprise d'un envoi interrompu).
  let recu: unknown;
  deps.services!.preparerEnvoisAnalyse = async (_a, f) => { recu = f; return []; };
  analyse = analyseFictive({ statut: 'prete' });
  await appel('/recruteur/analyse-fichiers', { analyseId: ANALYSE, fichiers: [{ numero: 2, format: 'pdf', nom: 'awa.pdf' }] });
  assert.deepEqual(recu, [{ numero: 2, format: 'pdf', nom: 'awa.pdf' }]);
});

test('E1 (DT-046) : texte des CGU servi par version ou par public et pays ; motif clair sans version', async () => {
  const TEXTE = { id: VERSION, public: 'candidat' as const, pays: 'BF', version: '1.0', enVigueurLe: '2026-12-18', texte: 'Texte fictif' };
  const { deps } = environnement({
    async lireTexteCgu(id) { return id === VERSION ? TEXTE : null; },
    async lireTexteCguEnVigueur(publicCgu, pays) { return publicCgu === 'candidat' && pays === 'BF' ? TEXTE : null; },
  });
  const parVersion = await traiterRequeteEspaces(requete('/connexion/cgu-texte', { version: VERSION }), deps);
  assert.equal(parVersion.status, 200);
  assert.equal((await corpsDe(parVersion)).texte, 'Texte fictif');
  assert.equal((await traiterRequeteEspaces(requete('/connexion/cgu-texte', { public: 'candidat', pays: 'bf' }), deps)).status, 200);
  const absent = await traiterRequeteEspaces(requete('/connexion/cgu-texte', { public: 'recruteur', pays: 'NE' }), deps);
  assert.equal(absent.status, 404);
  assert.match(String((await corpsDe(absent)).erreur), /pas encore publiées/);
  assert.equal((await traiterRequeteEspaces(requete('/connexion/cgu-texte', { version: 'x' }), deps)).status, 400);
});

test('C1 (DT-046) : code SMS demandé puis confirmé depuis l\'espace ; code faux, trop rapproché ou déjà confirmé expliqués', async () => {
  const { CodeInvalideOuExpireError, CodeTropRapprocheError, TelephoneDejaVerifieError } = await import('../agents/certification/agent-1-identite');
  const envois: string[] = [];
  let etat: 'ok' | 'rapproche' | 'deja' = 'ok';
  const { deps } = environnement();
  deps.services = {
    ...deps.services,
    async envoyerCodeTelephone(c) {
      if (etat === 'rapproche') throw new CodeTropRapprocheError('Un code vient d\'être envoyé : attendez une minute avant d\'en demander un autre');
      if (etat === 'deja') throw new TelephoneDejaVerifieError('x');
      envois.push(c);
    },
    async confirmerTelephone(_c, code) {
      if (code !== '12345') throw new CodeInvalideOuExpireError('Code incorrect');
    },
  };
  const session = { Authorization: `Bearer ${signerJeton(CANDIDAT, 'session-candidat', new Date(Date.now() + 3600_000))}` };
  assert.equal((await traiterRequeteEspaces(requete('/candidat/telephone-code', {}, session), deps)).status, 200);
  assert.deepEqual(envois, [CANDIDAT]);
  etat = 'rapproche';
  assert.equal((await traiterRequeteEspaces(requete('/candidat/telephone-code', {}, session), deps)).status, 429);
  etat = 'deja';
  assert.equal((await traiterRequeteEspaces(requete('/candidat/telephone-code', {}, session), deps)).status, 409);
  assert.equal((await traiterRequeteEspaces(requete('/candidat/telephone-confirmer', { code: '1234' }, session), deps)).status, 400);
  assert.equal((await traiterRequeteEspaces(requete('/candidat/telephone-confirmer', { code: '99999' }, session), deps)).status, 422);
  assert.equal((await traiterRequeteEspaces(requete('/candidat/telephone-confirmer', { code: '12345' }, session), deps)).status, 200);
  assert.equal((await traiterRequeteEspaces(requete('/candidat/telephone-code', {}), deps)).status, 401, 'session exigée');
});

test('R1 (DT-047, DT-059) : IFU seul pour une entreprise, agrément et statuts pour une ONG ; chemins étrangers refusés', async () => {
  const demandes: Record<string, unknown>[] = [];
  let certifiee = false;
  let pays = 'SN';
  const { deps } = environnement({
    async lireEspaceRecruteur() {
      return { recruteur: { prenoms: 'Issa', nom: 'Sawadogo' }, entreprise: { id: ENTREPRISE, nom: 'Bâtir SA', certifiee, paysTarif: pays } };
    },
  });
  deps.services = {
    ...deps.services,
    async preparerDepotEntreprise(entrepriseId, type, format) {
      return { chemin: `${entrepriseId}/${type}/99999999-9999-4999-8999-999999999999.${format}`, type, format, urlDepot: 'https://stockage.example/depot', typeMime: 'image/jpeg' };
    },
    async certifierEntreprise(d) {
      demandes.push(d as unknown as Record<string, unknown>);
      return { statut: 'a_corriger', motifs: ["La dénomination de l'attestation IFU n'est pas celle déclarée à l'inscription"] };
    },
  };
  const auth = { Authorization: `Bearer ${signerJeton(RECRUTEUR, 'session-recruteur', new Date(Date.now() + 3600_000))}` };
  const appel = (route: string, corps: unknown) => traiterRequeteEspaces(requete(`/recruteur/${route}`, corps, auth), deps);
  assert.equal((await appel('certification-depot', { type: 'entreprise', format: 'pdf' })).status, 400);
  assert.equal((await appel('certification-depot', { format: 'jpeg' })).status, 400, 'type de structure exigé');
  const depot = await corpsDe(await appel('certification-depot', { type: 'entreprise', format: 'jpeg' }));
  assert.equal(depot.rccm, undefined, 'plus de RCCM');
  const r = await appel('certification-soumettre', { type: 'entreprise', ifu: depot.ifu.chemin });
  assert.equal(r.status, 200);
  assert.equal((await corpsDe(r)).statut, 'a_corriger');
  assert.deepEqual(demandes[0], {
    entrepriseId: ENTREPRISE, recruteurId: RECRUTEUR, denomination: 'Bâtir SA', type: 'entreprise',
    cheminIfu: depot.ifu.chemin, cheminAgrement: null, cheminStatuts: null, paysDeclare: 'SN', rccm: null,
  });
  // Niger : numéro RCCM exigé en plus de l'attestation (l'OHADA doit le confirmer) ; ailleurs, ignoré.
  pays = 'NE';
  const niger = (rccm?: unknown) => appel('certification-soumettre', { type: 'entreprise', ifu: depot.ifu.chemin, rccm });
  for (const faux of [undefined, '', 'Sahel Mining', 'TG-LFW-01-2010-B12-01504', 12]) assert.equal((await niger(faux)).status, 400, String(faux));
  assert.equal((await niger(' ne-nim-01-2021-b12-01617 ')).status, 200);
  assert.equal(demandes.pop()?.rccm, 'NE-NIM-01-2021-B12-01617');
  // Côte d'Ivoire : numéro IDU exigé ; Burkina Faso : RCCM facultatif, refusé s'il est faux (DT-066).
  pays = 'CI';
  for (const faux of [undefined, 'CI-ABJ-01-1996-B14-196491']) assert.equal((await niger(faux)).status, 400, String(faux));
  assert.equal((await niger('ci-2002-0000094t')).status, 200);
  assert.equal(demandes.pop()?.rccm, 'CI-2002-0000094 T');
  pays = 'BF';
  assert.equal((await niger('')).status, 200);
  assert.equal(demandes.pop()?.rccm, null);
  assert.equal((await niger('123')).status, 400);
  pays = 'SN';
  assert.equal((await appel('certification-soumettre', { type: 'entreprise', ifu: depot.ifu.chemin.replace(ENTREPRISE, CANDIDAT) })).status, 400);

  const ong = await corpsDe(await appel('certification-depot', { type: 'association_ong', format: 'jpeg' }));
  assert.equal(ong.ifu, undefined);
  const inverse = { type: 'association_ong', agrement: ong.statuts.chemin, statuts: ong.agrement.chemin };
  assert.equal((await appel('certification-soumettre', inverse)).status, 400);
  const r2 = await appel('certification-soumettre', { type: 'association_ong', agrement: ong.agrement.chemin, statuts: ong.statuts.chemin });
  assert.equal(r2.status, 200);
  assert.equal(demandes[1].cheminAgrement, ong.agrement.chemin);
  assert.equal(demandes[1].cheminIfu, null);
  certifiee = true;
  assert.equal((await appel('certification-soumettre', { type: 'entreprise', ifu: depot.ifu.chemin })).status, 409);
});

test('DT-059 : responsable du compte : code WhatsApp (5 chiffres) puis pièce d’identité relue et comparée au compte', async () => {
  const fichiers = new Map<string, Uint8Array>();
  const stockage: StockagePieces = {
    async deposer(chemin, octets) { fichiers.set(chemin, octets); },
    async lienTemporaire(chemin) { return `https://stockage.test/lire/${chemin}`; },
    async telecharger(chemin) { const f = fichiers.get(chemin); if (!f) throw new Error('introuvable'); return f; },
    async lienDepot(chemin) { return `https://stockage.test/envoyer/${chemin}`; },
  };
  const appels: unknown[] = [];
  const { deps } = environnement({
    async lireEspaceRecruteur() {
      return { recruteur: { prenoms: 'Awa', nom: 'Diop' }, entreprise: { id: ENTREPRISE, nom: 'Bâtir SA', certifiee: false, paysTarif: 'SN' } };
    },
  });
  deps.stockage = stockage;
  deps.services = {
    ...deps.services,
    async envoyerCodeResponsable(r) { appels.push(['code', r]); },
    async confirmerCodeResponsable(r, code) {
      if (code !== '12345') throw new CodeResponsableInvalideError('Code faux ou expiré');
      appels.push(['confirme', r]);
    },
    async preparerDepotResponsable(r, type, format) {
      return { chemin: `${r}/${type}/99999999-9999-4999-8999-99999999999${type.length % 10}.${format}`, type, format, urlDepot: 'https://stockage.test/depot', typeMime: 'image/jpeg' };
    },
    async verifierPieceResponsable(p) {
      appels.push(['piece', p.declare, p.dossier.typePiece, p.dossier.recto.sourceCapture]);
      return { etat: 'conforme', motifs: [] };
    },
  };
  const auth = { Authorization: `Bearer ${signerJeton(RECRUTEUR, 'session-recruteur', new Date(Date.now() + 3600_000))}` };
  const appel = (route: string, corps: unknown) => traiterRequeteEspaces(requete(`/recruteur/${route}`, corps, auth), deps);
  assert.equal((await appel('responsable-telephone-code', {})).status, 200);
  assert.equal((await appel('responsable-telephone-confirmer', { code: '123456' })).status, 400);
  assert.equal((await appel('responsable-telephone-confirmer', { code: '99999' })).status, 422);
  assert.equal((await appel('responsable-telephone-confirmer', { code: '12345' })).status, 200);

  assert.equal((await appel('responsable-identite-depot', { typePiece: 'permis', format: 'jpeg' })).status, 400);
  const depot = await corpsDe(await appel('responsable-identite-depot', { typePiece: 'cni', format: 'jpeg' }));
  fichiers.set(depot.recto.chemin, jpegDeTaille(1600, 1000));
  fichiers.set(depot.verso.chemin, jpegDeTaille(1600, 1000, 7));
  const etranger = { typePiece: 'cni', recto: { chemin: depot.recto.chemin.replace(RECRUTEUR, ENTREPRISE), source: 'camera_guidee' }, verso: { chemin: depot.verso.chemin, source: 'camera_guidee' } };
  assert.equal((await appel('responsable-identite-soumettre', etranger)).status, 400);
  const r = await appel('responsable-identite-soumettre', {
    typePiece: 'cni', recto: { chemin: depot.recto.chemin, source: 'camera_guidee' }, verso: { chemin: depot.verso.chemin, source: 'camera_guidee' },
  });
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  assert.equal((await corpsDe(r)).etat, 'conforme');
  assert.deepEqual(appels.at(-1), ['piece', { nom: 'Diop', prenoms: 'Awa' }, 'cni', 'camera_guidee']);
  const nonGuidee = await appel('responsable-identite-soumettre', {
    typePiece: 'cni', recto: { chemin: depot.recto.chemin, source: 'autre' }, verso: { chemin: depot.verso.chemin, source: 'camera_guidee' },
  });
  assert.equal(nonGuidee.status, 422, 'photo hors capture guidée : à reprendre, aucune lecture');
});

test('R2 (DT-047) : historique paginé avec recherche ; type et bornes contrôlés', async () => {
  const appels: unknown[] = [];
  const { deps } = environnement();
  deps.services = {
    ...deps.services,
    async historiqueRecruteur(r, type, options) {
      appels.push({ r, type, options });
      return { total: 101, decalage: options?.decalage ?? 0, limite: options?.limite ?? 20, elements: [] };
    },
  };
  const auth = { Authorization: `Bearer ${signerJeton(RECRUTEUR, 'session-recruteur', new Date(Date.now() + 3600_000))}` };
  const r = await corpsDe(await traiterRequeteEspaces(requete('/recruteur/historique', { type: 'revelations', recherche: 'Awa', decalage: 100, limite: 50 }, auth), deps));
  assert.equal(r.total, 101);
  assert.deepEqual(appels[0], { r: RECRUTEUR, type: 'revelations', options: { recherche: 'Awa', decalage: 100, limite: 50 } });
  assert.equal((await traiterRequeteEspaces(requete('/recruteur/historique', { type: 'candidats' }, auth), deps)).status, 400);
  assert.equal((await traiterRequeteEspaces(requete('/recruteur/historique', { type: 'offres', limite: 500 }, auth), deps)).status, 400);
});

test('R1 (DT-053) : l’espace d’une entreprise non certifiée dit si la certification est déjà réglée', async () => {
  const auth = { Authorization: `Bearer ${signerJeton(RECRUTEUR, 'session-recruteur', new Date(Date.now() + 3600_000))}` };
  const reglee = new Set<string>();
  const { deps } = environnement({
    async lireEspaceRecruteur() {
      return { recruteur: { prenoms: 'Issa' }, entreprise: { id: ENTREPRISE, certifiee: false, paysTarif: 'BF' } };
    },
    async certificationEntreprisePayee(entrepriseId: string) {
      return reglee.has(entrepriseId);
    },
  });
  let e = await corpsDe(await traiterRequeteEspaces(requete('/recruteur/espace', {}, auth), deps));
  assert.equal(e.certificationPayee, false);
  reglee.add(ENTREPRISE);
  e = await corpsDe(await traiterRequeteEspaces(requete('/recruteur/espace', {}, auth), deps));
  assert.equal(e.certificationPayee, true);
});

test('R1 (DT-053) : la certification ne se commande pas deux fois (reprise de la commande ouverte, refus si réglée)', async () => {
  const auth = { Authorization: `Bearer ${signerJeton(RECRUTEUR, 'session-recruteur', new Date(Date.now() + 3600_000))}` };
  let payee = false;
  let commandes: unknown[] = [];
  const { deps, appels } = environnement({
    async lireEspaceRecruteur() {
      return { recruteur: { prenoms: 'Issa' }, entreprise: { id: ENTREPRISE, certifiee: false, paysTarif: 'BF' }, commandes };
    },
    async certificationEntreprisePayee() {
      return payee;
    },
  });
  const ligneCertif = [{ produit: 'certif_entreprise', montant: 15900, montantAvoir: 0, palierAvant: null, cibleCandidatId: null }];
  deps.paiement!.depot.lireCommande = async () => facture({ lignes: ligneCertif, montantTotal: 15900 });
  const commander = () => traiterRequeteEspaces(requete('/recruteur/commande', { produits: ['certif_entreprise'] }, auth), deps);

  // Première commande : créée.
  assert.equal((await commander()).status, 200);
  assert.equal(appels.commande.length, 1);
  // Une commande de certification attend son paiement : elle est reprise, aucune seconde commande.
  commandes = [{ id: COMMANDE, statut: 'en_attente', montant: 15900 }];
  const reprise = await commander();
  assert.equal(reprise.status, 200);
  const corps = await corpsDe(reprise);
  assert.equal(corps.facture.commandeId, COMMANDE);
  assert.equal(corps.reprise, true);
  assert.equal(appels.commande.length, 1, 'aucune seconde commande');
  // Certification déjà réglée : refus.
  payee = true;
  assert.equal((await commander()).status, 409);
  assert.equal(appels.commande.length, 1);
});

test('point 9 : l’ancien email est prévenu quand le recruteur change d’email (pas si le code est faux)', async () => {
  const auth = { Authorization: `Bearer ${signerJeton(RECRUTEUR, 'session-recruteur', new Date(Date.now() + 3600_000))}` };
  let codeBon = false;
  const prevenus: { ancienEmail: string; nouvelEmail: string }[] = [];
  const { deps } = environnement({
    async lireEspaceRecruteur() {
      return { recruteur: { prenoms: 'Issa', email: 'ancien@bati.bf' }, entreprise: { id: ENTREPRISE, certifiee: true } };
    },
    async confirmerChangementEmailRecruteur() {
      return codeBon;
    },
  });
  deps.notifierChangementEmail = async (n) => { prevenus.push(n); };
  const confirmer = () => traiterRequeteEspaces(requete('/recruteur/email-confirmer', { email: 'nouveau@bati.bf', code: '123456' }, auth), deps);
  assert.equal((await confirmer()).status, 422);
  assert.equal(prevenus.length, 0, 'code faux : personne n’est prévenu');
  codeBon = true;
  assert.equal((await confirmer()).status, 200);
  assert.deepEqual(prevenus, [{ ancienEmail: 'ancien@bati.bf', nouvelEmail: 'nouveau@bati.bf' }]);
  // L'envoi qui échoue n'annule pas le changement déjà enregistré.
  deps.notifierChangementEmail = async () => { throw new Error('Brevo indisponible'); };
  assert.equal((await confirmer()).status, 200);
});
