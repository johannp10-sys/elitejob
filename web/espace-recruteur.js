// Tableau de bord du recruteur (DT-040) : entreprise, abonnement, offres, candidats anonymisés
// (#12), réactions et commentaires filtrés (#7), révélations (quota, sinon paiement #17),
// analyse multi-CV (DT-041), avis (DT-042) et assistant d'aide (#14).
import { blocAvisPublies, blocMonAvis } from './avis.js';
import { installerChat } from './chat-aide.js';
import { capturerPiece } from './capture-guidee.js';
import {
  associerFichiersAuxNumeros,
  statutCommande,
  TAILLE_MAX_CV,
  affichables,
  afficherMessage,
  allerConnexion,
  appeler,
  blocFacture,
  element,
  envoyerFichier,
  formatDate,
  formatFichierCv,
  formatMontant,
  libelleAbonnement,
  libellePalier,
  libelleProduit,
  revelationsRestantes,
  lireSession,
  allerPayer,
  verifierRetourPaiement,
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
  badge.textContent = e.certifiee ? 'Entreprise certifiée' : d.certification ? LIBELLES_CERTIF[d.certification.statut] ?? 'Contrôle en cours' : 'Pas encore certifiée';
  badge.className = `badge ${e.certifiee ? 'ok' : 'attente'}`;
  $('#resume').textContent = e.certifiee ? [e.nom, d.certification?.statut === 'certifiee' ? d.certification.motifs?.[0] : null].filter(Boolean).join(' · ') : `${e.nom} · certification de l’entreprise à faire avant de publier une offre`;

  if (d.abonnements?.length) {
    $('#abonnements').replaceChildren(
      ...d.abonnements.map((a) => {
        const q = revelationsRestantes(a);
        return element('li', {}, element('div', { classe: 'titre' }, `Abonnement ${libelleAbonnement(a.niveau)}`),
          element('div', { classe: 'detail' }, `${q.illimite ? 'Révélations illimitées' : `${q.restantes} révélation(s) restante(s) sur ${q.quota}`} · jusqu’au ${formatDate(a.fin)}`));
      }),
    );
  } else vide($('#abonnements'), 'Aucun abonnement en cours : chaque révélation est payée à l’unité.');
  afficherTete(d);

  const ref = d.referentiel ?? { secteurs: [], typesContrat: [], pays: [], nomsPays: {} };
  options($('#secteur'), ref.secteurs);
  options($('#typeContrat'), ref.typesContrat);
  options($('#pays'), ref.pays, ref.nomsPays);
  $('#bloc-publier').hidden = !e.certifiee;
  afficherProfil(d, ref);

  if (d.offres?.length) {
    $('#liste-offres').replaceChildren(
      ...d.offres.map((o) => {
        const bouton = element('button', { type: 'button', classe: 'action secondaire' }, 'Voir les candidats');
        bouton.addEventListener('click', () => voirCandidats(o));
        return element('li', {}, element('div', { classe: 'titre' }, o.titre), element('div', { classe: 'detail' }, [o.secteur, o.typeContrat, ref.nomsPays[o.pays] ?? o.pays, o.dateLimite ? `jusqu’au ${formatDate(o.dateLimite)}` : null].filter(Boolean).join(' · ')), element('div', { classe: 'actions' }, bouton));
      }),
    );
  } else vide($('#liste-offres'), e.certifiee ? 'Aucune offre publiée.' : 'Vous pourrez publier des offres une fois l’entreprise certifiée.');

  historiques.revelations.recherche = '';
  afficherPage('revelations', { total: d.totaux?.revelations ?? d.revelations?.length ?? 0, decalage: 0, limite: 50, elements: d.revelations ?? [] });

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

  afficherPage('commandes', { total: d.totaux?.commandes ?? d.commandes?.length ?? 0, decalage: 0, limite: 10, elements: d.commandes ?? [] });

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

let rangProfil = 0;

/** Effet d'une révélation, montré avant le clic (interface 06) : forfait ou prix à l'unité. */
function effetRevelation() {
  const q = revelationsRestantes(donnees?.abonnements?.[0]);
  if (q.illimite) return 'Incluse dans votre abonnement (illimité)';
  if (q.restantes > 0) return `Utilise 1 révélation de votre abonnement (${q.restantes} restante${q.restantes > 1 ? 's' : ''})`;
  const prix = donnees?.tarifs?.find((t) => t.produit === 'revelation_profil');
  return prix ? `Payante : ${formatMontant(prix.prix, prix.devise)} (aucune révélation restante)` : 'Payante (aucune révélation restante)';
}

function carteCandidat(c) {
  rangProfil += 1;
  const idChamp = `commentaire-${rangProfil}`;
  const commentaire = element('textarea', { id: idChamp, maxlength: '1000', placeholder: 'Sans coordonnées : elles ne seraient pas transmises' });
  const erreur = element('p', { classe: 'erreur-champ', id: `${idChamp}-erreur`, role: 'alert', hidden: true });
  const envoyer = element('button', { type: 'button', classe: 'action secondaire' }, 'Envoyer le commentaire');
  envoyer.addEventListener('click', async () => {
    erreur.hidden = true;
    commentaire.removeAttribute('aria-invalid');
    if (!commentaire.value.trim()) {
      erreur.textContent = 'Écrivez votre commentaire avant de l’envoyer.';
      erreur.hidden = false;
      commentaire.setAttribute('aria-invalid', 'true');
      commentaire.setAttribute('aria-describedby', erreur.id);
      return commentaire.focus();
    }
    envoyer.disabled = true;
    const r = await appeler('recruteur/reaction', { candidatId: c.reference, type: 'commentaire', commentaire: commentaire.value.trim() }, 'recruteur');
    envoyer.disabled = false;
    // Interface 03 : en cas d'échec, le texte reste, l'erreur s'affiche sous le champ et l'envoi se refait.
    if (!r.ok) {
      erreur.textContent = `${r.corps.erreur ?? 'Envoi impossible pour le moment.'} Votre texte est gardé : réessayez.`;
      erreur.hidden = false;
      commentaire.setAttribute('aria-invalid', 'true');
      commentaire.setAttribute('aria-describedby', erreur.id);
      envoyer.textContent = 'Réessayer';
      return commentaire.focus();
    }
    envoyer.textContent = 'Envoyer le commentaire';
    commentaire.value = '';
    afficherMessage(erreur, r.corps.message ?? 'Commentaire envoyé.', r.corps.statut === 'bloque' ? 'erreur' : 'succes');
  });
  const bouton = (texte, action, classe = 'action secondaire') => {
    const b = element('button', { type: 'button', classe }, texte);
    b.addEventListener('click', () => action(b));
    return b;
  };
  return element(
    'li',
    { classe: 'profil-anonyme' },
    element('div', { classe: 'titre' }, `Profil anonyme n°${rangProfil} · `, element('strong', {}, `${c.scoreCompatibilite} % compatible avec l’offre`)),
    element('div', { classe: 'detail' }, [c.niveauSeniorite ? `Séniorité : ${c.niveauSeniorite}` : null, (c.competences ?? []).join(', ')].filter(Boolean).join(' · ')),
    element('details', { classe: 'explication' },
      element('summary', {}, 'Que signifient les deux scores ?'),
      element('p', {}, `Compatibilité avec l’offre : part des compétences du profil retrouvées dans votre offre, ${c.moteur === 'ia' ? 'évaluée par l’IA' : 'calculée par comparaison des compétences'}${c.repli ? ` (${c.repli})` : ''}.`),
      element('p', {}, `Score du profil : ${c.scoreProfil ?? '–'}/100, complétude et cohérence du dossier, le même pour toutes les offres.`)),
    element('p', { classe: 'detail' }, effetRevelation()),
    element('div', { classe: 'actions' },
      bouton('Révéler le profil', (b) => reveler(c.reference, b), 'action'),
      bouton('J’aime', () => reagir(c.reference, 'like')),
      bouton('Favori', () => reagir(c.reference, 'favori'))),
    element('details', { classe: 'formulaire' }, element('summary', {}, 'Laisser un commentaire au candidat'),
      element('label', { for: idChamp }, 'Votre commentaire'), commentaire, erreur, element('div', { classe: 'actions' }, envoyer)),
  );
}

async function voirCandidats(offre) {
  rangProfil = 0;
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
  const tranches = (info.tranches ?? []).map((t) => `${t.max ? `${t.min} à ${t.max}` : `${t.min} et plus`} CV : ${formatMontant(t.prixParCv)} par CV`).join(' · ') + (info.tranches?.length ? ' (chaque CV au prix de sa tranche)' : '');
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
async function lancerAnalyse(analyse, fichiers, zone, reprise = false) {
  let etat = null;
  if (reprise) {
    const r = await appeler('recruteur/analyse-resultats', { analyseId: analyse.id }, 'recruteur');
    if (!r.ok) return erreurAnalyse(zone, r.corps.erreur ?? 'Analyse indisponible.');
    etat = r.corps.analyse;
  }
  const { aTraiter, dejaLus, enTrop } = associerFichiersAuxNumeros(fichiers, analyse.nbCv, etat);
  if (!aTraiter.length) return erreurAnalyse(zone, dejaLus ? 'Ces CV ont déjà été lus.' : 'Tous les CV de cette analyse ont déjà été lus.');
  const barre = element('span', {});
  const texte = element('p', { classe: 'aide' }, `Lecture des CV : 0 sur ${aTraiter.length}`);
  zone.replaceChildren(texte, element('div', { classe: 'progression' }, barre));
  if (dejaLus) zone.append(element('p', { classe: 'aide' }, `${dejaLus} CV déjà lu(s) : ils ne sont pas relus.`));
  if (enTrop) zone.append(element('p', { classe: 'aide' }, `${enTrop} fichier(s) en plus du nombre de CV réglés : ils ne sont pas lus.`));
  let faits = 0;
  let enAttente = 0;
  let refuses = 0;
  try {
    for (const lot of paquets(aTraiter, 10)) {
      const p = await appeler('recruteur/analyse-fichiers', {
        analyseId: analyse.id,
        fichiers: lot.map((x) => ({ numero: x.numero, format: formatFichierCv(x.fichier.name), nom: x.fichier.name.slice(0, 200) })),
      }, 'recruteur');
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
  if (refuses) zone.append(element('p', { classe: 'message erreur' }, `${refuses} fichier(s) refusé(s) : déjà lu, en cours de lecture, ou format non pris en charge.`));
  await voirResultats(analyse.id, zone, true);
  charger();
}

async function voirResultats(analyseId, zone, ajouter = false) {
  const r = await appeler('recruteur/analyse-resultats', { analyseId }, 'recruteur');
  if (!r.ok) return erreurAnalyse(zone, r.corps.erreur ?? 'Résultats indisponibles.');
  const a = r.corps.analyse;
  // Interface 06 : une fiche par CV (rang, nom du fichier, note, points forts et faibles
  // ensemble), lisible sur téléphone sans défilement de côté.
  let rang = 0;
  const fiches = a.resultats.map((x) => {
    const d = x.details ?? {};
    const lu = x.statut === 'ok';
    if (lu) rang++;
    const score = x.score === null ? '–' : String(x.score);
    return element(
      'li',
      { classe: 'fiche-cv' },
      element('div', { classe: 'tete-fiche' },
        element('span', { classe: 'rang' }, lu ? `n°${rang}` : '–'),
        element('strong', { classe: 'nom-cv' }, x.nom),
        element('span', { classe: `score ${x.score >= 70 ? 'haut' : x.score !== null && x.score < 40 ? 'bas' : ''}`, 'aria-label': `Note ${score} sur 100` }, score)),
      d.resume ? element('p', { classe: 'aide' }, d.resume) : null,
      x.statut === 'illisible' ? element('p', { classe: 'aide' }, 'CV illisible (scan ou fichier abîmé)') : null,
      d.pointsForts?.length || d.pointsFaibles?.length
        ? element('div', { classe: 'points-cv' },
          element('div', {}, element('h4', {}, 'Points forts'), listePuces(d.pointsForts) ?? element('p', { classe: 'aide' }, '–')),
          element('div', {}, element('h4', {}, 'Points faibles'), listePuces(d.pointsFaibles) ?? element('p', { classe: 'aide' }, '–')))
        : null,
    );
  });
  const tableau = element('ol', { classe: 'liste fiches-cv' }, ...fiches);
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
          await lancerAnalyse({ id: a.id, nbCv: a.nbCv }, fichiers, zone, !retenus || a.analyses > 0);
          deposer.disabled = false;
        });
        if (!retenus) actions.append(entree);
        actions.append(deposer);
      }
      // M1 : une analyse restée à régler se règle d'ici (une seule commande payable à la fois).
      if (a.statut === 'a_payer') {
        const payer = element('button', { type: 'button', classe: 'action' }, `Régler ${formatMontant(a.montant)}`);
        payer.addEventListener('click', async () => {
          payer.disabled = true;
          const r = await appeler('recruteur/analyse-payer', { analyseId: a.id }, 'recruteur');
          payer.disabled = false;
          if (!r.ok) return erreurAnalyse(zone, r.corps.erreur ?? 'Le paiement n’a pas pu être ouvert.');
          montrerFacture(r.corps.facture);
        });
        actions.append(payer);
      }
      return element(
        'li',
        {},
        element('div', { classe: 'titre' }, `${a.mode === 'classement' ? 'Classement' : 'Diagnostic'} · ${a.poste ?? 'Poste non précisé'} `, element('span', { classe: `badge ${statut[1]}` }, statut[0])),
        element('div', { classe: 'detail' }, [`${a.analyses} CV lus sur ${a.nbCv}`, a.incluse ? 'inclus dans l’abonnement' : formatMontant(a.montant), formatDate(a.le)].join(' · ')),
        actions,
        zone,
      );
    }),
  );
}

// --- Tête de l'espace (interfaces 02 et 05, R1) ----------------------------------------

const LIBELLES_CERTIF = {
  en_cours: 'Contrôle en cours',
  en_attente: 'Contrôle en attente',
  a_corriger: 'Pièces à corriger',
  certifiee: 'Entreprise certifiée',
};

function afficherTete(d) {
  const zone = $('#tete-recruteur');
  zone.hidden = false;
  if (!d.entreprise.certifiee) return zone.replaceChildren(...affichables(blocCertification(d)));
  const a = d.abonnements?.[0];
  const q = revelationsRestantes(a);
  const publier = element('button', { type: 'button', classe: 'action' }, 'Publier une offre');
  publier.addEventListener('click', () => {
    $('#bloc-publier').open = true;
    $('#titre').focus();
    $('#bloc-publier').scrollIntoView({ block: 'start' });
  });
  zone.replaceChildren(
    element('p', { classe: 'surtitre' }, a ? `Abonnement ${libelleAbonnement(a.niveau)}` : 'Sans abonnement'),
    element('h2', { id: 'titre-tete' },
      a ? (q.illimite ? 'Révélations illimitées' : element('span', {}, element('span', { classe: 'grand-nombre' }, String(q.restantes)), ` révélation${q.restantes > 1 ? 's' : ''} restante${q.restantes > 1 ? 's' : ''} sur ${q.quota}`))
        : 'Chaque révélation est payée à l’unité'),
    element('p', { classe: 'detail' }, `${d.totaux?.revelations ?? d.revelations?.length ?? 0} profil(s) révélé(s) · ${d.totaux?.offres ?? d.offres?.length ?? 0} offre(s) publiée(s)${a ? ` · jusqu’au ${formatDate(a.fin)}` : ''}`),
    element('div', { classe: 'actions' }, publier, element('a', { classe: 'action secondaire', href: '#analyse' }, 'Analyser des CV')),
  );
}

/**
 * Certification (R1, DT-053, DT-059) : 1) régler la certification ; 2) vérifier le responsable du
 * compte (email, numéro WhatsApp, pièce d'identité) ; 3) pièces de la structure : attestation IFU
 * pour une entreprise, agrément (ou procès-verbal) et statuts pour une ONG ou une association.
 */
function blocCertification(d) {
  const c = d.certification;
  // DT-053 : la vérification se règle avant l'envoi des pièces, au tarif du pays déclaré.
  if (!c && d.certificationPayee === false) {
    const tarif = (d.tarifs ?? []).find((t) => t.produit === 'certif_entreprise');
    const regler = element('button', { type: 'button', classe: 'action' }, 'Régler la certification');
    regler.addEventListener('click', () => commander('certif_entreprise', regler));
    return [
      element('p', { classe: 'surtitre' }, 'Étape 1 sur 3 · régler la certification'),
      element('h2', { id: 'titre-tete' }, 'Certifiez votre structure pour publier vos offres'),
      element('p', {}, tarif
        ? `La vérification coûte ${formatMontant(tarif.prix, tarif.devise)}, au tarif du pays déclaré. Elle se règle avant l’envoi des pièces et n’est pas remboursée ; une pièce à corriger se renvoie sans nouveau paiement.`
        : 'La vérification se règle avant l’envoi des pièces. Elle n’est pas remboursée ; une pièce à corriger se renvoie sans nouveau paiement.'),
      element('div', { classe: 'actions' }, regler),
      element('p', { classe: 'detail' }, 'Ensuite : vérification de votre identité (pièce, numéro WhatsApp, email), puis l’attestation IFU de l’entreprise, ou l’agrément et les statuts d’une ONG ou d’une association.'),
    ];
  }
  const v = d.verification ?? {};
  if (!(v.emailVerifie && v.telephoneVerifie && v.identiteVerifiee)) return blocResponsable(d, v);
  return blocPiecesStructure(d, c);
}

/** Étape 2 (DT-059) : la personne qui ouvre le compte est vérifiée ; c'est la condition non négociable. */
function blocResponsable(d, v) {
  const etat = (ok) => (ok ? 'vérifié' : 'à faire');
  const parties = [
    element('p', { classe: 'surtitre' }, 'Étape 2 sur 3 · vérifier votre identité'),
    element('h2', { id: 'titre-tete' }, 'Nous vérifions la personne qui ouvre le compte'),
    listePuces([
      `Email : ${etat(v.emailVerifie)}`,
      `Numéro WhatsApp : ${etat(v.telephoneVerifie)}`,
      `Pièce d’identité (CNI ou passeport) : ${etat(v.identiteVerifiee)}`,
    ]),
  ];
  if (!v.emailVerifie) {
    parties.push(element('p', { classe: 'detail' }, 'Votre email sera vérifié à votre prochaine connexion par code.'));
  }
  if (!v.telephoneVerifie) parties.push(blocTelephoneResponsable(d));
  else if (!v.identiteVerifiee) parties.push(blocPieceResponsable());
  return parties;
}

function blocTelephoneResponsable(d) {
  const zone = element('div', { classe: 'resultat', 'aria-live': 'polite' });
  if (!d.recruteur?.telephone) {
    return element('p', {}, 'Ajoutez d’abord votre numéro WhatsApp dans « Mon profil » (format international, ex. +221770000000).');
  }
  const demander = element('button', { type: 'button', classe: 'action secondaire' }, 'Recevoir le code par WhatsApp');
  const saisie = element('input', { id: 'code-responsable', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '5', pattern: '[0-9]{5}' });
  const confirmer = element('button', { type: 'submit', classe: 'action' }, 'Confirmer mon numéro');
  demander.addEventListener('click', async () => {
    demander.disabled = true;
    const r = await appeler('recruteur/responsable-telephone-code', {}, 'recruteur');
    afficherMessage(zone, r.ok ? r.corps.message : r.corps.erreur ?? 'Envoi impossible pour le moment.', r.ok ? 'succes' : 'erreur');
    demander.disabled = false;
  });
  const formulaire = element('form', { novalidate: true },
    element('p', {}, `Un code de 5 chiffres part par WhatsApp au ${d.recruteur.telephone}.`),
    element('div', { classe: 'actions' }, demander),
    element('label', { for: 'code-responsable' }, 'Code reçu (5 chiffres)'), saisie,
    element('div', { classe: 'actions' }, confirmer), zone);
  formulaire.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!/^[0-9]{5}$/.test(saisie.value.trim())) {
      afficherMessage(zone, 'Le code a 5 chiffres.');
      return saisie.focus();
    }
    confirmer.disabled = true;
    const r = await appeler('recruteur/responsable-telephone-confirmer', { code: saisie.value.trim() }, 'recruteur');
    if (r.ok) return charger();
    afficherMessage(zone, r.corps.erreur ?? 'Vérification impossible pour le moment.');
    confirmer.disabled = false;
  });
  return formulaire;
}

/** Pièce du responsable : même appareil photo guidé que le candidat (caméra arrière, cadre). */
function blocPieceResponsable() {
  const photos = new Map();
  const zone = element('div', { classe: 'resultat', 'aria-live': 'polite' });
  const choix = (valeur, libelle, coche) => element('label', { classe: 'choix' },
    element('input', { type: 'radio', name: 'piece-responsable', value: valeur, checked: coche }), ` ${libelle}`);
  const boutons = {
    cni_recto: element('button', { type: 'button', classe: 'action secondaire' }, 'Photographier le recto'),
    cni_verso: element('button', { type: 'button', classe: 'action secondaire' }, 'Photographier le verso'),
    passeport: element('button', { type: 'button', classe: 'action secondaire', hidden: true }, 'Photographier la page avec votre photo'),
  };
  const envoyer = element('button', { type: 'submit', classe: 'action' }, 'Envoyer ma pièce');
  const typePiece = () => (formulaire.querySelector('input[name="piece-responsable"]:checked')?.value === 'passeport' ? 'passeport' : 'cni');
  const formulaire = element('form', { novalidate: true },
    element('p', {}, 'Votre pièce doit porter le nom et les prénoms de votre compte. Prenez-la à plat, sans reflet, dans le cadre.'),
    element('fieldset', {}, element('legend', {}, 'Pièce'), choix('cni', 'Carte nationale d’identité', true), choix('passeport', 'Passeport', false)),
    element('div', { classe: 'actions' }, boutons.cni_recto, boutons.cni_verso, boutons.passeport),
    element('div', { classe: 'actions' }, envoyer), zone);
  formulaire.addEventListener('change', () => {
    const passeport = typePiece() === 'passeport';
    boutons.cni_recto.hidden = passeport;
    boutons.cni_verso.hidden = passeport;
    boutons.passeport.hidden = !passeport;
  });
  for (const [type, bouton] of Object.entries(boutons)) {
    bouton.addEventListener('click', async () => {
      const r = await capturerPiece(type);
      if (!r) return;
      if (r.erreur) return afficherMessage(zone, r.erreur);
      photos.set(type, r.blob);
      bouton.textContent = `${bouton.textContent.replace(/ ✓$/, '')} ✓`;
      afficherMessage(zone, '');
    });
  }
  formulaire.addEventListener('submit', async (e) => {
    e.preventDefault();
    const type = typePiece();
    const faces = type === 'passeport' ? ['passeport'] : ['cni_recto', 'cni_verso'];
    if (faces.some((f) => !photos.has(f))) {
      return afficherMessage(zone, type === 'passeport' ? 'Photographiez la page avec votre photo.' : 'Photographiez le recto et le verso de la carte.');
    }
    envoyer.disabled = true;
    afficherMessage(zone, 'Envoi des photos…', 'succes');
    try {
      const depot = await appeler('recruteur/responsable-identite-depot', { typePiece: type, format: 'jpeg' }, 'recruteur');
      if (!depot.ok) throw new Error(depot.corps.erreur ?? 'Envoi impossible pour le moment.');
      await envoyerFichier(depot.corps.recto.urlDepot, depot.corps.recto.typeMime, photos.get(faces[0]));
      if (depot.corps.verso) await envoyerFichier(depot.corps.verso.urlDepot, depot.corps.verso.typeMime, photos.get(faces[1]));
      afficherMessage(zone, 'Lecture de votre pièce… cela peut prendre une minute.', 'succes');
      const corps = { typePiece: type, recto: { chemin: depot.corps.recto.chemin, source: 'camera_guidee' } };
      if (depot.corps.verso) corps.verso = { chemin: depot.corps.verso.chemin, source: 'camera_guidee' };
      const r = await appeler('recruteur/responsable-identite-soumettre', corps, 'recruteur');
      if (!r.ok) throw new Error(r.corps.erreur ?? 'Vérification impossible pour le moment.');
      if (r.corps.etat === 'conforme') return charger();
      afficherMessage(zone, r.corps.message);
      envoyer.disabled = false;
    } catch (err) {
      afficherMessage(zone, err instanceof Error ? err.message : 'Envoi impossible pour le moment.');
      envoyer.disabled = false;
    }
  });
  return formulaire;
}

// Numéro au registre officiel des entreprises, en plus de l'attestation (mêmes règles côté serveur, #6).
const NUMERO_REGISTRE = {
  CI: { nom: 'Numéro IDU', obligatoire: true, exemple: 'CI-2020-0001234 A' },
  NE: { nom: 'Numéro RCCM', obligatoire: true, exemple: 'NE-NIM-01-2021-B12-01234' },
  BF: { nom: 'Numéro RCCM', obligatoire: false, exemple: 'BF-OUA-2019-B-1234' },
};

/** Étape 3 (DT-059) : IFU pour une entreprise (et numéro au registre des entreprises, DT-065, DT-066) ; agrément et statuts pour une ONG. */
function blocPiecesStructure(d, c) {
  const zone = element('div', { classe: 'resultat', 'aria-live': 'polite' });
  const choix = (valeur, libelle, coche) => element('label', { classe: 'choix' },
    element('input', { type: 'radio', name: 'type-structure', value: valeur, checked: coche }), ` ${libelle}`);
  const ong = d.verification?.typeOrganisation === 'association_ong';
  const entree = (id) => element('input', { id, type: 'file', accept: 'image/jpeg,image/png,image/webp', capture: 'environment' });
  const entrees = { ifu: entree('piece-ifu'), agrement: entree('piece-agrement'), statuts: entree('piece-statuts') };
  const registre = NUMERO_REGISTRE[d.entreprise?.paysTarif];
  const champRccm = element('input', { id: 'numero-rccm', type: 'text', maxlength: '60', autocomplete: 'off', placeholder: registre?.exemple ?? '' });
  const champsEntreprise = element('div', {}, element('label', { for: 'piece-ifu' }, 'Attestation IFU (photo nette)'), entrees.ifu,
    registre ? element('label', { for: 'numero-rccm' }, `${registre.nom} (${registre.obligatoire ? 'comme sur votre document' : 'facultatif, utile si le site des impôts est en panne'})`) : null, registre ? champRccm : null);
  const champsOng = element('div', { hidden: !ong },
    element('label', { for: 'piece-agrement' }, 'Agrément, récépissé ou procès-verbal d’ouverture (photo nette)'), entrees.agrement,
    element('label', { for: 'piece-statuts' }, 'Statuts (photo nette de la première page)'), entrees.statuts);
  champsEntreprise.hidden = ong;
  const envoyer = element('button', { type: 'submit', classe: 'action' }, c?.statut === 'a_corriger' ? 'Renvoyer mes pièces' : 'Envoyer mes pièces');
  const formulaire = element('form', { novalidate: true },
    element('fieldset', {}, element('legend', {}, 'Votre structure'), choix('entreprise', 'Entreprise', !ong), choix('association_ong', 'ONG ou association', ong)),
    champsEntreprise, champsOng,
    element('div', { classe: 'actions' }, envoyer), zone);
  const typeStructure = () => (formulaire.querySelector('input[name="type-structure"]:checked')?.value === 'association_ong' ? 'association_ong' : 'entreprise');
  formulaire.addEventListener('change', (e) => {
    if (e.target?.name !== 'type-structure') return;
    champsEntreprise.hidden = typeStructure() !== 'entreprise';
    champsOng.hidden = typeStructure() !== 'association_ong';
  });
  formulaire.addEventListener('submit', async (e) => {
    e.preventDefault();
    const type = typeStructure();
    const noms = type === 'entreprise' ? ['ifu'] : ['agrement', 'statuts'];
    const fichiers = noms.map((n) => entrees[n].files?.[0]);
    const manquant = noms.find((n, i) => !fichiers[i]);
    if (manquant) {
      afficherMessage(zone, type === 'entreprise' ? 'Ajoutez la photo de l’attestation IFU.' : 'Ajoutez la photo de l’agrément et celle des statuts.');
      return entrees[manquant].focus();
    }
    if (type === 'entreprise' && registre?.obligatoire && !champRccm.value.trim()) {
      afficherMessage(zone, `Écrivez votre ${registre.nom.replace('Numéro', 'numéro')}.`);
      return champRccm.focus();
    }
    const formats = fichiers.map((f) => ({ 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' })[f.type]);
    if (formats.some((f) => !f) || formats.some((f) => f !== formats[0])) {
      return afficherMessage(zone, 'Les pièces doivent être des photos du même format (JPEG, PNG ou WebP).');
    }
    if (fichiers.some((f) => f.size > TAILLE_MAX_CV)) return afficherMessage(zone, 'Chaque photo doit faire 10 Mo au plus.');
    envoyer.disabled = true;
    afficherMessage(zone, 'Envoi des photos…', 'succes');
    try {
      const depot = await appeler('recruteur/certification-depot', { type, format: formats[0] }, 'recruteur');
      if (!depot.ok) throw new Error(depot.corps.erreur ?? 'Envoi impossible pour le moment.');
      const corps = { type };
      if (type === 'entreprise' && registre && champRccm.value.trim()) corps.rccm = champRccm.value.trim();
      for (const [i, n] of noms.entries()) {
        await envoyerFichier(depot.corps[n].urlDepot, depot.corps[n].typeMime, fichiers[i]);
        corps[n] = depot.corps[n].chemin;
      }
      afficherMessage(zone, type === 'entreprise' ? 'Vérification sur le site officiel… cela peut prendre une minute.' : 'Lecture de vos documents… cela peut prendre une minute.', 'succes');
      const r = await appeler('recruteur/certification-soumettre', corps, 'recruteur');
      if (!r.ok) throw new Error(r.corps.erreur ?? 'Vérification impossible pour le moment.');
      await charger();
    } catch (err) {
      afficherMessage(zone, err instanceof Error ? err.message : 'Envoi impossible pour le moment.');
      envoyer.disabled = false;
    }
  });
  return [
    element('p', { classe: 'surtitre' }, c ? LIBELLES_CERTIF[c.statut] ?? c.statut : 'Étape 3 sur 3 · pièces de la structure'),
    element('h2', { id: 'titre-tete' }, c?.statut === 'en_cours' ? 'Vos pièces sont en cours de vérification' : 'Certifiez votre structure pour publier vos offres'),
    element('p', {}, (registre?.obligatoire
      ? `Entreprise : attestation fiscale et ${registre.nom.replace('Numéro', 'numéro')}, vérifiés sur les sites officiels. `
      : 'Entreprise : le numéro IFU, vérifié sur le site officiel de l’administration fiscale, suffit. ')
      + 'ONG ou association : agrément (ou procès-verbal d’ouverture) et statuts. Le nom doit être celui déclaré à l’inscription.'),
    c?.motifs?.length ? listePuces(c.motifs) : null,
    c ? element('p', { classe: 'detail' }, `Responsable : ${c.responsable} · demande du ${formatDate(c.le)}${c.decideLe ? ` · décision du ${formatDate(c.decideLe)}` : ''}`) : null,
    c?.statut === 'en_cours' ? null : formulaire,
  ];
}

// --- Historiques complets (R2) ----------------------------------------------------------

const historiques = {
  revelations: { recherche: '', liste: '#liste-revelations', pages: '#pages-revelations', total: '#total-revelations', vide: 'Aucun profil révélé.' },
  commandes: { recherche: '', liste: '#commandes', pages: '#pages-commandes', total: '#total-commandes', vide: 'Aucune commande.' },
};

function ligneRevelation(r) {
  return element('li', {}, element('div', { classe: 'titre' }, `${r.prenoms} ${r.nom}`),
    element('div', { classe: 'detail' }, [r.email, r.telephone, `Palier ${libellePalier(r.palier)}`, `révélé le ${formatDate(r.le)}`].filter(Boolean).join(' · ')));
}

function ligneCommande(x) {
  const li = element('li', {}, element('div', { classe: 'titre' }, `${formatMontant(x.montant, x.devise)} · ${statutCommande(x)}`), element('div', { classe: 'detail' }, `Référence ${x.reference} · ${formatDate(x.le)}`));
  if (x.statut === 'en_attente' && x.montant > 0) {
    const bouton = element('button', { type: 'button', classe: 'action secondaire' }, 'Payer');
    bouton.addEventListener('click', async () => {
      bouton.disabled = true;
      const r = await appeler('recruteur/payer', { commandeId: x.id }, 'recruteur');
      if (r.ok && r.corps.urlPaiement) return allerPayer('recruteur', r.corps.commandeId ?? x.id, r.corps.urlPaiement);
      afficherMessage(message, r.ok ? r.corps.message : r.corps.erreur ?? 'Le paiement n’a pas pu être ouvert.', r.ok ? 'succes' : 'erreur');
      bouton.disabled = false;
    });
    li.append(element('div', { classe: 'actions' }, bouton));
  }
  return li;
}

function afficherPage(type, page) {
  const h = historiques[type];
  const total = Number(page.total ?? 0);
  $(h.total).textContent = total ? `(${total})` : '';
  const elements = page.elements ?? [];
  if (elements.length) $(h.liste).replaceChildren(...elements.map(type === 'revelations' ? ligneRevelation : ligneCommande));
  else vide($(h.liste), h.recherche ? 'Aucun résultat pour cette recherche.' : h.vide);
  const debut = Number(page.decalage ?? 0);
  const limite = Number(page.limite ?? 20);
  const boutons = [];
  if (debut > 0) {
    const b = element('button', { type: 'button', classe: 'action secondaire' }, 'Page précédente');
    b.addEventListener('click', () => chargerPage(type, Math.max(0, debut - limite), limite));
    boutons.push(b);
  }
  if (debut + elements.length < total) {
    const b = element('button', { type: 'button', classe: 'action secondaire' }, 'Page suivante');
    b.addEventListener('click', () => chargerPage(type, debut + limite, limite));
    boutons.push(b);
  }
  $(h.pages).replaceChildren(
    total > elements.length ? element('p', { classe: 'detail' }, `${elements.length ? debut + 1 : 0} à ${debut + elements.length} sur ${total}`) : '',
    ...boutons,
  );
}

async function chargerPage(type, decalage, limite) {
  const h = historiques[type];
  const r = await appeler('recruteur/historique', { type, decalage, limite, recherche: h.recherche || undefined }, 'recruteur');
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Historique indisponible pour le moment.');
  afficherPage(type, r.corps);
  $(h.liste).focus?.();
}

$('#form-revelations').addEventListener('submit', (e) => {
  e.preventDefault();
  historiques.revelations.recherche = $('#recherche-revelations').value.trim();
  chargerPage('revelations', 0, 50);
});

// Interface 04 : section demandée avant la connexion (#offres, #analyse…) ramenée à l'écran
// une fois le contenu chargé (le contenu ajouté au-dessus l'aurait décalée), une seule fois.
let sectionRamenee = false;
function ramenerALaSection() {
  if (sectionRamenee || !window.location.hash) return;
  sectionRamenee = true;
  document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView({ block: 'start' });
}

// --- Mon profil (DT-054) -----------------------------------------------------------------
// Responsable, téléphone, fonction et email toujours modifiables ; nom et pays de l'entreprise
// seulement avant la certification (la base l'impose aussi).

function afficherProfil(d, ref) {
  const rec = d.recruteur ?? {};
  const ent = d.entreprise ?? {};
  $('#profil-prenoms').value = rec.prenoms ?? '';
  $('#profil-nom').value = rec.nom ?? '';
  $('#profil-fonction').value = rec.fonction ?? '';
  $('#profil-telephone').value = rec.telephone ?? '';
  $('#profil-entreprise').value = ent.nom ?? '';
  options($('#profil-pays'), ref.pays, ref.nomsPays);
  if (ent.paysTarif) $('#profil-pays').value = ent.paysTarif;
  $('#profil-entreprise').disabled = Boolean(ent.certifiee);
  // DT-054 : le pays est figé dès que la certification est réglée (elle l'est au tarif de ce pays).
  $('#profil-pays').disabled = Boolean(ent.certifiee || d.certificationPayee);
  const aide = $('#profil-entreprise-aide');
  aide.hidden = !(ent.certifiee || d.certificationPayee);
  aide.textContent = ent.certifiee
    ? 'Entreprise certifiée : son nom et son pays ne se modifient plus. Pour une autre entreprise, ouvrez un autre compte.'
    : 'Certification réglée pour ce pays : le pays ne se modifie plus. Pour un autre pays, ouvrez un autre compte.';
}

$('#form-profil').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = (id) => $(`#${id}`).value.trim();
  const corps = { prenoms: v('profil-prenoms'), nom: v('profil-nom'), fonction: v('profil-fonction') || null };
  if (v('profil-telephone')) corps.telephone = v('profil-telephone');
  if (!$('#profil-entreprise').disabled) corps.entreprise = v('profil-entreprise');
  if (!$('#profil-pays').disabled) corps.pays = v('profil-pays');
  const r = await appeler('recruteur/profil', corps, 'recruteur');
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Profil non enregistré.');
  afficherMessage(message, r.corps.message ?? 'Profil enregistré.', 'succes');
  charger();
});

$('#form-email').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await appeler('recruteur/email-code', { email: $('#nouvel-email').value.trim() }, 'recruteur');
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Code non envoyé.');
  $('#bloc-code-email').hidden = false;
  $('#code-email').focus();
  afficherMessage(message, r.corps.message, 'succes');
});

$('#confirmer-email').addEventListener('click', async () => {
  const r = await appeler('recruteur/email-confirmer', { email: $('#nouvel-email').value.trim(), code: $('#code-email').value.trim() }, 'recruteur');
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Code faux ou expiré.');
  $('#bloc-code-email').hidden = true;
  $('#form-email').reset();
  afficherMessage(message, r.corps.message, 'succes');
  charger();
});

async function charger() {
  const r = await appeler('recruteur/espace', {}, 'recruteur');
  if (r.ok) {
    afficher(r.corps);
    ramenerALaSection();
  }
  else if (r.statut !== 401) afficherMessage(message, r.corps.erreur ?? 'Votre espace n’a pas pu être chargé.');
}

if (!lireSession('recruteur')) allerConnexion('recruteur');
else {
  installerChat('recruteur');
  const retour = await verifierRetourPaiement('recruteur', window.location.search);
  await charger();
  if (retour) {
    afficherMessage(message, retour.texte, retour.type);
    window.history.replaceState(null, '', window.location.pathname);
  }
}
