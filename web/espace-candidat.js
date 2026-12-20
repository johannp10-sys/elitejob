// Tableau de bord du candidat (DT-040) : certification, statistiques (#18), services gratuits
// (diagnostic du CV #8b, conseils RH #26a), simulation d'entretien payante (#26b), commentaires
// des recruteurs filtrés (#7, seuls les « ok »), offres, services et commandes (#17), avis (DT-042)
// et assistant d'aide (#13).
import { blocAvisPublies, blocMonAvis } from './avis.js';
import { installerChat } from './chat-aide.js';
import {
  LIBELLES_STATUTS_COMMANDE,
  LIBELLES_STATUTS_NIVEAU,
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
  libellePalier,
  libelleProduit,
  lireSession,
  allerPayer,
  verifierRetourPaiement,
  listePuces,
  oublierSession,
} from './espaces-outils.js';

const $ = (s) => document.querySelector(s);
const message = $('#message');
const NIVEAUX = {
  1: { rang: 'Niveau 1 · Bronze', titre: 'Identité', detail: 'Pièce d’identité, téléphone et CV.' },
  2: { rang: 'Niveau 2 · Argent', titre: 'Diplômes', detail: 'Authenticité et cohérence avec le CV.' },
  3: { rang: 'Niveau 3 · Or', titre: 'Expérience', detail: 'Attestations de travail.' },
  4: { rang: 'Niveau 4 · Diamant', titre: 'Intégrité', detail: 'Casier judiciaire vierge.' },
};
const CLASSES_STATUT = { valide: 'ok', en_attente: 'attente', suspendu: 'ko', rejete: 'ko' };
const CLE_SIMULATION = 'elitejob-simulation';
let donnees = null;

$('#deconnexion').addEventListener('click', (e) => {
  e.preventDefault();
  oublierSession('candidat');
  allerConnexion('candidat');
});

function vide(liste, texte) {
  liste.replaceChildren(element('li', { classe: 'vide' }, texte));
}

function zoneResultat(id, ...contenu) {
  $(id).replaceChildren(...contenu.filter(Boolean));
}

/** Envoie le CV choisi dans l'espace privé du candidat ; renvoie son chemin, ou null (message affiché). */
async function envoyerCv(entree, zone) {
  const fichier = entree.files?.[0];
  if (!fichier) return afficherErreur(zone, 'Choisissez d’abord votre CV.');
  const format = formatFichierCv(fichier.name);
  if (!format) return afficherErreur(zone, 'Le CV doit être en PDF ou en Word (.docx). Un ancien fichier .doc ou une photo ne peut pas être lu.');
  if (fichier.size > TAILLE_MAX_CV) return afficherErreur(zone, 'Le CV dépasse 10 Mo.');
  const d = await appeler('candidat/cv', { format }, 'candidat');
  if (!d.ok) return afficherErreur(zone, d.corps.erreur ?? 'Envoi impossible pour le moment.');
  try {
    await envoyerFichier(d.corps.urlDepot, d.corps.typeMime, fichier);
  } catch (e) {
    return afficherErreur(zone, e.message);
  }
  return d.corps.chemin;
}

function afficherErreur(zone, texte) {
  zone.replaceChildren(element('p', { classe: 'message erreur' }, texte));
  return null;
}

function attente(zone, texte) {
  zone.replaceChildren(element('p', { classe: 'aide' }, texte));
}

// --- Diagnostic du CV (gratuit) -------------------------------------------------------

const PROFESSIONNALISME = { bon: ['Bon', 'ok'], moyen: ['Moyen', 'attente'], faible: ['À retravailler', 'ko'] };

$('#form-diagnostic').addEventListener('submit', async (e) => {
  e.preventDefault();
  const zone = $('#resultat-diagnostic');
  const bouton = e.submitter ?? $('#form-diagnostic button');
  bouton.disabled = true;
  attente(zone, 'Envoi et lecture de votre CV… Cela prend environ une minute.');
  try {
    const chemin = await envoyerCv($('#cv-diagnostic'), zone);
    if (!chemin) return;
    const r = await appeler('candidat/diagnostic', { chemin }, 'candidat');
    if (!r.ok) return afficherErreur(zone, r.corps.erreur ?? 'Diagnostic impossible pour le moment.');
    if (r.corps.statut === 'illisible') return afficherErreur(zone, 'Votre CV n’a pas pu être lu. Envoyez un PDF ou un Word dont le texte se sélectionne (pas un scan).');
    if (r.corps.statut !== 'ok') return afficherErreur(zone, 'L’analyse n’est pas disponible pour le moment. Réessayez un peu plus tard.');
    const d = r.corps.diagnostic;
    const pro = PROFESSIONNALISME[d.professionnalisme];
    zoneResultat(
      '#resultat-diagnostic',
      element(
        'p',
        {},
        d.pointsARevoir ? `${d.pointsARevoir} point${d.pointsARevoir > 1 ? 's' : ''} à revoir. ` : 'Aucun point à revoir : votre CV est propre. ',
        pro ? element('span', { classe: `badge ${pro[1]}` }, `Professionnalisme : ${pro[0]}`) : null,
      ),
      element(
        'div',
        { classe: 'colonnes' },
        d.presentation.length ? element('div', { classe: 'bloc' }, element('h4', {}, 'Présentation'), listePuces(d.presentation)) : null,
        d.fautes.length ? element('div', { classe: 'bloc' }, element('h4', {}, 'Orthographe et grammaire'), listePuces(d.fautes)) : null,
        d.incoherencesDates.length ? element('div', { classe: 'bloc' }, element('h4', {}, 'Dates à vérifier'), listePuces(d.incoherencesDates)) : null,
      ),
    );
  } finally {
    bouton.disabled = false;
  }
});

// --- Conseils RH personnalisés (gratuits) ---------------------------------------------

function poste(selectOffre, champTitre) {
  if (selectOffre.value) return { offreId: selectOffre.value };
  const titre = champTitre.value.trim();
  return titre ? { titre } : null;
}

$('#form-conseils').addEventListener('submit', async (e) => {
  e.preventDefault();
  const zone = $('#resultat-conseils');
  const p = poste($('#offre-conseils'), $('#titre-conseils'));
  if (!p) return afficherErreur(zone, 'Choisissez une offre ou écrivez l’intitulé du poste.');
  const bouton = e.submitter ?? $('#form-conseils button');
  bouton.disabled = true;
  attente(zone, 'Préparation de vos conseils…');
  const r = await appeler('candidat/conseils', p, 'candidat');
  bouton.disabled = false;
  if (!r.ok) return afficherErreur(zone, r.corps.erreur ?? 'Conseils indisponibles pour le moment.');
  if (r.corps.statut === 'refuse') return afficherErreur(zone, r.corps.motif);
  if (r.corps.statut !== 'ok') return afficherErreur(zone, 'Les conseils ne sont pas disponibles pour le moment. Réessayez un peu plus tard.');
  zoneResultat(
    '#resultat-conseils',
    element(
      'div',
      { classe: 'colonnes' },
      element('div', { classe: 'bloc' }, element('h4', {}, 'Nos conseils'), listePuces(r.corps.conseils)),
      element('div', { classe: 'bloc' }, element('h4', {}, 'Questions probables'), listePuces(r.corps.questionsProbables)),
      element('div', { classe: 'bloc' }, element('h4', {}, 'À préparer'), listePuces(r.corps.aPreparer)),
    ),
  );
});

// --- Simulation d'entretien (payante) -------------------------------------------------

function simulationEnCours() {
  try {
    return JSON.parse(sessionStorage.getItem(CLE_SIMULATION) ?? 'null');
  } catch {
    return null;
  }
}

function garderSimulation(s) {
  if (s) sessionStorage.setItem(CLE_SIMULATION, JSON.stringify(s));
  else sessionStorage.removeItem(CLE_SIMULATION);
}

function afficherSimulation() {
  const zone = $('#simulation-contenu');
  const enCours = simulationEnCours();
  if (enCours?.evaluationEnAttente) return afficherReprise(zone, enCours);
  if (enCours?.question) return afficherQuestion(zone, enCours);
  // S2 (DT-049) : un entretien commencé ailleurs (autre onglet, autre appareil) est renvoyé par
  // le serveur ; il se reprend sans rachat.
  const ouverte = (donnees?.simulations ?? []).find((x) => x.statut === 'en_cours');
  if (ouverte) return afficherRepriseServeur(zone, ouverte);
  if (donnees?.simulationDisponible) return afficherDepartSimulation(zone);
  const tarif = (donnees?.tarifs ?? []).find((t) => t.produit === 'simulation_entretien');
  const bouton = element('button', { type: 'button', classe: 'action' }, 'Commander la simulation');
  bouton.addEventListener('click', () => commander('simulation_entretien', bouton));
  zone.replaceChildren(...affichables(
    tarif ? element('p', { classe: 'montant' }, element('strong', {}, formatMontant(tarif.prix, tarif.devise))) : element('p', { classe: 'vide' }, 'Pas encore ouverte dans votre pays.'),
    tarif ? element('div', { classe: 'actions' }, bouton) : null,
    blocEvaluationsPassees(),
  ));
}

function afficherDepartSimulation(zone) {
  const cv = element('input', { type: 'file', id: 'cv-simulation', accept: '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const offre = element('select', { id: 'offre-simulation' }, ...optionsOffres());
  const titre = element('input', { id: 'titre-simulation', maxlength: '200', placeholder: 'Ex. : Chef de chantier' });
  const description = element('textarea', { id: 'description-simulation', maxlength: '8000', placeholder: 'Collez la description du poste si vous l’avez (facultatif)' });
  const bouton = element('button', { type: 'submit', classe: 'action' }, 'Commencer l’entretien');
  const resultat = element('div', { classe: 'resultat' });
  const form = element(
    'form',
    { novalidate: true },
    element('p', {}, element('span', { classe: 'badge ok' }, 'Simulation payée'), ' Elle démarre quand vous êtes prêt.'),
    element('label', { for: 'cv-simulation' }, 'Votre CV (PDF ou Word .docx)'),
    cv,
    element('div', { classe: 'ligne' }, element('div', {}, element('label', { for: 'offre-simulation' }, 'Une offre de la liste'), offre), element('div', {}, element('label', { for: 'titre-simulation' }, 'Ou l’intitulé du poste'), titre)),
    element('label', { for: 'description-simulation' }, 'Description du poste'),
    description,
    element('div', { classe: 'actions' }, bouton),
    resultat,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = poste(offre, titre);
    if (!p) return afficherErreur(resultat, 'Choisissez une offre ou écrivez l’intitulé du poste.');
    if (p.titre && description.value.trim()) p.description = description.value.trim();
    bouton.disabled = true;
    attente(resultat, 'Préparation de vos questions d’après le poste et votre CV…');
    try {
      const chemin = await envoyerCv(cv, resultat);
      if (!chemin) return;
      const r = await appeler('candidat/simulation', { chemin, ...p }, 'candidat');
      if (!r.ok) return afficherErreur(resultat, r.corps.erreur ?? 'La simulation n’a pas pu démarrer.');
      const c = r.corps;
      if (c.statut === 'demarree') {
        garderSimulation({ id: c.simulationId, question: c.question, numero: c.numero, total: c.total });
        return afficherSimulation();
      }
      const raisons = {
        non_paye: 'Aucune simulation payée n’est disponible sur votre compte.',
        illisible: 'Votre CV n’a pas pu être lu : envoyez un PDF ou un Word dont le texte se sélectionne.',
        en_attente: 'La simulation n’est pas disponible pour le moment. Rien n’a été consommé : réessayez un peu plus tard.',
      };
      afficherErreur(resultat, c.motif ?? raisons[c.statut] ?? 'La simulation n’a pas pu démarrer.');
    } finally {
      bouton.disabled = false;
    }
  });
  zone.replaceChildren(form);
}

function afficherQuestion(zone, s) {
  const reponse = element('textarea', { maxlength: '4000', placeholder: 'Votre réponse, comme vous la diriez au recruteur', 'aria-label': 'Votre réponse' });
  const bouton = element('button', { type: 'submit', classe: 'action' }, s.numero === s.total ? 'Terminer l’entretien' : 'Question suivante');
  const resultat = element('div', {});
  const progression = element('div', { classe: 'progression' }, element('span', {}));
  progression.firstChild.style.width = `${Math.round(((s.numero - 1) / s.total) * 100)}%`;
  const form = element(
    'form',
    { novalidate: true },
    progression,
    element('div', { classe: 'question-simulation' }, element('span', { classe: 'numero' }, `Question ${s.numero} sur ${s.total}`), s.question),
    reponse,
    element('div', { classe: 'actions' }, bouton),
    resultat,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!reponse.value.trim()) return afficherErreur(resultat, 'Écrivez votre réponse avant de continuer.');
    bouton.disabled = true;
    if (s.numero === s.total) attente(resultat, 'Évaluation de vos réponses… Cela peut prendre une minute.');
    const r = await appeler('candidat/simulation-reponse', { simulationId: s.id, reponse: reponse.value.trim() }, 'candidat');
    bouton.disabled = false;
    if (!r.ok) return afficherErreur(resultat, r.corps.erreur ?? 'Votre réponse n’a pas pu être enregistrée.');
    suiteSimulation(s.id, r.corps);
  });
  zone.replaceChildren(form);
}

function suiteSimulation(id, c) {
  if (c.statut === 'question') {
    garderSimulation({ id, question: c.question, numero: c.numero, total: c.total });
    return afficherSimulation();
  }
  if (c.statut === 'terminee') {
    garderSimulation(null);
    return afficherEvaluation($('#simulation-contenu'), c.evaluation);
  }
  garderSimulation({ id, evaluationEnAttente: true });
  afficherSimulation();
}

function afficherRepriseServeur(zone, s) {
  const bouton = element('button', { type: 'button', classe: 'action' }, s.repondues < s.total ? 'Reprendre l’entretien' : 'Voir mon évaluation');
  const resultat = element('div', {});
  bouton.addEventListener('click', async () => {
    bouton.disabled = true;
    attente(resultat, 'Reprise de votre entretien…');
    const r = await appeler('candidat/simulation-suite', { simulationId: s.id }, 'candidat');
    bouton.disabled = false;
    if (!r.ok) return afficherErreur(resultat, r.corps.erreur ?? 'Entretien indisponible.');
    suiteSimulation(s.id, r.corps);
  });
  zone.replaceChildren(
    element('p', {}, `Entretien « ${s.poste} » commencé le ${formatDate(s.le)} : ${s.repondues} réponse(s) sur ${s.total}. Vos réponses sont gardées.`),
    element('div', { classe: 'actions' }, bouton),
    resultat,
  );
}

/** Évaluations déjà faites, consultables à tout moment (S2). */
function blocEvaluationsPassees() {
  const finies = (donnees?.simulations ?? []).filter((x) => x.statut === 'terminee');
  if (!finies.length) return null;
  const zone = element('div', {});
  return element(
    'div',
    { classe: 'bloc' },
    element('h4', {}, 'Mes entretiens passés'),
    element('ul', { classe: 'liste' }, ...finies.map((x) => {
      const voir = element('button', { type: 'button', classe: 'action secondaire' }, 'Revoir l’évaluation');
      voir.addEventListener('click', async () => {
        voir.disabled = true;
        const r = await appeler('candidat/simulation-suite', { simulationId: x.id }, 'candidat');
        voir.disabled = false;
        if (r.ok && r.corps.statut === 'terminee') afficherEvaluation(zone, r.corps.evaluation);
        else afficherErreur(zone, r.corps.erreur ?? 'Évaluation indisponible.');
      });
      return element('li', {}, element('div', { classe: 'titre' }, x.poste), element('div', { classe: 'detail' }, `Terminé le ${formatDate(x.termineeLe ?? x.le)}`), element('div', { classe: 'actions' }, voir));
    })),
    zone,
  );
}

function afficherReprise(zone, s) {
  const bouton = element('button', { type: 'button', classe: 'action' }, 'Voir mon évaluation');
  const resultat = element('div', {});
  bouton.addEventListener('click', async () => {
    bouton.disabled = true;
    attente(resultat, 'Évaluation en cours…');
    const r = await appeler('candidat/simulation-suite', { simulationId: s.id }, 'candidat');
    bouton.disabled = false;
    if (!r.ok) return afficherErreur(resultat, r.corps.erreur ?? 'Évaluation indisponible.');
    if (r.corps.statut === 'terminee') return suiteSimulation(s.id, r.corps);
    afficherErreur(resultat, 'L’évaluation n’est pas encore disponible. Vos réponses sont gardées : réessayez dans quelques minutes.');
  });
  zone.replaceChildren(element('p', {}, 'Vos réponses sont enregistrées. L’évaluation n’a pas encore pu être faite.'), element('div', { classe: 'actions' }, bouton), resultat);
}

function afficherEvaluation(zone, ev) {
  zone.replaceChildren(...affichables(
    element('p', {}, element('span', { classe: `score ${ev.noteGlobale >= 7 ? 'haut' : ev.noteGlobale < 5 ? 'bas' : ''}` }, `${ev.noteGlobale}/10`), ' ', ev.synthese),
    ev.priorites?.length ? element('div', { classe: 'bloc' }, element('h4', {}, 'À travailler en priorité'), listePuces(ev.priorites)) : null,
    ...ev.retours.map((q, i) =>
      element(
        'details',
        { classe: 'bloc' },
        element('summary', {}, element('strong', {}, `Question ${i + 1}`), ` · ${q.note}/10`),
        element('p', {}, element('strong', {}, 'Points forts : '), q.pointsForts),
        element('p', {}, element('strong', {}, 'À améliorer : '), q.aAmeliorer),
        element('p', {}, element('strong', {}, 'Réponse conseillée : '), q.reponseConseillee),
      ),
    ),
  ));
}

// --- Tableau de bord ------------------------------------------------------------------

// --- Prochaine étape (C1 et interface 05, audit du 19/12/2026) ---------------------------

const PIECE_PAR_NIVEAU = { 1: 'identite', 2: 'diplome', 3: 'attestation_travail', 4: 'casier_judiciaire' };
const PIECE_LIBELLE = { 1: 'ma pièce d’identité', 2: 'mon diplôme', 3: 'mon attestation', 4: 'mon casier judiciaire' };
// Titre de l'écran (on s'adresse au candidat) ; le bouton garde « Corriger mon … ».
const PIECE_A_CORRIGER = { 1: 'Votre pièce d’identité est à corriger', 2: 'Votre diplôme est à corriger', 3: 'Votre attestation de travail est à corriger', 4: 'Votre casier judiciaire est à corriger' };
const PALIER_PAR_NIVEAU = { 1: 'Bronze', 2: 'Argent', 3: 'Or', 4: 'Diamant' };

function lienPiece(d, piece) {
  return piece ? `${d.lienDepotPieces}&piece=${piece}` : d.lienDepotPieces;
}

function blocTelephone() {
  const zone = element('div', { classe: 'resultat', 'aria-live': 'polite' });
  const code = element('input', {
    id: 'code-sms', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '5', pattern: '[0-9]{5}',
    'aria-describedby': 'aide-code-sms',
  });
  const envoyer = element('button', { type: 'button', classe: 'action' }, 'Recevoir le code par SMS');
  const confirmer = element('button', { type: 'submit', classe: 'action secondaire' }, 'Confirmer');
  envoyer.addEventListener('click', async () => {
    envoyer.disabled = true;
    const r = await appeler('candidat/telephone-code', {}, 'candidat');
    envoyer.disabled = false;
    afficherMessage(zone, r.ok ? r.corps.message : r.corps.erreur ?? 'Envoi impossible pour le moment.', r.ok ? 'succes' : 'erreur');
    if (r.ok) code.focus();
  });
  const formulaire = element(
    'form',
    { novalidate: true },
    element('div', { classe: 'actions' }, envoyer),
    element('label', { for: 'code-sms' }, 'Code reçu (5 chiffres)'),
    element('p', { id: 'aide-code-sms', classe: 'aide' }, 'Valable 2 minutes. Le SMS part au numéro donné à l’inscription.'),
    element('div', { classe: 'ligne-code' }, code, confirmer),
    zone,
  );
  formulaire.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!/^[0-9]{5}$/.test(code.value.trim())) {
      afficherMessage(zone, 'Le code a 5 chiffres.');
      code.setAttribute('aria-invalid', 'true');
      code.focus();
      return;
    }
    confirmer.disabled = true;
    const r = await appeler('candidat/telephone-confirmer', { code: code.value.trim() }, 'candidat');
    confirmer.disabled = false;
    if (!r.ok) {
      code.setAttribute('aria-invalid', 'true');
      afficherMessage(zone, r.corps.erreur ?? 'Confirmation impossible pour le moment.');
      code.focus();
      return;
    }
    charger();
  });
  return formulaire;
}

/** Une seule action principale, choisie d'après l'état du dossier. */
function prochaineEtape(d) {
  const c = d.candidat;
  const niveaux = new Map((d.niveaux ?? []).map((n) => [n.niveau, n]));
  if (!c.telephoneVerifie) {
    return { surtitre: 'Niveau 1 · Bronze · à faire', titre: 'Confirmez votre numéro de téléphone',
      texte: 'Votre certification commence par ce code SMS. Votre email est confirmé par votre code de connexion.', contenu: blocTelephone() };
  }
  const aCorriger = [1, 2, 3, 4].map((n) => niveaux.get(n)).find((n) => n && n.statut === 'suspendu');
  if (aCorriger) {
    return { surtitre: `Certification ${PALIER_PAR_NIVEAU[aCorriger.niveau]} · à corriger`, titre: PIECE_A_CORRIGER[aCorriger.niveau],
      texte: aCorriger.motif ?? 'Une incohérence a été trouvée.', action: [`Corriger ${PIECE_LIBELLE[aCorriger.niveau]}`, lienPiece(d, PIECE_PAR_NIVEAU[aCorriger.niveau])] };
  }
  if (niveaux.size === 0) {
    return { surtitre: 'Niveau 1 · Bronze', titre: 'Commencez votre certification',
      texte: 'Photo de votre pièce d’identité et votre CV : quelques minutes suffisent.', action: ['Envoyer mes pièces', lienPiece(d, 'identite')] };
  }
  if (c.visibleRecruteur) {
    return { surtitre: `Certification ${libellePalier(c.palierValide)}`, titre: 'Votre profil est visible des recruteurs',
      texte: 'Les recruteurs certifiés voient vos compétences et votre score, jamais votre identité sans votre révélation.', action: ['Voir les offres pour mon profil', '#offres'] };
  }
  const enCours = [...niveaux.values()].some((n) => n.statut === 'en_attente');
  if (enCours) {
    return { surtitre: 'Dossier en cours', titre: 'Vos pièces sont en cours de vérification',
      texte: 'Vous recevrez un email dès qu’un niveau change. Vous pouvez compléter vos pièces en attendant.', action: ['Compléter mes pièces', d.lienDepotPieces] };
  }
  if (!c.palierPaye) {
    return { surtitre: 'Palier à choisir', titre: 'Choisissez votre palier de certification',
      texte: 'Les recruteurs vous voient à partir du palier Or validé.', action: ['Voir les prix de mon pays', '#services'] };
  }
  return { surtitre: 'Prochaine étape', titre: 'Complétez vos pièces',
    texte: 'Envoyez les pièces du niveau suivant pour progresser.', action: ['Compléter mes pièces', d.lienDepotPieces] };
}

// Offre choisie avant la connexion (S3, interface 04) : rappelée une fois, puis oubliée.
function rappelerOffreChoisie(d) {
  let s = null;
  try {
    s = JSON.parse(sessionStorage.getItem('elitejob-suite') ?? 'null');
  } catch {
    s = null;
  }
  sessionStorage.removeItem('elitejob-suite');
  if (!s?.offre) return;
  const offre = (d.offres ?? []).find((o) => o.id === s.offre);
  afficherMessage(
    message,
    `${offre ? `Offre choisie : ${offre.titre}. ` : 'Vous avez choisi une offre. '}Le recruteur vous repère et vous contacte lui-même quand votre profil est certifié Or et correspond à son offre.`,
    'succes',
  );
}

function afficherAFaire(d) {
  const e = prochaineEtape(d);
  const zone = $('#a-faire');
  zone.hidden = false;
  zone.replaceChildren(...affichables(
    element('p', { classe: 'surtitre' }, e.surtitre),
    element('h2', { id: 'titre-a-faire' }, e.titre),
    element('p', {}, e.texte),
    e.contenu ?? null,
    e.action ? element('p', {}, element('a', { classe: 'action', href: e.action[1] }, e.action[0])) : null,
    element('p', { classe: 'detail' }, `Palier payé · ${libellePalier(d.candidat.palierPaye)} — Palier validé · ${libellePalier(d.candidat.palierValide)}`),
  ));
}

function optionsOffres() {
  return [element('option', { value: '' }, 'Aucune'), ...(donnees?.offres ?? []).map((o) => element('option', { value: o.id }, o.titre))];
}

function afficher(d) {
  donnees = d;
  const c = d.candidat;
  $('#bonjour').textContent = `Bonjour ${c.prenoms}`;
  const visible = $('#visibilite');
  visible.textContent = c.visibleRecruteur ? 'Visible des recruteurs' : 'Pas encore visible des recruteurs';
  visible.className = `badge ${c.visibleRecruteur ? 'ok' : 'attente'}`;
  $('#resume').textContent = `Palier payé : ${libellePalier(c.palierPaye)} · Palier validé : ${libellePalier(c.palierValide)}`;

  afficherAFaire(d);
  rappelerOffreChoisie(d);
  // Statistiques montrées quand elles ont un sens : profil visible ou premières réactions.
  const s = d.statistiques ?? {};
  const utiles = c.visibleRecruteur || [s.vues, s.likes, s.favoris, s.commentaires].some((v) => Number(v) > 0);
  $('#compteurs').hidden = !utiles;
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
      const info = NIVEAUX[niveau];
      return element(
        'div',
        { classe: `palier n${niveau}` },
        element('div', { classe: 'rang' }, info.rang),
        element('div', { classe: 'titre' }, info.titre),
        element('span', { classe: `badge ${CLASSES_STATUT[statut] ?? ''}` }, statut ? LIBELLES_STATUTS_NIVEAU[statut] ?? statut : 'Pas encore envoyé'),
        element('div', { classe: 'detail' }, n?.motif ?? info.detail),
      );
    }),
  );
  $('#lien-pieces').href = d.lienDepotPieces;

  $('#offre-conseils').replaceChildren(...optionsOffres());
  afficherSimulation();

  if (d.commentaires?.length) {
    $('#commentaires').replaceChildren(...d.commentaires.map((x) => element('li', {}, element('div', {}, x.texte), element('div', { classe: 'detail' }, `Un recruteur certifié · ${formatDate(x.le)}`))));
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

  const payants = (d.tarifs ?? []).filter((t) => t.produit !== 'simulation_entretien');
  if (payants.length) {
    $('#tarifs').replaceChildren(
      ...payants.map((t) => {
        const bouton = element('button', { type: 'button', classe: 'action' }, 'Commander');
        bouton.addEventListener('click', () => commander(t.produit, bouton));
        return element('div', { classe: 'carte' }, element('span', { classe: 'etiquette payant' }, 'Payant'), element('div', { classe: 'nom' }, libelleProduit(t.produit)), element('div', { classe: 'montant' }, formatMontant(t.prix, t.devise)), bouton);
      }),
    );
  } else $('#tarifs').replaceChildren(element('p', { classe: 'vide' }, 'Les services ne sont pas encore ouverts dans votre pays.'));

  afficherDocuments(d.documents);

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

  $('#mon-avis').replaceChildren(blocMonAvis('candidat', d.monAvis, charger));
  $('#avis-publies').replaceChildren(element('h3', {}, 'Ce qu’en disent les membres'), blocAvisPublies(d.avisPublies));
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
  if (r.ok && r.corps.urlPaiement) return allerPayer('candidat', commandeId, r.corps.urlPaiement);
  afficherMessage(message, r.ok ? r.corps.message : r.corps.erreur ?? 'Le paiement n’a pas pu être ouvert.', r.ok ? 'succes' : 'erreur');
  bouton.disabled = false;
}

// --- Mes documents (S1, DT-049) : rédaction depuis le dernier CV lu, restitution persistante ---

const DOCUMENTS = [
  ['cv_personnalise', 'CV personnalisé'],
  ['lettre_motivation', 'Lettre de motivation'],
  ['mail_recruteur', 'Mail au recruteur'],
];

function afficherDocuments(info) {
  const droits = info?.droits ?? {};
  const zone = $('#documents-droits');
  const resultat = element('div', {});
  const offresExternes = (donnees?.offres ?? []).filter((o) => o.lien);
  const cartes = DOCUMENTS.filter(([code]) => Number(droits[code] ?? 0) > 0).map(([code, nom]) => {
    const choix = code === 'cv_personnalise' || offresExternes.length === 0 ? null
      : element('select', { 'aria-label': `Offre visée pour ${nom.toLowerCase()}` }, element('option', { value: '' }, 'Sans offre précise'),
        ...offresExternes.map((o) => element('option', { value: o.id }, o.titre)));
    const bouton = element('button', { type: 'button', classe: 'action' }, `Rédiger ${nom.toLowerCase()}`);
    bouton.addEventListener('click', async () => {
      if (!info?.cvDisponible) return afficherErreur(resultat, 'Envoyez d’abord votre CV depuis l’écran des pièces : la rédaction part de votre CV.');
      bouton.disabled = true;
      attente(resultat, 'Rédaction à partir de votre CV… Cela peut prendre une minute.');
      const r = await appeler('candidat/redaction', { produit: code, offreId: choix?.value || undefined }, 'candidat');
      bouton.disabled = false;
      if (r.statut === 202) return afficherErreur(resultat, r.corps.message);
      if (!r.ok) return afficherErreur(resultat, r.corps.erreur ?? 'La rédaction n’a pas pu se faire.');
      resultat.replaceChildren();
      await charger();
      ouvrirDocument(r.corps.document.id);
    });
    return element('div', { classe: 'carte' }, element('div', { classe: 'nom' }, nom), element('div', { classe: 'detail' }, `${droits[code]} à rédiger`), choix, bouton);
  });
  zone.replaceChildren(...(cartes.length ? [element('div', { classe: 'cartes' }, ...cartes), resultat] : []));
  const liste = info?.liste ?? [];
  if (!liste.length) return vide($('#liste-documents'), cartes.length ? 'Aucun document rédigé pour l’instant.' : 'Aucun document. Le CV personnalisé, la lettre, le mail et le pack se commandent dans les services payants.');
  $('#liste-documents').replaceChildren(...liste.map((x) => {
    const voir = element('button', { type: 'button', classe: 'action secondaire' }, 'Ouvrir');
    voir.addEventListener('click', () => ouvrirDocument(x.id));
    return element('li', {}, element('div', { classe: 'titre' }, libelleProduit(x.produit)), element('div', { classe: 'detail' }, [x.offre, `rédigé le ${formatDate(x.le)}`].filter(Boolean).join(' · ')), element('div', { classe: 'actions' }, voir));
  }));
}

async function ouvrirDocument(id) {
  const zone = $('#document-ouvert');
  const r = await appeler('candidat/document', { documentId: id }, 'candidat');
  if (!r.ok) return afficherErreur(zone, r.corps.erreur ?? 'Document indisponible.');
  const d = r.corps.document;
  const texte = element('pre', { classe: 'document-redige' }, d.contenu);
  const copier = element('button', { type: 'button', classe: 'action secondaire' }, 'Copier');
  copier.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(d.contenu);
      copier.textContent = 'Copié';
    } catch {
      copier.textContent = 'Sélectionnez le texte pour le copier';
    }
  });
  const fichier = URL.createObjectURL(new Blob([d.contenu], { type: 'text/plain;charset=utf-8' }));
  const telecharger = element('a', { href: fichier, download: `${libelleProduit(d.produit).toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.txt`, classe: 'action secondaire' }, 'Télécharger');
  zone.replaceChildren(element('h3', {}, libelleProduit(d.produit)), texte, element('div', { classe: 'actions' }, copier, telecharger));
  zone.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Interface 04 : section demandée avant la connexion (#offres, #analyse…) ramenée à l'écran
// une fois le contenu chargé (le contenu ajouté au-dessus l'aurait décalée), une seule fois.
let sectionRamenee = false;
function ramenerALaSection() {
  if (sectionRamenee || !window.location.hash) return;
  sectionRamenee = true;
  document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView({ block: 'start' });
}

// --- Mes coordonnées (DT-054) : l'identité vérifiée ne change pas ; le nouveau contact est confirmé.

let canalEnAttente = null; // canal du dernier code envoyé : c'est lui que l'on confirme

$('#form-contact').addEventListener('submit', async (e) => {
  e.preventDefault();
  const canal = $('#contact-canal').value;
  const r = await appeler('candidat/contact-changer', { canal, valeur: $('#contact-valeur').value.trim() }, 'candidat');
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Confirmation non envoyée.');
  canalEnAttente = canal === 'email' ? null : canal;
  $('#bloc-code-contact').hidden = canal === 'email';
  if (canal !== 'email') $('#code-contact').focus();
  afficherMessage(message, r.corps.message, 'succes');
});

$('#confirmer-contact').addEventListener('click', async () => {
  if (!canalEnAttente) return afficherMessage(message, 'Demandez d’abord un code.');
  const r = await appeler('candidat/contact-confirmer', { canal: canalEnAttente, code: $('#code-contact').value.trim() }, 'candidat');
  if (!r.ok) return afficherMessage(message, r.corps.erreur ?? 'Code faux ou expiré.');
  $('#bloc-code-contact').hidden = true;
  $('#form-contact').reset();
  afficherMessage(message, r.corps.message, 'succes');
  charger();
});

// --- Mes messages (A5, contrôle des agents du 20/12/2026) : messagerie interne du candidat.

async function chargerMessages() {
  const r = await appeler('candidat/messages', {}, 'candidat');
  const liste = $('#liste-messages');
  if (!r.ok) return vide(liste, 'Vos messages n’ont pas pu être chargés.');
  const badge = $('#messages-non-lus');
  const nonLus = Number(r.corps.nonLus ?? 0);
  badge.hidden = nonLus === 0;
  badge.textContent = nonLus === 1 ? '1 non lu' : `${nonLus} non lus`;
  const messages = r.corps.messages ?? [];
  if (!messages.length) return vide(liste, 'Aucun message pour l’instant.');
  liste.replaceChildren(...messages.map((m) => {
    const corps = element('pre', { classe: 'document-redige', hidden: true }, m.message);
    const ouvrir = element('button', { type: 'button', classe: 'action secondaire', 'aria-expanded': 'false' }, 'Lire');
    ouvrir.addEventListener('click', async () => {
      const visible = corps.hidden;
      corps.hidden = !visible;
      ouvrir.setAttribute('aria-expanded', String(visible));
      ouvrir.textContent = visible ? 'Masquer' : 'Lire';
      if (visible && !m.luLe) {
        const lu = await appeler('candidat/message-lu', { messageId: m.id }, 'candidat');
        if (lu.ok) { m.luLe = new Date().toISOString(); chargerMessages(); }
      }
    });
    return element('li', { classe: m.luLe ? '' : 'non-lu' },
      element('div', { classe: 'titre' }, m.luLe ? m.sujet : `${m.sujet} · nouveau`),
      element('div', { classe: 'detail' }, `reçu le ${formatDate(m.deposeLe)}`), ouvrir, corps);
  }));
}

async function charger() {
  chargerMessages();
  const r = await appeler('candidat/espace', {}, 'candidat');
  if (r.ok) {
    afficher(r.corps);
    ramenerALaSection();
  }
  else if (r.statut !== 401) afficherMessage(message, r.corps.erreur ?? 'Votre espace n’a pas pu être chargé.');
}

if (!lireSession('candidat')) allerConnexion('candidat');
else {
  installerChat('candidat');
  const retour = await verifierRetourPaiement('candidat', window.location.search);
  await charger();
  if (retour) {
    afficherMessage(message, retour.texte, retour.type);
    window.history.replaceState(null, '', window.location.pathname);
  }
}
