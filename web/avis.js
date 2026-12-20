// Espace « Avis et commentaires » (DT-042) : avis publiés sur Elite Job (après relecture par le
// super-administrateur, sans nom ni entreprise) et formulaire pour donner le sien (une note de 1 à
// 5 et un texte, filtrés comme les commentaires : aucun moyen de contact).
import { afficherMessage, appeler, blocEtoiles, element, formatDate } from './espaces-outils.js';

const NOMS_PAYS = { BF: 'Burkina Faso', CI: 'Côte d’Ivoire', SN: 'Sénégal', ML: 'Mali', NE: 'Niger' };

/** Avis publiés : moyenne et cartes. */
export function blocAvisPublies(publies) {
  if (!publies?.nombre) return element('p', { classe: 'vide' }, 'Aucun avis publié pour l’instant. Soyez le premier à donner le vôtre.');
  return element(
    'div',
    {},
    element(
      'div',
      { classe: 'moyenne' },
      element('span', { classe: 'note-globale' }, Number(publies.moyenne).toLocaleString('fr-FR', { maximumFractionDigits: 1 })),
      element('div', {}, blocEtoiles(publies.moyenne), element('div', { classe: 'aide' }, `${publies.nombre} avis vérifié${publies.nombre > 1 ? 's' : ''}`)),
    ),
    element(
      'ul',
      { classe: 'avis-liste' },
      ...publies.avis.map((a) =>
        element(
          'li',
          {},
          blocEtoiles(a.note),
          element('p', { classe: 'texte' }, `« ${a.texte} »`),
          element('div', { classe: 'auteur' }, [a.auteur === 'recruteur' ? 'Recruteur' : 'Candidat', NOMS_PAYS[a.pays] ?? a.pays, formatDate(a.le)].filter(Boolean).join(' · ')),
        ),
      ),
    ),
  );
}

/** Formulaire de l'avis du compte connecté (modifiable ; repasse en relecture à chaque modification). */
export function blocMonAvis(espace, monAvis, recharger) {
  const zone = element('div', { classe: 'message', hidden: true });
  const nom = `note-${espace}`;
  const etoilesSaisie = element(
    'div',
    { classe: 'choix-etoiles', role: 'radiogroup', 'aria-label': 'Votre note' },
    ...[5, 4, 3, 2, 1].flatMap((n) => [
      element('input', { type: 'radio', name: nom, id: `${nom}-${n}`, value: String(n), checked: monAvis?.note === n }),
      element('label', { for: `${nom}-${n}`, title: `${n} sur 5` }, '★'),
    ]),
  );
  const texte = element('textarea', { maxlength: '1000', placeholder: 'Votre expérience avec Elite Job (sans coordonnées)', 'aria-label': 'Votre avis' });
  texte.value = monAvis?.texte ?? '';
  const bouton = element('button', { type: 'submit', classe: 'action' }, monAvis ? 'Modifier mon avis' : 'Publier mon avis');
  let etat = null;
  if (monAvis?.refuse) etat = element('span', { classe: 'badge ko' }, 'Refusé : contient un moyen de contact');
  else if (monAvis?.publie) etat = element('span', { classe: 'badge ok' }, 'Publié');
  else if (monAvis) etat = element('span', { classe: 'badge attente' }, 'En relecture');

  const form = element(
    'form',
    { classe: 'service', novalidate: true },
    element('span', { classe: 'etiquette gratuit' }, 'Gratuit'),
    element('h3', {}, 'Mon avis sur Elite Job'),
    element('p', { classe: 'aide' }, 'Votre avis est relu avant d’être publié. Il paraît sans votre nom, avec votre pays.'),
    etoilesSaisie,
    texte,
    element('div', { classe: 'actions' }, bouton, etat),
    zone,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const note = Number(form.querySelector(`input[name="${nom}"]:checked`)?.value ?? 0);
    if (!note) return afficherMessage(zone, 'Choisissez une note de 1 à 5 étoiles.');
    if (texte.value.trim().length < 10) return afficherMessage(zone, 'Écrivez au moins quelques mots (10 caractères).');
    bouton.disabled = true;
    const r = await appeler(`${espace}/avis`, { note, texte: texte.value.trim() }, espace);
    bouton.disabled = false;
    if (!r.ok) return afficherMessage(zone, r.corps.erreur ?? 'Votre avis n’a pas pu être enregistré.');
    afficherMessage(zone, r.corps.message, r.corps.statut === 'bloque' ? 'erreur' : 'succes');
    if (r.corps.statut !== 'bloque') recharger?.();
  });
  return form;
}
