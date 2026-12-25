import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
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
  interpreterRccm,
  creerVerificateurIfuOfficiel,
  domaineGouvernemental,
  formulaireDeVerification,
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
const IFU = { lisible: true, numero: '00012345X', denomination: 'Bits Genius', radie: false, suspicionFalsification: false, motif: null };
const DOSSIER = {
  entrepriseId: 'e1',
  denominationDeclaree: 'Société Bits Genius',
  rccmUrl: 'https://exemple.test/rccm.jpg',
  ifuUrl: 'https://exemple.test/ifu.jpg',
  recruteur: { nom: 'OUEDRAOGO', prenoms: 'Awa' },
};
const enLigne = (statut: StatutIfuEnLigne): VerificateurIfuEnLigne => ({ verifier: async () => statut });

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
    interpreterIfu({ ...IFU, denomination: 'Autre Société', radie: true })
  );
  assert.equal(d.statut, 'a_corriger');
  assert.deepEqual(d.motifs, [
    'Extrait RCCM douteux : cachet flou',
    "L'attestation indique un IFU radié ou suspendu",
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
  assert.equal(nc.statut, 'a_corriger');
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
  const verif: VerificateurIfuEnLigne = { verifier: async (_p, _i, c) => { contexte = c; return 'actif'; } };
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
  const ia = creerRouteurDeTest([{ trouve: true, numeroAffiche: '00012345 X', denomination: 'BITS GENIUS SARL', actif: true }]);
  const v = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>IFU : 00012345 X — BITS GENIUS SARL — Actif</p>', envois), routeur: ia.deps, recherche: null });
  assert.equal(await v.verifier('BF', '00012345X', { denomination: 'Bits Genius' }), 'actif');
  assert.equal(envois[1].corps, '_token=abc&numero_ifu=00012345X');
  assert.deepEqual(envois[1].cookies, ['session=s1']);
  assert.deepEqual(ia.consentementsLus, [], 'aucune donnée de candidat');

  // La page ne montre pas le numéro : l'IA n'est pas crue.
  const menteuse = creerRouteurDeTest([{ trouve: true, numeroAffiche: '00012345X', denomination: 'Bits Genius', actif: true }]);
  const v2 = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>Bienvenue</p>', []), routeur: menteuse.deps, recherche: null });
  assert.equal(await v2.verifier('BF', '00012345X', {}), 'non_disponible');

  // Autre entreprise sous ce numéro, ou aucun contribuable : non confirmé.
  const autre = creerRouteurDeTest([{ trouve: true, numeroAffiche: '00012345X', denomination: 'Autre Société', actif: true }]);
  const v3 = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>00012345X Autre Société</p>', []), routeur: autre.deps, recherche: null });
  assert.equal(await v3.verifier('BF', '00012345X', { denomination: 'Bits Genius' }), 'non_confirme');
  const aucun = creerRouteurDeTest([{ trouve: false, numeroAffiche: null, denomination: null, actif: null }]);
  const v4 = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>Aucun contribuable</p>', []), routeur: aucun.deps, recherche: null });
  assert.equal(await v4.verifier('BF', '00012345X', {}), 'non_confirme');

  // Radié : désactivé.
  const radie = creerRouteurDeTest([{ trouve: true, numeroAffiche: '00012345X', denomination: 'Bits Genius', actif: false }]);
  const v5 = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>00012345X Bits Genius Radié</p>', []), routeur: radie.deps, recherche: null });
  assert.equal(await v5.verifier('BF', '00012345X', {}), 'desactive');
});

test('#6 : lien imprimé hors des sites officiels ignoré ; pays sans page ni recherche = sans service', async () => {
  const envois: { url: string }[] = [];
  const ia = creerRouteurDeTest([{ trouve: true, numeroAffiche: '00012345X', denomination: 'Bits Genius', actif: true }]);
  const v = creerVerificateurIfuOfficiel({ services: SERVICES_BF, requeteur: siteOfficiel('<p>00012345X Bits Genius</p>', envois), routeur: ia.deps, recherche: null });
  assert.equal(await v.verifier('BF', '00012345X', { denomination: 'Bits Genius', lienVerification: 'https://pirate.test/ifu' }), 'actif');
  assert.ok(!envois.some((e) => e.url.startsWith('https://pirate.test')));

  const vide = creerVerificateurIfuOfficiel({ services: async () => [], requeteur: siteOfficiel('', []), routeur: ia.deps, recherche: null });
  assert.equal(await vide.verifier('NE', '123456', {}), 'sans_service');
});

test('#6 : lien imprimé : seulement sous une page de vérification connue, jamais une autre page gouvernementale', async () => {
  const fiche = { trouve: true, numeroAffiche: '00012345X', denomination: 'Bits Genius', actif: true };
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
    return { statut: await v.verifier('BF', '00012345X', { denomination: 'Bits Genius', lienVerification: lien }), lu: vus.includes(lien) };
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
      services, recherche: null, routeur: creerRouteurDeTest([{ trouve: true, numeroAffiche: '1234567', denomination: 'MA SOCIETE', actif: true }]).deps,
      requeteur: async (url) => { vus.push(url); throw new Error('panne'); },
    });
    assert.equal(await v.verifier('SN', '1234567', { denomination: 'Ma Société', lienVerification: lien }), 'non_disponible');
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
    routeur: creerRouteurDeTest([{ trouve: null, numeroAffiche: null, denomination: null, actif: null }]).deps,
  });
  assert.equal(await v.verifier('NE', '123456', {}), 'non_disponible');
  assert.deepEqual(ajoutes, ['dgi.gouv.ne https://dgi.gouv.ne/verifier']);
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
    assert.deepEqual(r.rows.map((x) => x.pays), ['BF', 'CI', 'ML', 'SN']);
    assert.equal(r.rows[2].url_verification, 'https://www.dgi.gouv.ml/nif', 'Mali : portail NIF de la DGI (21/12/2026)');
    const registre = await db.query<{ pays: string; domaine: string }>(
      `select pays, domaine from services_officiels where type = 'registre_entreprises' and actif`);
    assert.deepEqual(registre.rows, [{ pays: 'NE', domaine: 'rccm.ohada.org' }]);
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
    ifuEnLigne: { verifier: async (pays, ifu) => { verifies.push({ pays, ifu }); return 'actif'; } },
  });
  assert.equal(d.statut, 'certifiee');
  assert.equal(d.pays, 'SN', 'pays déclaré à l’inscription');
  assert.deepEqual(r.taches, ['analyse-ifu'], 'aucune lecture de RCCM');
  assert.deepEqual(verifies, [{ pays: 'SN', ifu: '00012345X' }]);
  assert.equal((await certifierStructure(STRUCTURE, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: enLigne('non_confirme') })).statut, 'a_corriger');
  assert.equal((await certifierStructure(STRUCTURE, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: verificateurIfuNonBranche })).statut, 'en_attente');
});

test('#6 (DT-059) : IFU radié, douteux, d’un autre nom ou manquant -> à corriger ; panne IA -> en attente', async () => {
  const essai = (ifu: unknown) => certifierStructure(STRUCTURE, { routeur: creerRouteurDeTest([ifu]).deps, ifuEnLigne: enLigne('actif') });
  assert.equal((await essai({ ...IFU, radie: true })).statut, 'a_corriger');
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
const FICHE_NE = { trouve: true, denomination: 'SAHEL MINING SARL', numeroRccm: NUMERO_NE, actif: true };

async function verifierNiger(contexte: { denomination?: string; rccm?: string }, reponse: Record<string, unknown> = FICHE_NE, page = LIGNE_NE) {
  const envois: string[] = [];
  const ia = creerRouteurDeTest([reponse]);
  const v = creerVerificateurIfuOfficiel({ services: SERVICES_NE, requeteur: registreOhada(page, envois), routeur: ia.deps, recherche: null });
  return { statut: await v.verifier('NE', '123456789', contexte), envois, taches: ia.taches };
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

test('#6 : Niger : numéro non confirmé par l’OHADA, ou d’une autre entreprise : jamais certifiée', async () => {
  const dossier = { denomination: 'Sahel Mining', rccm: NUMERO_NE };
  const autreNumero = 'NE-NIM-01-2021-B12-09999';
  for (const [cas, reponse, page, attendu] of [
    ['même nom, autre numéro', { ...FICHE_NE, numeroRccm: autreNumero }, LIGNE_NE.replace(NUMERO_NE, autreNumero), 'non_disponible'],
    ['numéro inventé par l’IA', FICHE_NE, LIGNE_NE.replace(NUMERO_NE, autreNumero), 'non_disponible'],
    ['numéro d’une autre entreprise', { ...FICHE_NE, denomination: 'AUTRE SARL' }, LIGNE_NE.replace('SAHEL MINING', 'AUTRE'), 'registre_introuvable'],
    ['aucun résultat', { trouve: false, denomination: null, numeroRccm: null, actif: null }, 'Aucun résultat', 'registre_introuvable'],
    ['numéro plus long affiché', FICHE_NE, LIGNE_NE.replace(NUMERO_NE, `${NUMERO_NE}0`), 'non_disponible'],
    ['nom lu sur une autre ligne', FICHE_NE, `<td>AUTRE SARL</td><td>${NUMERO_NE}</td><td>Immatriculée</td>${'<td>divers mots</td>'.repeat(60)}<td>SAHEL MINING SARL</td>`, 'non_disponible'],
    ['état non dit', { ...FICHE_NE, actif: null }, LIGNE_NE, 'non_disponible'],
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
  assert.match(ok.motifs[0], /Numéro RCCM confirmé/);
  for (const statut of ['registre_introuvable', 'rccm_manquant', 'non_disponible'] as const) {
    assert.equal((await certifier(statut)).statut, 'en_attente', statut);
  }
  assert.match((await certifier('rccm_manquant')).motifs[0], /numéro RCCM/);
});

// ------------------------------------------------- Point 35 (DT-064) : aucune certification sans preuve suffisante

const FICHE = { trouve: true, numeroAffiche: '00012345X', denomination: 'Bits Genius', actif: true };
const PAGE_FICHE = '<p>00012345X Bits Genius Actif</p>';
const verifierBf = (reponse: Record<string, unknown>, page = PAGE_FICHE, denomination: string | undefined = 'Bits Genius') =>
  creerVerificateurIfuOfficiel({
    services: SERVICES_BF, requeteur: siteOfficiel(page, []), routeur: creerRouteurDeTest([reponse]).deps, recherche: null,
  }).verifier('BF', '00012345X', { denomination });

for (const [cas, reponse, page] of [
  ['35.1 : dénomination absente', { ...FICHE, denomination: null }, PAGE_FICHE],
  ['35.1 : dénomination vide', { ...FICHE, denomination: '  ' }, PAGE_FICHE],
  ['35.2 : activité inconnue', { ...FICHE, actif: null }, PAGE_FICHE],
  ['35.2 : activité non booléenne', { ...FICHE, actif: 'oui' }, PAGE_FICHE],
  ['35.3 : numéro non affiché sur la fiche', { ...FICHE, numeroAffiche: null }, PAGE_FICHE],
  ['35.3 : numéro absent de la page', FICHE, '<p>Bits Genius Actif</p>'],
  ['35.3 : dénomination absente de la page', FICHE, '<p>00012345X Actif</p>'],
] as [string, Record<string, unknown>, string][]) {
  test(`${cas} : en attente, jamais certifiée`, async () => {
    assert.equal(await verifierBf(reponse, page), 'non_disponible');
  });
}

test('35.4 : numéro, nom et activité concordants : actif ; accents et casse sans effet', async () => {
  assert.equal(await verifierBf(FICHE), 'actif');
  assert.equal(await verifierBf({ ...FICHE, denomination: 'Société Bâtir' }, '<p>00012345X SOCIETE BATIR en règle</p>', 'Bâtir'), 'actif');
});

test('35.4 : nom de l’entreprise non transmis : rien à comparer, donc en attente', async () => {
  const v = creerVerificateurIfuOfficiel({
    services: SERVICES_BF, requeteur: siteOfficiel(PAGE_FICHE, []), routeur: creerRouteurDeTest([FICHE]).deps, recherche: null,
  });
  assert.equal(await v.verifier('BF', '00012345X', {}), 'non_disponible');
});

test('35.5 : radiée ou introuvable : à corriger', async () => {
  assert.equal(await verifierBf({ ...FICHE, actif: false }), 'desactive');
  assert.equal(await verifierBf({ trouve: false, numeroAffiche: null, denomination: null, actif: null }), 'non_confirme');
});

test('35.6, 35.7 : Niger, registre OHADA : certifiée seulement si l’immatriculation est dite en cours', async () => {
  const LIGNE = { trouve: true, denomination: 'SAHEL MINING SARL', numeroRccm: 'NE-NIM-01-2021-B12-01617' };
  const verifierNe = (actif: unknown) => creerVerificateurIfuOfficiel({
    services: SERVICES_NE, requeteur: registreOhada('SAHEL MINING SARL NE-NIM-01-2021-B12-01617', []),
    routeur: creerRouteurDeTest([{ ...LIGNE, actif }]).deps, recherche: null,
  }).verifier('NE', '123456789', { denomination: 'Sahel Mining', rccm: NUMERO_NE });
  assert.equal(await verifierNe(null), 'non_disponible');
  assert.equal(await verifierNe(true), 'registre_actif');
  assert.equal(await verifierNe(false), 'desactive');
});

test('Point 35 : le niveau de preuve distingue confirmation officielle et contrôle des documents', async () => {
  const certifier = (statut: StatutIfuEnLigne) =>
    certifierStructure(STRUCTURE, { routeur: creerRouteurDeTest([IFU]).deps, ifuEnLigne: enLigne(statut) });
  const fisc = await certifier('actif');
  assert.equal(fisc.niveauPreuve, 'administration_fiscale');
  assert.match(fisc.motifs[0], /confirmé par l'administration fiscale/i);
  const registre = await certifier('registre_actif');
  assert.equal(registre.niveauPreuve, 'registre_commerce');
  assert.match(registre.motifs[0], /numéro RCCM confirmé au registre/i);
  const injoignable = await certifier('non_disponible'); // 35.10
  assert.equal(injoignable.statut, 'en_attente');
  assert.equal(injoignable.niveauPreuve, 'documents');
  assert.match(injoignable.motifs[0], /confirmation officielle en attente/i);
});
