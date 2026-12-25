import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  affichables,
  libelleFil,
  produitsFil,
  associerFichiersAuxNumeros,
  libelleIndicateur,
  messagePaiementVerifie,
  statutCommande,
  codeValide,
  emailValide,
  formatDate,
  formatMontant,
  libellePalier,
  formatFichierCv,
  prixAnalyseMultiCv,
  etoiles,
  paquets,
  messageRetourPaiement,
  libelleProduit,
  sessionValide,
  telephoneInternational,
} from './espaces-outils.js';

test('montant en francs CFA avec espaces fines entre milliers', () => {
  assert.equal(formatMontant(16900), '16\u202f900 F CFA');
  assert.equal(formatMontant(1000000), '1\u202f000\u202f000 F CFA');
  assert.equal(formatMontant(900), '900 F CFA');
  assert.equal(formatMontant('abc'), '');
});

test('date courte en français, sans décalage horaire', () => {
  assert.equal(formatDate('2026-12-18T23:30:00Z'), '18/12/2026');
  assert.equal(formatDate(null), '');
  assert.equal(formatDate('pas une date'), '');
});

test('email et code à 6 chiffres', () => {
  assert.equal(emailValide(' a.b@exemple.bf '), true);
  assert.equal(emailValide('a@b'), false);
  assert.equal(codeValide('012345'), true);
  assert.equal(codeValide('12345'), false);
  assert.equal(codeValide('12a456'), false);
});

test('session utilisable seulement avec au moins une minute de marge', () => {
  const maintenant = Date.parse('2026-12-18T12:00:00Z');
  assert.equal(sessionValide({ jeton: 'x', expireLe: '2026-12-18T12:05:00Z' }, maintenant), true);
  assert.equal(sessionValide({ jeton: 'x', expireLe: '2026-12-18T12:00:30Z' }, maintenant), false);
  assert.equal(sessionValide(null, maintenant), false);
});

test('téléphone ramené au format international', () => {
  assert.equal(telephoneInternational('+226 70 00 00 00'), '+22670000000');
  assert.equal(telephoneInternational('70000000'), null);
});

test('libellés des produits et paliers, code brut si inconnu', () => {
  assert.equal(libelleProduit('abonnement_platinium'), 'Abonnement Platinium');
  assert.equal(libelleProduit('inconnu'), 'inconnu');
  assert.equal(libellePalier('or'), 'Or');
  assert.equal(libellePalier(null), 'Aucun');
});

test('format du CV d’après le nom du fichier', () => {
  assert.equal(formatFichierCv('Mon CV.PDF'), 'pdf');
  assert.equal(formatFichierCv('cv.docx'), 'docx');
  assert.equal(formatFichierCv('cv.doc'), null);
  assert.equal(formatFichierCv('photo.jpg'), null);
});

test('prix de l’analyse multi-CV lu dans les tranches : chaque CV au prix de sa tranche (DT-051)', () => {
  const tranches = [{ min: 1, max: 10, prixParCv: 500 }, { min: 11, max: 50, prixParCv: 400 }, { min: 51, max: null, prixParCv: 300 }];
  assert.equal(prixAnalyseMultiCv(tranches, 10), 5000);
  assert.equal(prixAnalyseMultiCv(tranches, 11), 5400);
  assert.equal(prixAnalyseMultiCv(tranches, 120), 42000);
  assert.equal(prixAnalyseMultiCv(tranches.slice(0, 2), 51), null);
  assert.equal(prixAnalyseMultiCv([], 3), null);
  assert.equal(prixAnalyseMultiCv(tranches, 0), null);
});

test('étoiles et paquets', () => {
  assert.deepEqual(etoiles(4), { pleines: '★★★★', vides: '★' });
  assert.deepEqual(etoiles(9), { pleines: '★★★★★', vides: '' });
  assert.deepEqual(paquets([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

test('Retour de la page de paiement : message de confirmation ou d’annulation', () => {
  assert.equal(messageRetourPaiement('?paiement=retour').type, 'succes');
  assert.match(messageRetourPaiement('?paiement=annule').texte, /commande est gardée/);
  assert.equal(messageRetourPaiement('?autre=1'), null);
  assert.equal(messageRetourPaiement(''), null);
});

test('interface 02 : forfait lisible, révélations restantes (Or, Platinium, épuisé, illimité, aucun)', async () => {
  const { libelleAbonnement, revelationsRestantes } = await import('./espaces-outils.js');
  assert.equal(libelleAbonnement('abonnement_or'), 'Or');
  assert.equal(libelleAbonnement('abonnement_platinium'), 'Platinium');
  assert.equal(libelleAbonnement(null), 'Aucun');
  assert.deepEqual(revelationsRestantes({ quota: 150, utilises: 3 }), { restantes: 147, illimite: false, quota: 150, utilises: 3 });
  assert.equal(revelationsRestantes({ quota: 50, utilises: 50 }).restantes, 0);
  assert.equal(revelationsRestantes({ quotaIllimite: true, utilises: 12 }).illimite, true);
  assert.equal(revelationsRestantes(null).restantes, 0);
});

test('interface 04 : marge de défilement = hauteur de l\'en-tête + 12 px', async () => {
  const { margeDefilement } = await import('./espaces-outils.js');
  assert.equal(margeDefilement(181.19), 194);
  assert.equal(margeDefilement(undefined), 12);
});

test('reprise multi-CV (M2) : numéros stables, fichiers déjà lus écartés, rattachement par nom', () => {
  const f = (name) => ({ name });
  const neufs = associerFichiersAuxNumeros([f('a.pdf'), f('b.pdf'), f('c.pdf')], 2);
  assert.deepEqual(neufs.aTraiter.map((x) => [x.numero, x.fichier.name]), [[1, 'a.pdf'], [2, 'b.pdf']]);
  assert.equal(neufs.enTrop, 1);
  // Reprise avec les mêmes fichiers dans un autre ordre : a.pdf lu, b.pdf rattaché au n°2 mais
  // non lu, n°3 jamais envoyé.
  const etat = { resultats: [{ nom: 'a.pdf' }], manquants: [{ numero: 2, nom: 'b.pdf' }, { numero: 3, nom: null }] };
  const r = associerFichiersAuxNumeros([f('c.pdf'), f('b.pdf'), f('a.pdf')], 3, etat);
  assert.deepEqual(r.aTraiter.map((x) => [x.numero, x.fichier.name]), [[2, 'b.pdf'], [3, 'c.pdf']]);
  assert.equal(r.dejaLus, 1);
  assert.equal(r.enTrop, 0);
});

test('F2 : message au retour de paiement selon le statut relu chez l’agrégateur', () => {
  assert.equal(messagePaiementVerifie('reussi').regle, true);
  // Service non livré, argent rendu en avoir : jamais « service actif ».
  const rendu = messagePaiementVerifie('reussi', 21900);
  assert.match(rendu.texte, /avoir/);
  assert.match(rendu.texte, /21.900/);
  assert.doesNotMatch(rendu.texte, /votre service est actif/);
  assert.equal(statutCommande({ statut: 'en_attente' }), 'À payer');
  assert.equal(statutCommande({ statut: 'reussi' }), 'Payée');
  assert.match(statutCommande({ statut: 'reussi', renduEnAvoir: 21900 }), /non activé.*21.900.*avoir/);
  assert.doesNotMatch(statutCommande({ statut: 'reussi', renduEnAvoir: 0 }), /avoir|Payée$/);
  const rienVerse = messagePaiementVerifie('reussi', 0);
  assert.match(rienVerse.texte, /pas activé/);
  assert.doesNotMatch(rienVerse.texte, /ajoutés/);
  assert.match(messagePaiementVerifie('en_attente').texte, /inutile de payer une seconde fois/);
  assert.equal(messagePaiementVerifie(null), null);
});

test('interface 01 : indicateurs de la console en français, période et « à ce jour » séparés', () => {
  assert.deepEqual(libelleIndicateur('paiements_reussis'), { libelle: 'Paiements reçus', portee: 'periode', simule: false });
  assert.deepEqual(libelleIndicateur('paiements_simules_en_attente'), { libelle: 'Paiements en attente (démonstration)', portee: 'a_date', simule: true });
  assert.equal(libelleIndicateur('avoirs_simules_en_cours').libelle, 'Avoirs disponibles (dette client, hors réservés) (démonstration)');
  assert.equal(libelleIndicateur('commandes_simulees_reglees_par_avoir').libelle, 'Commandes réglées par avoir (démonstration)');
  assert.equal(libelleIndicateur('anomalies_paiement_simulees').simule, true);
  assert.equal(libelleIndicateur('abonnements_expirant_7j').portee, 'a_date');
  assert.equal(libelleIndicateur('indicateur_inconnu').libelle, 'indicateur inconnu');
});

test('affichables : aucun « null » ni « undefined » ne s’affiche dans une zone remplie (recette 20/12/2026)', () => {
  const a = { nodeType: 1 };
  assert.deepEqual(affichables('Titre', null, a, undefined, false, 0, ''), ['Titre', a, 0]);
  assert.deepEqual(affichables(), []);
});

test('fil d’activité de la console : catégories, événements et produits en français (recette 20/12/2026)', () => {
  assert.equal(libelleFil('inscription'), 'Inscription');
  assert.equal(libelleFil('recruteur_inscrit'), 'Nouvelle entreprise');
  assert.equal(libelleFil('commande_reussi'), 'Paiement confirmé');
  assert.equal(libelleFil('commande_en_attente'), 'Commande en attente de paiement');
  assert.equal(libelleFil('abonnement_active'), 'Abonnement activé');
  assert.equal(libelleFil('code_inconnu_futur'), 'Code inconnu futur');
  assert.equal(libelleFil(null), '—');
  assert.equal(produitsFil('certif_entreprise, abonnement_or'), 'Certification de l\'entreprise, Abonnement Or');
  assert.equal(produitsFil(null), '—');
});
