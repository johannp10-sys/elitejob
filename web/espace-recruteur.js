// Tableau de bord du recruteur (DT-040) : entreprise, abonnement, offres, candidats anonymisés
// (#12), réactions et commentaires filtrés (#7), révélations (quota, sinon paiement #17).
import {
  LIBELLES_STATUTS_COMMANDE,
  afficherMessage,
  allerConnexion,
  appeler,
  blocFacture,
  element,
  formatDate,
  formatMontant,
  libellePalier,
  libelleProduit,
  lireSession,
  oublierSession,
} from './espaces-outils.js';

const $ = (s) => document.querySelector(s);
const message = $('#message');

$('#deconnexion').addEventListener('click', (e) => {
  e.preventDefault();
  oublierSession('recruteur');
  allerConnexion('recruteur');
});

function vide(liste, texte) {
  liste.replaceChildren(element('li', { classe: 'vide' }, texte));
}

function options(select, valeurs, noms = {}) {
  select.replaceChildren(element('option', { value: '' }, 'Choisir'), ...valeurs.map((v) => element('option', { value: v }, noms[v] ?? v)));
}

function montrerFacture(facture) {
  $('#facture').replaceChildren(blocFacture('recruteur', facture, message));
  $('#facture').scrollIntoView({ behavior: 'smooth' });
}

function afficher(d) {

  const e = d.entreprise;
  $('#bonjour').textContent = `Bonjour ${d.recruteur.prenoms}`;
  const badge = $('#certification');
  badge.textContent = e.certifiee ? 'Entreprise certifiée' : 'Certification en attente';
  badge.className = `badge ${e.certifiee ? 'ok' : 'attente'}`;
  $('#resume').textContent = e.certifiee
    ? e.nom
    : `${e.nom} · Votre entreprise doit être certifiée (RCCM et IFU) avant de publier une offre. Nous vous écrirons pour l'envoi des documents.`;

  if (d.abonnements?.length) {
    $('#abonnements').replaceChildren(
      ...d.abonnements.map((a) =>
        element('li', {}, element('div', { classe: 'titre' }, `Abonnement ${libellePalier(a.niveau)}`), element('div', { classe: 'detail' }, `${a.quotaIllimite ? 'Révélations illimitées' : `${a.utilises} révélation(s) utilisée(s) sur ${a.quota}`} · jusqu’au ${formatDate(a.fin)}`)),
      ),
    );
  } else vide($('#abonnements'), 'Aucun abonnement en cours : chaque révélation est payée à l’unité.');

  const ref = d.referentiel ?? { secteurs: [], typesContrat: [], pays: [], nomsPays: {} };
  options($('#secteur'), ref.secteurs);
  options($('#typeContrat'), ref.typesContrat);
  options($('#pays'), ref.pays, ref.nomsPays);
  $('#bloc-publier').hidden = !e.certifiee;

  if (d.offres?.length) {
    $('#liste-offres').replaceChildren(
      ...d.offres.map((o) => {
        const bouton = element('button', { type: 'button', classe: 'action secondaire' }, 'Voir les candidats');
        bouton.addEventListener('click', () => voirCandidats(o));
        return element('li', {}, element('div', { classe: 'titre' }, o.titre), element('div', { classe: 'detail' }, [o.secteur, o.typeContrat, ref.nomsPays[o.pays] ?? o.pays, o.dateLimite ? `jusqu’au ${formatDate(o.dateLimite)}` : null].filter(Boolean).join(' · ')), element('div', { classe: 'actions' }, bouton));
      }),
    );
  } else vide($('#liste-offres'), e.certifiee ? 'Aucune offre publiée.' : 'Vous pourrez publier des offres une fois l’entreprise certifiée.');

  if (d.revelations?.length) {
    $('#liste-revelations').replaceChildren(
      ...d.revelations.map((r) => element('li', {}, element('div', { classe: 'titre' }, `${r.prenoms} ${r.nom}`), element('div', { classe: 'detail' }, [r.email, r.telephone, `Palier ${libellePalier(r.palier)}`, `révélé le ${formatDate(r.le)}`].filter(Boolean).join(' · ')))),
    );
  } else vide($('#liste-revelations'), 'Aucun profil révélé.');

  if (d.tarifs?.length) {
    $('#tarifs').replaceChildren(
      ...d.tarifs.filter((t) => t.produit !== 'revelation_profil').map((t) => {
        const bouton = element('button', { type: 'button', classe: 'action' }, 'Commander');
        bouton.addEventListener('click', () => commander(t.produit, bouton));
        const quota = t.quotaIllimite ? 'Révélations illimitées sur 30 jours' : t.quota ? `${t.quota} révélations sur 30 jours` : null;
        return element('div', { classe: 'carte' }, element('div', { classe: 'nom' }, libelleProduit(t.produit)), element('div', { classe: 'montant' }, formatMontant(t.prix, t.devise)), quota ? element('div', { classe: 'detail' }, quota) : null, bouton);
      }),
    );
  } else $('#tarifs').replaceChildren(element('p', { classe: 'vide' }, 'Les services ne sont pas encore ouverts dans le pays de votre entreprise.'));

  if (d.commandes?.length) {
    $('#commandes').replaceChildren(
      ...d.commandes.map((x) => {
        const li = element('li', {}, element('div', { classe: 'titre' }, `${formatMontant(x.montant, x.devise)} · ${LIBELLES_STATUTS_COMMANDE[x.statut] ?? x.statut}`), element('div', { classe: 'detail' }, `Référence ${x.reference} · ${formatDate(x.le)}`));
        if (x.statut === 'en_attente' && x.montant > 0) {
          const bouton = element('button', { type: 'button', classe: 'action secondaire' }, 'Payer');
          bouton.addEventListener('click', async () => {
            bouton.disabled = true;
            const r = await appeler('recruteur/payer', { commandeId: x.id }, 'recruteur');
            if (r.ok && r.corps.urlPaiement) return void (window.location.href = r.corps.urlPaiement);
            afficherMessage(message, r.ok ? r.corps.message : r.corps.erreur ?? 'Le paiement n’a pas pu être ouvert.', r.ok ? 'succes' : 'erreur');
            bouton.disabled = false;
          });
          li.append(element('div', { classe: 'actions' }, bouton));
        }
        return li;
      }),
    );
  } else vide($('#commandes'), 'Aucune commande.');
}

async function commander(produit, bouton) {
  bouton.disabled = true;
  const r = await appeler('recruteur/commande', { produits: [produit] }, 'recruteur');
  bouton.disabled = false;
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Commande impossible.');
  afficherMessage(message, '');
  montrerFacture(r.corps.facture);
}

async function reagir(candidatId, type, commentaire = undefined) {
  const r = await appeler('recruteur/reaction', { candidatId, type, commentaire }, 'recruteur');
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Action impossible.');
  afficherMessage(message, r.corps.message ?? (type === 'like' ? 'J’aime enregistré.' : type === 'favori' ? 'Ajouté à vos favoris.' : ''), r.corps.statut === 'bloque' ? 'erreur' : 'succes');
}

async function reveler(candidatId, bouton) {
  bouton.disabled = true;
  const r = await appeler('recruteur/reveler', { candidatId }, 'recruteur');
  bouton.disabled = false;
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Révélation impossible.');
  if (r.corps.revele) {
    afficherMessage(message, r.corps.message, 'succes');
    return charger();
  }
  afficherMessage(message, 'Votre abonnement ne couvre plus de révélation : celle-ci est payante.', 'succes');
  montrerFacture(r.corps.facture);
}

function carteCandidat(c) {
  const commentaire = element('textarea', { maxlength: '1000', placeholder: 'Votre commentaire au candidat (sans coordonnées)', 'aria-label': 'Commentaire' });
  const envoyer = element('button', { type: 'button', classe: 'action secondaire' }, 'Envoyer le commentaire');
  envoyer.addEventListener('click', async () => {
    if (!commentaire.value.trim()) return;
    envoyer.disabled = true;
    await reagir(c.reference, 'commentaire', commentaire.value.trim());
    commentaire.value = '';
    envoyer.disabled = false;
  });
  const bouton = (texte, action) => {
    const b = element('button', { type: 'button', classe: 'action secondaire' }, texte);
    b.addEventListener('click', () => action(b));
    return b;
  };
  return element(
    'li',
    {},
    element('div', { classe: 'titre' }, `Compatibilité ${c.scoreCompatibilite} % · Profil ${c.scoreProfil ?? '–'}/100`),
    element('div', { classe: 'detail' }, [c.niveauSeniorite ? `Séniorité : ${c.niveauSeniorite}` : null, (c.competences ?? []).join(', ')].filter(Boolean).join(' · ')),
    element('div', { classe: 'actions' }, bouton('J’aime', () => reagir(c.reference, 'like')), bouton('Favori', () => reagir(c.reference, 'favori')), bouton('Révéler le profil', (b) => reveler(c.reference, b))),
    element('div', { classe: 'formulaire' }, commentaire, element('div', { classe: 'actions' }, envoyer)),
  );
}

async function voirCandidats(offre) {
  $('#candidats-titre').hidden = false;
  $('#candidats-aide').hidden = false;
  $('#offre-choisie').textContent = offre.titre;
  vide($('#candidats'), 'Recherche des profils…');
  $('#candidats-titre').scrollIntoView({ behavior: 'smooth' });
  const r = await appeler('recruteur/candidats', { offreId: offre.id }, 'recruteur');
  if (!r.ok) return vide($('#candidats'), r.corps.erreur ?? 'Recherche impossible.');
  if (!r.corps.candidats.length) return vide($('#candidats'), 'Aucun profil certifié ne correspond encore à cette offre.');
  $('#candidats').replaceChildren(...r.corps.candidats.map(carteCandidat));
  // Une vue est comptée pour chaque profil affiché (statistiques du candidat).
  for (const c of r.corps.candidats) appeler('recruteur/reaction', { candidatId: c.reference, type: 'vue' }, 'recruteur');
}

$('#form-offre').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = (id) => $(`#${id}`).value.trim();
  const r = await appeler('recruteur/offre', {
    titre: v('titre'), secteur: v('secteur'), typeContrat: v('typeContrat'), pays: v('pays'),
    localisation: v('localisation') || null, description: v('description'), dateLimite: v('dateLimite') || null,
  }, 'recruteur');
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Publication impossible.');
  afficherMessage(message, 'Offre publiée. Les candidats certifiés qui correspondent sont listés quand vous l’ouvrez.', 'succes');
  $('#form-offre').reset();
  $('#bloc-publier').open = false;
  charger();
});

async function charger() {
  const r = await appeler('recruteur/espace', {}, 'recruteur');
  if (r.ok) afficher(r.corps);
  else if (r.statut !== 401) afficherMessage(message, r.corps.erreur ?? 'Votre espace n’a pas pu être chargé.');
}

if (!lireSession('recruteur')) allerConnexion('recruteur');
else charger();
