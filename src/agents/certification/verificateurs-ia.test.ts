import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  creerVerificateurAttestationIA,
  creerVerificateurCasierIA,
  creerVerificateurCniIA,
  creerVerificateurDiplomeIA,
} from './verificateurs-ia';
import { verifierDiplome } from './agent-2-diplomes';
import { verifierExperience } from './agent-3-experience';
import { creerScoreurCompatibiliteIA } from '../matching/agent-10-matching/scoreur-deepseek';
import {
  ConsentementAnalyseIAAbsentError,
  AnalyseIAIndisponibleError,
  dependancesAgent22ParDefaut,
  type DependancesAgent22,
} from '../transversal/agent-22-deepseek';
import type { ParametresAppel } from '../transversal/agent-22-deepseek/client';
import type { Offre } from '../transversal/agent-21-supabase';

const DOC = { type: 'x', url: 'https://signed.test/doc.jpg' };
const MAINTENANT = () => new Date('2026-09-25T00:00:00Z');

function deps(reponse: unknown, consent = true): { deps: DependancesAgent22; appels: ParametresAppel[] } {
  const appels: ParametresAppel[] = [];
  return {
    appels,
    deps: {
      ...dependancesAgent22ParDefaut({}),
      consentement: { analyseIAAutorisee: async () => consent },
      appeler: async (p) => {
        appels.push(p);
        return { contenu: JSON.stringify(reponse), usage: { promptTokens: 1, completionTokens: 1 } };
      },
      journal: { enregistrer: () => undefined },
    },
  };
}

test('sans consentement branché : tous les vérificateurs refusent, aucun appel réseau', async () => {
  // deps par défaut : refus ; aucun fetch n'est possible car le refus précède l'appel.
  await assert.rejects(() => creerVerificateurCniIA('c').verifier(DOC), ConsentementAnalyseIAAbsentError);
  await assert.rejects(() => creerVerificateurDiplomeIA('c').verifier(DOC), ConsentementAnalyseIAAbsentError);
  await assert.rejects(() => creerVerificateurAttestationIA('c').verifier(DOC), ConsentementAnalyseIAAbsentError);
  await assert.rejects(() => creerVerificateurCasierIA('c').lireIdentite(DOC), ConsentementAnalyseIAAbsentError);
  await assert.rejects(() => creerVerificateurCasierIA('c').lireContenu(DOC), ConsentementAnalyseIAAbsentError);
});

test('document manquant : pas d\'appel IA, résultat non valide', async () => {
  const { deps: d, appels } = deps({});
  const vide = { type: 'x', url: '' };
  assert.equal((await creerVerificateurCniIA('c', d).verifier(vide)).valide, false);
  assert.equal((await creerVerificateurDiplomeIA('c', d).verifier(vide)).valide, false);
  assert.equal((await creerVerificateurAttestationIA('c', d).verifier(vide)).valide, false);
  assert.equal((await creerVerificateurCasierIA('c', d).lireIdentite(vide)).lisible, false);
  assert.equal((await creerVerificateurCasierIA('c', d).lireContenu(vide)).lisible, false);
  assert.equal(appels.length, 0);
});

test('CNI : valide, expirée, illisible, mauvais type, falsification', async () => {
  const cas: Array<[unknown, boolean, RegExp?]> = [
    [{ lisible: true, typeDocument: 'cni', dateExpiration: '2030-01-01', suspicionFalsification: false }, true],
    [{ lisible: true, typeDocument: 'passeport', dateExpiration: null, suspicionFalsification: false }, true],
    [{ lisible: true, typeDocument: 'cni', dateExpiration: '2020-01-01', suspicionFalsification: false }, false, /expirée/],
    [{ lisible: false, motif: 'flou' }, false, /flou/],
    [{ lisible: true, typeDocument: 'autre', suspicionFalsification: false }, false, /pièce d'identité/],
    [{ lisible: true, typeDocument: 'cni', suspicionFalsification: true, motif: 'police incohérente' }, false, /police/],
  ];
  for (const [reponse, valide, motif] of cas) {
    const r = await creerVerificateurCniIA('c', deps(reponse).deps, MAINTENANT).verifier(DOC);
    assert.equal(r.valide, valide, JSON.stringify(reponse));
    if (motif) assert.match(r.motif ?? '', motif);
  }
});

test('diplôme IA + Agent #2 réel : une date différente du CV → suspension corrigible (date)', async () => {
  const verificateur = creerVerificateurDiplomeIA(
    'c',
    deps({ lisible: true, dateDiplome: '2019-06-30', nomEtablissement: 'INP-HB', suspicionFalsification: false }).deps
  );

  const resultat = await verifierDiplome(DOC, { dateDiplomeDeclaree: new Date('2021-06-30') }, verificateur);
  assert.equal(resultat.statut, 'suspendu');
  assert.equal(resultat.corrigible, true);
  assert.equal(resultat.champCorrige, 'date');

  const coherent = await verifierDiplome(DOC, { dateDiplomeDeclaree: new Date('2019-06-15') }, verificateur);
  assert.equal(coherent.statut, 'valide');
});

test('diplôme IA : établissement mal orthographié → corrigible (nom_etablissement) ; falsification → non corrigible', async () => {
  const orthographe = creerVerificateurDiplomeIA(
    'c', deps({ lisible: true, dateDiplome: null, nomEtablissement: 'Institut National Polytechnique' }).deps
  );
  const r1 = await verifierDiplome(DOC, { nomEtablissementDeclare: 'Institut Polytechnique National' }, orthographe);
  assert.equal(r1.corrigible, true);
  assert.equal(r1.champCorrige, 'nom_etablissement');

  const faux = creerVerificateurDiplomeIA('c', deps({ lisible: true, suspicionFalsification: true, motif: 'retouche' }).deps);
  const r2 = await verifierDiplome(DOC, {}, faux);
  assert.equal(r2.statut, 'suspendu');
  assert.equal(r2.corrigible, false);
});

test('attestation IA + Agent #3 réel : le pays de l\'employeur devient une proposition source "attestation"', async () => {
  const verificateur = creerVerificateurAttestationIA(
    'c', deps({ lisible: true, dateDebut: '2018-01-01', dateFin: '2022-06-30', nomEntreprise: 'Bouygues', lieu: 'Abidjan', paysEmployeur: 'CI' }).deps
  );
  const r = await verifierExperience(DOC, { dateDebutDeclaree: new Date('2018-01-10') }, verificateur);
  assert.equal(r.statut, 'valide');
  assert.deepEqual(r.propositionTariffCountry, { pays: 'CI', source: 'attestation' });

  const inconnu = creerVerificateurAttestationIA('c', deps({ lisible: true, paysEmployeur: 'FR' }).deps);
  const r2 = await verifierExperience(DOC, {}, inconnu);
  assert.equal(r2.propositionTariffCountry, undefined);
});

test('casier IA (DT-014) : lecture d\'identité — un prompt qui ne demande jamais le contenu', async () => {
  const { deps: d, appels } = deps({
    lisible: true, nom: 'KOUASSI', prenoms: 'Jean Marc', dateNaissance: '1990-04-12',
    lieuNaissance: 'Abidjan', suspicionFalsification: false,
  });
  const lecture = await creerVerificateurCasierIA('c', d).lireIdentite(DOC);

  assert.equal(lecture.lisible, true);
  assert.deepEqual(lecture.identite, {
    nom: 'KOUASSI', prenoms: 'Jean Marc', dateNaissance: new Date('1990-04-12T00:00:00Z'),
    lieuNaissance: 'Abidjan',
  });
  const prompt = appels[0].messages[0].content as string;
  assert.match(prompt, /UNIQUEMENT pour en extraire l'identité/);
  assert.doesNotMatch(prompt, /mentionAuCasier/);
});

test('casier IA (DT-013) : lecture du contenu — mention, vierge, ou réponse ambiguë = non concluante', async () => {
  assert.deepEqual(
    await creerVerificateurCasierIA('c', deps({ lisible: true, mentionAuCasier: true }).deps).lireContenu(DOC),
    { lisible: true, mentionAuCasier: true }
  );
  assert.deepEqual(
    await creerVerificateurCasierIA('c', deps({ lisible: true, mentionAuCasier: false }).deps).lireContenu(DOC),
    { lisible: true, mentionAuCasier: false }
  );
  // champ absent : jamais interprété comme « vierge »
  assert.equal((await creerVerificateurCasierIA('c', deps({ lisible: true }).deps).lireContenu(DOC)).lisible, false);
  assert.equal((await creerVerificateurCasierIA('c', deps({ lisible: false }).deps).lireContenu(DOC)).lisible, false);
});

const OFFRE: Offre = {
  id: 'o', source: 'agent_24', entrepriseId: null, nomEntrepriseExterne: 'ACME', titre: 'Ingénieur',
  secteur: 'Génie civil', typeContrat: 'CDI', pays: 'CI', localisation: 'Abidjan',
  description: 'Chantier routier', statut: 'active', lienExterne: null, dateLimiteSoumission: null,
};
const CANDIDAT = { candidatId: 'candidat-identifiant-secret', competences: ['béton'], niveauSeniorite: 'senior', scoreProfil: 80 };

test('scoreur IA : entier borné 0-100, et l\'identifiant du candidat n\'est jamais envoyé à l\'IA', async () => {
  for (const [brut, attendu] of [[87.6, 88], [150, 100], [-5, 0]] as const) {
    const { deps: d, appels } = deps({ score: brut });
    assert.equal(await creerScoreurCompatibiliteIA(d).scorer(OFFRE, CANDIDAT), attendu);
    assert.ok(!JSON.stringify(appels).includes('candidat-identifiant-secret'), 'profil anonyme envoyé à l\'IA');
  }
});

test('scoreur IA : score invalide → erreur ; sans consentement → refus', async () => {
  await assert.rejects(() => creerScoreurCompatibiliteIA(deps({ score: 'beaucoup' }).deps).scorer(OFFRE, CANDIDAT), AnalyseIAIndisponibleError);
  await assert.rejects(() => creerScoreurCompatibiliteIA(deps({ score: 50 }, false).deps).scorer(OFFRE, CANDIDAT), ConsentementAnalyseIAAbsentError);
  await assert.rejects(() => creerScoreurCompatibiliteIA().scorer(OFFRE, CANDIDAT), ConsentementAnalyseIAAbsentError);
});
