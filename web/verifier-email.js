// Confirmation d'un nouvel email de candidat (DT-054). Le lien seul ne confirme rien : certaines
// messageries ouvrent les liens toutes seules ; il faut appuyer sur le bouton.
const API = (document.querySelector('meta[name="elitejob-api"]')?.getAttribute('content') ?? '').replace(/\/+$/, '');
const jeton = new URLSearchParams(window.location.search).get('token');
const bouton = document.getElementById('confirmer');
const message = document.getElementById('message');

function afficher(texte, type) {
  message.textContent = texte;
  message.className = `message ${type}`;
  message.hidden = false;
}

if (!jeton || !/^[0-9a-f-]{36}$/i.test(jeton)) {
  document.getElementById('erreur-lien').hidden = false;
} else {
  history.replaceState(null, '', window.location.pathname);
  bouton.hidden = false;
  bouton.addEventListener('click', async () => {
    bouton.disabled = true;
    try {
      const reponse = await fetch(`${API}/api/connexion/verifier-email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: jeton }),
      });
      const corps = await reponse.json().catch(() => ({}));
      if (reponse.ok) {
        bouton.hidden = true;
        afficher('C\'est fait : votre nouvel email est enregistré. Utilisez-le pour vous connecter.', 'succes');
      } else {
        afficher(corps.erreur ?? 'Ce lien n\'est plus valable : demandez-en un nouveau depuis votre espace.', 'erreur');
        bouton.disabled = false;
      }
    } catch {
      afficher('Connexion impossible. Vérifiez votre réseau et réessayez.', 'erreur');
      bouton.disabled = false;
    }
  });
}
