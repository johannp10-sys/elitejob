import { ficheOfficielle } from './fiche-officielle';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import { classerStatut } from './statut-affiche';
import {
  analyserNumeroRccm,
  certifierEntreprise,
  certifierEtEnregistrerEntreprise,
  certifierEtEnregistrerStructure,
  certifierStructure,
  denominationsConcordent,
  dirigeantCorrespondant,
  evaluerDossier,
  interpreterIfu,
  numeroRccmSaisi,
  numeroRegistreSaisi,
  interpreterRccm,
  creerVerificateurIfuOfficiel,
  domaineGouvernemental,
  formulaireDeVerification, formulairesDePage,
  verificateurIfuNonBranche,
  type Requeteur,
  type StatutIfuEnLigne,
  type VerificateurIfuEnLigne,
} from '.';

const RCCM = {
  lisible: true,
  numero: 'BF-OUA-2019-B-1234',
  denomination: 'BITS GENIUS SARL',
  formeJuridique: 'SARL',
  dirigeants: [{ nom: 'Ouédraogo', prenoms: 'Awa Mariam' }, { nom: 'Traoré', prenoms: 'Issa' }],
  suspicionFalsification: false,
  motif: null,
};
const IFU = { lisible: true, numero: '00012345X', denomination: 'Bits Genius', statut: null, suspicionFalsification: false, motif: null };
const DOSSIER = {
  entrepriseId: 'e1',
  denominationDeclaree: 'Société Bits Genius',
  rccmUrl: 'https://exemple.test/rccm.jpg',
  ifuUrl: 'https://exemple.test/ifu.jpg',
  recruteur: { nom: 'OUEDRAOGO', prenoms: 'Awa' },
};
const enLigne = (statut: StatutIfuEnLigne): VerificateurIfuEnLigne => ({ verifier: async () => ({ statut }) });

test('#6 : numéro RCCM OHADA lu avec son pays et sa lettre de forme', () => {
  assert.deepEqual(analyserNumeroRccm('BF-OUA-2019-B-1234'), { pays: 'BF', lettre: 'B' });
  assert.deepEqual(analyserNumeroRccm('RCCM : CI ABJ 2018 A 12345'), { pays: 'CI', lettre: 'A' });
  assert.deepEqual(analyserNumeroRccm('SN.DKR.2020.B.555'), { pays: 'SN', lettre: 'B' });
  assert.equal(analyserNumeroRccm('RB/COT/2019/B/123'), null, 'Bénin : pays non couvert');
  assert.equal(analyserNumeroRccm('123456'), null);
});

test('#6 : dénominations comparées sans la forme juridique ni les accents', () => {
  assert.ok(denominationsConcordent('BITS GENIUS SARL', 'Société Bits Genius'));
  assert.ok(denominationsConcordent('Ets Kaboré & Frères', 'KABORE FRERES'));
  assert.ok(!denominationsConcordent('Bits Genius', 'Bits Genie'));
  assert.ok(!denominationsConcordent('SARL', 'SA'), 'une forme seule ne prouve rien');
});

test('#6 : le recruteur doit être un dirigeant inscrit, sans approximation', () => {
  const dirigeants = interpreterRccm(RCCM)!.dirigeants;
  assert.equal(dirigeantCorrespondant({ nom: 'Ouedraogo', prenoms: 'Awa' }, dirigeants), 'Awa Mariam Ouédraogo');
  assert.equal(dirigeantCorrespondant({ nom: 'Ouedraogo', prenoms: 'Mariam Awa' }, dirigeants), 'Awa Mariam Ouédraogo');
  assert.equal(dirigeantCorrespondant({ nom: 'Ouedrago', prenoms: 'Awa' }, dirigeants), undefined);
  assert.equal(dirigeantCorrespondant({ nom: 'Sawadogo', prenoms: 'Issa' }, dirigeants), undefined);
});

test('#6 : dossier conforme -> en attente de la vérification de l\'IFU en ligne, pays et forme déduits', () => {
  const d = evaluerDossier(DOSSIER, interpreterRccm(RCCM), interpreterIfu(IFU));
  assert.equal(d.statut, 'en_attente');
  assert.equal(d.pays, 'BF');
  assert.equal(d.typeStructure, 'sarl_sa');
  assert.equal(d.signataire, 'Awa Mariam Ouédraogo');
});

test('#6 : écarts -> à corriger, avec tous les motifs', () => {
  const d = evaluerDossier(
    { ...DOSSIER, recruteur: { nom: 'Kabore', prenoms: 'Paul' } },
    interpreterRccm({ ...RCCM, suspicionFalsification: true, motif: 'cachet flou' }),
    interpreterIfu({ ...IFU, denomination: 'Autre Société', statut: 'Radié' })
  );
  assert.equal(d.statut, 'a_corriger');
  assert.deepEqual(d.motifs, [
    'Extrait RCCM douteux : cachet flou',
    "L'attestation indique une fin d'activité (radiation, dissolution, liquidation, fermeture ou cessation)",
    "La dénomination n'est pas la même sur le RCCM et sur l'attestation IFU",
    'Le recruteur ne figure pas parmi les dirigeants inscrits au RCCM',
  ]);
  assert.equal(evaluerDossier(DOSSIER, null, interpreterIfu(IFU)).statut, 'a_corriger');
  assert.equal(
    evaluerDossier(DOSSIER, interpreterRccm({ ...RCCM, numero: 'RB/COT/2019/B/123' }), interpreterIfu(IFU)).statut,
    'a_corriger'
  );
});

test('#6 : entreprise individuelle (lettre A)', () => {
  const d = evaluerDossier(DOSSIER, interpreterRccm({ ...RCCM, numero: 'BF-OUA-2019-A-77', formeJuridique: null }), interpreterIfu(IFU));
  assert.equal(d.typeStructure, 'individuelle');
});

test('#6 : certifiée seulement si l\'IFU est actif en ligne ; désactivé -> à corriger ; sinon en attente', async () => {
  const lire = () => creerRouteurDeTest([RCCM, IFU]);
  const r1 = lire();
  const ok = await certifierEntreprise(DOSSIER, { routeur: r1.deps, ifuEnLigne: enLigne('actif') });
  assert.equal(ok.statut, 'certifiee');
  assert.equal(ok.ifuStatut, 'actif');
  assert.deepEqual(r1.taches, ['analyse-rccm', 'analyse-ifu']);
  assert.deepEqual(r1.consentementsLus, [], 'aucune donnée de candidat');
  assert.equal(r1.journal[0].agent, '#6');

  assert.equal((await certifierEntreprise(DOSSIER, { routeur: lire().deps, ifuEnLigne: enLigne('desactive') })).statut, 'a_corriger');
  assert.equal((await certifierEntreprise(DOSSIER, { routeur: lire().deps, ifuEnLigne: verificateurIfuNonBranche })).statut, 'en_attente');
  const nc = await certifierEntreprise(DOSSIER, { routeur: lire().deps, ifuEnLigne: enLigne('non_confirme') });
  assert.equal(nc.statut, 'en_attente', 'numéro non trouvé : en attente (DT-066)');
  assert.match(nc.motifs[0], /site officiel/);
  const ss = await certifierEntreprise(DOSSIER, { routeur: lire().deps, ifuEnLigne: enLigne('sans_service') });
  // Point 35 (DT-064) : sans confirmation officielle en ligne, l'entreprise attend.
  assert.equal(ss.statut, 'en_attente');
  assert.equal(ss.ifuStatut, undefined);
  assert.equal(ss.niveauPreuve, 'documents');
  assert.match(ss.motifs[0], /documents contrôlés.*confirmation officielle en attente/i);
});

test('#6 : lien de vérification lu sur l\'attestation (https seulement) et transmis', async () => {
  let contexte: unknown = null;
  const verif: VerificateurIfuEnLigne = { verifier: async (_p, _i, c) => { contexte = c; return { statut: 'actif' }; } };
  await certifierEntreprise(DOSSIER, {
    routeur: creerRouteurDeTest([RCCM, { ...IFU, lienVerification: 'https://dgi.bf/verification/verification-ifu?ifu=00012345X' }]).deps,
    ifuEnLigne: verif,
  });
  assert.deepEqual(contexte, { denomination: 'Société Bits Genius', lienVerification: 'https://dgi.bf/verification/verification-ifu?ifu=00012345X', rccm: 'BF-OUA-2019-B-1234' });
  assert.equal(interpreterIfu({ ...IFU, lienVerification: 'javascript:alert(1)' })?.lienVerification, undefined);
});

// Faux site officiel : une page avec formulaire (champ caché + numéro), puis la fiche.
const PAGE_FORMULAIRE = `<form method="post" action="/verification/resultat"><input type="hidden" name="_token" value="abc">
  <input type="text" name="numero_ifu" placeholder="Numéro IFU"><button type="submit">Vérifier</button></form>`;

function siteOfficiel(fiche: string, envois: { url: string; corps?: string; cookies?: string[] }[]): Requeteur {
  return async (url, init = {}) => {
    envois.push({ url, corps: init.corps, cookies: init.cookies });
    if (url === 'https://dgi.bf/verification/verification-ifu') return { status: 200, url, texte: PAGE_FORMULAIRE, cookies: ['session=s1'] };
    if (url === 'https://dgi.bf/verification/resultat') return { status: 200, url, texte: fiche, cookies: [] };
    if (url.startsWith('https://pirate.test')) return { status: 200, url, texte: 'IFU 00012345X actif', cookies: [] };
    return { status: 404, url, texte: '', cookies: [] };
  };
}

const SERVICES_BF = async () => [{ type: 'verification_ifu' as const, domaine: 'dgi.bf', urlVerification: 'https://dgi.bf/verification/verification-ifu' }];

test('#6 : vérification sur le site officiel du pays (formulaire rempli, fiche lue, numéro contrôlé)', async () => {
  const envois: { url: string; corps?: string; cookies?: string[] }[] = [];
  const ia = creerRouteurDeTest([{ trouve: true, numeroAffiche: '00012345 X', denomination: 'BITS GENIUS SARL', statut: 'Actif' }]);
  const v = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>IFU : 00012345 X — BITS GENIUS SARL — Actif</p>', envois), routeur: ia.deps, recherche: null });
  assert.equal((await v.verifier('BF', '00012345X', { denomination: 'Bits Genius' })).statut, 'actif');
  assert.equal(envois[1].corps, '_token=abc&numero_ifu=00012345X');
  assert.deepEqual(envois[1].cookies, ['session=s1']);
  assert.deepEqual(ia.consentementsLus, [], 'aucune donnée de candidat');

  // La page ne montre pas le numéro : l'IA n'est pas crue.
  const menteuse = creerRouteurDeTest([{ trouve: true, numeroAffiche: '00012345X', denomination: 'Bits Genius', statut: 'Actif' }]);
  const v2 = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>Bienvenue</p>', []), routeur: menteuse.deps, recherche: null });
  assert.equal((await v2.verifier('BF', '00012345X', {})).statut, 'non_disponible');

  // Autre entreprise sous ce numéro, ou aucun contribuable : non confirmé.
  const autre = creerRouteurDeTest([{ trouve: true, numeroAffiche: '00012345X', denomination: 'Autre Société', statut: 'Actif' }]);
  const v3 = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>00012345X Autre Société</p>', []), routeur: autre.deps, recherche: null });
  assert.equal((await v3.verifier('BF', '00012345X', { denomination: 'Bits Genius' })).statut, 'non_confirme');
  const aucun = creerRouteurDeTest([{ trouve: false, numeroAffiche: null, denomination: null, statut: null }]);
  const v4 = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>Aucun contribuable</p>', []), routeur: aucun.deps, recherche: null });
  assert.equal((await v4.verifier('BF', '00012345X', {})).statut, 'non_confirme');

  // Radié : désactivé.
  const radie = creerRouteurDeTest([{ trouve: true, numeroAffiche: '00012345X', denomination: 'Bits Genius', statut: 'Radié' }]);
  const v5 = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>00012345X Bits Genius Radié</p>', []), routeur: radie.deps, recherche: null });
  assert.equal((await v5.verifier('BF', '00012345X', { denomination: 'Bits Genius' })).statut, 'desactive');
});

test('#6 : lien imprimé hors des sites officiels ignoré ; pays sans page ni recherche = sans service', async () => {
  const envois: { url: string }[] = [];
  const ia = creerRouteurDeTest([{ trouve: true, numeroAffiche: '00012345X', denomination: 'Bits Genius', statut: 'Actif' }]);
  const v = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>00012345X Bits Genius</p>', envois), routeur: ia.deps, recherche: null });
  assert.equal((await v.verifier('BF', '00012345X', { denomination: 'Bits Genius', lienVerification: 'https://pirate.test/ifu' })).statut, 'actif');
  assert.ok(!envois.some((e) => e.url.startsWith('https://pirate.test')));

  const vide = creerVerificateurIfuOfficiel({ services: async () => [], requeteur: siteOfficiel('', []), routeur: ia.deps, recherche: null });
  assert.equal((await vide.verifier('NE', '123456', {})).statut, 'sans_service');
});

test('#6 : lien imprimé : seulement sous une page de vérification connue, jamais une autre page gouvernementale', async () => {
  const fiche = { trouve: true, numeroAffiche: '00012345X', denomination: 'Bits Genius', statut: 'Actif' };
  const services = async () => [
    { type: 'verification_ifu', domaine: 'dgi.bf', urlVerification: 'https://dgi.bf/verification/verification-ifu' },
    { type: 'fiscal', domaine: 'esintax.bf', urlVerification: null },
  ] as Awaited<ReturnType<typeof SERVICES_BF>>;
  const essayer = async (lien: string, redirection?: string) => {
    const vus: string[] = [];
    const v = creerVerificateurIfuOfficiel({
      services, recherche: null, routeur: creerRouteurDeTest([fiche]).deps,
      // Seule la page du lien donne une « preuve » : la vraie page de vérification est en panne.
      requeteur: async (url) => {
        vus.push(url);
        if (url !== lien) throw new Error('panne');
        return { status: 200, url: redirection ?? url, texte: '<p>00012345X Bits Genius actif</p>', cookies: [] };
      },
    });
    return { statut: (await v.verifier('BF', '00012345X', { denomination: 'Bits Genius', lienVerification: lien })).statut, lu: vus.includes(lien) };
  };
  for (const lien of [
    'https://mairie.gouv.bf/recherche?q=00012345X+Bits+Genius+actif', 'https://dgi.bf/?s=00012345X+Bits+Genius+actif',
    'https://autre.dgi.bf/verification/verification-ifu', 'https://esintax.bf/recherche?q=x', 'https://dgi.bf/verification/verification-ifu-faux',
    'https://dgi.bf/verification/verification-ifu/../../?s=x', 'https://dgi.bf:8443/verification/verification-ifu', 'https://rccm.ohada.org/x',
  ]) assert.deepEqual(await essayer(lien), { statut: 'non_disponible', lu: false }, lien);
  assert.equal((await essayer('https://dgi.bf/verification/verification-ifu?ifu=00012345X')).statut, 'actif');
  assert.equal((await essayer('https://www.dgi.bf/verification/verification-ifu/00012345X')).statut, 'actif');
  assert.equal((await essayer('https://dgi.bf/verification/verification-ifu?ifu=1', 'https://dgi.bf/?s=x')).statut, 'non_disponible', 'redirection ailleurs');
});

test('#6 : lien imprimé : quand la page connue est l’accueil du site (Sénégal), seul l’accueil sans paramètre est accepté', async () => {
  const services = async () => [{ type: 'verification_ifu' as const, domaine: 'e-ninea.ansd.sn', urlVerification: 'https://e-ninea.ansd.sn/' }];
  for (const lien of ['https://e-ninea.ansd.sn/actualites/recherche?q=1234567+MA+SOCIETE+actif', 'https://e-ninea.ansd.sn/?q=1234567', 'https://e-ninea.ansd.sn/%2e%2e%2frecherche']) {
    const vus: string[] = [];
    const v = creerVerificateurIfuOfficiel({
      services, recherche: null, routeur: creerRouteurDeTest([{ trouve: true, numeroAffiche: '1234567', denomination: 'MA SOCIETE', statut: 'Actif' }]).deps,
      requeteur: async (url) => { vus.push(url); throw new Error('panne'); },
    });
    assert.equal((await v.verifier('SN', '1234567', { denomination: 'Ma Société', lienVerification: lien })).statut, 'non_disponible');
    assert.ok(!vus.includes(lien), lien);
  }
});

test('#6 : lien imprimé : quand la page connue est choisie par un paramètre, ce paramètre doit être le même', async () => {
  const services = async () => [{ type: 'verification_ifu' as const, domaine: 'dgi.gouv.ml', urlVerification: 'https://dgi.gouv.ml/index.php?page=verif-nif' }];
  const lit = async (lien: string) => {
    const vus: string[] = [];
    const v = creerVerificateurIfuOfficiel({
      services, recherche: null, routeur: creerRouteurDeTest([]).deps,
      requeteur: async (url) => { vus.push(url); throw new Error('panne'); },
    });
    await v.verifier('ML', '1234567', { denomination: 'Ma Société', lienVerification: lien });
    return vus.includes(lien);
  };
  assert.equal(await lit('https://dgi.gouv.ml/index.php?page=recherche&q=1234567+MA+SOCIETE+actif'), false);
  assert.equal(await lit('https://dgi.gouv.ml/index.php?page=verif-nif&page=recherche'), false);
  assert.equal(await lit('https://dgi.gouv.ml/index.php'), false);
  assert.equal(await lit('https://dgi.gouv.ml/index.php?page=verif-nif&nif=1234567'), true);
});

test('#6 : numéro RCCM saisi : écritures courantes acceptées, autre pays refusé', () => {
  for (const [saisie, attendu] of [
    [' rccm-ne-nim-01-2021-b12-01617', 'NE-NIM-01-2021-B12-01617'], ['RCCM : NE NIM 01 2021 B12 01617', 'NE-NIM-01-2021-B12-01617'],
    ['NI-NIA-2003-B-0586', 'NI-NIA-2003-B-0586'], ['RCCM -NI-NIM-2003-B1013', 'NI-NIM-2003-B1013'], ['BF-OUA-2019-B-1234', null], ['NE', null], ['x'.repeat(61), null], [null, null],
  ] as const) assert.equal(numeroRccmSaisi(saisie, 'NE'), attendu, String(saisie));
});

test('#6 : page de vérification d\'un pays trouvée par recherche (domaine gouvernemental seulement)', async () => {
  const ajoutes: string[] = [];
  const requeteur: Requeteur = async (url) => url === 'https://dgi.gouv.ne/verifier'
    ? { status: 200, url, texte: '<form action="/verifier"><input name="nif"></form>', cookies: [] }
    : { status: 200, url, texte: '<form><input name="nif"></form>', cookies: [] };
  const v = creerVerificateurIfuOfficiel({
    services: async () => [],
    ajouterService: async (_p, d, u) => { ajoutes.push(`${d} ${u}`); },
    nomPays: async () => 'Niger',
    recherche: { rechercher: async () => [
      { titre: 'Vérification NIF en ligne', url: 'https://faux-impots-niger.test/verifier', extrait: 'Vérifiez un NIF' },
      { titre: 'Vérification du NIF', url: 'https://dgi.gouv.ne/verifier', extrait: 'Vérifier un contribuable' },
    ] },
    requeteur,
    routeur: creerRouteurDeTest([{ trouve: null, numeroAffiche: null, denomination: null, statut: null }]).deps,
  });
  assert.equal((await v.verifier('NE', '123456', {})).statut, 'non_disponible');
  assert.deepEqual(ajoutes, ['dgi.gouv.ne https://dgi.gouv.ne/verifier']);
});

test('#6 : champ placé dans son libellé : trouvé, avec le texte du libellé', () => {
  const [f] = formulairesDePage('<form><label>Numéro <b>RCCM</b> <input type=text name=x></label><input type=hidden name=t></form>', 'https://dgi.bf/');
  assert.deepEqual(f.champs.map((c) => [c.nom, c.libelle.replace(/\s+/g, ' ')]), [['x', 'Numéro RCCM'], ['t', '']]);
});

test('#6 : formulaire avec test anti-robot jamais soumis', () => {
  assert.equal(formulaireDeVerification('<div class="g-recaptcha"></div>' + PAGE_FORMULAIRE, 'https://dgi.bf/'), null);
  assert.equal(formulaireDeVerification(PAGE_FORMULAIRE, 'https://dgi.bf/verification/verification-ifu')?.champ, 'numero_ifu');
});

test('#6 : panne IA -> en attente, jamais certifiée ni refusée', async () => {
  const panne = creerRouteurDeTest([new Error('panne'), new Error('panne')]);
  const d = await certifierEntreprise(DOSSIER, { routeur: panne.deps, ifuEnLigne: enLigne('actif') });
  assert.equal(d.statut, 'en_attente');
});

test('#6 : enregistrement ; le pays (palier tarifaire) n\'est figé qu\'une fois certifiée', async () => {
  const ecrits: unknown[] = [];
  const pays: string[] = [];
  const persistance = {
    enregistrerVerification: async (_id: string, v: unknown) => { ecrits.push(v); },
    commiterTariffCountry: async (_id: string, p: string) => { pays.push(p); },
  };
  await certifierEtEnregistrerEntreprise(DOSSIER, { routeur: creerRouteurDeTest([RCCM, IFU]).deps, ifuEnLigne: verificateurIfuNonBranche, persistance });
  assert.deepEqual(pays, [], 'en attente : tarif non figé');
  assert.equal((ecrits[0] as { certifiee: boolean }).certifiee, false);

  await certifierEtEnregistrerEntreprise(DOSSIER, {
    routeur: creerRouteurDeTest([RCCM, IFU]).deps,
    ifuEnLigne: enLigne('actif'),
    persistance,
  });
  assert.equal((ecrits[1] as { certifiee: boolean }).certifiee, true);
  assert.equal(pays.length, 1);
});

test('#6 (base) : sites officiels par pays, page de vérification obligatoire pour ce type', async () => {
  const { creerBaseDeTest } = await import('../../../test-support/base-de-test');
  const db = await creerBaseDeTest();
  try {
    const r = await db.query<{ pays: string; url_verification: string }>(
      `select pays, url_verification from services_officiels where type = 'verification_ifu' order by pays`);
    assert.deepEqual(r.rows.map((x) => x.pays), ['BF', 'CI', 'ML', 'NE', 'SN']);
    assert.equal(r.rows[2].url_verification, 'https://www.dgi.gouv.ml/nif', 'Mali : portail NIF de la DGI (21/12/2026)');
    const registre = await db.query<{ pays: string; domaine: string }>(
      `select pays, domaine from services_officiels where type = 'registre_entreprises' and actif order by pays`);
    assert.deepEqual(registre.rows, [{ pays: 'BF', domaine: 'fichiernationalrccm.bf' }, { pays: 'CI', domaine: 'idu.ci' }, { pays: 'NE', domaine: 'rccm.ohada.org' }]);
    assert.equal(r.rows[4].url_verification, 'https://e-ninea.ansd.sn/searchannuaire');
    assert.equal(r.rows[3].url_verification, 'https://www.impots.ne/api-excel/contribuables/nif/{numero}');
    const ancien = await db.query<{ actif: boolean }>(`select actif from services_officiels where domaine = 'dgi.gov.ml'`);
    assert.equal(ancien.rows[0].actif, false, 'mauvais domaine du Mali désactivé, pas supprimé');
    await assert.rejects(() => db.query(`insert into services_officiels (pays, type, domaine) values ('ML', 'registre_entreprises', 'rccm.ohada.org')`), /chk_service_verification_url/);
    assert.equal((await db.query(`select 1 from routes_ia where tache = 'verification-registre'`)).rows.length, 1);
    assert.equal(r.rows[0].url_verification, 'https://dgi.bf/verification/verification-ifu');
    await assert.rejects(() => db.query(`insert into services_officiels (pays, type, domaine) values ('NE', 'verification_ifu', 'dgi.gouv.ne')`), /chk_service_verification_url/);
    await assert.rejects(() => db.query(`insert into services_officiels (pays, type, domaine, url_verification) values ('NE', 'verification_ifu', 'dgi.gouv.ne', 'http://dgi.gouv.ne')`), /check/);
    const route = await db.query(`select 1 from routes_ia where tache = 'verification-ifu'`);
    assert.equal(route.rows.length, 1);
  } finally {
    await db.close();
  }
});

test('#6 (DT-053) : on certifie ce qui est déclaré : RCCM d’un autre pays que celui déclaré = à corriger', () => {
  const d = evaluerDossier({ ...DOSSIER, paysDeclare: 'CI' }, interpreterRccm(RCCM), interpreterIfu(IFU));
  assert.equal(d.statut, 'a_corriger');
  assert.ok(d.motifs.some((m) => /pays déclaré/.test(m)), JSON.stringify(d.motifs));
  assert.equal(evaluerDossier({ ...DOSSIER, paysDeclare: 'BF' }, interpreterRccm(RCCM), interpreterIfu(IFU)).statut, 'en_attente');
});

// DT-059 (21/12/2026) : IFU seul pour une entreprise, agrément et statuts pour une ONG.
const STRUCTURE = {
  entrepriseId: 'e2',
  denominationDeclaree: 'Société Bits Genius',
  paysDeclare: 'SN',
  type: 'entreprise' as const,
  ifuUrl: 'https://exemple.test/ifu.jpg',
};

test('#6 (DT-059) : entreprise certifiée sur son seul IFU vérifié en ligne, sans RCCM ni liste des dirigeants', async () => {
  const r = creerRouteurDeTest([IFU]);
  const verifies: { pays: string; ifu: string }[] = [];
  const d = await certifierStructure(STRUCTURE, {
    routeur: r.deps,
    ifuEnLigne: { verifier: async (pays, ifu) => { verifies.push({ pays, ifu }); return { statut: 'actif' }; } },
  });
  assert.equal(d.statut, 'certifiee');
  assert.equal(d.pays, 'SN', 'pays déclaré à l’inscription');
  assert.deepEqual(r.taches, ['analyse-ifu'], 'aucune lecture de RCCM');
  assert.deepEqual(verifies, [{ pays: 'SN', ifu: '00012345X' }]);
  assert.equal((await certifierStructure(STRUCTURE, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: enLigne('non_confirme') })).statut, 'en_attente');
  assert.equal((await certifierStructure(STRUCTURE, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: verificateurIfuNonBranche })).statut, 'en_attente');
});

test('#6 (DT-059) : IFU radié, douteux, d’un autre nom ou manquant -> à corriger ; panne IA -> en attente', async () => {
  const essai = (ifu: unknown) => certifierStructure(STRUCTURE, { routeur: creerRouteurDeTest([ifu]).deps, ifuEnLigne: enLigne('actif') });
  assert.equal((await essai({ ...IFU, statut: 'Radié' })).statut, 'a_corriger');
  assert.equal((await essai({ ...IFU, suspicionFalsification: true })).statut, 'a_corriger');
  const autre = await essai({ ...IFU, denomination: 'Autre Société' });
  assert.match(autre.motifs.join(' '), /déclarée à l'inscription/);
  assert.equal((await essai({ lisible: false })).statut, 'a_corriger');
  assert.equal((await certifierStructure({ ...STRUCTURE, ifuUrl: null }, { routeur: creerRouteurDeTest([]).deps })).statut, 'a_corriger');
  assert.equal((await essai(new Error('panne'))).statut, 'en_attente');
});

const AGREMENT = { lisible: true, typeDocument: 'agrement', denomination: 'Association Santé Pour Tous', numero: 'A-12', suspicionFalsification: false, motif: null };
const STATUTS = { lisible: true, typeDocument: 'statuts', denomination: 'ASSOCIATION SANTE POUR TOUS', numero: null, suspicionFalsification: false, motif: null };
const ONG = {
  entrepriseId: 'o1',
  denominationDeclaree: 'Santé pour tous',
  paysDeclare: 'CI',
  type: 'association_ong' as const,
  agrementUrl: 'https://exemple.test/agrement.jpg',
  statutsUrl: 'https://exemple.test/statuts.jpg',
};

test('#6 (DT-059) : ONG certifiée sur agrément (ou procès-verbal) et statuts, sans IFU', async () => {
  const r = creerRouteurDeTest([AGREMENT, STATUTS]);
  const d = await certifierStructure(ONG, { routeur: r.deps });
  assert.equal(d.statut, 'certifiee');
  assert.equal(d.niveauPreuve, 'documents'); // 35.9
  assert.match(d.motifs[0], /documents contrôlés seulement/i);
  assert.equal(d.pays, 'CI');
  assert.deepEqual(r.taches, ['analyse-structure', 'analyse-structure']);
  const pv = await certifierStructure(ONG, { routeur: creerRouteurDeTest([{ ...AGREMENT, typeDocument: 'proces_verbal' }, STATUTS]).deps });
  assert.equal(pv.statut, 'certifiee');
});

test('#6 (DT-059) : ONG : document du mauvais type, nom différent, douteux ou manquant -> à corriger', async () => {
  const essai = (a: unknown, s: unknown) => certifierStructure(ONG, { routeur: creerRouteurDeTest([a, s]).deps });
  assert.equal((await essai(STATUTS, STATUTS)).statut, 'a_corriger');
  assert.equal((await essai(AGREMENT, { ...STATUTS, typeDocument: 'autre' })).statut, 'a_corriger');
  assert.equal((await essai(AGREMENT, { ...STATUTS, denomination: 'Autre Association' })).statut, 'a_corriger');
  assert.equal((await essai({ ...AGREMENT, suspicionFalsification: true }, STATUTS)).statut, 'a_corriger');
  assert.equal((await certifierStructure({ ...ONG, statutsUrl: null }, { routeur: creerRouteurDeTest([]).deps })).statut, 'a_corriger');
  assert.equal((await essai(new Error('panne'), new Error('panne'))).statut, 'en_attente');
});

test('#6 (DT-059) : enregistrement ; tarif écrit une fois certifiée seulement', async () => {
  const ecrits: { certifiee: boolean; ifu?: string }[] = [];
  const pays: string[] = [];
  const persistance = {
    enregistrerVerification: async (_id: string, v: { certifiee: boolean; ifu?: string }) => { ecrits.push(v); },
    commiterTariffCountry: async (_id: string, p: string) => { pays.push(p); },
  };
  await certifierEtEnregistrerStructure(STRUCTURE, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: verificateurIfuNonBranche, persistance });
  assert.deepEqual(pays, []);
  await certifierEtEnregistrerStructure(STRUCTURE, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: enLigne('actif'), persistance });
  assert.deepEqual(ecrits[1], { ifu: '00012345X', ifuStatut: 'actif', certifiee: true });
  assert.deepEqual(pays, ['SN']);
});

// Niger : portail RCCM de l'OHADA (site .org accepté). Depuis le 25/12/2026, c'est le numéro RCCM qui y
// est cherché et confirmé ; le nom seul ne certifie jamais (décision du fondateur).
const PAGE_RCCM = `<form method="get" action="/prsCompany/index"><input type="hidden" name="typePrs" value="M">
  <label for="a">Dénomination</label><input type="text" name="denomination" id="a">
  <label for="b">N° RCCM du siège</label><input type="text" name="critere4" id="b"><label for="c">Numéro de formalité</label><input type="text" name="critere5" id="c"></form>`;
const SERVICES_NE = async () => [{ type: 'registre_entreprises' as const, domaine: 'rccm.ohada.org', urlVerification: 'https://rccm.ohada.org/prsCompany/index?typePrs=M' }];

function registreOhada(resultat: string, envois: string[]): Requeteur {
  return async (url) => {
    envois.push(url);
    if (url === 'https://rccm.ohada.org/prsCompany/index?typePrs=M') return { status: 200, url, texte: PAGE_RCCM, cookies: [] };
    if (url.startsWith('https://rccm.ohada.org/prsCompany/index?')) return { status: 200, url, texte: resultat, cookies: [] };
    return { status: 404, url, texte: '', cookies: [] };
  };
}

const NUMERO_NE = 'NE-NIM-01-2021-B12-01617';
const LIGNE_NE = `<td>SAHEL MINING SARL</td><td>${NUMERO_NE}</td><td>Immatriculée</td>`;
const FICHE_NE = { trouve: true, denomination: 'SAHEL MINING SARL', numeroRccm: NUMERO_NE, statut: 'Immatriculée' };

async function verifierNiger(contexte: { denomination?: string; rccm?: string }, reponse: Record<string, unknown> = FICHE_NE, page = LIGNE_NE) {
  const envois: string[] = [];
  const ia = creerRouteurDeTest([reponse]);
  const v = creerVerificateurIfuOfficiel({ services: SERVICES_NE, requeteur: registreOhada(page, envois), routeur: ia.deps, recherche: null });
  return { statut: (await v.verifier('NE', '123456789', contexte)).statut, envois, taches: ia.taches };
}

test('#6 : Niger : le numéro RCCM est cherché et confirmé sur le portail de l’OHADA', async () => {
  const r = await verifierNiger({ denomination: 'Sahel Mining', rccm: 'ne nim 01 2021 b12 01617' });
  assert.equal(r.statut, 'registre_actif');
  assert.match(r.envois[1], /critere4=NE-NIM-01-2021-B12-01617|critere4=ne\+nim\+01\+2021\+b12\+01617/i, 'le numéro est saisi dans le champ N° RCCM');
  assert.match(r.envois[1], /denomination=(&|$)/, 'le nom n’est pas le critère de recherche');
  assert.deepEqual(r.taches, ['verification-registre']);
});

test('#6 : Niger : le nom seul ne suffit jamais, et rien n’est cherché sans numéro', async () => {
  const r = await verifierNiger({ denomination: 'Sahel Mining' });
  assert.equal(r.statut, 'rccm_manquant');
  assert.deepEqual(r.envois, []);
});

test('#6 : Niger : numéro non confirmé par l’OHADA, ou d’une autre entreprise : jamais certifiée ; statut non affiché : accepté', async () => {
  const dossier = { denomination: 'Sahel Mining', rccm: NUMERO_NE };
  const autreNumero = 'NE-NIM-01-2021-B12-09999';
  for (const [cas, reponse, page, attendu] of [
    ['même nom, autre numéro', { ...FICHE_NE, numeroRccm: autreNumero }, LIGNE_NE.replace(NUMERO_NE, autreNumero), 'non_disponible'],
    ['numéro inventé par l’IA', FICHE_NE, LIGNE_NE.replace(NUMERO_NE, autreNumero), 'non_disponible'],
    ['numéro d’une autre entreprise', { ...FICHE_NE, denomination: 'AUTRE SARL' }, LIGNE_NE.replace('SAHEL MINING', 'AUTRE'), 'registre_introuvable'],
    ['aucun résultat', { trouve: false, denomination: null, numeroRccm: null, statut: null }, 'Aucun résultat', 'registre_introuvable'],
    ['numéro plus long affiché', FICHE_NE, LIGNE_NE.replace(NUMERO_NE, `${NUMERO_NE}0`), 'non_disponible'],
    ['nom lu sur une autre ligne', FICHE_NE, `<td>AUTRE SARL</td><td>${NUMERO_NE}</td><td>Immatriculée</td>${'<td>divers mots</td>'.repeat(60)}<td>SAHEL MINING SARL</td>`, 'non_disponible'],
    ['état non dit', { ...FICHE_NE, statut: null }, LIGNE_NE, 'registre_actif'],
  ] as const) assert.equal((await verifierNiger(dossier, reponse, page)).statut, attendu, cas);
  const etranger = 'TG-LFW-01-2010-B12-01504';
  assert.equal((await verifierNiger({ ...dossier, rccm: etranger }, { ...FICHE_NE, numeroRccm: etranger }, LIGNE_NE.replace(NUMERO_NE, etranger))).statut, 'non_disponible', 'autre pays');
  assert.ok(domaineGouvernemental('rccm.ohada.org', 'NE'), 'portail OHADA accepté bien qu’en .org');
  assert.ok(!domaineGouvernemental('validertin.test', 'NE'));
});

test('#6 : Niger : numéro confirmé -> certifiée et RCCM gardé ; sinon -> en attente', async () => {
  const structure = { entrepriseId: 'n1', denominationDeclaree: 'Sahel Mining', paysDeclare: 'NE', type: 'entreprise' as const, ifuUrl: 'https://exemple.test/ifu.jpg', rccm: NUMERO_NE };
  const ifu = { ...IFU, denomination: 'SAHEL MINING SARL' };
  const certifier = (statut: Parameters<typeof enLigne>[0], s = structure) =>
    certifierStructure(s, { routeur: creerRouteurDeTest([ifu]).deps, ifuEnLigne: enLigne(statut) });
  const ok = await certifier('registre_actif');
  assert.equal(ok.statut, 'certifiee');
  assert.equal(ok.rccm, NUMERO_NE);
  assert.match(ok.motifs[0], /registre officiel des entreprises/);
  for (const statut of ['registre_introuvable', 'rccm_manquant', 'non_disponible'] as const) {
    assert.equal((await certifier(statut)).statut, 'en_attente', statut);
  }
  assert.match((await certifier('rccm_manquant')).motifs[0], /numéro RCCM/);
});

// ------------------------------------------------- Point 35 (DT-064) : aucune certification sans preuve suffisante

const FICHE = { trouve: true, numeroAffiche: '00012345X', denomination: 'Bits Genius', statut: 'Actif' };
const PAGE_FICHE = '<p>00012345X Bits Genius Actif</p>';
const verifierBf = (reponse: Record<string, unknown>, page = PAGE_FICHE, denomination: string | undefined = 'Bits Genius') =>
  creerVerificateurIfuOfficiel({
    services: SERVICES_BF, requeteur: siteOfficiel(page, []), routeur: creerRouteurDeTest([reponse]).deps, recherche: null,
  }).verifier('BF', '00012345X', { denomination });

for (const [cas, reponse, page] of [
  ['35.1 : dénomination absente', { ...FICHE, denomination: null }, PAGE_FICHE],
  ['35.1 : dénomination vide', { ...FICHE, denomination: '  ' }, PAGE_FICHE],
  ['35.3 : numéro non affiché sur la fiche', { ...FICHE, numeroAffiche: null }, PAGE_FICHE],
  ['35.3 : numéro absent de la page', FICHE, '<p>Bits Genius Actif</p>'],
  ['35.3 : dénomination absente de la page', FICHE, '<p>00012345X Actif</p>'],
] as [string, Record<string, unknown>, string][]) {
  test(`${cas} : en attente, jamais certifiée`, async () => {
    assert.equal((await verifierBf(reponse, page)).statut, 'non_disponible');
  });
}

test('35.4 : numéro, nom et activité concordants : actif ; accents et casse sans effet', async () => {
  assert.equal((await verifierBf(FICHE)).statut, 'actif');
  assert.equal((await verifierBf({ ...FICHE, denomination: 'Société Bâtir' }, '<p>00012345X SOCIETE BATIR en règle</p>', 'Bâtir')).statut, 'actif');
});

test('35.4 : nom de l’entreprise non transmis : rien à comparer, donc en attente', async () => {
  const v = creerVerificateurIfuOfficiel({
    services: SERVICES_BF, requeteur: siteOfficiel(PAGE_FICHE, []), routeur: creerRouteurDeTest([FICHE]).deps, recherche: null,
  });
  assert.equal((await v.verifier('BF', '00012345X', {})).statut, 'non_disponible');
});

test('35.5 : introuvable : non confirmé', async () => {
  assert.equal((await verifierBf({ trouve: false, numeroAffiche: null, denomination: null, statut: null })).statut, 'non_confirme');
});

test('Point 35 : le niveau de preuve distingue confirmation officielle et contrôle des documents', async () => {
  const certifier = (statut: StatutIfuEnLigne) =>
    certifierStructure(STRUCTURE, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: enLigne(statut) });
  const fisc = await certifier('actif');
  assert.equal(fisc.niveauPreuve, 'administration_fiscale');
  assert.match(fisc.motifs[0], /confirmé par l'administration fiscale/i);
  const registre = await certifier('registre_actif');
  assert.equal(registre.niveauPreuve, 'registre_commerce');
  assert.match(registre.motifs[0], /registre officiel des entreprises/i);
  const injoignable = await certifier('non_disponible'); // 35.10
  assert.equal(injoignable.statut, 'en_attente');
  assert.equal(injoignable.niveauPreuve, 'documents');
  assert.match(injoignable.motifs[0], /confirmation officielle en attente/i);
});

// ------------------------------------------------- DT-066 (25/12/2026) : numéro + nom sur un site officiel suffisent

test('DT-066 : le mot affiché décide : fin d’activité bloque, « inactif » jamais, inconnu signalé', () => {
  for (const t of ['Radiée', 'RADIÉ', 'Dissoute', 'En liquidation judiciaire', 'Fermé', 'Cessation d’activité', 'Radiée le 12/03/2024', 'Non active, radiée', 'Inactif (cessation)', 'Clôturée',
    'Radiée : non-déclaration fiscale', 'Radiation : non-paiement', 'Radiation : non paiement des impôts',
    'Radiée - 12/03/2024', 'Date de cessation - 12/03/2024', 'Fermé - définitivement', 'Actif : Non - Radié', 'Date de cessation : - 12/03/2024']) {
    assert.equal(classerStatut(t), 'fin_activite', t);
  }
  for (const t of ['Actif', 'INACTIF', 'Inactive', 'Immatriculée', 'En règle', 'Non radiée', 'N’est pas en liquidation', 'Radiée : non', 'Date de cessation : néant', 'Jamais dissoute',
    'Cessation d’activité : néant', 'Cessation d’activité : non', 'Date de cessation : -', 'Radié Non', 'Non-radiée',
    'Date de cessation : non renseignée', 'Date de cessation : null', 'Date de cessation : N/A', 'Date de cessation :', '"date_cessation": null']) {
    assert.equal(classerStatut(t), 'sans_effet', t);
  }
  for (const t of ['Suspendu', 'Désactivé', 'Régime R', 'En sommeil', '']) assert.equal(classerStatut(t), 'inconnu', t);
});

test('DT-066 : impôts : inactif ou statut absent : confirmé ; radiée : non ; inconnu : confirmé et signalé', async () => {
  const page = (mot: string) => `<p>00012345X Bits Genius ${mot}</p>`;
  assert.deepEqual(await verifierBf({ ...FICHE, statut: 'Inactif' }, page('Inactif')), { statut: 'actif', statutSite: { texte: 'Inactif', aVerifier: false, domaine: 'dgi.bf' } });
  assert.deepEqual(await verifierBf({ ...FICHE, statut: null }, page('')), { statut: 'actif' });
  assert.equal((await verifierBf({ ...FICHE, statut: 'Radié' }, page('Radié'))).statut, 'desactive');
  assert.deepEqual((await verifierBf({ ...FICHE, statut: 'En sommeil' }, page('En sommeil'))), { statut: 'actif', statutSite: { texte: 'En sommeil', aVerifier: true, domaine: 'dgi.bf' } });
  // L'IA se contredit avec la page : ni certifiée ni refusée.
  assert.equal((await verifierBf({ ...FICHE, statut: 'Radié' }, page('Actif'))).statut, 'non_disponible', 'radiation absente de la page');
  assert.equal((await verifierBf({ ...FICHE, statut: null }, page('Radié'))).statut, 'non_disponible', 'radiation oubliée par l’IA');
  for (const vide of ['Date de cessation : non renseignée Régime réel', '{"date_cessation":null,"regime":"R"}', '{"date_cessation": "", "regime":"R"}']) {
    assert.equal((await verifierBf(FICHE, page(`Actif ${vide}`))).statut, 'actif', vide);
  }
  assert.equal((await verifierBf(FICHE, page('Actif Radiée - 12/03/2024'))).statut, 'non_disponible', 'date de radiation oubliée par l’IA');
  assert.equal((await verifierBf(FICHE, page('Actif Date de cessation : - Radié Non Régime réel'))).statut, 'actif', 'cases vides de la fiche');
  assert.equal((await verifierBf({ ...FICHE, denomination: 'Ferme du Sahel', statut: null }, '<p>00012345X Ferme du Sahel</p>', 'Ferme du Sahel')).statut, 'actif', 'le nom n’est pas un statut');
});

test('DT-066 : registre : radiée bloque, inactif et inconnu non', async () => {
  const dossier = { denomination: 'Sahel Mining', rccm: NUMERO_NE };
  const cas = async (statut: string) => (await verifierNiger(dossier, { ...FICHE_NE, statut }, LIGNE_NE.replace('Immatriculée', statut))).statut;
  assert.equal(await cas('Radiée'), 'desactive');
  assert.equal(await cas('En liquidation'), 'desactive');
  assert.equal(await cas('Inactif'), 'registre_actif');
  assert.equal(await cas('En sommeil'), 'registre_actif');
});

test('DT-066 : la décision garde le statut affiché pour l’administrateur, jamais dans les motifs', async () => {
  const statutSite = { texte: 'Inactif', aVerifier: false, domaine: 'dgi.bf' };
  const d = await certifierStructure(STRUCTURE, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: { verifier: async () => ({ statut: 'actif', statutSite }) } });
  assert.equal(d.statut, 'certifiee');
  assert.deepEqual(d.statutSite, statutSite);
  assert.ok(!d.motifs.some((m) => /inactif/i.test(m)));
  assert.equal((await certifierStructure(STRUCTURE, { routeur: creerRouteurDeTest([{ ...IFU, statut: 'Suspendu' }]).deps, ifuEnLigne: enLigne('actif') })).statut, 'certifiee');
  assert.equal((await certifierStructure(STRUCTURE, { routeur: creerRouteurDeTest([{ ...IFU, statut: 'Radié' }]).deps, ifuEnLigne: enLigne('actif') })).statut, 'a_corriger');
});

test('DT-066 : confirmée par les impôts : le numéro RCCM saisi, que rien n’a confirmé, n’est pas gardé', async () => {
  const structure = { ...STRUCTURE, rccm: 'BF-OUA-2016-M-0794', paysDeclare: 'BF' };
  const essai = (statut: StatutIfuEnLigne) => certifierStructure(structure, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: enLigne(statut) });
  assert.equal((await essai('actif')).rccm, undefined, 'sinon il serait réservé à ce compte et refusé à son vrai titulaire');
  assert.equal((await essai('registre_actif')).rccm, 'BF-OUA-2016-M-0794');
  const deux = await certifierStructure(structure, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: { verifier: async () => ({ statut: 'actif', registreConfirme: true }) } });
  assert.equal(deux.rccm, 'BF-OUA-2016-M-0794', 'confirmé aussi par le registre : gardé, un seul compte par entreprise');
});

test('DT-066 : Niger : NIF gardé sans la lettre du régime (« 94/R » et « 94 » : la même entreprise)', async () => {
  for (const numero of ['94/R', '94', '94 R']) {
    const d = await certifierStructure({ ...STRUCTURE, paysDeclare: 'NE', rccm: NUMERO_NE }, { routeur: creerRouteurDeTest([{ ...IFU, numero }]).deps, ifuEnLigne: enLigne('actif') });
    assert.equal(d.ifu, '94', numero);
  }
});

// Impôts puis registre au Burkina Faso, chacun avec sa page et sa lecture par l'IA.
async function impotsEtRegistre(pageImpots: string, iaImpots: Record<string, unknown>, pageRegistre: string, iaRegistre: Record<string, unknown>) {
  const v = creerVerificateurIfuOfficiel({
    services: async () => [...await SERVICES_BF(), { type: 'registre_entreprises' as const, domaine: 'fichiernationalrccm.bf', urlVerification: 'https://fichiernationalrccm.bf/' }],
    requeteur: async (url, init = {}) => url.includes('dgi.bf') ? siteOfficiel(pageImpots, [])(url, init)
      : { status: 200, url, cookies: [], texte: init.methode === 'POST' ? pageRegistre : '<form method="post" action="/s"><input type="text" name="q" placeholder="numéro RCCM"></form>' },
    routeur: creerRouteurDeTest([iaImpots, iaRegistre]).deps, recherche: null,
  });
  return v.verifier('BF', '00012345X', { denomination: 'Bits Genius', rccm: 'BF-OUA-2016-M-0794' });
}
const PAGE_REGISTRE_BF = '<h3>BITS GENIUS</h3><p>Numéro RCCM : BFOUA2016M0794</p>';
const FICHE_REGISTRE_BF = { trouve: true, denomination: 'BITS GENIUS', numeroRccm: 'BFOUA2016M0794', statut: null };

test('DT-066 : radiation affichée par les impôts et oubliée par l’IA : le registre ne rattrape pas', async () => {
  assert.equal((await impotsEtRegistre('<p>00012345X Bits Genius Radié</p>', { ...FICHE, statut: null }, PAGE_REGISTRE_BF, FICHE_REGISTRE_BF)).statut, 'non_disponible');
});

test('DT-066 : confirmée par les impôts : le numéro du registre est contrôlé aussi quand il est donné', async () => {
  assert.deepEqual(await impotsEtRegistre(PAGE_FICHE, { ...FICHE, statut: null }, PAGE_REGISTRE_BF, FICHE_REGISTRE_BF), { statut: 'actif', registreConfirme: true });
  assert.deepEqual(await impotsEtRegistre(PAGE_FICHE, { ...FICHE, statut: null }, '<p>Aucun résultat</p>', { trouve: false }), { statut: 'actif' }, 'numéro faux : sans effet, pas gardé');
  const radiee = PAGE_REGISTRE_BF.replace('</p>', ' Radiée</p>');
  assert.equal((await impotsEtRegistre(PAGE_FICHE, { ...FICHE, statut: null }, radiee, { ...FICHE_REGISTRE_BF, statut: 'Radiée' })).statut, 'desactive', 'le mot décide, pas le site');
});

// Côte d'Ivoire : e-impots a un test anti-robot ; l'annuaire IDU cherche par numéro IDU. Formulaire relevé
// sur la vraie page : libellé sans « for », bouton nommé à envoyer avec le reste.
const IDU = 'CI-2002-0000094 T';
const PAGE_IDU = `<form id="autre" method="post" action="/annuaire-entreprise.xhtml"><input type="hidden" name="autre" value="autre"></form>
<form id="formRecherche" name="formRecherche" method="post" action="/annuaire-entreprise.xhtml"><input type="hidden" name="formRecherche" value="formRecherche" />
<label id="formRecherche:j_idt19" class="ui-outputlabel">Numéro IDU :</label><input id="formRecherche:j_idt20" name="formRecherche:j_idt20" type="text" value="" />
<label>Dénomination sociale :</label><input id="formRecherche:j_idt23" name="formRecherche:j_idt23" type="text" value="" />
<button id="formRecherche:j_idt29" name="formRecherche:j_idt29" type="submit"><span>Rechercher</span></button>
<input type="hidden" name="javax.faces.ViewState" value="v1:2" /></form>`;
const SERVICES_CI = async () => [
  { type: 'verification_ifu' as const, domaine: 'e-impots.gouv.ci', urlVerification: 'https://www.e-impots.gouv.ci/index/verifier-ncc' },
  { type: 'registre_entreprises' as const, domaine: 'idu.ci', urlVerification: 'https://www.idu.ci/annuaire-entreprise.xhtml' },
];

test('DT-066 : Côte d’Ivoire : test anti-robot aux impôts, puis annuaire IDU par numéro', async () => {
  const envois: { url: string; corps?: string }[] = [];
  const requeteur: Requeteur = async (url, init = {}) => {
    envois.push({ url, corps: init.corps });
    if (url.includes('e-impots')) return { status: 200, url, texte: `<div class="g-recaptcha"></div>${PAGE_FORMULAIRE}`, cookies: [] };
    return { status: 200, url, texte: init.methode === 'POST' ? `<table><tr><td>IDU:</td><td>${IDU}</td></tr><tr><td>Denomination sociale:</td><td>ORANGE COTE D'IVOIRE SA</td></tr></table>` : PAGE_IDU, cookies: ['JSESSIONID=1'] };
  };
  const ia = creerRouteurDeTest([{ trouve: true, denomination: "ORANGE COTE D'IVOIRE SA", numeroRccm: IDU, statut: null }]);
  const v = creerVerificateurIfuOfficiel({ services: SERVICES_CI, requeteur, routeur: ia.deps, recherche: null });
  assert.deepEqual(await v.verifier('CI', '9606123E', { denomination: 'Orange Côte d’Ivoire', rccm: IDU }), { statut: 'registre_actif' });
  assert.equal(envois.filter((e) => e.url.includes('e-impots')).length, 1, 'anti-robot jamais contourné');
  const corps = new URLSearchParams(envois[2].corps);
  assert.equal(corps.get('formRecherche:j_idt20'), IDU);
  assert.equal(corps.get('formRecherche:j_idt23'), '');
  assert.equal(corps.get('javax.faces.ViewState'), 'v1:2');
  assert.ok(corps.has('formRecherche:j_idt29'), 'bouton envoyé');
  assert.equal((await v.verifier('CI', '9606123E', { denomination: 'Orange Côte d’Ivoire' })).statut, 'rccm_manquant');
});

test('DT-066 : le site des impôts dit que le numéro n’est pas à cette entreprise : le registre n’est pas interrogé', async () => {
  const vus: string[] = [];
  const v = creerVerificateurIfuOfficiel({
    services: async () => [...await SERVICES_BF(), { type: 'registre_entreprises' as const, domaine: 'fichiernationalrccm.bf', urlVerification: 'https://fichiernationalrccm.bf/' }],
    requeteur: async (url, init) => { vus.push(url); return siteOfficiel('<p>Aucun contribuable</p>', [])(url, init); },
    routeur: creerRouteurDeTest([{ trouve: false }]).deps, recherche: null,
  });
  assert.equal((await v.verifier('BF', '00012345X', { denomination: 'Bits Genius', rccm: 'BF-OUA-2016-M-0794' })).statut, 'non_confirme');
  assert.ok(!vus.some((u) => u.includes('fichiernational')));
});

test('DT-066 : Burkina Faso : impôts en panne, fichier national RCCM par numéro sans tirets', async () => {
  const corps: string[] = [];
  const v = creerVerificateurIfuOfficiel({
    services: async () => [...await SERVICES_BF(), { type: 'registre_entreprises' as const, domaine: 'fichiernationalrccm.bf', urlVerification: 'https://fichiernationalrccm.bf/' }],
    requeteur: async (url, init = {}) => {
      if (url.includes('dgi.bf')) throw new Error('panne');
      if (init.methode === 'POST') corps.push(init.corps ?? '');
      return { status: 200, url, cookies: [], texte: init.methode === 'POST' ? '<h3>BITS GENIUS</h3><p>Numéro RCCM : BFOUA2016M0794</p>'
        : '<form method="post" action="/registres/search/reset/1"><input type="text" placeholder="aide"><input type="text" name="searchQ" placeholder="Saisissez un numéro RCCM, un nom commercial"><input type="hidden" name="csrf_token" value="j"></form>' };
    },
    routeur: creerRouteurDeTest([{ trouve: true, denomination: 'BITS GENIUS', numeroRccm: 'BFOUA2016M0794', statut: null }]).deps, recherche: null,
  });
  assert.equal((await v.verifier('BF', '00012345X', { denomination: 'Bits Genius', rccm: 'BF-OUA-2016-M-0794' })).statut, 'registre_actif');
  assert.deepEqual(corps, ['searchQ=BFOUA2016M0794&csrf_token=j']);
});

test('DT-066 : Niger : NIF court lu à l’adresse directe des impôts (« 94/R » → 94)', async () => {
  const services = async () => [{ type: 'verification_ifu' as const, domaine: 'impots.ne', urlVerification: 'https://www.impots.ne/api-excel/contribuables/nif/{numero}' }];
  const fiche = (nif: string, nom = 'CFAO MOBILITY NIGER') => JSON.stringify({ NIF: nif, REGIME: 'R', RAISON_SOCIALE: nom, STATUT_ACTUEL: 'INACTIF' });
  const essai = async (texte: string, ia: Record<string, unknown>, status = 200) => {
    const vus: string[] = [];
    const v = creerVerificateurIfuOfficiel({ services, recherche: null, routeur: creerRouteurDeTest([ia]).deps, requeteur: async (url) => { vus.push(url); return { status, url, texte, cookies: [] }; } });
    return { ...(await v.verifier('NE', '94/R', { denomination: 'CFAO Mobility Niger' })), vus };
  };
  const lue = { trouve: true, numeroAffiche: '94', denomination: 'CFAO MOBILITY NIGER', statut: 'INACTIF' };
  const ok = await essai(fiche('94'), lue);
  assert.equal(ok.statut, 'actif');
  assert.deepEqual(ok.vus, ['https://www.impots.ne/api-excel/contribuables/nif/94']);
  assert.equal((await essai(fiche('1940'), lue)).statut, 'non_disponible', 'numéro plus long');
  assert.equal((await essai(fiche('94', 'AUTRE SA'), { ...lue, denomination: 'AUTRE SA' })).statut, 'non_confirme');
  assert.equal((await essai('', lue, 404)).statut, 'non_confirme', 'NIF inconnu des impôts : ce n’est pas une panne');
  assert.equal((await essai('', lue, 503)).statut, 'non_disponible');
});

test('DT-066 : lien imprimé qui contient déjà le nom de l’entreprise : jamais lu', async () => {
  const vus: string[] = [];
  const v = creerVerificateurIfuOfficiel({
    services: async () => [{ type: 'verification_ifu' as const, domaine: 'e-ninea.ansd.sn', urlVerification: 'https://e-ninea.ansd.sn/searchannuaire' }],
    recherche: null, routeur: creerRouteurDeTest([]).deps, requeteur: async (url) => { vus.push(url); throw new Error('panne'); },
  });
  for (const nom of ['Soci%C3%A9t%C3%A9+Bits+Genius+SARL', 'Bits+Genius']) {
    const lien = `https://e-ninea.ansd.sn/searchannuaire?recherche=1234567+${nom}+actif`;
    assert.equal((await v.verifier('SN', '1234567', { denomination: 'Bits Genius SARL', lienVerification: lien })).statut, 'non_disponible');
  }
  assert.deepEqual([...new Set(vus)], ['https://e-ninea.ansd.sn/searchannuaire']);
});

test('DT-066 : numéro saisi : IDU en Côte d’Ivoire, RCCM au Burkina et au Niger', () => {
  for (const s of ['CI-2002-0000094 T', 'ci 2002 0000094 t', 'IDU : CI-2002-0000094-T', 'CI20020000094T']) assert.equal(numeroRegistreSaisi(s, 'CI'), IDU, s);
  assert.equal(numeroRegistreSaisi('CI-ABJ-01-1996-B14-196491', 'CI'), null, 'l’annuaire ne cherche pas par RCCM');
  assert.equal(numeroRegistreSaisi('RCCM BF OUA 2016 M 0794', 'BF'), 'BF-OUA-2016-M-0794');
  assert.equal(numeroRegistreSaisi('BFOUA2016M0794', 'BF'), 'BF-OUA-2016-M-0794', 'écriture du fichier national');
  assert.equal(numeroRegistreSaisi('BFOUA012021B1201234', 'BF'), 'BF-OUA-01-2021-B12-01234');
  assert.equal(numeroRegistreSaisi(NUMERO_NE, 'NE'), NUMERO_NE);
});

// Contre-audit du 26/12/2026 (DT-067) : l'IA affirme « 00012345X, Bits Genius » alors que la page dit autre chose.
const LIGNES_MELEES = '<table><tr><td>00012345X</td><td>Autre Société</td><td>Actif</td></tr><tr><td>99999999Z</td><td>Bits Genius</td><td>Actif</td></tr></table>';
const SECTIONS_MELEES = `<section><p>00012345X Autre Société Actif</p></section>${'<p>Texte du site.</p>'.repeat(100)}<section><p>99999999Z Bits Genius Actif</p></section>`;

test('DT-067 : impôts : numéro et nom de deux fiches, numéro ou nom plus long : jamais certifiée', async () => {
  for (const page of [
    LIGNES_MELEES, SECTIONS_MELEES,
    '<p>00012345XYZ Bits Genius Actif</p>', '<p>00012345X-2 Bits Genius Actif</p>', '<p>700012345X Bits Genius</p>', '<p>7-00012345X Bits Genius</p>',
    '<p>00012345X Bits Genius Distribution Actif</p>', '<p>00012345X Nouvelle Bits Genius Actif</p>', '<p>00012345X Bits Genius SARL Distribution</p>',
    '<p>00012345X Bits Genius - Distribution</p>', '<p>00012345X Bits Genius 2</p>', '<p>00012345X <b>Bits Genius</b> Distribution</p>',
    '<tr><td>00012345X</td><td>Bits Genius<br>Distribution</td></tr>',
    '<h3>Autre Société</h3><p>IFU : 00012345X</p><h3>Bits Genius</h3><p>IFU : 99999999Z</p>',
    '<p>IFU : 00012345X</p><p>Raison sociale : Autre Société</p><p>Gérant : Paul</p><p>Raison sociale : Bits Genius</p>',
    '<p>00012345X Autre Société</p><h2>Contact</h2><p>Dénomination : Bits Genius</p>',
    '<p>Résultat pour 00012345X</p><table><tr><td>Bits Genius</td><td>99999999Z</td></tr></table>',
    '<p>IFU : 00012345X</p><p>Raison sociale : Autre Société</p><p>Sigle : Bits Genius</p>',
    '<table><tr><th>IFU</th><th>Raison sociale</th><th>Gérant</th></tr><tr><td>00012345X</td><td>Autre Société</td><td>Bits Genius</td></tr></table>',
    '<table><tr><td>Autre</td><td>00012345X</td><td>Bits Genius</td></tr></table>',
    // Relecture du code : autre nom sans forme juridique à côté du numéro, nom qui finit par un mot de rubrique, page qui répète la recherche.
    '<p>Sahel Trading</p><p>00012345X</p><p>Bits Genius</p>', '<ul><li><b>Bits Genius</b></li><li>00012345X</li><li>Sahel</li></ul>',
    '<div><p>Bits Genius</p><p>IFU: en cours</p></div><div><p>00012345X</p><p>Sahel</p></div>', '<header><p>Bits Genius</p></header><main><p>IFU : 00012345X</p><p>Sahel Trading</p></main>',
    '<p>Raison sociale : Bits Genius Date Palmier</p><p>IFU : 00012345X</p>', '<p>Raison sociale : Bits Genius Etat Major Services</p><p>IFU : 00012345X</p>',
    '<table><tr><td>IFU</td><td>00012345X</td></tr><tr><td>Raison sociale</td><td>Bits Genius<br>Distribution</td></tr></table>',
    '<p>Raison sociale : Sahel</p><p>IFU : 00099999B</p><p>Société mère IFU 00012345X : Bits Genius</p>',
    '{"query":{"ifu":"00012345X","nom":"Bits Genius"},"results":[]}', '{"recherche":"00012345X","raisonSociale":"Bits Genius","found":false,"message":"introuvable"}',
    '{"a":{"ifu":"00012345X","raisonSociale":"Bits Genius"},"b":{"ifu":"00012345X","libelle":"Sahel"}}', '<p>Résultat de la recherche : Bits Genius 00012345X</p><p>Aucun contribuable trouvé</p>',
    '<table><tr><th>IFU</th><th>Raison sociale</th><th>IFU maison mère</th></tr><tr><td>99999999Z</td><td>Bits Genius</td><td>00012345X</td></tr></table>',
    '{"ref":"00012345X","ifu":"123","raison_sociale":"Bits Genius"}',
    '<p>00012345X Bits Genius Fermeture</p>',
    ...['Information Bits Genius', '2 Bits Genius', 'Bits Genius Active', 'Bits Genius Valide'].map((n) => `<p>IFU : 00012345X</p><p>Raison sociale : ${n}</p>`),
    ...['00012345X 12', '00012345X.B', '00012345X B'].map((n) => `<p>Raison sociale : Bits Genius</p><p>IFU : ${n}</p>`),
    '<p>IFU de la maison mère : 00012345X</p><p>Raison sociale : Bits Genius</p>',
    '<p>IFU : 00012345X</p><p>Raison sociale : Bits Genius & Fils</p>',
    '{"recherche":"00012345X","raison_sociale":"Bits Genius","ifu":"99999999Z"}', '{"ifu":"00012345X","gerant":"Bits Genius"}',
    '[{"IFU":"00012345X","RAISON_SOCIALE":"Autre Société"},{"IFU":"99999999Z","RAISON_SOCIALE":"Bits Genius"}]',
  ]) assert.equal((await verifierBf({ ...FICHE, statut: null }, page)).statut, 'non_disponible', page.slice(0, 160));
});

test('DT-067 : impôts : bonne fiche, dans les présentations courantes : certifiée', async () => {
  for (const page of [
    PAGE_FICHE, '<p>00012345X BITS GENIUS SARL Inactif</p>', '<table><tr><td>00012345X</td><td>Bits Genius</td><td>Actif</td></tr></table>',
    '<table><tr><th>Raison sociale</th><th>Ville</th><th>IFU</th></tr><tr><td>Autre SA</td><td>Bobo</td><td>99999999Z</td></tr><tr><td>Bits Genius</td><td>Ouagadougou</td><td>00012345X</td></tr></table>',
    '<table><tr><td>N° IFU</td><td>00012345X</td></tr><tr><td>Nom commercial</td><td>BG Shop</td></tr><tr><td>Raison sociale</td><td>Bits Genius</td></tr><tr><td>Adresse</td><td>Ouagadougou</td></tr></table>',
    '<dl><dt>IFU</dt><dd>0001 2345 X</dd><dt>Dénomination sociale</dt><dd>S.A.R.L. Bits-Genius</dd></dl>',
    '<form><label>Saisissez le numéro IFU</label><input name="ifu"><button>Rechercher</button></form><p>IFU : 00012345X</p><p>Raison sociale : Bits Genius</p><p>Régime : RNI</p>',
    '<div><span>IFU :</span> <span>00012345X</span><br><span>Raison sociale :</span> <span>Bits Genius</span><br><span>Adresse :</span> <span>Ouaga 2000</span></div>',
    '{"data":[{"IFU":"00012345X","REGIME":"R","RAISON_SOCIALE":"BITS GENIUS","VILLE":"Ouagadougou"}]}',
    '<h3>Bits Genius</h3><p>IFU : 00012345X</p><p>Commerce général</p>',
    '<table><thead><tr><th>IFU</th><th>Raison sociale</th><th></th></tr></thead><tbody><tr><td>00012345X</td><td>BITS GENIUS</td><td><a>Voir</a></td></tr></tbody></table>',
    '<p>Raison sociale : BITS GENIUS SARL U</p><p>IFU : 00012345X</p>', '<p>Le numéro IFU 00012345X est attribué à BITS GENIUS SARL.</p>',
    '<table><tr><td>N&deg; IFU</td><td>00012345X</td></tr><tr><td>D&eacute;nomination sociale</td><td>Bits Genius</td></tr></table>',
    '{"searchResults":[{"ifu":"00012345X","raisonSociale":"Bits Genius"}]}', '{"data":[["00012345X","Bits Genius","Actif"]]}', '{"html":"<p>IFU : 00012345X</p><p>Raison sociale : Bits Genius</p>"}',
    '<p>IFU : 00012345X</p><p>Raison sociale : Bits Genius</p><div class="alert hidden">Aucun résultat</div>',
    ...['Nom de la société', 'Raison sociale du contribuable', 'Dénomination de l’entreprise'].map((n) => `<table><tr><td>Numéro de compte contribuable</td><td>00012345X</td></tr><tr><td>${n}</td><td>Bits Genius</td></tr></table>`),
    ...['Dénomination ou raison sociale', 'Dénomination / Raison sociale', 'Raison sociale / Nom', 'Nom/Raison sociale', 'Nom ou raison sociale'].map((n) => `<table><tr><th>IFU</th><th>${n}</th></tr><tr><td>00012345X</td><td>Bits Genius</td></tr></table>`),
    `<p>IFU : 00012345X</p><p>Raison sociale : Bits Genius</p>${'<p>Texte du site.</p>'.repeat(60)}<p>Déclarer une cessation d’activité</p>`,
    '<p>IFU : 00012345X</p><p>Raison sociale : Bits Genius</p><div style="display:none"><div>Aucun résultat</div></div>',
    '{"IFU":"00012345X","RAISON_SOCIALE":"Bits Genius","DATE_CESSATION":"","TELEPHONE":"70123456"}',
    '{"companyName":"Bits Genius","idu":"00012345X"}',
    '<nav><a>Accueil</a></nav><h1>Direction générale des impôts</h1><h2>Résultat</h2><p>IFU : 00012345X<br>Nom / Raison sociale : Bits Genius<br>Adresse : Ouaga</p>',
  ]) assert.equal((await verifierBf({ ...FICHE, statut: null }, page)).statut, 'actif', page.slice(0, 160));
});

test('DT-067 : le statut lu doit être sur la fiche de l’entreprise', async () => {
  const lignes = (a: string, b: string) => `<table><tr><td>00012345X</td><td>Bits Genius</td><td>${a}</td></tr><tr><td>99999999Z</td><td>Autre Société</td><td>${b}</td></tr></table>`;
  assert.equal((await verifierBf({ ...FICHE, statut: 'Radiée' }, lignes('Radiée', 'Actif'))).statut, 'desactive');
  assert.equal((await verifierBf({ ...FICHE, statut: 'Radiée' }, lignes('Actif', 'Radiée'))).statut, 'non_disponible', 'radiation d’une autre entreprise');
});

test('DT-067 : « Statut : Radiée » lu avec sa rubrique ; le registre qui parle de radiation empêche la confirmation', async () => {
  const fiche = (etat: string) => `<table><tr><td>RCCM</td><td>BF-OUA-2016-M-0794</td></tr><tr><td>Raison sociale</td><td>Bits Genius</td></tr>${etat}</table>`;
  assert.equal((await verifierBf({ ...FICHE, statut: 'Radiée' }, '<p>IFU : 00012345X</p><p>Raison sociale : Bits Genius</p><p>Statut : Radiée</p>')).statut, 'desactive');
  const ia = { ...FICHE_REGISTRE_BF, statut: 'Radiée' };
  assert.equal((await impotsEtRegistre(PAGE_FICHE, { ...FICHE, statut: null }, fiche('<tr><td>Etat</td><td>Radiée</td></tr>'), ia)).statut, 'desactive');
  assert.equal((await impotsEtRegistre(PAGE_FICHE, { ...FICHE, statut: null }, `${fiche('')}<h3>Situation</h3><p>Radiée</p>`, ia)).statut, 'non_disponible');
});

test('DT-067 : radiation près d’une fiche non reconnue : le registre ne rattrape pas ; radiation d’une autre ligne : sans effet', async () => {
  const lignes = (nom: string) => `<table><tr><td>BF-OUA-2016-M-0794</td><td>${nom}</td><td>Actif</td></tr><tr><td>BF-OUA-2017-M-0111</td><td>Autre</td><td>Radiée</td></tr></table>`;
  const impots = '<p>IFU : 00012345X</p><p>Raison sociale : Bits Genius (BG)</p><p>Etat : Radiée</p>';
  assert.equal((await impotsEtRegistre(impots, { ...FICHE, statut: 'Radiée' }, PAGE_REGISTRE_BF, FICHE_REGISTRE_BF)).statut, 'non_disponible');
  assert.deepEqual(await impotsEtRegistre(PAGE_FICHE, { ...FICHE, statut: null }, lignes('Bits Genius'), FICHE_REGISTRE_BF), { statut: 'actif', registreConfirme: true });
  assert.ok(denominationsConcordent('A.B. Conseil', 'A B CONSEIL'));
});

test('DT-067 : nom avec apostrophe et mot de fin d’activité ; IDU avec son RCCM ; NIF tout en chiffres', async () => {
  const nom = 'Cabinet d’Audit et de Liquidation';
  assert.equal((await verifierBf({ ...FICHE, denomination: nom, statut: null }, `<p>IFU : 00012345X</p><p>Raison sociale : ${nom}</p>`, nom)).statut, 'actif');
  assert.ok(ficheOfficielle(`<table><tr><td>IDU:</td><td>${IDU}</td></tr><tr><td>Denomination sociale:</td><td>Bits Genius</td></tr><tr><td>RCCM:</td><td>CI-ABJ-2002-B-12345</td></tr></table>`, 'CI20020000094T', 'Bits Genius'));
  assert.ok(ficheOfficielle('{"ID":48213,"NIF":"94321","RAISON_SOCIALE":"Bits Genius","date_creation":"2019-03-12"}', '94321', 'Bits Genius'));
  assert.ok(ficheOfficielle('{"NINEA":"338892001","RAISON_SOCIALE":"Bits Genius","telephone":"338892002"}', '338892001', 'Bits Genius'));
  assert.equal(ficheOfficielle('{"ID":94,"NIF":"1940","RAISON_SOCIALE":"Bits Genius"}', '94', 'Bits Genius'), null);
});

test('DT-067 : registre : mêmes contrôles', async () => {
  const cas = async (page: string) => (await verifierNiger({ denomination: 'Sahel Mining', rccm: NUMERO_NE }, { ...FICHE_NE, statut: null }, page)).statut;
  assert.equal(await cas(`<table><tr><td>AUTRE SA</td><td>${NUMERO_NE}</td></tr><tr><td>SAHEL MINING SARL</td><td>NE-NIM-01-2021-B12-09999</td></tr></table>`), 'non_disponible');
  assert.equal(await cas(`<table><tr><td>SAHEL MINING SARL DISTRIBUTION</td><td>${NUMERO_NE}</td></tr></table>`), 'non_disponible');
  assert.equal(await cas(`<table><tr><td>SAHEL MINING SARL</td><td>${NUMERO_NE}9</td></tr></table>`), 'non_disponible');
  assert.equal(await cas(`<table><tr><td>SAHEL MINING SARL</td><td>${NUMERO_NE}</td><td>Immatriculée</td></tr></table>`), 'registre_actif');
});

test('DT-067 : de bout en bout : fiches mêlées, rien n’est certifié ni enregistré comme tel', async () => {
  for (const page of [LIGNES_MELEES, SECTIONS_MELEES]) {
    const ifuEnLigne = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel(page, []), routeur: creerRouteurDeTest([FICHE]).deps, recherche: null });
    const [ecrits, pays]: [{ certifiee: boolean }[], string[]] = [[], []];
    const d = await certifierEtEnregistrerStructure({ ...STRUCTURE, paysDeclare: 'BF' }, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne, persistance: {
      enregistrerVerification: async (_id: string, v: { certifiee: boolean }) => { ecrits.push(v); },
      commiterTariffCountry: async (_id: string, p: string) => { pays.push(p); },
    } });
    assert.equal(d.statut, 'en_attente');
    assert.ok(ecrits.every((e) => !e.certifiee), 'jamais enregistrée comme certifiée');
    assert.deepEqual(pays, [], 'tarif non figé');
  }
});
