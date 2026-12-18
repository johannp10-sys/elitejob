// Tableau de bord du candidat (DT-040) : certification, statistiques (#18), commentaires des
// recruteurs filtrés (#7, seuls les « ok »), offres pour son profil, services et commandes (#17).
import {
  LIBELLES_STATUTS_COMMANDE,
  LIBELLES_STATUTS_NIVEAU,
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
const NOMS_NIVEAUX = { 1: 'Niveau 1 · Identité (Bronze)', 2: 'Niveau 2 · Diplômes (Argent)', 3: 'Niveau 3 · Expérience (Or)', 4: 'Niveau 4 · Casier judiciaire (Diamant)' };
const CLASSES_STATUT = { valide: 'ok', en_attente: 'attente', suspendu: 'ko', rejete: 'ko' };

$('#deconnexion').addEventListener('click', (e) => {
  e.preventDefault();
  oublierSession('candidat');
  allerConnexion('candidat');
});

function vide(liste, texte) {
  liste.replaceChildren(element('li', { classe: 'vide' }, texte));
}

function afficher(d) {
  const c = d.candidat;
  $('#bonjour').textContent = `Bonjour ${c.prenoms}`;
  const visible = $('#visibilite');
  visible.textContent = c.visibleRecruteur ? 'Visible des recruteurs' : 'Pas encore visible des recruteurs';
  visible.className = `badge ${c.visibleRecruteur ? 'ok' : 'attente'}`;
  $('#resume').textContent = `Palier payé : ${libellePalier(c.palierPaye)} · Palier validé : ${libellePalier(c.palierValide)}`;

  const s = d.statistiques ?? {};
  $('#compteurs').replaceChildren(
    ...[['Vues', s.vues], ['J’aime', s.likes], ['Favoris', s.favoris], ['Commentaires', s.commentaires], ['Recruteurs', s.recruteursDistincts]].map(([nom, valeur]) =>
      element('div', { classe: 'compteur' }, element('div', { classe: 'valeur' }, String(valeur ?? 0)), element('div', { classe: 'nom' }, nom)),
    ),
  );

  const parNiveau = new Map((d.niveaux ?? []).map((n) => [n.niveau, n]));
  $('#niveaux').replaceChildren(
    ...[1, 2, 3, 4].map((niveau) => {
      const n = parNiveau.get(niveau);
      const statut = n?.statut ?? null;
      return element(
        'li',
        {},
        element('div', { classe: 'titre' }, NOMS_NIVEAUX[niveau], ' ', element('span', { classe: `badge ${CLASSES_STATUT[statut] ?? ''}` }, statut ? LIBELLES_STATUTS_NIVEAU[statut] ?? statut : 'Pas encore envoyé')),
        n?.motif ? element('div', { classe: 'detail' }, n.motif) : null,
      );
    }),
  );
  $('#lien-pieces').href = d.lienDepotPieces;

  if (d.commentaires?.length) {
    $('#commentaires').replaceChildren(...d.commentaires.map((x) => element('li', {}, element('div', {}, x.texte), element('div', { classe: 'detail' }, formatDate(x.le)))));
  } else vide($('#commentaires'), 'Aucun commentaire pour l’instant.');

  if (d.offres?.length) {
    $('#liste-offres').replaceChildren(
      ...d.offres.map((o) =>
        element(
          'li',
          {},
          element('div', { classe: 'titre' }, o.titre),
          element('div', { classe: 'detail' }, [o.secteur, o.typeContrat, o.localisation ?? o.pays, o.dateLimite ? `jusqu’au ${formatDate(o.dateLimite)}` : null].filter(Boolean).join(' · ')),
          o.entreprise ? element('div', { classe: 'detail' }, o.entreprise) : element('div', { classe: 'detail' }, 'Offre d’un recruteur certifié : il vous contactera s’il retient votre profil.'),
          o.lien ? element('div', { classe: 'actions' }, element('a', { href: o.lien, target: '_blank', rel: 'noopener noreferrer' }, 'Voir l’offre')) : null,
        ),
      ),
    );
  } else vide($('#liste-offres'), 'Aucune offre pour votre profil en ce moment. Complétez vos secteurs et vos pays visés pour en recevoir.');

  if (d.tarifs?.length) {
    $('#tarifs').replaceChildren(
      ...d.tarifs.map((t) => {
        const bouton = element('button', { type: 'button', classe: 'action' }, 'Commander');
        bouton.addEventListener('click', () => commander(t.produit, bouton));
        return element('div', { classe: 'carte' }, element('div', { classe: 'nom' }, libelleProduit(t.produit)), element('div', { classe: 'montant' }, formatMontant(t.prix, t.devise)), bouton);
      }),
    );
  } else $('#tarifs').replaceChildren(element('p', { classe: 'vide' }, 'Les services ne sont pas encore ouverts dans votre pays.'));

  if (d.commandes?.length) {
    $('#commandes').replaceChildren(
      ...d.commandes.map((x) => {
        const li = element('li', {}, element('div', { classe: 'titre' }, `${formatMontant(x.montant, x.devise)} · ${LIBELLES_STATUTS_COMMANDE[x.statut] ?? x.statut}`), element('div', { classe: 'detail' }, `Référence ${x.reference} · ${formatDate(x.le)}`));
        if (x.statut === 'en_attente' && x.montant > 0) {
          const bouton = element('button', { type: 'button', classe: 'action secondaire' }, 'Payer');
          bouton.addEventListener('click', () => payer(x.id, bouton));
          li.append(element('div', { classe: 'actions' }, bouton));
        }
        return li;
      }),
    );
  } else vide($('#commandes'), 'Aucune commande.');
}

async function commander(produit, bouton) {
  bouton.disabled = true;
  const r = await appeler('candidat/commande', { produits: [produit] }, 'candidat');
  bouton.disabled = false;
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Commande impossible.');
  afficherMessage(message, '');
  $('#facture').replaceChildren(blocFacture('candidat', r.corps.facture, message));
  $('#facture').scrollIntoView({ behavior: 'smooth' });
}

async function payer(commandeId, bouton) {
  bouton.disabled = true;
  const r = await appeler('candidat/payer', { commandeId }, 'candidat');
  if (r.ok && r.corps.urlPaiement) {
    window.location.href = r.corps.urlPaiement;
    return;
  }
  afficherMessage(message, r.ok ? r.corps.message : r.corps.erreur ?? 'Le paiement n’a pas pu être ouvert.', r.ok ? 'succes' : 'erreur');
  bouton.disabled = false;
}

if (!lireSession('candidat')) allerConnexion('candidat');
else {
  const r = await appeler('candidat/espace', {}, 'candidat');
  if (r.ok) afficher(r.corps);
  else if (r.statut !== 401) afficherMessage(message, r.corps.erreur ?? 'Votre espace n’a pas pu être chargé.');
}
