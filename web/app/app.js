// Application téléphone Elite Job (PWA, 18/12/2026) : même API publique que le site pour
// ordinateur, écrans pensés pour le pouce (onglets en bas), installable depuis le navigateur et
// prête à être emballée plus tard en application Android et iOS (Capacitor). Rien d'écrit en dur :
// pays, secteurs et contrats viennent de la base ; aucune détection par l'adresse IP.
import { afficherMessage, element } from '../espaces-outils.js';
import { chatIntegre } from '../chat-aide.js';
import { carteOffre, chargerReferentiel, chercherOffres, compte, remplirChoix } from '../offres-publiques.js';

const $ = (id) => document.getElementById(id);
const VUES = ['offres', 'services', 'niveaux', 'compte', 'aide'];
const CLE_OFFRES = 'elitejob-app-dernieres-offres';
let referentiel = { pays: [], secteurs: [], typesContrat: [], nomsPays: {} };
let paysChoisi = '';
let chatPret = false;

// ----------------------------------------------------------------------------
// Navigation par onglets (adresse #offres, #services…) : le bouton retour du téléphone marche.

function montrer() {
  const vue = VUES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'offres';
  for (const v of VUES) $(`vue-${v}`).hidden = v !== vue;
  for (const a of document.querySelectorAll('.onglets-bas a')) {
    if (a.dataset.vue === vue) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (vue === 'aide' && !chatPret) {
    chatIntegre($('chat'));
    chatPret = true;
  }
  window.scrollTo(0, 0);
}

// ----------------------------------------------------------------------------
// Offres

function puce(code, nom) {
  const b = element('button', { type: 'button', role: 'radio', 'aria-checked': String(code === paysChoisi) }, nom);
  b.addEventListener('click', () => {
    paysChoisi = code;
    for (const autre of $('puces-pays').children) autre.setAttribute('aria-checked', String(autre === b));
    rechercher();
  });
  return b;
}

function afficher(offres, total, note = '') {
  $('liste-offres').replaceChildren(...offres.map((o) => carteOffre(o, referentiel.nomsPays, '../')));
  if (offres.length === 0) $('liste-offres').append(element('p', { classe: 'vide' }, 'Aucune offre ne correspond pour l’instant.'));
  $('nombre').textContent = [compte(total, 'offre'), note].filter(Boolean).join(' · ');
}

async function rechercher() {
  $('nombre').textContent = 'Recherche en cours…';
  const r = await chercherOffres({ recherche: $('q').value.trim(), pays: paysChoisi, secteur: $('secteur').value, typeContrat: $('contrat').value, limite: 30 });
  if (r.erreur && !navigator.onLine) {
    const garde = JSON.parse(localStorage.getItem(CLE_OFFRES) ?? 'null');
    afficherMessage($('message'), '');
    if (garde) return afficher(garde.offres, garde.offres.length, 'dernière liste chargée');
  }
  afficherMessage($('message'), r.erreur ?? '');
  afficher(r.offres, r.total);
  // Offres publiques seulement (aucune donnée de compte) : gardées pour un affichage hors connexion.
  if (!r.erreur) localStorage.setItem(CLE_OFFRES, JSON.stringify({ offres: r.offres.slice(0, 30) }));
}

// ----------------------------------------------------------------------------
// Installation (Android et ordinateur : invite du navigateur ; iPhone : astuce Partager)

function installation() {
  let invite = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    invite = e;
    $('installer').hidden = false;
  });
  $('installer').addEventListener('click', async () => {
    if (!invite) return;
    invite.prompt();
    await invite.userChoice;
    invite = null;
    $('installer').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('installer').hidden = true; });
  const autonome = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const iphone = /iphone|ipad|ipod/i.test(navigator.userAgent);
  $('astuce-ios').hidden = !(iphone && !autonome);
}

function reseau() {
  const maj = () => { $('hors-ligne').hidden = navigator.onLine; };
  window.addEventListener('online', () => { maj(); rechercher(); });
  window.addEventListener('offline', maj);
  maj();
}

async function demarrer() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  installation();
  reseau();
  window.addEventListener('hashchange', montrer);
  montrer();

  referentiel = await chargerReferentiel();
  $('puces-pays').replaceChildren(puce('', 'Tous'), ...referentiel.pays.map((p) => puce(p.code, p.nom)));
  remplirChoix($('secteur'), referentiel.secteurs.map((s) => ({ valeur: s, libelle: s })), 'Tous les secteurs');
  remplirChoix($('contrat'), referentiel.typesContrat.map((s) => ({ valeur: s, libelle: s })), 'Tous les contrats');
  $('recherche').addEventListener('submit', (e) => {
    e.preventDefault();
    $('q').blur();
    rechercher();
  });
  for (const id of ['secteur', 'contrat']) $(id).addEventListener('change', rechercher);
  rechercher();
}

demarrer();
