// Conditions générales d'utilisation (E1, audit du 19/12/2026, DT-046). Le texte est celui
// publié depuis la console avec sa version : la base garde son empreinte, cette page l'affiche
// tel quel (texte brut, jamais interprété comme du HTML). Une version précise (?version=…,
// lien donné à l'inscription) ou la version en vigueur d'un public et d'un pays.
import { afficherMessage, appeler, element, formatDate } from './espaces-outils.js';

const $ = (s) => document.querySelector(s);
const parametres = new URLSearchParams(window.location.search);

function afficherTexte(t) {
  afficherMessage($('#message'), '');
  const publicLu = t.public === 'recruteur' ? 'recruteurs' : 'candidats';
  $('#titre-cgu').textContent = `Conditions générales d’utilisation · ${publicLu}`;
  $('#reference-cgu').textContent =
    `Version ${t.version}${t.pays ? ` · pays : ${t.pays}` : ''} · en vigueur depuis le ${formatDate(t.enVigueurLe)}`;
  const blocs = String(t.texte).split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  $('#texte-cgu').replaceChildren(...blocs.map((b) => element('p', {}, b)));
}

function afficherAbsence(erreur) {
  $('#texte-cgu').replaceChildren();
  afficherMessage($('#message'), erreur ?? 'Ces conditions ne sont pas encore publiées.');
}

async function lire(corps) {
  const r = await appeler('connexion/cgu-texte', corps);
  if (r.ok) afficherTexte(r.corps);
  else afficherAbsence(r.corps.erreur);
}

async function preparerChoix() {
  const choix = $('#choix-cgu');
  choix.hidden = false;
  const r = await appeler('connexion/pays');
  if (r.ok) for (const p of r.corps.pays) $('#pays-cgu').append(element('option', { value: p.code }, p.nom));
  choix.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!$('#pays-cgu').value) {
      afficherMessage($('#message'), 'Choisissez votre pays.');
      $('#pays-cgu').focus();
      return;
    }
    lire({ public: $('#public-cgu').value, pays: $('#pays-cgu').value });
  });
}

const version = parametres.get('version');
if (version) lire({ version });
else if (parametres.get('public') && parametres.get('pays')) lire({ public: parametres.get('public'), pays: parametres.get('pays') });
else preparerChoix();
