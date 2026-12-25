// Serveur de recette des interfaces (audit du 19/12/2026, fiche EliteJob_Recette_Interfaces_503bfd4e.md).
//
// Sert le dossier web/ et la vraie API (routes des espaces et de la console, Agent #21, toutes les
// migrations rejouées sur une base PGlite en mémoire), avec des données FICTIVES préparées pour
// chaque cas de la fiche. Rien ne sort : emails interceptés, paiements confirmés par la vraie
// fonction de confirmation, lecture IA et stockage simulés.
//
// Lancement : npx tsx src/test-support/recette-interfaces/serveur.ts   (port 8123, poste local seulement)
// Mesures en navigateur : voir navigateur/LISEZMOI.md.
// Sessions de recette : GET /recette/session?espace=candidat|recruteur|console&email=...
// Comptes préparés : GET /recette/comptes

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat, insererProfil, dependancesMatchingPglite } from '../base-de-test';
import { clientRpcPglite } from '../client-pglite';
import { remplacerClientSupabasePourTests } from '../../agents/transversal/agent-21-supabase/client';
import { traiterRequeteEspaces, creerCertificationEntreprise, type DependancesEspaces } from '../../api/espaces';
import { traiterRequeteConsole, type DependancesConsole } from '../../api/console';
import { traiterRequeteDepot } from '../../api/depot-pieces';
import { recommanderCandidats } from '../../agents/matching/agent-12-recommandation-candidats';
import { matcherOffre, scoreurCompatibiliteSimule } from '../../agents/matching/agent-10-matching';
import { creerRouteurDeTest } from '../../agents/transversal/agent-22-deepseek/routeur-de-test';
import { codeTotp, pasCourant } from '../../shared/totp';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const PORT = Number(process.env.PORT_RECETTE ?? 8123);
const WEB = fileURLToPath(new URL('../../../web/', import.meta.url));
const CLE_TOTP = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const EMAIL_CONSOLE = 'fondateur@elitejob.test';

// Outil de poste uniquement : jamais en production, jamais joignable depuis le réseau (127.0.0.1),
// secret fictif imposé et clés des prestataires retirées pour que rien ne parte (envois simulés).
if (process.env.NODE_ENV === 'production' || process.env.AWS_LAMBDA_FUNCTION_NAME) {
  throw new Error('Serveur de recette : refusé en production.');
}
process.env.ELITEJOB_SECRET_JETONS = 'r'.repeat(40);
for (const cle of Object.keys(process.env)) {
  if (/^(DEEPSEEK_|BREVO_|ORANGE_SMS_|PAYDUNYA_|TAVILY_|SUPABASE_)/.test(cle)) delete process.env[cle];
}

let db: PGlite;
const codes = new Map<string, string>();
let prochainCode = 100000;
const comptes: Json = { candidats: {}, recruteurs: {} };

async function un<T = Json>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0].v;
}

const depsEspaces: DependancesEspaces = {
  genererCode: () => String(prochainCode++),
  envoyerCode: async (n) => { codes.set(n.email, n.code); },
};
const depsConsole: DependancesConsole = {
  genererCode: () => String(prochainCode++),
  envoyerCode: async (n) => { codes.set(n.email, n.code); },
  genererCleTotp: () => CLE_TOTP,
};

async function appelApi(chemin: string, corps: Json, session?: string): Promise<{ statut: number; corps: Json }> {
  const requete = new Request(`http://localhost${chemin}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-elitejob-ip': '10.0.0.1', ...(session ? { authorization: `Bearer ${session}` } : {}) },
    body: JSON.stringify(corps),
  });
  const traiter = chemin.startsWith('/api/console/') ? (r: Request) => traiterRequeteConsole(r, depsConsole) : (r: Request) => traiterRequeteEspaces(r, depsEspaces);
  const reponse = await traiter(requete);
  return { statut: reponse.status, corps: (await reponse.json()) as Json };
}

function exiger(r: { statut: number; corps: Json }, attendu: number, quoi: string): Json {
  if (r.statut !== attendu) throw new Error(`${quoi} : ${r.statut} ${JSON.stringify(r.corps)}`);
  return r.corps;
}

// ----------------------------------------------------------------------------
// Sessions (vrai chemin : code email intercepté, puis vérification ; console : + code TOTP)

const sessionsConsole = new Map<string, Json>();

async function ouvrirSession(espace: string, email: string): Promise<Json> {
  if (espace === 'console') {
    const deja = sessionsConsole.get(email);
    if (deja && new Date(deja.expireLe).getTime() > Date.now() + 60_000) return deja;
    exiger(await appelApi('/api/console/code', { email }), 200, 'code console');
    const etape = exiger(await appelApi('/api/console/verifier', { email, code: codes.get(email) }), 200, 'vérification console');
    // Un code TOTP ne sert qu'une fois : on attend le pas suivant si besoin.
    for (let essai = 0; essai < 3; essai++) {
      const r = await appelApi('/api/console/authentifier', { code: codeTotp(CLE_TOTP, pasCourant(new Date())) }, etape.etape);
      if (r.statut === 200) {
        const s = { jeton: r.corps.session, expireLe: r.corps.expireLe };
        sessionsConsole.set(email, s);
        return s;
      }
      await new Promise((ok) => setTimeout(ok, 31_000));
    }
    throw new Error('TOTP refusé');
  }
  // Session gardée : la connexion limite les demandes de code rapprochées.
  const deja = sessionsConsole.get(`${espace}:${email}`);
  if (deja && new Date(deja.expireLe).getTime() > Date.now() + 60_000) return deja;
  exiger(await appelApi('/api/connexion/code', { espace, email }), 200, `code ${espace}`);
  const r = exiger(await appelApi('/api/connexion/verifier', { espace, email, code: codes.get(email) }), 200, `vérification ${espace}`);
  const s = { jeton: r.session, expireLe: r.expireLe };
  sessionsConsole.set(`${espace}:${email}`, s);
  return s;
}

// ----------------------------------------------------------------------------
// Données fictives

async function confirmerPaiement(commandeId: string): Promise<void> {
  const c = (await db.query<{ reference_paiement: string; montant_total: string }>(
    'select reference_paiement, montant_total from commandes where id = $1', [commandeId])).rows[0];
  if (Number(c.montant_total) === 0) return;
  await db.query(`select fn_confirmer_paiement('agg', $1, 'reussi', $2, 'XOF', 'wave')`, [c.reference_paiement, Number(c.montant_total)]);
}

const SECTEURS = ['BTP et génie civil', 'Mines et carrières', 'Télécommunications', 'Énergie'];
const COMPETENCES = [
  ['conduite de travaux', 'gros oeuvre', 'planification'],
  ['géologie', 'forage', 'sécurité minière'],
  ['réseaux mobiles', 'fibre optique', 'supervision'],
  ['électricité industrielle', 'maintenance', 'photovoltaïque'],
];

async function candidatVisible(index: number, secteur: number, score: number): Promise<string> {
  const id = await insererCandidat(db, index);
  await db.query(`update candidats set consentement_non_remboursement = true, pays_residence_declare = 'BF', telephone_verifie = true, email_verifie = true where id = $1`, [id]);
  await insererProfil(db, id, {
    secteurs: [SECTEURS[secteur]], typesContrat: ['CDI'], localisations: ['ouagadougou'], paysCibles: ['BF'],
    competences: COMPETENCES[secteur], scoreProfil: score,
  });
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide'), ($1, 2, 'valide'), ($1, 3, 'valide')`, [id]);
  await confirmerPaiement(await un(`select fn_creer_commande($1, null, '[{"produit":"or"}]'::jsonb, 'wave') as v`, [id]));
  return id;
}

async function recruteur(cle: string, nom: string, email: string, options: { certifier: 'api' | 'sql' | null; abonnement?: string; offres?: number }): Promise<Json> {
  const cgu = exiger(await appelApi('/api/recruteur/cgu', { pays: 'BF' }), 200, 'cgu');
  exiger(await appelApi('/api/recruteur/inscription', {
    entreprise: { nom, pays: 'BF' },
    recruteur: { email, nom: 'Ouédraogo', prenoms: 'Awa', telephone: '+22670112233', fonction: 'Responsable RH' },
    versionCguId: cgu.versionCguId,
  }), 201, `inscription ${cle}`);
  const s = (await ouvrirSession('recruteur', email)).jeton as string;
  const entrepriseId = await un<string>(`select entreprise_id as v from comptes_recruteurs where email = $1`, [email]);
  if (options.certifier) {
    const facture = exiger(await appelApi('/api/recruteur/commande', { produits: ['certif_entreprise'] }, s), 200, 'commande certif');
    await confirmerPaiement(facture.facture.commandeId);
    if (options.certifier === 'api') {
      // Responsable vérifié (DT-059) : données fictives de recette, posées directement en base.
      await db.query(`update comptes_recruteurs set telephone = '+22670000099' where email = $1`, [email]);
      await db.query(`update comptes_recruteurs set email_verifie = true, telephone_verifie = true, identite_verifiee = true where email = $1`, [email]);
      const depot = exiger(await appelApi('/api/recruteur/certification-depot', { type: 'entreprise', format: 'jpeg' }, s), 200, 'dépôt');
      exiger(await appelApi('/api/recruteur/certification-soumettre', { type: 'entreprise', ifu: depot.ifu.chemin }, s), 200, 'soumettre');
    } else {
      await db.query(`update entreprises set certifiee = true where id = $1`, [entrepriseId]);
    }
  }
  if (options.abonnement) {
    const f = exiger(await appelApi('/api/recruteur/commande', { produits: [options.abonnement] }, s), 200, 'abonnement');
    await confirmerPaiement(f.facture.commandeId);
  }
  const offres: string[] = [];
  const titres = ['Conducteur de travaux', 'Géologue d’exploration', 'Ingénieur réseaux mobiles'];
  for (let i = 0; i < (options.offres ?? 0); i++) {
    const o = exiger(await appelApi('/api/recruteur/offre', {
      titre: titres[i % 3], secteur: SECTEURS[i % 3], typeContrat: 'CDI', pays: 'BF',
      localisation: 'Ouagadougou', description: 'Poste basé à Ouagadougou, déplacements sur sites. Données fictives de recette.',
    }, s), 201, 'offre');
    offres.push(o.offreId);
  }
  comptes.recruteurs[cle] = { email, nom, entrepriseId, offres };
  return { session: s, entrepriseId, offres };
}

async function preparer(): Promise<void> {
  db = await creerBaseDeTest();
  remplacerClientSupabasePourTests(clientRpcPglite(db) as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
  const admin = await un<string>(`select fn_creer_super_admin($1, 'Fondateur') as v`, [EMAIL_CONSOLE]);
  const texte = 'CGU FICTIVES DE RECETTE — ne valent pas conditions générales.';
  for (const publicCgu of ['recruteur', 'candidat']) {
    await db.query(`select fn_admin_publier_cgu_avec_texte($1, $2, null, '0.0-recette', $3, true, now() - interval '1 minute')`, [admin, publicCgu, texte]);
  }
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('agg', 'Agrégateur de recette', 'reel', true)`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('agg', 'BF')`);

  const IFU = { lisible: true, numero: '00012345X', denomination: 'Bits Genius', statut: null, suspicionFalsification: false, motif: null };
  depsEspaces.services = {
    preparerDepotEntreprise: async (entrepriseId, type) => ({ chemin: `${entrepriseId}/${type}/${randomUUID()}.jpeg`, urlDepot: `http://localhost:${PORT}/recette/depot`, typeMime: 'image/jpeg' }) as never,
    certifierEntreprise: creerCertificationEntreprise({
      lirePiece: async () => undefined,
      documentPourLecture: async ({ chemin }) => ({ url: `http://localhost:${PORT}/recette/piece/${chemin}` }),
      certification: { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: { verifier: async () => ({ statut: 'actif', statutSite: { texte: 'En sommeil', aVerifier: true, domaine: 'dgi.bf' } }) } },
    }),
  };
  depsEspaces.recommander = (offreId) => recommanderCandidats(offreId, {
    matcher: (id, options) => matcherOffre(id, options, dependancesMatchingPglite(db, scoreurCompatibiliteSimule)),
  });

  // Candidats visibles (Or validé) du Burkina, pour la recherche et les révélations.
  const visibles: string[] = [];
  for (let i = 0; i < 12; i++) visibles.push(await candidatVisible(500000 + i, i % 4, 60 + ((i * 7) % 38)));

  // Cas 05 côté candidat.
  const casCandidat = async (cle: string, index: number, niveaux: [number, string][], palier: string | null, telephoneVerifie = true): Promise<void> => {
    const id = await insererCandidat(db, index);
    await db.query(`update candidats set consentement_non_remboursement = true, pays_residence_declare = 'BF', telephone_verifie = $2, email_verifie = true where id = $1`, [id, telephoneVerifie]);
    await insererProfil(db, id, { secteurs: [SECTEURS[0]], typesContrat: ['CDI'], localisations: ['ouagadougou'], paysCibles: ['BF'], competences: COMPETENCES[0], scoreProfil: 70 });
    for (const [n, st] of niveaux) {
      await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut, motif_blocage) values ($1, $2, $3, $4)`,
        [id, n, st, st === 'suspendu' ? 'Les dates de l’attestation de travail (2019-2021) ne correspondent pas à celles du CV (2018-2021).' : null]);
    }
    if (palier) await confirmerPaiement(await un(`select fn_creer_commande($1, null, $2::jsonb, 'wave') as v`, [id, JSON.stringify([{ produit: palier }])]));
    comptes.candidats[cle] = { email: `candidat${String(index).padStart(6, '0')}@test.local`, id };
  };
  await casCandidat('telephone_a_confirmer', 600000, [], null, false);
  await casCandidat('premier_depot', 600001, [], null);
  await casCandidat('en_attente', 600002, [[1, 'en_attente']], 'bronze');
  await casCandidat('attestation_a_corriger', 600003, [[1, 'valide'], [2, 'valide'], [3, 'suspendu']], 'or');
  comptes.candidats.visible = { email: 'candidat500000@test.local', id: visibles[0] };

  // Cas 02 et 05 côté recruteur.
  const or = await recruteur('or_3_sur_150', 'Bits Genius', 'rh@bitsgenius.test', { certifier: 'api', abonnement: 'abonnement_or', offres: 3 });
  for (const c of visibles.slice(0, 3)) exiger(await appelApi('/api/recruteur/reveler', { candidatId: c }, or.session), 200, 'révélation');
  await recruteur('platinium', 'Sahel Mines', 'rh@sahelmines.test', { certifier: 'sql', abonnement: 'abonnement_platinium', offres: 1 });
  // Forfait épuisé : le quota du Bronze est abaissé à 2 le temps de l'achat (les abonnements sont immuables), puis rétabli.
  await db.query(`select set_config('app.admin_id', 'recette', false)`);
  const quotaBronze = await un<number>(`select quota_cv_30j as v from grille_tarifaire where produit = 'abonnement_bronze' and palier_pays = 'palier_2'`);
  await db.query(`update grille_tarifaire set quota_cv_30j = 2 where produit = 'abonnement_bronze' and palier_pays = 'palier_2'`);
  const epuise = await recruteur('forfait_epuise', 'Faso Télécom', 'rh@fasotelecom.test', { certifier: 'sql', abonnement: 'abonnement_bronze', offres: 1 });
  await db.query(`update grille_tarifaire set quota_cv_30j = $1 where produit = 'abonnement_bronze' and palier_pays = 'palier_2'`, [quotaBronze]);
  for (const c of visibles.slice(3, 5)) exiger(await appelApi('/api/recruteur/reveler', { candidatId: c }, epuise.session), 200, 'révélation');
  await recruteur('sans_forfait', 'Volta Énergie', 'rh@voltaenergie.test', { certifier: 'sql', offres: 1 });
  await recruteur('non_certifie', 'Nouvelle Entreprise Kaya', 'rh@kaya.test', { certifier: null });

  // Console : un avoir émis pour que les indicateurs d'avoirs aient des valeurs.
  await db.query(`select fn_admin_emettre_avoir($1, $2, null, 5000, 'Recette : avoir fictif')`, [admin, visibles[6]]).catch((e) => console.warn('avoir :', e.message));
  comptes.console = { email: EMAIL_CONSOLE };
}

// ----------------------------------------------------------------------------
// HTTP

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.ico': 'image/x-icon',
};

async function lireTout(req: IncomingMessage): Promise<Buffer> {
  const morceaux: Buffer[] = [];
  for await (const m of req) morceaux.push(m as Buffer);
  return Buffer.concat(morceaux);
}

async function servir(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  if (url.pathname === '/recette/comptes') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(comptes));
    return;
  }
  if (url.pathname === '/recette/code') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ code: codes.get(url.searchParams.get('email') ?? '') ?? null }));
    return;
  }
  if (url.pathname === '/recette/session') {
    try {
      const s = await ouvrirSession(url.searchParams.get('espace') ?? '', url.searchParams.get('email') ?? '');
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(s));
    } catch (e) {
      res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ erreur: (e as Error).message }));
    }
    return;
  }
  if (url.pathname.startsWith('/recette/')) {
    await lireTout(req);
    res.writeHead(200).end();
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    const corps = await lireTout(req);
    const entetes = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') entetes.set(k, v);
    entetes.set('x-elitejob-ip', '10.0.0.1');
    const requete = new Request(url, { method: req.method, headers: entetes, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : new Uint8Array(corps) });
    // Même aiguillage que la fonction Lambda (src/api/lambda.ts) ; le dépôt garde ses dépendances par défaut.
    const reponse = url.pathname.startsWith('/api/console/') ? await traiterRequeteConsole(requete, depsConsole)
      : /^\/api\/(connexion|candidat|recruteur)\//.test(url.pathname) ? await traiterRequeteEspaces(requete, depsEspaces)
        : await traiterRequeteDepot(requete);
    const h: Record<string, string> = {};
    reponse.headers.forEach((v, k) => { h[k] = v; });
    res.writeHead(reponse.status, h).end(Buffer.from(await reponse.arrayBuffer()));
    return;
  }
  let brut: string;
  try {
    brut = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let chemin = normalize(brut).replace(/^([/\\])+/, '');
  if (chemin === '' || chemin.endsWith('/')) chemin += 'index.html';
  const fichier = join(WEB, chemin);
  if (!fichier.startsWith(WEB)) { res.writeHead(403).end(); return; }
  try {
    if (!(await stat(fichier)).isFile()) throw new Error();
    res.writeHead(200, { 'content-type': TYPES[extname(fichier)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(await readFile(fichier));
  } catch {
    res.writeHead(404).end('introuvable');
  }
}

await preparer();
createServer((req, res) => {
  servir(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) res.writeHead(500).end();
  });
}).listen(PORT, '127.0.0.1', () => console.log(`Recette prête : http://localhost:${PORT}/  (comptes : /recette/comptes)`));
