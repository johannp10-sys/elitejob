import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import {
  analyserNumeroRccm,
  certifierEntreprise,
  certifierEtEnregistrerEntreprise,
  denominationsConcordent,
  dirigeantCorrespondant,
  evaluerDossier,
  interpreterIfu,
  interpreterRccm,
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
const enLigne = (statut: 'actif' | 'desactive' | 'non_disponible'): VerificateurIfuEnLigne => ({ verifier: async () => statut });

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
  assert.equal((await certifierEntreprise(DOSSIER, { routeur: lire().deps })).statut, 'en_attente');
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
  await certifierEtEnregistrerEntreprise(DOSSIER, { routeur: creerRouteurDeTest([RCCM, IFU]).deps, persistance });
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
