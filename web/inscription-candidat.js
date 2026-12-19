// Inscription d'un candidat (DT-040) : le compte et l'acceptation des CGU sont enregistrés ensemble,
// puis un code de connexion part par email.
import { afficherMessage, appeler, emailValide, signalerChamps, telephoneInternational } from './espaces-outils.js';
import { apresInscription, preparerInscription } from './inscription-commune.js';

const $ = (s) => document.querySelector(s);
const message = $('#message');
const bouton = $('#creer');
const etat = preparerInscription({ publicCgu: 'candidat', selectPays: $('#pays'), message, bouton });

$('#formulaire').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = (id) => $(`#${id}`).value.trim();
  const telephone = telephoneInternational(v('telephone'));
  const whatsapp = telephoneInternational(v('numero_whatsapp'));
  const obligatoires = {
    civilite: 'Choisissez votre civilité.', statut_matrimonial: 'Choisissez votre statut matrimonial.',
    nom: 'Écrivez votre nom.', prenoms: 'Écrivez vos prénoms.', date_naissance: 'Indiquez votre date de naissance.',
    lieu_naissance: 'Indiquez votre lieu de naissance.', nationalite: 'Indiquez votre nationalité.', pays: 'Choisissez votre pays.',
  };
  const erreurs = Object.entries(obligatoires).filter(([id]) => !v(id)).map(([id, texte]) => ({ id, texte }));
  if (!emailValide(v('email'))) erreurs.push({ id: 'email', texte: 'Adresse email invalide, par exemple awa@exemple.com.' });
  if (!telephone) erreurs.push({ id: 'telephone', texte: 'Écrivez le numéro avec l’indicatif du pays, par exemple +226 70 00 00 00.' });
  if (!whatsapp) erreurs.push({ id: 'numero_whatsapp', texte: 'Écrivez le numéro WhatsApp avec l’indicatif du pays.' });
  if (!$('#accepte').checked) erreurs.push({ id: 'accepte', texte: 'Acceptez les conditions générales pour créer votre compte.' });
  if (signalerChamps(erreurs, message)) return;
  bouton.disabled = true;
  const r = await appeler('candidat/inscription', {
    versionCguId: etat.versionCguId,
    identite: {
      civilite: v('civilite'), statut_matrimonial: v('statut_matrimonial'), nom: v('nom'), prenoms: v('prenoms'),
      nom_epoux: v('nom_epoux') || null, date_naissance: v('date_naissance'), lieu_naissance: v('lieu_naissance'),
      nationalite: v('nationalite'), pays_residence_declare: v('pays'), email: v('email').toLowerCase(),
      telephone, numero_whatsapp: whatsapp,
    },
  });
  if (r.ok) return apresInscription(v('email').toLowerCase(), 'candidat');
  afficherMessage(message, r.corps.erreur ?? 'Inscription impossible. Réessayez plus tard.');
  bouton.disabled = false;
});
