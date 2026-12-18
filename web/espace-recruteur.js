// Tableau de bord du recruteur (DT-040) : entreprise, abonnement, offres, candidats anonymisés
// (#12), réactions et commentaires filtrés (#7), révélations (quota, sinon paiement #17),
// analyse multi-CV (DT-041), avis (DT-042) et assistant d'aide (#14).
import { blocAvisPublies, blocMonAvis } from './avis.js';
import { installerChat } from './chat-aide.js';
import {
  LIBELLES_STATUTS_COMMANDE,
  TAILLE_MAX_CV,
  afficherMessage,
  allerConnexion,
  appeler,
  blocFacture,
  element,
  envoyerFichier,
  formatDate,
  formatFichierCv,
  formatMontant,
  libellePalier,
  libelleProduit,
  lireSession,
  messageRetourPaiement,
  listePuces,
  oublierSession,
  paquets,
  prixAnalyseMultiCv,
} from './espaces-outils.js';

const $ = (s) => document.querySelector(s);
const message = $('#message');
let donnees = null;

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
  donnees = d;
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
  const a = d.abonnements?.[0];
  $('#abonnement-resume').replaceChildren(
    ...[
      ['Abonnement', a ? libellePalier(a.niveau) : 'Aucun'],
      ['Révélations restantes', a ? (a.quotaIllimite ? '∞' : String(Math.max(0, a.quota - a.utilises))) : '0'],
      ['Offres publiées', String(d.offres?.length ?? 0)],
      ['Profils révélés', String(d.revelations?.length ?? 0)],
    ].map(([nom, valeur]) => element('div', { classe: 'compteur' }, element('div', { classe: 'valeur' }, valeur), element('div', { classe: 'nom' }, nom))),
  );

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
        return element('div', { classe: 'carte' }, element('span', { classe: 'etiquette payant' }, 'Payant'), element('div', { classe: 'nom' }, libelleProduit(t.produit)), element('div', { classe: 'montant' }, formatMontant(t.prix, t.devise)), quota ? element('div', { classe: 'detail' }, quota) : null, bouton);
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

  $('#analyse-offre').replaceChildren(element('option', { value: '' }, 'Aucune'), ...(d.offres ?? []).map((o) => element('option', { value: o.id }, o.titre)));
  afficherPrixAnalyse();
  afficherAnalyses(d.analyseMultiCv?.analyses ?? []);

  $('#mon-avis').replaceChildren(blocMonAvis('recruteur', d.monAvis, charger));
  $('#avis-publies').replaceChildren(element('h3', {}, 'Ce qu’en disent les membres'), blocAvisPublies(d.avisPublies));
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

// --- Analyse multi-CV (DT-041) ---------------------------------------------------------

const MAX_CV_ANALYSE = 500;
const fichiersRetenus = new Map(); // analyse -> fichiers choisis avant paiement (perdus si la page change)

function controlerFichiers(fichiers) {
  if (!fichiers.length) return 'Choisissez au moins un CV.';
  if (fichiers.length > MAX_CV_ANALYSE) return `${MAX_CV_ANALYSE} CV au plus par analyse.`;
  const mauvais = fichiers.find((f) => !formatFichierCv(f.name));
  if (mauvais) return `« ${mauvais.name} » n’est ni un PDF ni un Word .docx.`;
  const lourd = fichiers.find((f) => f.size > TAILLE_MAX_CV);
  if (lourd) return `« ${lourd.name} » dépasse 10 Mo.`;
  return null;
}

function afficherPrixAnalyse() {
  const n = $('#analyse-fichiers').files?.length ?? 0;
  const info = donnees?.analyseMultiCv ?? {};
  $('#etiquette-analyse').textContent = info.illimitee ? 'Inclus' : 'Payant';
  $('#etiquette-analyse').className = `etiquette ${info.illimitee ? 'inclus' : 'payant'}`;
  if (info.illimitee) return void ($('#analyse-prix').textContent = n ? `${n} CV · inclus dans votre abonnement` : 'Analyses incluses dans votre abonnement.');
  const prix = prixAnalyseMultiCv(info.tranches, n);
  const tranches = (info.tranches ?? []).map((t) => `${t.max ? `${t.min} à ${t.max}` : `${t.min} et plus`} CV : ${formatMontant(t.prixParCv)} par CV`).join(' · ');
  $('#analyse-prix').textContent = n && prix !== null ? `${n} CV · ${formatMontant(prix)}` : tranches || 'Prix bientôt disponible dans votre pays.';
}

$('#analyse-fichiers').addEventListener('change', afficherPrixAnalyse);

$('#form-analyse').addEventListener('submit', async (e) => {
  e.preventDefault();
  const zone = $('#analyse-resultat');
  const fichiers = [...($('#analyse-fichiers').files ?? [])];
  const erreur = controlerFichiers(fichiers);
  if (erreur) return erreurAnalyse(zone, erreur);
  const offreId = $('#analyse-offre').value || undefined;
  const poste = $('#analyse-poste').value.trim() || undefined;
  if (!offreId && !poste) return erreurAnalyse(zone, 'Choisissez une de vos offres ou écrivez l’intitulé du poste.');
  const criteres = $('#analyse-criteres').value.split('\n').map((c) => c.trim()).filter(Boolean);
  if (criteres.length > 8) return erreurAnalyse(zone, '8 critères au plus.');
  const bouton = e.submitter ?? $('#form-analyse button[type=submit]');
  bouton.disabled = true;
  const r = await appeler('recruteur/analyse', {
    mode: document.querySelector('input[name=mode]:checked').value,
    offreId,
    poste,
    description: $('#analyse-description').value.trim() || undefined,
    criteres,
    nbCv: fichiers.length,
  }, 'recruteur');
  bouton.disabled = false;
  if (!r.ok) return erreurAnalyse(zone, r.corps.erreur ?? 'L’analyse n’a pas pu être créée.');
  if (r.corps.facture) {
    fichiersRetenus.set(r.corps.analyse.id, fichiers);
    zone.replaceChildren(element('p', {}, 'Réglez l’analyse : vos CV seront lus aussitôt le paiement confirmé. Si vous quittez la page, déposez-les à nouveau depuis « Mes analyses ».'));
    montrerFacture(r.corps.facture);
    return;
  }
  await lancerAnalyse(r.corps.analyse, fichiers, zone);
});

function erreurAnalyse(zone, texte) {
  zone.replaceChildren(element('p', { classe: 'message erreur' }, texte));
}

/** Dépose les CV par lots de 10 dans l'espace privé, puis les fait lire ; affiche la progression. */
async function lancerAnalyse(analyse, fichiers, zone, dejaFaits = 0) {
  const restants = Math.max(0, analyse.nbCv - dejaFaits);
  const aTraiter = fichiers.slice(0, restants).map((f, i) => ({ fichier: f, numero: dejaFaits + i + 1 }));
  if (!aTraiter.length) return erreurAnalyse(zone, 'Tous les CV de cette analyse ont déjà été lus.');
  const barre = element('span', {});
  const texte = element('p', { classe: 'aide' }, `Lecture des CV : 0 sur ${aTraiter.length}`);
  zone.replaceChildren(texte, element('div', { classe: 'progression' }, barre));
  let faits = 0;
  let enAttente = 0;
  let refuses = 0;
  try {
    for (const lot of paquets(aTraiter, 10)) {
      const p = await appeler('recruteur/analyse-fichiers', { analyseId: analyse.id, fichiers: lot.map((x) => ({ numero: x.numero, format: formatFichierCv(x.fichier.name) })) }, 'recruteur');
      if (!p.ok) throw new Error(p.corps.erreur ?? 'Envoi des CV impossible.');
      const parNumero = new Map(lot.map((x) => [x.numero, x.fichier]));
      const envoyes = [];
      for (const envoi of p.corps.envois) {
        const fichier = parNumero.get(envoi.numero);
        await envoyerFichier(envoi.urlDepot, envoi.typeMime, fichier);
        envoyes.push({ numero: envoi.numero, nom: fichier.name.slice(0, 200), chemin: envoi.chemin });
      }
      const l = await appeler('recruteur/analyse-lancer', { analyseId: analyse.id, fichiers: envoyes }, 'recruteur');
      if (!l.ok) throw new Error(l.corps.erreur ?? 'La lecture des CV a échoué.');
      for (const issue of l.corps.issues) {
        if (issue.statut === 'en_attente') enAttente++;
        else if (issue.statut === 'refuse') refuses++;
      }
      faits += lot.length;
      texte.textContent = `Lecture des CV : ${faits} sur ${aTraiter.length}`;
      barre.style.width = `${Math.round((faits / aTraiter.length) * 100)}%`;
    }
  } catch (e) {
    zone.append(element('p', { classe: 'message erreur' }, `${e.message} Les CV déjà lus sont gardés : relancez le reste depuis « Mes analyses ».`));
  }
  if (enAttente) zone.append(element('p', { classe: 'message erreur' }, `${enAttente} CV n’ont pas pu être lus pour le moment. Ils ne sont pas comptés : déposez-les à nouveau un peu plus tard.`));
  if (refuses) zone.append(element('p', { classe: 'message erreur' }, `${refuses} fichier(s) refusé(s) (format ou contenu illisible).`));
  await voirResultats(analyse.id, zone, true);
  charger();
}

async function voirResultats(analyseId, zone, ajouter = false) {
  const r = await appeler('recruteur/analyse-resultats', { analyseId }, 'recruteur');
  if (!r.ok) return erreurAnalyse(zone, r.corps.erreur ?? 'Résultats indisponibles.');
  const a = r.corps.analyse;
  const lignes = a.resultats.map((x, i) => {
    const d = x.details ?? {};
    const score = x.score === null ? '–' : String(x.score);
    return element(
      'tr',
      {},
      element('td', {}, x.statut === 'ok' ? String(i + 1) : '–'),
      element('td', {}, element('strong', {}, x.nom), d.resume ? element('div', { classe: 'aide' }, d.resume) : null, x.statut === 'illisible' ? element('div', { classe: 'aide' }, 'CV illisible (scan ou fichier abîmé)') : null),
      element('td', {}, element('span', { classe: `score ${x.score >= 70 ? 'haut' : x.score !== null && x.score < 40 ? 'bas' : ''}` }, score)),
      element('td', {}, listePuces(d.pointsForts) ?? '–'),
      element('td', {}, listePuces(d.pointsFaibles) ?? '–'),
    );
  });
  const tableau = element(
    'div',
    { classe: 'tableau-defile' },
    element('table', {}, element('thead', {}, element('tr', {}, ...['Rang', 'CV', 'Score', 'Points forts', 'Points faibles'].map((t) => element('th', {}, t)))), element('tbody', {}, ...lignes)),
  );
  const titre = element('h3', {}, `${a.mode === 'classement' ? 'Classement' : 'Diagnostic'} · ${a.resultats.length} CV lus sur ${a.nbCv}`);
  if (ajouter) zone.append(titre, a.resultats.length ? tableau : element('p', { classe: 'vide' }, 'Aucun résultat pour l’instant.'));
  else zone.replaceChildren(titre, a.resultats.length ? tableau : element('p', { classe: 'vide' }, 'Aucun résultat pour l’instant.'));
  return a;
}

const LIBELLES_STATUT_ANALYSE = { a_payer: ['À régler', 'attente'], prete: ['Prête : déposez les CV', 'attente'], terminee: ['Terminée', 'ok'] };

function afficherAnalyses(analyses) {
  if (!analyses.length) return vide($('#liste-analyses'), 'Aucune analyse pour l’instant.');
  $('#liste-analyses').replaceChildren(
    ...analyses.map((a) => {
      const zone = element('div', { classe: 'resultat' });
      const statut = LIBELLES_STATUT_ANALYSE[a.statut] ?? [a.statut, ''];
      const actions = element('div', { classe: 'actions' });
      if (a.analyses > 0) {
        const voir = element('button', { type: 'button', classe: 'action secondaire' }, 'Voir les résultats');
        voir.addEventListener('click', () => voirResultats(a.id, zone));
        actions.append(voir);
      }
      if (a.statut === 'prete') {
        const retenus = fichiersRetenus.get(a.id);
        const entree = element('input', { type: 'file', multiple: true, accept: '.pdf,.docx', 'aria-label': 'CV à déposer' });
        const deposer = element('button', { type: 'button', classe: 'action' }, retenus ? `Lire les ${retenus.length} CV choisis` : 'Déposer les CV');
        deposer.addEventListener('click', async () => {
          const fichiers = retenus ?? [...(entree.files ?? [])];
          const erreur = controlerFichiers(fichiers);
          if (erreur) return erreurAnalyse(zone, erreur);
          deposer.disabled = true;
          fichiersRetenus.delete(a.id);
          await lancerAnalyse({ id: a.id, nbCv: a.nbCv }, fichiers, zone, a.analyses);
          deposer.disabled = false;
        });
        if (!retenus) actions.append(entree);
        actions.append(deposer);
      }
      return element(
        'li',
        {},
        element('div', { classe: 'titre' }, `${a.mode === 'classement' ? 'Classement' : 'Diagnostic'} · ${a.poste ?? 'Poste non précisé'} `, element('span', { classe: `badge ${statut[1]}` }, statut[0])),
        element('div', { classe: 'detail' }, [`${a.analyses} CV lus sur ${a.nbCv}`, a.incluse ? 'inclus dans l’abonnement' : formatMontant(a.montant), formatDate(a.le)].join(' · ')),
        a.statut === 'a_payer' ? element('div', { classe: 'detail' }, 'La commande est dans « Mes commandes ».') : null,
        actions,
        zone,
      );
    }),
  );
}

async function charger() {
  const r = await appeler('recruteur/espace', {}, 'recruteur');
  if (r.ok) afficher(r.corps);
  else if (r.statut !== 401) afficherMessage(message, r.corps.erreur ?? 'Votre espace n’a pas pu être chargé.');
}

if (!lireSession('recruteur')) allerConnexion('recruteur');
else {
  installerChat('recruteur');
  charger();
  const retour = messageRetourPaiement(window.location.search);
  if (retour) {
    afficherMessage(message, retour.texte, retour.type);
    window.history.replaceState(null, '', window.location.pathname);
  }
}
