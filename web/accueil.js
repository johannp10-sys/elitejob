// Page d'accueil du site pour ordinateur : recherche d'offres (9 affichées, puis « afficher plus »),
// avis publiés, pays du pied de page et aide en ligne. Tout est lu en base par l'API publique (sans connexion) : aucun
// pays, secteur, prix ni chiffre écrit en dur, aucun avis inventé, aucune détection par l'adresse IP.
import { afficherMessage, appeler, element } from './espaces-outils.js';
import { installerChat } from './chat-aide.js';
import { blocAvisPublies } from './avis.js';
import { carteOffre, chargerReferentiel, chercherOffres, compte, remplirChoix } from './offres-publiques.js';

const $ = (id) => document.getElementById(id);
let referentiel = { pays: [], secteurs: [], typesContrat: [], nomsPays: {} };
let dernieres = [];
let affichees = 9;

function filtres() {
  return { recherche: $('q').value.trim(), pays: $('pays').value, secteur: $('secteur').value, typeContrat: $('contrat').value, limite: 50 };
}

function afficherOffres() {
  const lieu = $('lieu').value;
  const visibles = lieu ? dernieres.filter((o) => o.localisation === lieu) : dernieres;
  $('liste-offres').replaceChildren(...visibles.slice(0, affichees).map((o) => carteOffre(o, referentiel.nomsPays)));
  if (visibles.length === 0) {
    $('liste-offres').append(element('p', { classe: 'vide' }, 'Aucune offre ne correspond pour l’instant. Essayez un autre mot ou un autre pays.'));
  }
  if (visibles.length > affichees) {
    const plus = element('button', { type: 'button', classe: 'action secondaire voir-plus' }, `Afficher plus d’offres (${visibles.length - affichees} de plus)`);
    plus.addEventListener('click', () => {
      affichees += 9;
      afficherOffres();
    });
    $('liste-offres').append(plus);
  }
}

async function rechercher() {
  affichees = 9;
  $('nombre').textContent = 'Recherche en cours…';
  const r = await chercherOffres(filtres());
  afficherMessage($('message'), r.erreur ?? '');
  dernieres = r.offres;
  const villes = [...new Set(dernieres.map((o) => o.localisation).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const lieu = $('lieu').value;
  remplirChoix($('lieu'), villes.map((v) => ({ valeur: v, libelle: v })), 'Toutes les villes');
  if (villes.includes(lieu)) $('lieu').value = lieu;
  $('nombre').textContent = r.erreur ? '' : `${compte(r.total, 'offre')} en ligne`;
  afficherOffres();
  return r;
}

async function avis() {
  const r = await appeler('connexion/avis');
  if (!r.ok || !r.corps?.nombre) return;
  $('avis-publies').replaceChildren(blocAvisPublies(r.corps));
  $('avis').hidden = false;
}

async function demarrer() {
  installerChat(null);
  referentiel = await chargerReferentiel();
  remplirChoix($('pays'), referentiel.pays.map((p) => ({ valeur: p.code, libelle: p.nom })), 'Tous les pays');
  remplirChoix($('secteur'), referentiel.secteurs.map((s) => ({ valeur: s, libelle: s })), 'Tous les secteurs');
  remplirChoix($('contrat'), referentiel.typesContrat.map((s) => ({ valeur: s, libelle: s })), 'Tous les contrats');
  $('pied-pays').textContent = referentiel.pays.map((p) => p.nom).join(' · ');

  $('recherche').addEventListener('submit', (e) => {
    e.preventDefault();
    rechercher();
    $('offres').scrollIntoView({ behavior: 'smooth' });
  });
  for (const id of ['pays', 'secteur', 'contrat']) $(id).addEventListener('change', rechercher);
  $('lieu').addEventListener('change', () => {
    affichees = 9;
    afficherOffres();
  });
  $('effacer').addEventListener('click', () => {
    for (const id of ['q', 'pays', 'secteur', 'contrat', 'lieu']) $(id).value = '';
    rechercher();
  });

  await Promise.all([rechercher(), avis()]);
}

demarrer();
