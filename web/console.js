import {
  adresseApi,
  affichables,
  libelleFil,
  libelleIndicateur,
  produitsFil,
  afficherMessage,
  codeValide,
  element,
  emailValide,
  formatDate,
  formatMontant,
  garderSession,
  libelleProduit,
  lireSession,
  oublierSession,
} from './espaces-outils.js';

// Console de l'équipe (ARCHITECTURE.md §5, DT-043) : connexion par code email puis code de
// l'application d'authentification ; chaque onglet n'apparaît que si le membre en a le droit
// (la base vérifie de toute façon chaque lecture et chaque modification).

const ESPACE = 'console';
const message = document.getElementById('message');
const contenu = document.getElementById('contenu');
let profil = null;
let etape = null;

async function appelerConsole(action, corps = {}) {
  const entetes = { 'Content-Type': 'application/json' };
  const jeton = action === 'authentifier' ? etape : lireSession(ESPACE)?.jeton;
  if (jeton) entetes.Authorization = `Bearer ${jeton}`;
  let reponse;
  try {
    reponse = await fetch(`${adresseApi()}/api/console/${action}`, { method: 'POST', headers: entetes, body: JSON.stringify(corps) });
  } catch {
    return { ok: false, statut: 0, corps: { erreur: 'Connexion impossible. Vérifiez votre réseau et réessayez.' } };
  }
  const corpsReponse = await reponse.json().catch(() => ({}));
  if (reponse.status === 401 && !['code', 'verifier', 'authentifier'].includes(action)) {
    oublierSession(ESPACE);
    montrerConnexion();
  }
  return { ok: reponse.ok, statut: reponse.status, corps: corpsReponse };
}

const peut = (droit) => Boolean(profil?.superAdmin || profil?.droits?.includes(droit));

// ----------------------------------------------------------------------------
// Petits outils d'affichage

function tableau(colonnes, lignes, vide = 'Rien pour le moment.') {
  if (!lignes?.length) return element('p', { classe: 'aide' }, vide);
  return element(
    'div',
    { classe: 'tableau-defile' },
    element(
      'table',
      {},
      element('thead', {}, element('tr', {}, ...colonnes.map((c) => element('th', {}, c.titre)))),
      element('tbody', {}, ...lignes.map((l) => element('tr', {}, ...colonnes.map((c) => element('td', {}, c.rendu ? c.rendu(l) : String(l[c.cle] ?? '—')))))),
    ),
  );
}

const montant = (cle, devise = 'devise') => (l) => formatMontant(Number(l[cle] ?? 0), l[devise] ?? 'XOF');
const date = (cle) => (l) => (l[cle] ? formatDate(l[cle]) : '—');
const ouiNon = (cle) => (l) => element('span', { classe: `badge ${l[cle] ? 'ok' : 'ko'}` }, l[cle] ? 'Oui' : 'Non');

function filtrePeriode(surChangement) {
  const aujourdHui = new Date();
  const ilYa30 = new Date(aujourdHui.getTime() - 30 * 86400000);
  const debut = element('input', { type: 'date', value: ilYa30.toISOString().slice(0, 10) });
  const fin = element('input', { type: 'date', value: aujourdHui.toISOString().slice(0, 10) });
  const bouton = element('button', { type: 'button', classe: 'action secondaire' }, 'Afficher');
  const lire = () => ({ debut: debut.value, fin: new Date(new Date(fin.value).getTime() + 86400000).toISOString().slice(0, 10) });
  bouton.addEventListener('click', () => surChangement(lire()));
  return {
    bloc: element('div', { classe: 'filtre-periode' }, element('label', {}, 'Du ', debut), element('label', {}, 'au ', fin), bouton),
    lire,
  };
}

async function executer(action, corps, reussite) {
  const r = await appelerConsole(action, corps);
  if (r.ok) {
    afficherMessage(message, reussite, 'succes');
    return r;
  }
  afficherMessage(message, r.corps.erreur ?? 'L’action n’a pas abouti.');
  return null;
}

/** Heure de l'enregistrement, montrée avec la nouvelle valeur (interface 06). */
function heure() {
  return new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function erreurLecture(r) {
  return element('p', { classe: 'message erreur' }, r.corps.erreur ?? 'Lecture impossible.');
}

// ----------------------------------------------------------------------------
// Onglets

const ONGLETS = [
  { id: 'tableau', titre: 'Tableau de bord', droit: 'console.lire', afficher: ongletTableau },
  { id: 'prix', titre: 'Prix', droit: 'prix.lire', afficher: ongletPrix },
  { id: 'finance', titre: 'Finance', droit: 'finance.lire', afficher: ongletFinance },
  { id: 'anomalies', titre: 'Anomalies et avoirs', droit: 'console.lire', afficher: ongletAnomalies },
  { id: 'equipe', titre: 'Équipe', droit: null, afficher: ongletEquipe },
  { id: 'entreprises', titre: 'Entreprises', droit: 'console.lire', afficher: ongletEntreprises },
  { id: 'referentiels', titre: 'Métiers et listes', droit: 'referentiels.lire', afficher: ongletReferentiels },
  { id: 'pays', titre: 'Pays et paiement', droit: 'pays.lire', afficher: ongletPays },
  { id: 'ia', titre: 'IA', droit: 'ia.journal.lire', afficher: ongletIa },
  { id: 'avis', titre: 'Avis et commentaires', droit: 'commentaires.moderer', afficher: ongletAvis },
  { id: 'cgu', titre: 'CGU', droit: 'cgu.publier', afficher: ongletCgu },
  { id: 'journal', titre: 'Journal', droit: 'historique.lire', afficher: ongletJournal },
];

function ongletsVisibles() {
  return ONGLETS.filter((o) => (o.droit ? peut(o.droit) : profil?.superAdmin));
}

function ouvrirOnglet(id) {
  // Interface 07 : onglets accessibles au clavier (un seul arrêt de tabulation, flèches).
  for (const b of document.querySelectorAll('#onglets button')) {
    const choisi = b.dataset.onglet === id;
    b.setAttribute('aria-selected', String(choisi));
    b.tabIndex = choisi ? 0 : -1;
  }
  contenu.setAttribute('role', 'tabpanel');
  contenu.setAttribute('aria-labelledby', `onglet-${id}`);
  contenu.tabIndex = 0;
  afficherMessage(message, '');
  contenu.replaceChildren(element('p', { classe: 'aide' }, 'Chargement…'));
  const o = ONGLETS.find((x) => x.id === id);
  o?.afficher().catch(() => contenu.replaceChildren(element('p', { classe: 'message erreur' }, 'Affichage impossible.')));
}

function carteIndicateur(i) {
  const { libelle } = libelleIndicateur(i.indicateur);
  const nombre = i.nombre == null ? '—' : String(i.nombre);
  const montantTexte = i.montant == null ? null : formatMontant(Number(i.montant), i.devise ?? 'XOF');
  return element('div', { classe: 'compteur' },
    element('div', { classe: 'valeur' }, nombre),
    element('div', { classe: 'nom' }, libelle),
    element('div', { classe: 'montant-compteur' }, montantTexte ?? '—'));
}

async function ongletTableau() {
  const periode = filtrePeriode(charger);
  async function charger(p) {
    const r = await appelerConsole('tableau', p);
    if (!r.ok) return contenu.replaceChildren(periode.bloc, erreurLecture(r));
    const indicateurs = r.corps.indicateurs ?? [];
    const groupe = (portee) => indicateurs.filter((i) => libelleIndicateur(i.indicateur).portee === portee)
      .sort((a, b) => Number(libelleIndicateur(a.indicateur).simule) - Number(libelleIndicateur(b.indicateur).simule));
    const surPeriode = groupe('periode');
    const aDate = groupe('a_date');
    contenu.replaceChildren(
      element('h2', {}, 'Tableau de bord'),
      periode.bloc,
      element('h3', {}, 'Sur la période choisie'),
      surPeriode.length ? element('div', { classe: 'compteurs clair' }, ...surPeriode.map(carteIndicateur)) : element('p', { classe: 'aide' }, 'Rien sur la période.'),
      element('h3', {}, 'À ce jour'),
      aDate.length ? element('div', { classe: 'compteurs clair' }, ...aDate.map(carteIndicateur)) : element('p', { classe: 'aide' }, 'Rien en cours.'),
      element('p', { classe: 'aide' }, 'Un tiret signifie « sans objet ». Les avoirs déduits ne comptent que les commandes payées ; ceux retenus par une commande en attente sont comptés à part, comme réservés.'),
      element('h3', {}, 'Fil d’activité'),
      tableau(
        [
          { titre: 'Quand', rendu: date('horodatage') },
          { titre: 'Catégorie', rendu: (l) => libelleFil(l.categorie) },
          { titre: 'Événement', rendu: (l) => libelleFil(l.evenement) },
          { titre: 'Détail', rendu: (l) => (l.categorie === 'paiement' ? produitsFil(l.detail) : l.categorie === 'abonnement' ? libelleFil(l.detail) : '—') },
          { titre: 'Pays', cle: 'pays' },
          { titre: 'Montant', rendu: (l) => (l.montant == null ? '—' : formatMontant(Number(l.montant), l.devise ?? 'XOF')) },
        ],
        r.corps.fil,
        'Aucune activité sur la période.',
      ),
    );
  }
  await charger(periode.lire());
}

async function ongletPrix() {
  const r = await appelerConsole('prix');
  if (!r.ok) return contenu.replaceChildren(erreurLecture(r));
  const modifiable = peut('prix.modifier');
  // Interface 06 : la ligne reste en place ; la nouvelle valeur et l'heure s'affichent à côté.
  const cellulePrix = (valeur, enregistrer, nom) => {
    if (!modifiable) return formatMontant(Number(valeur));
    const champ = element('input', { type: 'number', min: '0', step: '1', value: String(valeur), classe: 'prix-cellule', 'aria-label': `Nouveau prix : ${nom}` });
    const bouton = element('button', { type: 'button', classe: 'secondaire' }, 'Enregistrer');
    const note = element('span', { classe: 'note-enregistrement', role: 'status' });
    let actuel = Number(valeur);
    bouton.addEventListener('click', async () => {
      const nouveau = Number(champ.value);
      if (nouveau === actuel) return void (note.textContent = 'Inchangé.');
      bouton.disabled = true;
      const ok = await enregistrer(nouveau);
      bouton.disabled = false;
      if (ok) {
        note.textContent = `Enregistré : ${formatMontant(actuel)} → ${formatMontant(nouveau)} à ${heure()}`;
        actuel = nouveau;
      } else note.textContent = 'Non enregistré.';
    });
    return element('div', { classe: 'actions' }, champ, bouton, note);
  };
  const filtre = element('input', { type: 'search', placeholder: 'Filtrer : service ou palier', 'aria-label': 'Filtrer la grille' });
  const zoneGrille = element('div', {});
  const grille = r.corps.grille ?? [];
  const afficherGrille = () => {
    const q = filtre.value.trim().toLowerCase();
    const lignes = q ? grille.filter((l) => `${libelleProduit(l.produit)} ${l.produit} ${l.palierPays}`.toLowerCase().includes(q)) : grille;
    zoneGrille.replaceChildren(
      element('p', { classe: 'aide' }, `${lignes.length} ligne(s) sur ${grille.length}`),
      tableau(
        [
          { titre: 'Service', rendu: (l) => libelleProduit(l.produit) },
          { titre: 'Palier', cle: 'palierPays' },
          { titre: 'Prix', rendu: (l) => cellulePrix(l.prix, (prix) => executer('prix-modifier', { produit: l.produit, palierPays: l.palierPays, prix }, `${libelleProduit(l.produit)} (${l.palierPays}) : ${formatMontant(prix)} enregistré à ${heure()}.`), `${libelleProduit(l.produit)}, ${l.palierPays}`) },
          { titre: 'Modifié le', rendu: date('modifieLe') },
        ],
        lignes,
        'Aucune ligne pour ce filtre.',
      ),
    );
  };
  filtre.addEventListener('input', afficherGrille);
  afficherGrille();
  const historique = peut('historique.lire') ? await appelerConsole('historique') : null;
  contenu.replaceChildren(...affichables(
    element('h2', {}, 'Grille tarifaire'),
    element('p', { classe: 'aide' }, 'Un prix enregistré s’applique tout de suite et reste dans l’historique.'),
    filtre,
    zoneGrille,
    element('h3', {}, 'Analyse multi-CV : prix par CV selon la tranche'),
    tableau(
      [
        { titre: 'Tranche', rendu: (l) => `Tranche ${(r.corps.tranches ?? []).indexOf(l) + 1}` },
        { titre: 'Nombre de CV', rendu: (l) => (l.maxCv ? `${l.minCv} à ${l.maxCv}` : `${l.minCv} et plus`) },
        { titre: 'Prix par CV', rendu: (l) => cellulePrix(l.prixParCv, (prixParCv) => executer('tranche-modifier', { minCv: l.minCv, prixParCv }, `Tranche à partir de ${l.minCv} CV : ${formatMontant(prixParCv)} par CV, enregistré à ${heure()}.`), `tranche à partir de ${l.minCv} CV`) },
      ],
      r.corps.tranches,
    ),
    historique?.ok
      ? element(
          'div',
          {},
          element('h3', {}, 'Historique des prix'),
          tableau(
            [
              { titre: 'Quand', rendu: date('modifie_le') },
              { titre: 'Service', rendu: (l) => (l.produit ? libelleProduit(l.produit) : `Tranche ${l.tranche_min}`) },
              { titre: 'Palier', cle: 'palier_pays' },
              { titre: 'Avant', rendu: (l) => (l.ancien_prix == null ? '—' : formatMontant(Number(l.ancien_prix))) },
              { titre: 'Après', rendu: (l) => (l.nouveau_prix == null ? 'Supprimé' : formatMontant(Number(l.nouveau_prix))) },
            ],
            historique.corps,
          ),
        )
      : null,
  ));
}

async function ongletFinance() {
  const periode = filtrePeriode(charger);
  async function charger(p) {
    const [r, liste] = await Promise.all([appelerConsole('finance', p), appelerConsole('paiements', p)]);
    if (!r.ok) return contenu.replaceChildren(periode.bloc, erreurLecture(r));
    contenu.replaceChildren(
      element('h2', {}, 'Finance'),
      periode.bloc,
      element('h3', {}, 'Revenus par service'),
      tableau(
        [
          { titre: 'Service', rendu: (l) => libelleProduit(l.produit) },
          { titre: 'Pays', cle: 'pays' },
          { titre: 'Ventes', cle: 'nb' },
          { titre: 'Brut', rendu: montant('brut') },
          { titre: 'Frais', rendu: montant('frais') },
          { titre: 'Net attendu', rendu: montant('net_attendu') },
        ],
        r.corps.revenus,
        'Aucune vente sur la période.',
      ),
      element('h3', {}, 'Versements des agrégateurs'),
      tableau(
        [
          { titre: 'Agrégateur', cle: 'agregateur' },
          { titre: 'Net attendu', rendu: montant('net_attendu') },
          { titre: 'Versé', rendu: montant('verse') },
          { titre: 'Écart', rendu: montant('ecart') },
        ],
        r.corps.versements,
      ),
      element('h3', {}, 'Services offerts'),
      tableau([{ titre: 'Service', rendu: (l) => libelleProduit(l.produit) }, { titre: 'Nombre', cle: 'nb' }], r.corps.offerts),
      element('h3', {}, 'Paiements'),
      liste.ok
        ? tableau(
            [
              { titre: 'Date', rendu: date('date_paiement') },
              { titre: 'Client', cle: 'client_nom' },
              { titre: 'Service', rendu: (l) => libelleProduit(l.produit) },
              { titre: 'Montant', rendu: montant('montant') },
              { titre: 'Statut', cle: 'statut' },
              { titre: 'Moyen', cle: 'moyen_paiement' },
            ],
            liste.corps,
            'Aucun paiement sur la période.',
          )
        : erreurLecture(liste),
    );
  }
  await charger(periode.lire());
}

async function ongletAnomalies() {
  const r = await appelerConsole('anomalies');
  if (!r.ok) return contenu.replaceChildren(erreurLecture(r));
  const ecarts = tableau(
    [
      { titre: 'Agrégateur', cle: 'agregateur' },
      { titre: 'Référence', cle: 'reference_paiement' },
      { titre: 'Écart', cle: 'type_ecart' },
      { titre: 'État', cle: 'etat' },
      {
        titre: '',
        rendu: (l) => {
          if (!peut('finance.rapprocher') || l.etat !== 'ouvert') return '';
          const b = element('button', { type: 'button', classe: 'secondaire' }, 'Marquer traité');
          b.addEventListener('click', async () => {
            const motif = window.prompt('Motif du traitement');
            if (!motif) return;
            if (await executer('ecart-traiter', { agregateur: l.agregateur, reference: l.reference_paiement, type: l.type_ecart, etat: 'traite', motif }, 'Écart traité.')) ongletAnomalies();
          });
          return b;
        },
      },
    ],
    r.corps.ecarts,
    'Aucun écart de rapprochement.',
  );
  const formAvoir = peut('avoirs.emettre')
    ? (() => {
        const client = element('input', { required: true, placeholder: 'Identifiant du candidat ou de l’entreprise' });
        const type = element('select', {}, element('option', { value: 'candidat' }, 'Candidat'), element('option', { value: 'entreprise' }, 'Entreprise'));
        const montantAvoir = element('input', { type: 'number', min: '1', required: true });
        const motif = element('input', { required: true, maxlength: '500' });
        const f = element(
          'form',
          { classe: 'formulaire' },
          element('h3', {}, 'Émettre un avoir (geste commercial)'),
          element('p', { classe: 'aide' }, 'Valable 12 mois sur tout service, jamais remboursé en argent.'),
          element('div', { classe: 'ligne' }, element('label', {}, 'Client', type), element('label', {}, 'Identifiant', client), element('label', {}, 'Montant (F CFA)', montantAvoir)),
          element('label', {}, 'Motif', motif),
          element('div', { classe: 'actions' }, element('button', { type: 'submit' }, 'Émettre l’avoir')),
        );
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          const corps = { montant: Number(montantAvoir.value), motif: motif.value, [type.value]: client.value.trim() };
          if (await executer('avoir-emettre', corps, 'Avoir émis.')) ongletAnomalies();
        });
        return f;
      })()
    : null;
  contenu.replaceChildren(...affichables(
    element('h2', {}, 'Anomalies de paiement'),
    tableau(
      [
        { titre: 'Quand', rendu: date('horodatage') },
        { titre: 'Nature', cle: 'nature' },
        { titre: 'Référence', cle: 'reference' },
        { titre: 'Service', rendu: (l) => (l.produit ? libelleProduit(l.produit) : '—') },
        { titre: 'Montant', rendu: montant('montant') },
      ],
      r.corps.anomalies,
      'Aucune anomalie.',
    ),
    element('h3', {}, 'Avoirs'),
    tableau(
      [
        { titre: 'Numéro', cle: 'numero' },
        { titre: 'Origine', cle: 'origine' },
        { titre: 'Montant', rendu: montant('montant') },
        { titre: 'Solde', rendu: montant('solde') },
        { titre: 'Expire le', rendu: date('expire_le') },
      ],
      r.corps.avoirs,
      'Aucun avoir.',
    ),
    formAvoir,
    element('h3', {}, 'Écarts de rapprochement'),
    ecarts,
  ));
}

async function ongletEquipe() {
  const r = await appelerConsole('equipe');
  if (!r.ok) return contenu.replaceChildren(erreurLecture(r));
  const droits = r.corps.droits ?? [];
  const casesDroits = (coches = []) =>
    element('div', {}, ...droits.map((d) => element('label', { classe: 'case' }, element('input', { type: 'checkbox', value: d.code, checked: coches.includes(d.code) }), `${d.description} (${d.code})`)));
  const cochees = (bloc) => [...bloc.querySelectorAll('input:checked')].map((c) => c.value);

  const lignes = (r.corps.membres ?? []).map((m) => {
    const actions = element('div', { classe: 'actions' });
    if (!m.superAdmin) {
      const bDroits = element('button', { type: 'button', classe: 'secondaire' }, 'Droits');
      const bStatut = element('button', { type: 'button', classe: 'secondaire' }, m.actif ? 'Désactiver' : 'Réactiver');
      const bTotp = element('button', { type: 'button', classe: 'secondaire' }, 'Nouveau téléphone');
      bDroits.addEventListener('click', () => {
        const bloc = casesDroits(m.droits);
        const ok = element('button', { type: 'button' }, 'Enregistrer les droits');
        ok.addEventListener('click', async () => {
          if (await executer('membre-droits', { cible: m.id, droits: cochees(bloc) }, 'Droits enregistrés.')) ongletEquipe();
        });
        actions.replaceChildren(element('div', { classe: 'formulaire' }, bloc, ok));
      });
      bStatut.addEventListener('click', async () => {
        if (await executer('membre-statut', { cible: m.id, actif: !m.actif }, m.actif ? 'Compte désactivé.' : 'Compte réactivé.')) ongletEquipe();
      });
      bTotp.addEventListener('click', async () => {
        if (!window.confirm(`Effacer l’application d’authentification de ${m.nom} ? Il en ajoutera une nouvelle à sa prochaine connexion.`)) return;
        if (await executer('membre-reinitialiser', { cible: m.id }, 'Authentification réinitialisée.')) ongletEquipe();
      });
      actions.append(bDroits, bStatut, bTotp);
    }
    return { ...m, actions };
  });

  const nom = element('input', { required: true, maxlength: '120' });
  const adresse = element('input', { type: 'email', required: true, maxlength: '254' });
  const blocDroits = casesDroits();
  const form = element(
    'form',
    { classe: 'formulaire' },
    element('h3', {}, 'Ajouter un membre'),
    element('div', { classe: 'ligne' }, element('label', {}, 'Nom', nom), element('label', {}, 'Adresse email', adresse)),
    element('p', { classe: 'aide' }, 'Droits accordés :'),
    blocDroits,
    element('div', { classe: 'actions' }, element('button', { type: 'submit' }, 'Créer le compte')),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await executer('membre-creer', { nom: nom.value, email: adresse.value, droits: cochees(blocDroits) }, 'Compte créé : le membre se connecte avec son adresse email.')) ongletEquipe();
  });

  contenu.replaceChildren(
    element('h2', {}, 'Équipe'),
    tableau(
      [
        { titre: 'Nom', rendu: (m) => (m.superAdmin ? `${m.nom} (super-administrateur)` : m.nom) },
        { titre: 'Email', cle: 'email' },
        { titre: 'Actif', rendu: ouiNon('actif') },
        { titre: 'Double vérification', rendu: ouiNon('authentification') },
        { titre: 'Droits', rendu: (m) => (m.superAdmin ? 'Tous' : m.droits.join(', ') || 'Aucun') },
        { titre: '', rendu: (m) => m.actions },
      ],
      lignes,
    ),
    form,
  );
}

async function ongletPays() {
  const r = await appelerConsole('pays');
  if (!r.ok) return contenu.replaceChildren(erreurLecture(r));
  const etatPays = (l) => {
    const badge = element('span', { classe: `badge ${l.etat === 'ouvert' ? 'ok' : l.etat === 'ferme' ? 'ko' : 'attente'}` }, { ouvert: 'Ouvert', ferme: 'Fermé', en_preparation: 'En préparation' }[l.etat] ?? l.etat);
    if (!peut('pays.gerer')) return badge;
    const choix = element('select', { 'aria-label': `État de ${l.nom}` }, ...['en_preparation', 'ouvert', 'ferme'].map((e) => element('option', { value: e, selected: e === l.etat }, { ouvert: 'Ouvert', ferme: 'Fermé', en_preparation: 'En préparation' }[e])));
    choix.addEventListener('change', async () => {
      const libelle = { ouvert: 'Ouvert', ferme: 'Fermé', en_preparation: 'En préparation' }[choix.value];
      if (await executer('pays-etat', { code: l.code, etat: choix.value }, `${l.nom} : « ${libelle} » enregistré à ${heure()}.`)) ongletPays();
      else choix.value = l.etat;
    });
    return element('div', { classe: 'actions' }, badge, choix);
  };
  // E3 (DT-050) : ce qui manque à chaque pays pour accueillir de vrais clients.
  const prets = r.corps.prets ?? [];
  const blocPrets = prets.length
    ? element('div', {},
      element('h3', {}, 'Pays prêts à ouvrir'),
      element('p', { classe: 'aide' }, 'Contrôlé par la base : CGU publiées avec leur texte pour chaque public, agrégateur réel actif, tarifs, lois et règles validées, sources d’offres, FAQ validées.'),
      element('ul', { classe: 'liste' }, ...prets.map((x) => element('li', {},
        element('div', { classe: 'titre' }, `${x.nom} `, element('span', { classe: `badge ${x.pret ? 'ok' : 'attente'}` }, x.pret ? 'Prêt' : `${x.manques.length} point(s) manquant(s)`)),
        x.pret ? null : element('div', { classe: 'detail' }, `À faire : ${x.manques.join(' ; ')}.`)))))
    : null;
  contenu.replaceChildren(...affichables(
    element('h2', {}, 'Pays'),
    blocPrets,
    tableau(
      [
        { titre: 'Pays', rendu: (l) => `${l.nom} (${l.code})` },
        { titre: 'Devise', cle: 'devise' },
        { titre: 'Palier', cle: 'palier_pays' },
        { titre: 'État', rendu: etatPays },
        { titre: 'À régler avant ouverture', rendu: (l) => (l.problemes?.length ? l.problemes.join(' ; ') : '—') },
      ],
      r.corps.pays,
    ),
    element('h3', {}, 'Agrégateurs de paiement'),
    tableau(
      [
        { titre: 'Agrégateur', rendu: (l) => `${l.nom} (${l.code})` },
        { titre: 'Mode', cle: 'mode' },
        { titre: 'Pays', rendu: (l) => (l.pays ?? []).join(', ') || '—' },
        {
          titre: 'Actif',
          rendu: (l) => {
            if (!peut('agregateurs.gerer')) return ouiNon('actif')(l);
            const b = element('button', { type: 'button', classe: 'secondaire' }, l.actif ? 'Désactiver' : 'Activer');
            b.addEventListener('click', async () => {
              if (await executer('agregateur-actif', { code: l.code, actif: !l.actif }, 'Agrégateur enregistré.')) ongletPays();
            });
            return element('div', { classe: 'actions' }, ouiNon('actif')(l), b);
          },
        },
      ],
      r.corps.agregateurs,
      'Aucun agrégateur branché pour le moment.',
    ),
    ...(peut('agregateurs.gerer') ? formulairesAgregateurs(r.corps.pays ?? [], r.corps.agregateurs ?? []) : []),
  ));
}

// Ajouter un agrégateur réel (code connu du serveur, ex. « paydunya ») et le relier à un pays.
function formulairesAgregateurs(pays, agregateurs) {
  const codeAg = element('input', { required: true, maxlength: '30', pattern: '[a-z0-9_]{2,30}', placeholder: 'paydunya' });
  const nomAg = element('input', { required: true, maxlength: '120', placeholder: 'PayDunya' });
  const ajout = element(
    'form',
    { classe: 'formulaire' },
    element('h3', {}, 'Ajouter un agrégateur'),
    element('div', { classe: 'ligne' }, element('label', {}, 'Code', codeAg), element('label', {}, 'Nom', nomAg)),
    element('p', { classe: 'aide' }, 'Le code doit être celui que le serveur connaît (paydunya). L’agrégateur reste inactif tant que vous ne l’activez pas.'),
    element('div', { classe: 'actions' }, element('button', { type: 'submit' }, 'Ajouter')),
  );
  ajout.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await executer('agregateur-ajouter', { code: codeAg.value.trim().toLowerCase(), nom: nomAg.value }, 'Agrégateur ajouté.')) ongletPays();
  });
  if (!agregateurs.length) return [ajout];
  const choixAg = element('select', { 'aria-label': 'Agrégateur' }, ...agregateurs.map((a) => element('option', { value: a.code }, a.nom)));
  const choixPays = element('select', { 'aria-label': 'Pays' }, ...pays.map((p) => element('option', { value: p.code }, `${p.nom} (${p.code})`)));
  const lien = element(
    'form',
    { classe: 'formulaire' },
    element('h3', {}, 'Relier un agrégateur à un pays'),
    element('div', { classe: 'ligne' }, element('label', {}, 'Agrégateur', choixAg), element('label', {}, 'Pays', choixPays)),
    element('div', { classe: 'actions' }, element('button', { type: 'submit' }, 'Relier')),
  );
  lien.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await executer('agregateur-pays', { agregateur: choixAg.value, pays: choixPays.value }, 'Pays relié à l’agrégateur.')) ongletPays();
  });
  return [ajout, lien];
}

// Listes de référence (DT-063) : métiers et types d'expérience, diplômes, compétences…
const LISTES_REFERENCE = {
  metier: 'Métiers', diplome: 'Diplômes', specialite: 'Spécialités de diplôme', competence: 'Compétences',
  certificat: 'Certificats', langue: 'Langues', permis: 'Permis de conduire', cadre: 'Types d’expérience',
};
let listeReference = 'metier';

/** Forme comparable pour la recherche : sans accents ni majuscules. */
const sansAccents = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

async function ongletReferentiels() {
  const r = await appelerConsole('referentiels');
  if (!r.ok) return contenu.replaceChildren(erreurLecture(r));
  const { termes, niveaux, secteurs, pays } = r.corps;
  const niveau = Object.fromEntries(niveaux.map((n) => [n.code, n.libelle]));
  const choix = element('select', {}, ...Object.entries(LISTES_REFERENCE).map(([code, nom]) => element('option', { value: code, selected: code === listeReference }, nom)));
  const recherche = element('input', { type: 'search', placeholder: 'comptable, accountant…' });
  const nombre = element('p', { classe: 'aide', role: 'status' });
  const zone = element('div', {});
  const zoneFiche = element('div', {});
  const ouvrir = (t) => {
    zoneFiche.replaceChildren(ficheReference(listeReference, t, { cadres: termes.filter((x) => x.liste === 'cadre'), niveaux, secteurs, pays }, () => zoneFiche.replaceChildren()));
    zoneFiche.scrollIntoView({ block: 'start' });
    zoneFiche.querySelector('input')?.focus();
  };
  const ajouter = element('button', { type: 'button', classe: 'action', onclick: () => ouvrir(null) }, 'Ajouter');

  const afficher = () => {
    const q = sansAccents(recherche.value.trim());
    const lignes = termes.filter((t) => t.liste === listeReference && (!q || [t.libelle, ...t.synonymes].some((n) => sansAccents(n).includes(q))));
    nombre.textContent = `${LISTES_REFERENCE[listeReference]} : ${lignes.length}`;
    const colonnes = [{ titre: 'Nom', cle: 'libelle' }];
    if (listeReference === 'metier') {
      colonnes.push(
        { titre: 'Types d’expérience (★ = plus riche)', rendu: (t) => t.cadres.map((c) => `${c.libelle}${c.plusRiche ? ' ★' : ''}`).join(', ') },
        { titre: 'Secteurs', rendu: (t) => t.secteurs.join(', ') });
    }
    if (listeReference === 'diplome') colonnes.push({ titre: 'Niveau', rendu: (t) => niveau[t.niveau] ?? 'À faire préciser' }, { titre: 'Pays', rendu: (t) => t.pays ?? 'Tous' });
    colonnes.push({ titre: 'Autres noms', rendu: (t) => t.synonymes.join(', ') || '—' }, { titre: 'Actif', rendu: ouiNon('actif') });
    if (peut('referentiels.modifier')) {
      colonnes.push({ titre: 'Fiche', rendu: (t) => element('button', { type: 'button', classe: 'secondaire', 'aria-label': `Modifier ${t.libelle}`, onclick: () => ouvrir(t) }, 'Modifier') });
    }
    zone.replaceChildren(tableau(colonnes, lignes, 'Aucune fiche ne porte ce nom.'));
  };
  choix.addEventListener('change', () => { listeReference = choix.value; zoneFiche.replaceChildren(); afficher(); });
  recherche.addEventListener('input', afficher);
  afficher();
  contenu.replaceChildren(...affichables(
    element('h2', {}, 'Métiers et listes'),
    element('p', { classe: 'aide' }, 'Ces listes servent à lire les CV et à chercher des profils. Un nom ne peut désigner qu’une seule fiche. « Plus riche » : à diplôme et années égaux, ce type d’expérience passe devant.'),
    element('div', { classe: 'formulaire' }, element('div', { classe: 'ligne' }, element('label', {}, 'Liste', choix), element('label', {}, 'Rechercher un nom', recherche))),
    peut('referentiels.modifier') ? element('div', { classe: 'actions' }, ajouter) : null,
    zoneFiche, nombre, zone,
  ));
}

function ficheReference(liste, t, { cadres, niveaux, secteurs, pays }, fermer) {
  const nom = element('input', { required: true, maxlength: '120', value: t?.libelle ?? '' });
  const synonymes = element('textarea', { rows: '4' });
  synonymes.value = (t?.synonymes ?? []).join('\n');
  const actif = element('input', { type: 'checkbox', checked: t?.actif ?? true });
  const blocs = [];
  let lire = () => ({});
  if (liste === 'metier') {
    // Un secteur désactivé depuis reste visible sur les fiches qui le portent.
    const casesSecteurs = [...new Set([...secteurs, ...(t?.secteurs ?? [])])].map((s) => element('input', { type: 'checkbox', value: s, checked: Boolean(t?.secteurs.includes(s)) }));
    const lignes = cadres.filter((c) => c.actif || t?.cadres.some((x) => x.code === c.code)).map((c) => {
      const a = t?.cadres.find((x) => x.code === c.code);
      return {
        code: c.code, defaut: c.libelle,
        choisi: element('input', { type: 'checkbox', checked: Boolean(a) }),
        nom: element('input', { maxlength: '120', value: a?.libelle ?? c.libelle, 'aria-label': `Nom affiché pour « ${c.libelle} »` }),
        riche: element('input', { type: 'checkbox', checked: Boolean(a?.plusRiche) }),
      };
    });
    // L'ordre choisi dans la fiche existante est gardé.
    const rang = (l) => { const i = (t?.cadres ?? []).findIndex((x) => x.code === l.code); return i < 0 ? 99 : i; };
    lignes.sort((x, y) => rang(x) - rang(y));
    const citp = element('input', { maxlength: '3', pattern: '[0-9]{3}', inputmode: 'numeric', value: t?.citp ?? '' });
    blocs.push(
      element('fieldset', {}, element('legend', {}, 'Types d’expérience de ce métier'),
        ...lignes.map((l) => element('div', { classe: 'ligne' },
          element('label', { classe: 'case' }, l.choisi, l.defaut), l.nom, element('label', { classe: 'case' }, l.riche, 'Expérience plus riche')))),
      element('fieldset', {}, element('legend', {}, 'Secteurs'), element('div', { classe: 'ligne' }, ...casesSecteurs.map((c) => element('label', { classe: 'case' }, c, c.value)))),
      element('label', {}, 'Groupe de la classification internationale CITP (3 chiffres, facultatif)', citp));
    lire = () => ({
      citp: citp.value.trim() || null,
      secteurs: casesSecteurs.filter((c) => c.checked).map((c) => c.value),
      cadres: lignes.filter((l) => l.choisi.checked).map((l) => ({ code: l.code, nom: l.nom.value.trim() === l.defaut ? null : l.nom.value.trim(), plusRiche: l.riche.checked })),
    });
  }
  if (liste === 'diplome') {
    const choixNiveau = element('select', {}, element('option', { value: '' }, 'À faire préciser par le candidat'), ...niveaux.map((n) => element('option', { value: n.code, selected: n.code === t?.niveau }, n.libelle)));
    const choixPays = element('select', {}, element('option', { value: '' }, 'Tous les pays'), ...pays.map((p) => element('option', { value: p.code, selected: p.code === t?.pays }, p.nom)));
    blocs.push(element('label', {}, 'Niveau', choixNiveau), element('label', {}, 'Pays', choixPays));
    lire = () => ({ niveau: choixNiveau.value || null, pays: choixPays.value || null });
  }
  const form = element('form', { classe: 'formulaire' },
    element('h3', {}, t ? `Modifier « ${t.libelle} »` : `Ajouter : ${LISTES_REFERENCE[liste]}`),
    element('label', {}, 'Nom officiel', nom),
    element('label', {}, 'Autres noms reconnus, un par ligne (français, anglais, féminin)', synonymes),
    ...blocs,
    element('label', { classe: 'case' }, actif, 'Fiche active'),
    element('div', { classe: 'actions' }, element('button', { type: 'submit', classe: 'action' }, 'Enregistrer'), element('button', { type: 'button', classe: 'action secondaire', onclick: fermer }, 'Annuler')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const corps = { liste, code: t?.code ?? null, majLe: t?.majLe ?? null, nom: nom.value, synonymes: synonymes.value.split('\n').map((x) => x.trim()).filter(Boolean), actif: actif.checked, ...lire() };
    const ok = await executer('referentiel-enregistrer', corps, `« ${nom.value.trim()} » enregistré à ${heure()}.`);
    if (ok) ongletReferentiels();
  });
  return form;
}

async function ongletIa() {
  const r = await appelerConsole('ia');
  if (!r.ok) return contenu.replaceChildren(erreurLecture(r));
  const modeles = (r.corps.modeles ?? []).map((m) => m.code);
  const routeModifiable = (l) => {
    if (!peut('ia.routes.modifier')) return l.principal;
    const choix = element('select', { 'aria-label': `Modèle de ${l.tache}` }, ...modeles.map((c) => element('option', { value: c, selected: c === l.principal }, c)));
    choix.addEventListener('change', async () => {
      const ok = await executer('route-ia', { ...l, principal: choix.value, escalade: l.escalade === choix.value ? null : l.escalade, secours: l.secours === choix.value ? null : l.secours },
        `Tâche « ${l.tache} » : modèle ${choix.value} (avant ${l.principal}) enregistré à ${heure()}.`);
      if (ok) ongletIa();
      else choix.value = l.principal;
    });
    return choix;
  };
  const cout = (r.corps.journal ?? []).reduce((s, l) => s + Number(l.cout_estime_usd ?? 0), 0);
  contenu.replaceChildren(
    element('h2', {}, 'Routeur IA'),
    element('div', { classe: 'compteurs' }, element('div', {}, element('strong', {}, `${cout.toFixed(2)} $`), element('span', {}, 'Coût estimé des dernières 24 h'))),
    // I1 (DT-050) : ce qui passe en premier quand la dépense du jour atteint le plafond.
    element('details', { classe: 'bloc' },
      element('summary', {}, 'Quand le plafond de dépense du jour est atteint'),
      element('p', {}, 'Seules les tâches prioritaires partent : certification, paiement, filtre des commentaires, notifications et lois. Les services payés des clients (rédaction, simulation, analyse de CV, recommandations) attendent ; rien n’est consommé et ils repartent le lendemain ou dès que le plafond est relevé.'),
      element('p', {}, 'Si beaucoup d’appels échouent, le marketing, les statistiques, les conseils gratuits et la revérification des entreprises attendent. Si la supervision ne peut pas lire la dépense, ces mêmes tâches attendent par prudence, une minute au moins.'),
      element('p', { classe: 'aide' }, 'Le plafond est une priorité, pas une limite stricte : les tâches prioritaires peuvent le dépasser. Le coût affiché est une estimation à partir des prix des modèles.')),
    element('h3', {}, 'Appels des dernières 24 heures'),
    tableau(
      [
        { titre: 'Tâche', cle: 'tache' },
        { titre: 'Modèle', cle: 'modele' },
        { titre: 'Appels', cle: 'appels' },
        { titre: 'Escalades', cle: 'escalades' },
        { titre: 'Erreurs', cle: 'erreurs' },
        { titre: 'Coût ($)', rendu: (l) => Number(l.cout_estime_usd ?? 0).toFixed(4) },
      ],
      r.corps.journal,
      'Aucun appel IA sur les dernières 24 heures.',
    ),
    element('h3', {}, 'Routes par tâche'),
    tableau(
      [
        { titre: 'Tâche', cle: 'tache' },
        { titre: 'Difficulté', cle: 'difficulte' },
        { titre: 'Modèle principal', rendu: routeModifiable },
        { titre: 'Escalade', rendu: (l) => l.escalade ?? '—' },
        { titre: 'Secours', rendu: (l) => l.secours ?? '—' },
        { titre: 'Active', rendu: ouiNon('active') },
      ],
      r.corps.routes,
    ),
    element('h3', {}, 'Modèles'),
    tableau(
      [
        { titre: 'Modèle', cle: 'code' },
        { titre: 'Fournisseur', cle: 'fournisseur' },
        { titre: 'Lit les images', rendu: ouiNon('litImages') },
        { titre: 'Entrée ($/M jetons)', cle: 'prixEntree' },
        { titre: 'Sortie ($/M jetons)', cle: 'prixSortie' },
        { titre: 'Actif', rendu: ouiNon('actif') },
      ],
      r.corps.modeles,
    ),
  );
}

/** DT-066 : statut affiché par les sites officiels. Une information : rien n'est à décider ici. */
async function ongletEntreprises() {
  const r = await appelerConsole('entreprises-statuts');
  if (!r.ok) return contenu.replaceChildren(element('h2', {}, 'Statut des entreprises'), erreurLecture(r));
  const decisions = { certifiee: 'Certifiée', a_corriger: 'Non certifiée', en_attente: 'En attente', en_cours: 'En cours' };
  contenu.replaceChildren(
    element('h2', {}, 'Statut des entreprises'),
    element('p', { classe: 'aide' }, 'Statut affiché par les impôts ou le registre au moment de la vérification, visible ici seulement. « Inactif » ne bloque pas la certification ; radiée, dissoute, en liquidation, fermée ou en cessation la bloque. « À regarder » : terme inconnu, qui n’a pas bloqué.'),
    tableau(
      [
        { titre: 'Entreprise', cle: 'entreprise' },
        { titre: 'Pays', rendu: (l) => l.pays ?? '—' },
        { titre: 'Statut affiché', rendu: (l) => (l.aVerifier ? element('span', {}, `${l.statutSite} `, element('span', { classe: 'badge attente' }, 'À regarder')) : l.statutSite) },
        { titre: 'Site', cle: 'site' },
        { titre: 'Décision', rendu: (l) => decisions[l.decision] ?? l.decision },
        { titre: 'Date', rendu: (l) => formatDate(l.le) },
      ],
      r.corps,
      'Aucun statut relevé pour le moment.',
    ),
  );
}

/** S4 (DT-049) : commentaires des recruteurs en attente, avec leur responsable et la décision. */
async function blocCommentaires() {
  const r = await appelerConsole('commentaires');
  if (!r.ok) return element('div', {}, element('h2', {}, 'Commentaires de recruteurs à relire'), erreurLecture(r));
  const lignes = (r.corps ?? []).map((c) => {
    const motif = element('input', { type: 'text', maxlength: '300', placeholder: 'Motif du refus (facultatif)', 'aria-label': 'Motif du refus' });
    const actions = element('div', { classe: 'actions' });
    if (!c.responsable) {
      const prendre = element('button', { type: 'button', classe: 'secondaire' }, 'Je m’en occupe');
      prendre.addEventListener('click', async () => {
        if (await executer('commentaire-prendre', { commentaire: c.id }, 'Commentaire pris en charge.')) ongletAvis();
      });
      actions.append(prendre);
    }
    const transmettre = element('button', { type: 'button' }, 'Transmettre au candidat');
    transmettre.addEventListener('click', async () => {
      if (await executer('commentaire-decider', { commentaire: c.id, transmettre: true }, 'Commentaire transmis.')) ongletAvis();
    });
    const refuser = element('button', { type: 'button', classe: 'secondaire' }, 'Refuser');
    refuser.addEventListener('click', async () => {
      if (await executer('commentaire-decider', { commentaire: c.id, transmettre: false, motif: motif.value.trim() }, 'Commentaire refusé.')) ongletAvis();
    });
    actions.append(transmettre, refuser);
    const suivi = c.responsable ? `Pris en charge par ${c.responsable}${c.prisLe ? ` le ${formatDate(c.prisLe)}` : ''}` : 'Personne ne s’en occupe encore';
    return element('li', {}, element('div', { classe: 'titre' }, `${c.entreprise} · reçu le ${formatDate(c.le)} `, element('span', { classe: 'badge attente' }, 'À relire')),
      element('p', {}, c.texte), element('div', { classe: 'detail' }, suivi), motif, actions);
  });
  return element(
    'div',
    {},
    element('h2', {}, 'Commentaires de recruteurs à relire'),
    element('p', { classe: 'aide' }, 'Le filtre n’a pas su trancher ces commentaires. Un commentaire transmis apparaît chez le candidat, sans l’identité de l’entreprise. Chaque décision est gardée au journal.'),
    lignes.length ? element('ul', { classe: 'liste' }, ...lignes) : element('p', { classe: 'aide' }, 'Aucun commentaire en attente.'),
  );
}

async function ongletAvis() {
  const commentaires = await blocCommentaires();
  if (!profil?.superAdmin) return contenu.replaceChildren(commentaires);
  const r = await appelerConsole('avis');
  if (!r.ok) return contenu.replaceChildren(commentaires, erreurLecture(r));
  const lignes = (r.corps ?? []).map((a) => {
    const etat = a.publie
      ? element('span', { classe: 'badge ok' }, 'Publié')
      : a.filtre === 'bloque'
        ? element('span', { classe: 'badge ko' }, 'Bloqué par le filtre')
        : element('span', { classe: 'badge attente' }, a.filtre === 'ok' ? 'À relire' : 'À relire (doute du filtre)');
    const actions = element('div', { classe: 'actions' });
    if (a.filtre !== 'bloque') {
      const b = element('button', { type: 'button', classe: a.publie ? 'secondaire' : '' }, a.publie ? 'Retirer' : 'Publier');
      b.addEventListener('click', async () => {
        if (await executer('avis-publier', { avis: a.id, publier: !a.publie }, a.publie ? 'Avis retiré.' : 'Avis publié.')) ongletAvis();
      });
      actions.append(b);
    }
    return element('li', {}, element('div', { classe: 'titre' }, `${'★'.repeat(a.note)}${'☆'.repeat(5 - a.note)} · ${a.auteur === 'candidat' ? 'Candidat' : 'Recruteur'}${a.pays ? ` · ${a.pays}` : ''} `, etat), element('p', {}, a.texte), element('div', { classe: 'detail' }, formatDate(a.le)), actions);
  });
  contenu.replaceChildren(
    commentaires,
    element('h2', {}, 'Avis à relire'),
    element('p', { classe: 'aide' }, 'Un avis n’apparaît sur le site qu’après votre accord. Le nom et l’entreprise ne sont jamais montrés.'),
    lignes.length ? element('ul', { classe: 'liste' }, ...lignes) : element('p', { classe: 'aide' }, 'Aucun avis pour le moment.'),
  );
}

async function ongletCgu() {
  const r = await appelerConsole('cgu');
  if (!r.ok) return contenu.replaceChildren(erreurLecture(r));
  const publicCgu = element('select', {}, element('option', { value: 'candidat' }, 'Candidats'), element('option', { value: 'recruteur' }, 'Recruteurs'));
  const pays = element('input', { maxlength: '2', placeholder: 'BF (vide = tous les pays)' });
  const version = element('input', { required: true, maxlength: '40', placeholder: '1.0' });
  const vigueur = element('input', { type: 'date' });
  const clause = element('input', { type: 'checkbox', checked: true });
  const texteCgu = element('textarea', { required: true, placeholder: 'Collez ici le texte validé des CGU' });
  const form = element(
    'form',
    { classe: 'formulaire' },
    element('h3', {}, 'Publier une version validée'),
    element('p', { classe: 'aide' }, 'Le texte est rédigé par l’agent juridique et validé par vous. La base garde son empreinte pour prouver la version acceptée par chaque compte.'),
    element('div', { classe: 'ligne' }, element('label', {}, 'Public', publicCgu), element('label', {}, 'Pays', pays), element('label', {}, 'Version', version), element('label', {}, 'En vigueur le', vigueur)),
    element('label', { classe: 'case' }, clause, 'Contient la clause d’analyse par IA'),
    element('label', {}, 'Texte', texteCgu),
    element('div', { classe: 'actions' }, element('button', { type: 'submit' }, 'Publier la version')),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const corps = { public: publicCgu.value, pays: pays.value.trim().toUpperCase() || null, version: version.value, texte: texteCgu.value, clauseIa: clause.checked, enVigueurLe: vigueur.value || null };
    if (await executer('cgu-publier', corps, 'Version publiée.')) ongletCgu();
  });
  contenu.replaceChildren(
    element('h2', {}, 'Conditions générales'),
    tableau(
      [
        { titre: 'Public', cle: 'public' },
        { titre: 'Pays', rendu: (l) => l.pays ?? 'Tous' },
        { titre: 'Version', cle: 'version' },
        { titre: 'Clause IA', rendu: ouiNon('clauseIa') },
        { titre: 'En vigueur le', rendu: date('enVigueurLe') },
        { titre: 'Publiée par', cle: 'publieePar' },
      ],
      r.corps,
      'Aucune version publiée.',
    ),
    form,
  );
}

async function ongletJournal() {
  const r = await appelerConsole('journal');
  if (!r.ok) return contenu.replaceChildren(erreurLecture(r));
  contenu.replaceChildren(
    element('h2', {}, 'Journal de l’administration'),
    tableau(
      [
        { titre: 'Quand', rendu: date('le') },
        { titre: 'Qui', cle: 'acteur' },
        { titre: 'Action', cle: 'action' },
        { titre: 'Sur', rendu: (l) => l.cible ?? '—' },
      ],
      r.corps,
    ),
  );
}

// ----------------------------------------------------------------------------
// Connexion

function montrerConnexion() {
  profil = null;
  document.getElementById('console').hidden = true;
  document.getElementById('nav-console').hidden = true;
  document.getElementById('connexion').hidden = false;
  for (const id of ['form-code', 'form-totp']) document.getElementById(id).hidden = true;
  document.getElementById('form-email').hidden = false;
}

function montrerConsole() {
  document.getElementById('connexion').hidden = true;
  document.getElementById('console').hidden = false;
  document.getElementById('nav-console').hidden = false;
  document.getElementById('qui').textContent = `${profil.nom}${profil.superAdmin ? ' · super-administrateur' : ''}`;
  const visibles = ongletsVisibles();
  document.getElementById('onglets').replaceChildren(
    ...visibles.map((o) => {
      const b = element('button', { type: 'button', role: 'tab', id: `onglet-${o.id}`, 'data-onglet': o.id, 'aria-selected': 'false', 'aria-controls': 'contenu' }, o.titre);
      b.addEventListener('click', () => ouvrirOnglet(o.id));
      b.addEventListener('keydown', (e) => {
        const boutons = [...document.querySelectorAll('#onglets button')];
        const i = boutons.indexOf(b);
        const cible = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: boutons.length - 1 }[e.key];
        if (cible === undefined) return;
        e.preventDefault();
        const suivant = boutons[(cible + boutons.length) % boutons.length];
        suivant.focus();
        ouvrirOnglet(suivant.dataset.onglet);
      });
      return b;
    }),
  );
  if (visibles.length) ouvrirOnglet(visibles[0].id);
  else contenu.replaceChildren(element('p', { classe: 'aide' }, 'Aucun droit ne vous est encore accordé. Demandez-les au super-administrateur.'));
}

document.getElementById('form-email').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('email').value.trim().toLowerCase();
  if (!emailValide(email)) return afficherMessage(message, 'Adresse email invalide.');
  const r = await appelerConsole('code', { email });
  afficherMessage(message, r.ok ? r.corps.message : (r.corps.erreur ?? 'Envoi impossible.'), r.ok ? 'succes' : 'erreur');
  if (r.ok) {
    document.getElementById('form-code').hidden = false;
    document.getElementById('code').focus();
  }
});

document.getElementById('form-code').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('email').value.trim().toLowerCase();
  const code = document.getElementById('code').value.trim();
  if (!codeValide(code)) return afficherMessage(message, 'Le code a 6 chiffres.');
  const r = await appelerConsole('verifier', { email, code });
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Code refusé.');
  afficherMessage(message, '');
  etape = r.corps.etape;
  document.getElementById('form-email').hidden = true;
  document.getElementById('form-code').hidden = true;
  document.getElementById('form-totp').hidden = false;
  document.getElementById('enrolement').hidden = !r.corps.enrolement;
  document.getElementById('cle-totp').textContent = r.corps.enrolement ? String(r.corps.cle).replace(/(.{4})/g, '$1 ').trim() : '';
  document.getElementById('totp').focus();
});

document.getElementById('form-totp').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = document.getElementById('totp').value.trim();
  if (!codeValide(code)) return afficherMessage(message, 'Le code a 6 chiffres.');
  const r = await appelerConsole('authentifier', { code });
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Code refusé.');
  etape = null;
  document.getElementById('cle-totp').textContent = '';
  garderSession(ESPACE, r.corps.session, r.corps.expireLe);
  profil = r.corps.profil;
  afficherMessage(message, '');
  montrerConsole();
});

document.getElementById('deconnexion').addEventListener('click', (e) => {
  e.preventDefault();
  oublierSession(ESPACE);
  montrerConnexion();
});

(async () => {
  if (!lireSession(ESPACE)) return montrerConnexion();
  const r = await appelerConsole('profil');
  if (!r.ok) return montrerConnexion();
  profil = r.corps;
  montrerConsole();
})();
