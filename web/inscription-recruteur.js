// Inscription d'un recruteur et de son entreprise (DT-040) ; l'entreprise reste non certifiée
// tant que l'Agent #6 n'a pas vérifié son RCCM et son IFU.
import { afficherMessage, appeler, emailValide, telephoneInternational } from './espaces-outils.js';
import { apresInscription, preparerInscription } from './inscription-commune.js';

const $ = (s) => document.querySelector(s);
const message = $('#message');
const bouton = $('#creer');
const etat = preparerInscription({ publicCgu: 'recruteur', selectPays: $('#pays'), message, bouton });

$('#formulaire').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = (id) => $(`#${id}`).value.trim();
  if (!v('entreprise') || !v('pays') || !v('nom') || !v('prenoms')) return afficherMessage(message, 'Remplissez tous les champs obligatoires.');
  if (!emailValide(v('email'))) return afficherMessage(message, 'Adresse email invalide.');
  const telephone = v('telephone') ? telephoneInternational(v('telephone')) : null;
  if (v('telephone') && !telephone) return afficherMessage(message, 'Écrivez le numéro avec l’indicatif du pays, par exemple +225 07 00 00 00 00.');
  bouton.disabled = true;
  const r = await appeler('recruteur/inscription', {
    versionCguId: etat.versionCguId,
    entreprise: { nom: v('entreprise'), pays: v('pays') },
    recruteur: { email: v('email').toLowerCase(), nom: v('nom'), prenoms: v('prenoms'), fonction: v('fonction') || null, telephone },
  });
  if (r.ok) return apresInscription(v('email').toLowerCase(), 'recruteur');
  afficherMessage(message, r.corps.erreur ?? 'Inscription impossible. Réessayez plus tard.');
  bouton.disabled = false;
});
