// Outils communs des espaces candidat et recruteur (DT-040). Les fonctions pures sont testées
// dans Node (espaces-outils.test.mjs) ; celles qui touchent le navigateur sont en bas.

export const LIBELLES_PRODUITS = {
  bronze: 'Certification Bronze (niveau 1)',
  argent: 'Certification Argent (niveau 2)',
  or: 'Certification Or (niveau 3)',
  diamant: 'Certification Diamant (niveau 4)',
  correction_cv: 'Correction de cohérence du dossier',
  cv_personnalise: 'CV personnalisé',
  lettre_motivation: 'Lettre de motivation',
  mail_recruteur: 'Mail au recruteur',
  pack_complet: 'Pack complet (CV, lettre et mail)',
  simulation_entretien: "Simulation d'entretien",
  certif_entreprise: "Certification de l'entreprise",
  revelation_profil: "Révélation d'un profil",
  abonnement_bronze: 'Abonnement Bronze',
  abonnement_argent: 'Abonnement Argent',
  abonnement_or: 'Abonnement Or',
  abonnement_diamant: 'Abonnement Diamant',
  abonnement_platinium: 'Abonnement Platinium',
  analyse_multi_cv: 'Analyse multi-CV',
};

export const LIBELLES_PALIERS = { bronze: 'Bronze', argent: 'Argent', or: 'Or', diamant: 'Diamant', platinium: 'Platinium' };

export const LIBELLES_STATUTS_NIVEAU = {
  valide: 'Validé',
  en_attente: 'En cours de vérification',
  suspendu: 'À corriger',
  rejete: 'Non validé',
};

const LIBELLES_STATUTS_COMMANDE = { en_attente: 'À payer', reussi: 'Payée' };

/** Statut d'une commande ; dit aussi quand un service payé par un avoir déjà utilisé n'est pas activé. */
export function statutCommande(commande) {
  if (commande.renduEnAvoir === undefined) return LIBELLES_STATUTS_COMMANDE[commande.statut] ?? commande.statut;
  return `Payée, service non activé (à commander à nouveau)${commande.renduEnAvoir > 0 ? ` : ${formatMontant(commande.renduEnAvoir, commande.devise)} rendus en avoir` : ''}`;
}

export function libelleProduit(code) {
  return LIBELLES_PRODUITS[code] ?? code;
}

// Fil d'activité de la console (interface 01) : codes de la base traduits pour l'équipe.
const LIBELLES_FIL = {
  inscription: 'Inscription',
  paiement: 'Paiement',
  abonnement: 'Abonnement',
  candidat_inscrit: 'Nouveau candidat',
  recruteur_inscrit: 'Nouvelle entreprise',
  commande_en_attente: 'Commande en attente de paiement',
  commande_reussi: 'Paiement confirmé',
  commande_echoue: 'Paiement échoué',
  commande_expire: 'Paiement expiré',
  abonnement_active: 'Abonnement activé',
};

export function libelleFil(code) {
  if (code === null || code === undefined || code === '') return '—';
  if (LIBELLES_FIL[code]) return LIBELLES_FIL[code];
  const texte = String(code).replace(/_/g, ' ');
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** « certif_entreprise, abonnement_or » → « Certification de l'entreprise, Abonnement Or ». */
export function produitsFil(liste) {
  if (!liste) return '—';
  return String(liste).split(',').map((p) => libelleProduit(p.trim())).join(', ');
}

/** Forfait du recruteur : « abonnement_or » → « Or » (interface 02, audit du 19/12/2026). */
export function libelleAbonnement(code) {
  if (!code) return 'Aucun';
  const palier = String(code).replace(/^abonnement_/, '');
  return LIBELLES_PALIERS[palier] ?? palier;
}

/** Révélations restantes d'un forfait : nombre, « illimité », ou 0 si épuisé ou absent. */
export function revelationsRestantes(abonnement) {
  if (!abonnement) return { restantes: 0, illimite: false, quota: 0, utilises: 0 };
  if (abonnement.quotaIllimite) return { restantes: Infinity, illimite: true, quota: null, utilises: Number(abonnement.utilises ?? 0) };
  const quota = Number(abonnement.quota ?? 0);
  const utilises = Number(abonnement.utilises ?? 0);
  return { restantes: Math.max(0, quota - utilises), illimite: false, quota, utilises };
}

export function libellePalier(code) {
  return code ? (LIBELLES_PALIERS[code] ?? code) : 'Aucun';
}

/** Montant en francs CFA, avec espaces fines entre milliers : « 16 900 F CFA ». */
export function formatMontant(montant, devise = 'XOF') {
  const n = Math.round(Number(montant));
  if (!Number.isFinite(n)) return '';
  const chiffres = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  return `${n < 0 ? '-' : ''}${chiffres} ${devise === 'XOF' ? 'F CFA' : devise}`;
}

/** Date courte en français, sans heure : « 18/12/2026 ». */
export function formatDate(valeur) {
  if (!valeur) return '';
  const d = new Date(valeur);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('fr-FR', { timeZone: 'UTC' });
}

export function emailValide(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function codeValide(code) {
  return typeof code === 'string' && /^\d{6}$/.test(code.trim());
}

/** Session encore utilisable (au moins une minute de marge). */
export function sessionValide(session, maintenant = Date.now()) {
  if (!session || typeof session.jeton !== 'string' || !session.expireLe) return false;
  return new Date(session.expireLe).getTime() - 60_000 > maintenant;
}

/** Numéro au format international : « +226 70 00 00 00 » devient « +22670000000 ». */
export function telephoneInternational(saisie) {
  const t = String(saisie ?? '').replace(/[\s.\-()]/g, '');
  return /^\+[0-9]{8,15}$/.test(t) ? t : null;
}

/** Format d'un CV d'après son nom de fichier : « pdf », « docx » ou null (ancien .doc, image…). */
export function formatFichierCv(nom) {
  const m = /\.([a-z0-9]+)$/i.exec(String(nom ?? ''));
  const ext = m ? m[1].toLowerCase() : '';
  return ext === 'pdf' || ext === 'docx' ? ext : null;
}

/**
 * Prix d'une analyse multi-CV d'après les tranches de la grille (DT-051) : chaque CV paie le prix
 * de sa tranche, comme la base (`fn_prix_analyse_multi_cv`). Volume non couvert par la grille : null.
 */
export function prixAnalyseMultiCv(tranches, nbCv) {
  const n = Math.floor(Number(nbCv));
  if (!Array.isArray(tranches) || !(n > 0)) return null;
  const triees = [...tranches].sort((a, b) => Number(a.min) - Number(b.min));
  let total = 0;
  let couverts = 0;
  for (const t of triees) {
    const min = Number(t.min);
    if (min > n) break;
    const max = t.max === null || t.max === undefined ? n : Math.min(n, Number(t.max));
    if (min !== couverts + 1 || max < min) return null;
    total += (max - min + 1) * Number(t.prixParCv);
    couverts = max;
  }
  return couverts === n ? total : null;
}

/** Note de 1 à 5 en étoiles pleines et vides. */
export function etoiles(note) {
  const n = Math.max(0, Math.min(5, Math.round(Number(note) || 0)));
  return { pleines: '★'.repeat(n), vides: '★'.repeat(5 - n) };
}

/** Découpe une liste en paquets de `taille` (envois de CV par lots). */
export function paquets(liste, taille) {
  const r = [];
  for (let i = 0; i < liste.length; i += taille) r.push(liste.slice(i, i + taille));
  return r;
}

// ----------------------------------------------------------------------------
// Navigateur

const CLE_SESSION = (espace) => `elitejob-session-${espace}`;

export function adresseApi() {
  if (typeof document === 'undefined') return '';
  return (document.querySelector('meta[name="elitejob-api"]')?.getAttribute('content') ?? '').replace(/\/+$/, '');
}

export function lireSession(espace) {
  try {
    const s = JSON.parse(sessionStorage.getItem(CLE_SESSION(espace)) ?? 'null');
    return sessionValide(s) ? s : null;
  } catch {
    return null;
  }
}

export function garderSession(espace, jeton, expireLe) {
  sessionStorage.setItem(CLE_SESSION(espace), JSON.stringify({ jeton, expireLe }));
}

export function oublierSession(espace) {
  sessionStorage.removeItem(CLE_SESSION(espace));
}

/** Appel POST à l'API ; renvoie { ok, statut, corps }. Une session expirée renvoie vers la connexion. */
export async function appeler(chemin, corps = {}, espace = null) {
  const entetes = { 'Content-Type': 'application/json' };
  if (espace) {
    const s = lireSession(espace);
    if (!s) {
      allerConnexion(espace);
      return { ok: false, statut: 401, corps: {} };
    }
    entetes.Authorization = `Bearer ${s.jeton}`;
  }
  let reponse;
  try {
    reponse = await fetch(`${adresseApi()}/api/${chemin}`, { method: 'POST', headers: entetes, body: JSON.stringify(corps) });
  } catch {
    return { ok: false, statut: 0, corps: { erreur: 'Connexion impossible. Vérifiez votre réseau et réessayez.' } };
  }
  const contenu = await reponse.json().catch(() => ({}));
  if (reponse.status === 401 && espace) {
    oublierSession(espace);
    allerConnexion(espace);
  }
  return { ok: reponse.ok, statut: reponse.status, corps: contenu };
}

export function allerConnexion(espace) {
  window.location.href = `connexion.html?espace=${encodeURIComponent(espace)}`;
}

/**
 * Enfants à afficher : retire null, undefined, false et le texte vide. replaceChildren() et
 * append() écriraient sinon « null » à l'écran (constaté à la recette du 20/12/2026).
 */
export function affichables(...enfants) {
  return enfants.flat().filter((e) => e !== null && e !== undefined && e !== false && e !== '');
}

/** Crée un élément avec son texte (jamais de HTML venant du serveur). */
export function element(nom, attributs = {}, ...enfants) {
  const el = document.createElement(nom);
  for (const [cle, valeur] of Object.entries(attributs)) {
    if (valeur === undefined || valeur === null || valeur === false) continue;
    if (cle === 'classe') el.className = valeur;
    else if (cle.startsWith('on')) el.addEventListener(cle.slice(2), valeur);
    else el.setAttribute(cle, valeur === true ? '' : valeur);
  }
  for (const enfant of enfants.flat()) {
    if (enfant === null || enfant === undefined || enfant === false) continue;
    el.append(typeof enfant === 'string' || typeof enfant === 'number' ? String(enfant) : enfant);
  }
  return el;
}

// F2 (DT-049) : la commande payée est retenue dans l'onglet avant d'aller chez l'agrégateur,
// pour relire son statut au retour sans attendre la notification.
const CLE_PAIEMENT = 'elitejob-paiement';

export function allerPayer(espace, commandeId, url) {
  try {
    sessionStorage.setItem(CLE_PAIEMENT, JSON.stringify({ espace, commandeId }));
  } catch {
    // Stockage indisponible : la relance planifiée relira le paiement.
  }
  window.location.href = url;
}

/** Au retour de la page de paiement : statut relu chez l'agrégateur ; message à afficher ou null. */
export async function verifierRetourPaiement(espace, recherche) {
  const base = messageRetourPaiement(recherche);
  if (!base || new URLSearchParams(recherche ?? '').get('paiement') !== 'retour') return base;
  let retenu = null;
  try {
    retenu = JSON.parse(sessionStorage.getItem(CLE_PAIEMENT) ?? 'null');
    sessionStorage.removeItem(CLE_PAIEMENT);
  } catch {
    retenu = null;
  }
  if (!retenu || retenu.espace !== espace) return base;
  const r = await appeler(`${espace}/paiement-verifier`, { commandeId: retenu.commandeId }, espace);
  return messagePaiementVerifie(r.ok ? r.corps.statut : null, r.ok ? r.corps.renduEnAvoir : null) ?? base;
}

export function messagePaiementVerifie(statut, renduEnAvoir = null) {
  if (statut === 'reussi' && renduEnAvoir !== null && renduEnAvoir !== undefined) {
    return {
      texte: `Paiement reçu, mais l’avoir prévu pour cette commande est déjà pris par une autre ou a expiré : le service qu’il payait n’est pas activé. ${renduEnAvoir > 0 ? `${formatMontant(renduEnAvoir)} sont ajoutés à vos avoirs, utilisables tout de suite pour le commander à nouveau.` : 'Commandez-le à nouveau.'}`,
      type: 'erreur',
      regle: true,
    };
  }
  if (statut === 'reussi') return { texte: 'Paiement confirmé : votre service est actif.', type: 'succes', regle: true };
  if (statut === 'en_attente') {
    return { texte: 'Notre partenaire n’a pas encore confirmé le paiement. Votre service s’active dès sa confirmation : inutile de payer une seconde fois.', type: 'succes' };
  }
  return null;
}

/** Message au retour de la page de paiement de l'agrégateur (?paiement=retour ou annule). */
export function messageRetourPaiement(recherche) {
  const etat = new URLSearchParams(recherche ?? '').get('paiement');
  if (etat === 'retour') {
    return { texte: 'Merci : votre service s’active dès que l’agrégateur confirme le paiement. Rechargez la page dans quelques minutes.', type: 'succes' };
  }
  if (etat === 'annule') return { texte: 'Paiement annulé : votre commande est gardée, vous pouvez la régler plus tard.', type: 'erreur' };
  return null;
}

export function afficherMessage(zone, texte, type = 'erreur') {
  zone.hidden = !texte;
  zone.className = `message ${type}`;
  zone.textContent = texte ?? '';
}

/** Facture à valider, puis page de paiement de l'agrégateur. */
export function blocFacture(espace, facture, zoneMessage) {
  const bouton = element('button', { type: 'button', classe: 'action' }, 'Payer');
  const bloc = element(
    'div',
    { classe: 'facture' },
    element('h3', {}, 'Votre commande'),
    element(
      'table',
      {},
      element('tbody', {}, ...facture.lignes.map((l) => element('tr', {}, element('td', {}, libelleProduit(l.produit)), element('td', { classe: 'prix' }, formatMontant(l.montant, facture.devise))))),
    ),
    facture.montantAvoir > 0 ? element('p', {}, `Vos avoirs règlent ${formatMontant(facture.montantAvoir, facture.devise)}.`) : null,
    element('p', { classe: 'total' }, `À payer : ${formatMontant(facture.montantTotal, facture.devise)}`),
    element('p', { classe: 'aide' }, 'Aucun paiement n’est remboursable. Le paiement se fait sur la page sécurisée de notre partenaire (Orange Money, Wave, Moov…).'),
    facture.montantTotal > 0 ? bouton : element('p', { classe: 'message succes' }, 'Commande réglée par vos avoirs : le service est actif.'),
  );
  bouton.addEventListener('click', async () => {
    bouton.disabled = true;
    const r = await appeler(`${espace}/payer`, { commandeId: facture.commandeId }, espace);
    if (r.ok && r.corps.urlPaiement) return allerPayer(espace, r.corps.commandeId ?? facture.commandeId, r.corps.urlPaiement);
    if (r.ok && r.corps.regle) afficherMessage(zoneMessage, r.corps.message, 'succes');
    else afficherMessage(zoneMessage, r.corps.erreur ?? 'Le paiement n’a pas pu être ouvert.');
    bouton.disabled = false;
  });
  return bloc;
}

export const TAILLE_MAX_CV = 10 * 1024 * 1024;

/** Envoi direct d'un fichier dans l'espace privé, par le lien temporaire donné par le serveur. */
export async function envoyerFichier(urlDepot, typeMime, fichier) {
  const r = await fetch(urlDepot, { method: 'PUT', headers: { 'Content-Type': typeMime, 'x-upsert': 'false' }, body: fichier });
  if (!r.ok) throw new Error('L’envoi du fichier n’a pas abouti. Vérifiez votre connexion et réessayez.');
}

/** Note en étoiles, lisible par un lecteur d'écran. */
export function blocEtoiles(note) {
  const e = etoiles(note);
  return element('span', { classe: 'etoiles', role: 'img', 'aria-label': `${Math.round(note)} sur 5` }, e.pleines, element('span', { classe: 'eteinte' }, e.vides));
}

/** Liste à puces simple (rien si vide). */
export function listePuces(items) {
  if (!items?.length) return null;
  return element('ul', {}, ...items.map((x) => element('li', {}, String(x))));
}

/** Hauteur à réserver au défilement sous l'en-tête fixe : sa hauteur réelle + 12 px (interface 04). */
export function margeDefilement(hauteurEntete) {
  return Math.ceil(Math.max(0, Number(hauteurEntete) || 0)) + 12;
}

// Interface 04 (audit du 19/12/2026) : un lien interne ne cache plus le titre visé sous
// l'en-tête fixe, y compris quand l'en-tête change de hauteur (menu sur deux lignes, rotation).
if (typeof document !== 'undefined' && typeof ResizeObserver !== 'undefined') {
  const entete = document.querySelector('body > header');
  if (entete) {
    const regler = () => {
      document.documentElement.style.scrollPaddingTop = `${margeDefilement(entete.getBoundingClientRect().height)}px`;
    };
    regler();
    new ResizeObserver(regler).observe(entete);
  }
}

/**
 * Associe les fichiers choisis aux numéros encore à lire (M2, DT-048). Première fois : numéros
 * 1, 2, 3… dans l'ordre. Reprise : la liste des CV manquants vient du serveur ; un fichier déjà
 * rattaché à un numéro reprend ce numéro (même nom), un fichier déjà lu est écarté, les autres
 * prennent les numéros restants.
 */
export function associerFichiersAuxNumeros(fichiers, nbCv, etat = null) {
  if (!etat) return { aTraiter: fichiers.slice(0, nbCv).map((f, i) => ({ fichier: f, numero: i + 1 })), dejaLus: 0, enTrop: Math.max(0, fichiers.length - nbCv) };
  const lus = new Set((etat.resultats ?? []).map((r) => r.nom));
  const libres = [...fichiers];
  const aTraiter = [];
  const sansNom = [];
  for (const m of etat.manquants ?? []) {
    const i = m.nom ? libres.findIndex((f) => f.name.slice(0, 200) === m.nom) : -1;
    if (i >= 0) aTraiter.push({ fichier: libres.splice(i, 1)[0], numero: m.numero });
    else sansNom.push(m.numero);
  }
  const dejaLus = libres.filter((f) => lus.has(f.name.slice(0, 200))).length;
  const restants = libres.filter((f) => !lus.has(f.name.slice(0, 200)));
  sansNom.forEach((numero, i) => { if (restants[i]) aTraiter.push({ fichier: restants[i], numero }); });
  return { aTraiter: aTraiter.sort((a, b) => a.numero - b.numero), dejaLus, enTrop: Math.max(0, restants.length - sansNom.length) };
}

// Interface 01 (audit du 19/12/2026) : libellés français, période et « à ce jour » séparés,
// nombre, libellé et montant distincts ; tiret quand un montant n'a pas de sens, zéro gardé
// quand il est mesuré.
const INDICATEURS = {
  inscriptions_candidats: ['Inscriptions de candidats', 'periode'],
  inscriptions_recruteurs: ['Inscriptions d’entreprises', 'periode'],
  paiements_reussis: ['Paiements reçus', 'periode'],
  commandes_reglees_par_avoir: ['Commandes réglées par avoir', 'periode'],
  anomalies_paiement: ['Anomalies de paiement', 'periode'],
  avoirs_emis: ['Avoirs émis', 'periode'],
  avoirs_utilises: ['Avoirs déduits des commandes payées', 'periode'],
  avoirs_reserves: ['Avoirs réservés par une commande en attente', 'a_date'],
  avoirs_expires: ['Avoirs expirés', 'periode'],
  paiements_en_attente: ['Paiements en attente', 'a_date'],
  abonnements_actifs: ['Abonnements actifs', 'a_date'],
  abonnements_expirant_7j: ['Abonnements finissant sous 7 jours', 'a_date'],
  avoirs_en_cours: ['Avoirs disponibles (dette client, hors réservés)', 'a_date'],
};

export function libelleIndicateur(code) {
  const simule = /_simule(e)?s?_|_simulees?$|_simules?$/.test(code);
  const base = code.replace(/_simulees?_/, '_').replace(/_simules?_/, '_').replace(/_simulees?$/, '').replace(/_simules?$/, '');
  const [libelle, portee] = INDICATEURS[base] ?? [code.replace(/_/g, ' '), 'periode'];
  return { libelle: simule ? `${libelle} (démonstration)` : libelle, portee, simule };
}

// Interface 03 (audit du 19/12/2026) : chaque champ à corriger reçoit son message juste sous
// lui (lu par les lecteurs d'écran), le focus va au premier ; les valeurs saisies sont gardées.
export function signalerChamps(erreurs, zoneMessage) {
  for (const ancien of document.querySelectorAll('.erreur-champ')) ancien.remove();
  for (const champ of document.querySelectorAll('[aria-invalid="true"]')) {
    champ.removeAttribute('aria-invalid');
    champ.removeAttribute('aria-describedby');
  }
  if (!erreurs.length) {
    afficherMessage(zoneMessage, '');
    return false;
  }
  for (const { id, texte } of erreurs) {
    const champ = document.getElementById(id);
    if (!champ) continue;
    const note = element('p', { classe: 'erreur-champ', id: `${id}-erreur` }, texte);
    champ.setAttribute('aria-invalid', 'true');
    champ.setAttribute('aria-describedby', note.id);
    (champ.closest('label.case') ?? champ).after(note);
  }
  afficherMessage(zoneMessage, erreurs.length === 1 ? 'Un champ est à corriger.' : `${erreurs.length} champs sont à corriger.`);
  document.getElementById(erreurs[0].id)?.focus();
  return true;
}
