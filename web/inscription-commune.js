// Partie commune des deux pages d'inscription : liste des pays, version des CGU du pays choisi,
// bouton actif seulement une fois les CGU acceptées (DT-017 : la seule acceptation demandée).
import { afficherMessage, appeler, element } from './espaces-outils.js';

export function preparerInscription({ publicCgu, selectPays, message, bouton }) {
  const blocCgu = document.getElementById('bloc-cgu');
  const accepte = document.getElementById('accepte');
  const etat = { versionCguId: null };

  function majBouton() {
    bouton.disabled = !(etat.versionCguId && accepte.checked);
  }
  accepte.addEventListener('change', majBouton);

  appeler('connexion/pays').then((r) => {
    selectPays.replaceChildren(element('option', { value: '' }, 'Choisir'));
    if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Liste des pays indisponible. Réessayez plus tard.');
    for (const p of r.corps.pays) selectPays.append(element('option', { value: p.code }, p.nom));
  });

  selectPays.addEventListener('change', async () => {
    etat.versionCguId = null;
    accepte.checked = false;
    blocCgu.hidden = true;
    majBouton();
    if (!selectPays.value) return;
    const r = await appeler(`${publicCgu}/cgu`, { pays: selectPays.value });
    if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Inscriptions indisponibles pour ce pays.');
    afficherMessage(message, '');
    etat.versionCguId = r.corps.versionCguId;
    document.getElementById('lien-cgu').href = r.corps.lien;
    document.getElementById('version-cgu').textContent = r.corps.version;
    blocCgu.hidden = false;
    majBouton();
  });

  return etat;
}

export function apresInscription(email, espace) {
  sessionStorage.setItem('elitejob-email-inscrit', email);
  window.location.href = `connexion.html?espace=${espace}`;
}
