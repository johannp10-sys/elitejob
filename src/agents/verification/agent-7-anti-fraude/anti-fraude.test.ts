import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import { creerFiltreCommentaireAntiFraude, detecterContact, filtrerCommentaireRecruteur } from '.';

const PROPRE = { contact: false, inapproprie: false, demandeArgent: false, confiance: 0.95 };

test('#7 : contacts évidents et déguisés bloqués par le code', () => {
  const cas: [string, string][] = [
    ['Appelez le 07 08 09 10 11', 'telephone'],
    ['tel +225.07.08.09.10.11', 'telephone'],
    ['zéro sept zéro huit zéro neuf un deux', 'telephone'],
    ['écrivez à rh@societe.ci', 'email'],
    ['rh arobase societe point com', 'email'],
    ['rh (at) societe (dot) com', 'email'],
    ['voir www.societe.com', 'lien'],
    ['societe . ci pour postuler', 'lien'],
    ['ajoutez-moi sur WhatsApp', 'reseau_social'],
    ['w h a t s a p p svp', 'reseau_social'],
    ['suivez @recruteur_abj', 'reseau_social'],
    ['envoyez-moi votre CV', 'invitation_contact'],
    ['mon numéro est dans mon profil', 'invitation_contact'],
    ['discutons en privé', 'invitation_contact'],
  ];
  for (const [texte, motif] of cas) {
    assert.ok(detecterContact(texte).includes(motif as never), `${texte} -> ${motif} (${detecterContact(texte)})`);
  }
});

test('#7 : un commentaire professionnel normal ne déclenche rien côté code', () => {
  for (const texte of [
    'Très beau parcours, votre expérience 2019-2021 chez un opérateur télécom nous intéresse.',
    'Profil solide : 5 ans de conduite de travaux, AutoCAD maîtrisé.',
    'Votre profil correspond à notre besoin pour un poste en 2025 ou 2026.',
    'Nous recherchons un signal fort en gestion de projet ; zoom sur vos compétences en BTP.',
    'Expérience de 12 mois puis 24 mois, très bien.',
  ]) {
    assert.deepEqual(detecterContact(texte), [], texte);
  }
});

test('#7 : bloqué par le code sans appel IA', async () => {
  const routeur = creerRouteurDeTest([PROPRE]);
  const d = await filtrerCommentaireRecruteur('Contactez-moi au 70 12 34 56', routeur.deps);
  assert.equal(d.statut, 'bloque');
  assert.equal(routeur.appels.length, 0);
  assert.equal((await filtrerCommentaireRecruteur('x'.repeat(1001), routeur.deps)).statut, 'bloque');
});

test('#7 : texte propre et IA sûre -> ok ; IA voit un contact déguisé ou un propos déplacé -> bloqué', async () => {
  const ok = creerRouteurDeTest([PROPRE]);
  assert.deepEqual(await filtrerCommentaireRecruteur('Très beau profil.', ok.deps), { statut: 'ok', motifs: [] });
  assert.deepEqual(ok.taches, ['filtre-commentaire']);
  assert.deepEqual(ok.consentementsLus, [], 'aucune donnée de candidat envoyée');
  assert.equal(ok.journal[0].agent, '#7');

  const contact = creerRouteurDeTest([{ ...PROPRE, contact: true }]);
  assert.equal((await filtrerCommentaireRecruteur('Passez nous voir à Cocody.', contact.deps)).statut, 'bloque');

  const deplace = creerRouteurDeTest([{ ...PROPRE, inapproprie: true, demandeArgent: true }]);
  assert.deepEqual(await filtrerCommentaireRecruteur('…', deplace.deps), {
    statut: 'bloque',
    motifs: ['propos_inappropries', 'demande_argent'],
  });
});

test('#7 : doute, panne ou route absente -> relecture humaine, jamais ok par défaut', async () => {
  const doute = creerRouteurDeTest([{ ...PROPRE, confiance: 0.5 }]);
  assert.equal((await filtrerCommentaireRecruteur('Bon profil.', doute.deps)).statut, 'en_attente_validation');

  const panne = creerRouteurDeTest([new Error('panne'), new Error('panne')]);
  assert.deepEqual(await filtrerCommentaireRecruteur('Bon profil.', panne.deps), {
    statut: 'en_attente_validation',
    motifs: ['analyse_indisponible'],
  });

  const sansRoute = creerRouteurDeTest([PROPRE], { route: () => null });
  assert.equal((await filtrerCommentaireRecruteur('Bon profil.', sansRoute.deps)).statut, 'en_attente_validation');

  const inexploitable = creerRouteurDeTest([{ contact: false }, { contact: false }]);
  assert.equal((await filtrerCommentaireRecruteur('Bon profil.', inexploitable.deps)).statut, 'en_attente_validation');
});

test('#7 : le filtre branché dans #12 rend le statut seul', async () => {
  const filtre = creerFiltreCommentaireAntiFraude(creerRouteurDeTest([PROPRE]).deps);
  assert.deepEqual(await filtre.filtrer('Très bon profil.'), { statut: 'ok' });
});
