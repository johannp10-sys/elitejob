// Page d'accueil du site pour ordinateur : recherche d'offres, niveaux de certification, services,
// avis publiés et aide en ligne. Tout est lu en base par l'API publique (sans connexion) : aucun
// pays, secteur, prix ni chiffre écrit en dur, aucun avis inventé, aucune détection par l'adresse IP.
import { afficherMessage, appeler, element } from './espaces-outils.js';
import { installerChat } from './chat-aide.js';
import { blocAvisPublies } from './avis.js';
import { carteOffre, chargerReferentiel, chercherOffres, compte, remplirChoix } from './offres-publiques.js';

const $ = (id) => document.getElementById(id);
let referentiel = { pays: [], secteurs: [], typesContrat: [], nomsPays: {} };
let dernieres = [];

function filtres() {
  return { recherche: $('q').value.trim(), pays: $('pays').value, secteur: $('secteur').value, typeContrat: $('contrat').value, limite: 50 };
}

function afficherOffres() {
  const lieu = $('lieu').value;
  const visibles = lieu ? dernieres.filter((o) => o.localisation === lieu) : dernieres;
  $('liste-offres').replaceChildren(...visibles.map((o) => carteOffre(o, referentiel.nomsPays)));
  if (visibles.length === 0) {
    $('liste-offres').append(element('p', { classe: 'vide' }, 'Aucune offre ne correspond pour l’instant. Essayez un autre mot ou un autre pays.'));
  }
}

async function rechercher() {
  $('nombre').textContent = 'Recherche en cours…';
  const r = await chercherOffres(filtres());
  afficherMessage($('message'), r.erreur ?? '');
  dernieres = r.offres;
  const villes = [...new Set(dernieres.map((o) => o.localisation).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const lieu = $('lieu').value;
  remplirChoix($('lieu'), villes.map((v) => ({ valeur: v, libelle: v })), 'Toutes les villes');
  if (villes.includes(lieu)) $('lieu').value = lieu;
  $('nombre').textContent = r.erreur ? '' : r.total > dernieres.length ? `${compte(r.total, 'offre')}, les ${dernieres.length} plus récentes affichées` : compte(r.total, 'offre');
  afficherOffres();
  return r;
}

function compteurs(total) {
  const zone = $('compteurs');
  const items = [
    [total, total > 1 ? 'offres en ligne' : 'offre en ligne'],
    [referentiel.pays.length, referentiel.pays.length > 1 ? 'pays couverts' : 'pays couvert'],
    [referentiel.secteurs.length, 'secteurs suivis'],
    [4, 'niveaux de certification'],
  ].filter(([n]) => n > 0);
  zone.replaceChildren(...items.map(([n, nom]) => element('div', { classe: 'compteur' }, element('div', { classe: 'valeur' }, n.toLocaleString('fr-FR')), element('div', { classe: 'nom' }, nom))));
  zone.hidden = items.length === 0;
}

function defilant(offres) {
  const titres = offres.slice(0, 12).map((o) => `${o.titre} · ${referentiel.nomsPays[o.pays] ?? o.pays}`);
  if (titres.length < 3) return;
  const bloc = () => titres.map((t) => element('span', {}, t));
  // Le texte est répété une fois pour un défilement continu ; la copie est cachée aux lecteurs d'écran.
  $('defilant-piste').replaceChildren(element('div', {}, ...bloc()), element('div', { 'aria-hidden': 'true' }, ...bloc()));
  $('defilant').hidden = false;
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

  $('recherche').addEventListener('submit', (e) => {
    e.preventDefault();
    rechercher();
    $('offres').scrollIntoView();
  });
  for (const id of ['pays', 'secteur', 'contrat']) $(id).addEventListener('change', rechercher);
  $('lieu').addEventListener('change', afficherOffres);
  $('effacer').addEventListener('click', () => {
    for (const id of ['q', 'pays', 'secteur', 'contrat', 'lieu']) $(id).value = '';
    rechercher();
  });

  const [r] = await Promise.all([rechercher(), avis()]);
  compteurs(r.erreur ? 0 : r.total);
  defilant(r.offres);
}

demarrer();
