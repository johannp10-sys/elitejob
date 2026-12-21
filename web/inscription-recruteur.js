// Inscription d'un recruteur et de son entreprise (DT-040) ; l'entreprise reste non certifiée
// tant que l'Agent #6 n'a pas vérifié son IFU (ou l'agrément et les statuts d'une ONG), DT-059.
import { afficherMessage, appeler, emailValide, signalerChamps, telephoneInternational } from './espaces-outils.js';
import { apresInscription, preparerInscription } from './inscription-commune.js';

const $ = (s) => document.querySelector(s);
const message = $('#message');
const bouton = $('#creer');
const etat = preparerInscription({ publicCgu: 'recruteur', selectPays: $('#pays'), message, bouton });

$('#formulaire').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = (id) => $(`#${id}`).value.trim();
  const obligatoires = { entreprise: 'Écrivez le nom de l’entreprise.', pays: 'Choisissez le pays de l’entreprise.', nom: 'Écrivez votre nom.', prenoms: 'Écrivez vos prénoms.' };
  const erreurs = Object.entries(obligatoires).filter(([id]) => !v(id)).map(([id, texte]) => ({ id, texte }));
  if (!emailValide(v('email'))) erreurs.push({ id: 'email', texte: 'Adresse email invalide, par exemple rh@entreprise.com.' });
  const telephone = v('telephone') ? telephoneInternational(v('telephone')) : null;
  if (v('telephone') && !telephone) erreurs.push({ id: 'telephone', texte: 'Écrivez le numéro avec l’indicatif du pays, par exemple +225 07 00 00 00 00.' });
  if (!$('#accepte').checked) erreurs.push({ id: 'accepte', texte: 'Acceptez les conditions générales pour créer votre compte.' });
  if (signalerChamps(erreurs, message)) return;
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
