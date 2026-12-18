// Inscription d'un candidat (DT-040) : le compte et l'acceptation des CGU sont enregistrés ensemble,
// puis un code de connexion part par email.
import { afficherMessage, appeler, emailValide, telephoneInternational } from './espaces-outils.js';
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
  const manquants = ['civilite', 'statut_matrimonial', 'nom', 'prenoms', 'date_naissance', 'lieu_naissance', 'nationalite', 'pays'].filter((id) => !v(id));
  if (manquants.length) return afficherMessage(message, 'Remplissez tous les champs.');
  if (!emailValide(v('email'))) return afficherMessage(message, 'Adresse email invalide.');
  if (!telephone || !whatsapp) return afficherMessage(message, 'Écrivez les numéros avec l’indicatif du pays, par exemple +226 70 00 00 00.');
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
