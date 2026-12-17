import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CARACTERES_CV_MAX,
  creerExtracteurTexteCv,
  extraireTexteCv,
  PAGES_CV_MAX,
  TelechargementCvImpossibleError,
  telechargerDocumentParDefaut,
} from './extracteur-cv';
import { creerLecteurCvIA } from './cv';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import { DOC_ANCIEN, docxAvecTexte, JPEG_MINIMAL, pdfAvecTexte } from '../../../test-support/fichiers-de-test';

test('PDF : texte de toutes les pages, dans l\'ordre', async () => {
  const texte = await extraireTexteCv(
    pdfAvecTexte([
      ['Safiatou OUEDRAOGO', 'safi@exemple.test'],
      ['Experience : Ingenieure BTP (2018-2024)'],
    ])
  );
  assert.match(texte, /Safiatou OUEDRAOGO/);
  assert.match(texte, /safi@exemple\.test/);
  assert.match(texte, /Ingenieure BTP \(2018-2024\)/);
  assert.ok(texte.indexOf('OUEDRAOGO') < texte.indexOf('Ingenieure'));
});

test('PDF : seules les premières pages sont lues', async () => {
  const pages = Array.from({ length: PAGES_CV_MAX + 2 }, (_, i) => [`PAGE-${i + 1}-FIN`]);
  const texte = await extraireTexteCv(pdfAvecTexte(pages));
  assert.match(texte, new RegExp(`PAGE-${PAGES_CV_MAX}-FIN`));
  assert.doesNotMatch(texte, new RegExp(`PAGE-${PAGES_CV_MAX + 1}-FIN`));
});

test('Word .docx : texte des paragraphes, accents compris', async () => {
  const texte = await extraireTexteCv(await docxAvecTexte(['Aïssata Koné épouse Traoré', 'Tél : +226 70 00 00 00']));
  assert.match(texte, /Aïssata Koné épouse Traoré/);
  assert.match(texte, /\+226 70 00 00 00/);
});

test('texte limité en longueur, espaces normalisés', async () => {
  const long = 'mot '.repeat(CARACTERES_CV_MAX);
  const texte = await extraireTexteCv(await docxAvecTexte([long, 'a   \t b']));
  assert.equal(texte.length, CARACTERES_CV_MAX);
  assert.doesNotMatch(texte, / {2}/);
});

test('ancien Word, image, PDF abîmé : texte vide (le niveau 1 demande un CV lisible)', async () => {
  assert.equal(await extraireTexteCv(DOC_ANCIEN), '');
  assert.equal(await extraireTexteCv(JPEG_MINIMAL), '');
  assert.equal(await extraireTexteCv(new TextEncoder().encode('%PDF-1.4\nabîmé')), '');
  assert.equal(await extraireTexteCv(pdfAvecTexte([[]])), '', 'PDF sans texte (scanné)');
});

test('lecteur de CV : le texte extrait du PDF part au routeur ; CV sans texte = illisible, sans appel IA', async () => {
  const pdf = pdfAvecTexte([['Jean KOUASSI', 'jean@exemple.test']]);
  const routeur = creerRouteurDeTest([JSON.stringify({ lisible: true, nomComplet: 'Jean KOUASSI', email: 'jean@exemple.test', telephones: [], fautes: [] })]);
  const extracteur = creerExtracteurTexteCv(async () => pdf);
  const l = await creerLecteurCvIA('cand-1', extracteur, routeur.deps).lire({ type: 'cv', url: 'https://x.test/cv' });
  assert.equal(l.lisible, true);
  assert.equal(l.nomComplet, 'Jean KOUASSI');
  assert.equal(routeur.appels.length, 1);
  assert.match(JSON.stringify(routeur.appels[0]), /jean@exemple\.test/);

  const vide = creerRouteurDeTest([]);
  const l2 = await creerLecteurCvIA('cand-1', creerExtracteurTexteCv(async () => DOC_ANCIEN), vide.deps).lire({ type: 'cv', url: 'https://x.test/cv' });
  assert.equal(l2.lisible, false);
  assert.equal(vide.appels.length, 0);
});

test('téléchargement : lien non sécurisé ou injoignable → erreur « à réessayer »', async () => {
  await assert.rejects(() => telechargerDocumentParDefaut({ type: 'cv', url: 'http://exemple.test/cv.pdf' }), TelechargementCvImpossibleError);
  await assert.rejects(() => telechargerDocumentParDefaut({ type: 'cv', url: 'pas une adresse' }), TelechargementCvImpossibleError);
  await assert.rejects(
    () => telechargerDocumentParDefaut({ type: 'cv', url: 'https://x.test/cv', chemin: '../hors-espace' }),
    TelechargementCvImpossibleError
  );
});

test('un CV déposé ne se lit que pour son propriétaire', async () => {
  const proprietaire = '0b6f8c1e-3f7a-4d2b-9c1e-5a6b7c8d9e0f';
  const autre = '1c7a9d2f-4a8b-4e3c-8d2f-6b7c8d9e0f1a';
  const chemin = `${proprietaire}/cv/2d8b0e3a-5b9c-4f4d-9e3a-7c8d9e0f1a2b.pdf`;
  const pdf = pdfAvecTexte([['Jean KOUASSI']]);
  const routeur = creerRouteurDeTest([JSON.stringify({ lisible: true, nomComplet: 'Jean KOUASSI', telephones: [], fautes: [] })]);
  await assert.rejects(
    () => creerLecteurCvIA(autre, creerExtracteurTexteCv(async () => pdf), routeur.deps).lire({ type: 'cv', url: 'https://x.test', chemin }),
    /n'appartient pas/
  );
  assert.equal(routeur.appels.length, 0);
  const l = await creerLecteurCvIA(proprietaire, creerExtracteurTexteCv(async () => pdf), routeur.deps).lire({ type: 'cv', url: 'https://x.test', chemin });
  assert.equal(l.lisible, true);
});
