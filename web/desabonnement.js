// Désabonnement des messages d'activation (Agent #25, DT-036). Le lien seul ne désabonne pas :
// certaines messageries ouvrent les liens toutes seules ; il faut appuyer sur le bouton.
import { jetonDepuisAdresse } from './capture-outils.js';

const API = (document.querySelector('meta[name="elitejob-api"]')?.getAttribute('content') ?? '').replace(/\/+$/, '');
const jeton = jetonDepuisAdresse(window.location.hash);
const bouton = document.getElementById('confirmer');
const message = document.getElementById('message');

function afficher(texte, type) {
  message.textContent = texte;
  message.className = `message ${type}`;
  message.hidden = false;
}

if (!jeton) {
  document.getElementById('erreur-lien').hidden = false;
} else {
  history.replaceState(null, '', window.location.pathname);
  bouton.hidden = false;
  bouton.addEventListener('click', async () => {
    bouton.disabled = true;
    try {
      const reponse = await fetch(`${API}/api/desabonnement`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jeton}` },
      });
      const corps = await reponse.json().catch(() => ({}));
      if (reponse.ok) {
        bouton.hidden = true;
        afficher('C\'est fait : vous ne recevrez plus ces messages. Vous pouvez changer d\'avis depuis votre espace candidat.', 'succes');
      } else {
        afficher(corps.erreur ?? 'Le désabonnement n\'a pas abouti. Réessayez plus tard.', 'erreur');
        bouton.disabled = false;
      }
    } catch {
      afficher('Connexion impossible. Vérifiez votre réseau et réessayez.', 'erreur');
      bouton.disabled = false;
    }
  });
}
