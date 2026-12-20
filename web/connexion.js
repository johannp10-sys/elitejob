// Connexion par code envoyé par email (DT-040) : adresse, puis code, puis session de 12 heures.
import { blocAvisPublies } from './avis.js';
import { installerChat } from './chat-aide.js';
import { afficherMessage, appeler, codeValide, emailValide, garderSession, lireSession } from './espaces-outils.js';

const $ = (s) => document.querySelector(s);
const message = $('#message');
const formEmail = $('#etape-email');
const formCode = $('#etape-code');
const params = new URLSearchParams(window.location.search);
let espace = params.get('espace') === 'recruteur' ? 'recruteur' : 'candidat';

// Interface 04 (audit du 19/12/2026) : le service ou l'offre choisi avant la connexion est
// retrouvé après (même après une création de compte dans cet onglet). Liste fermée de sections.
const SUITES = {
  candidat: ['certification', 'gratuits', 'simulation', 'offres', 'services', 'avis'],
  recruteur: ['offres', 'analyse', 'revelations', 'services', 'avis'],
};
const CLE_SUITE = 'elitejob-suite';
if (params.get('suite') || params.get('offre')) {
  const offre = /^[0-9a-f-]{36}$/i.test(params.get('offre') ?? '') ? params.get('offre') : null;
  sessionStorage.setItem(CLE_SUITE, JSON.stringify({ espace, suite: params.get('suite'), offre }));
}
function destination(esp) {
  let s = null;
  try {
    s = JSON.parse(sessionStorage.getItem(CLE_SUITE) ?? 'null');
  } catch {
    s = null;
  }
  const suite = s && s.espace === esp && SUITES[esp].includes(s.suite) ? `#${s.suite}` : '';
  return `espace-${esp}.html${suite}`;
}
if (params.get('offre')) {
  afficherMessage(message, 'Vous avez choisi une offre : connectez-vous ou créez votre compte candidat. Elle vous sera rappelée dans votre espace.', 'succes');
}

// Une inscription qui vient d'aboutir passe l'adresse ici (jamais dans l'adresse de la page).
const adresseInscrite = sessionStorage.getItem('elitejob-email-inscrit');
if (adresseInscrite) {
  sessionStorage.removeItem('elitejob-email-inscrit');
  $('#email').value = adresseInscrite;
}

function choisirEspace(nouvel) {
  espace = nouvel;
  for (const b of document.querySelectorAll('[data-espace]')) b.setAttribute('aria-pressed', String(b.dataset.espace === espace));
  if (lireSession(espace)) window.location.href = destination(espace);
}
for (const b of document.querySelectorAll('[data-espace]')) b.addEventListener('click', () => choisirEspace(b.dataset.espace));
choisirEspace(espace);

async function demanderCode() {
  const email = $('#email').value.trim();
  if (!emailValide(email)) return afficherMessage(message, 'Adresse email invalide.');
  const r = await appeler('connexion/code', { espace, email });
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Envoi impossible. Réessayez plus tard.');
  afficherMessage(message, r.corps.message, 'succes');
  formCode.hidden = false;
  $('#code').focus();
}

formEmail.addEventListener('submit', (e) => {
  e.preventDefault();
  demanderCode();
});
$('#renvoyer').addEventListener('click', demanderCode);

if (adresseInscrite) {
  formCode.hidden = false;
  afficherMessage(message, 'Votre compte est créé. Saisissez le code que nous venons de vous envoyer.', 'succes');
}

formCode.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('#code').value.trim();
  if (!codeValide(code)) return afficherMessage(message, 'Le code a 6 chiffres.');
  const r = await appeler('connexion/verifier', { espace, email: $('#email').value.trim(), code });
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Connexion impossible.');
  garderSession(espace, r.corps.session, r.corps.expireLe);
  window.location.href = destination(espace);
});

// Visiteur : assistant d'aide (fiches validées, sans IA) et avis publiés.
installerChat(null);
appeler('connexion/avis').then((r) => {
  if (r.ok) document.querySelector('#avis-publies').replaceChildren(blocAvisPublies(r.corps));
});
