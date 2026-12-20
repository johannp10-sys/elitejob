// Écran d'envoi des pièces (DT-024). Aucune bibliothèque, aucun service tiers : les fichiers
// partent directement vers l'espace privé (lien d'envoi donné par le serveur), puis le serveur
// relit et contrôle chaque pièce avant de lancer la certification.
import {
  NETTETE_MIN,
  NOMS_NIVEAUX,
  TAILLE_MAX_OCTETS,
  formatCv,
  formatPhoto,
  jetonDepuisAdresse,
  nettete,
  resolutionSuffisante,
  versGris,
} from './capture-outils.js';

const API = (document.querySelector('meta[name="elitejob-api"]')?.getAttribute('content') ?? '').replace(/\/+$/, '');
const CLE_JETON = 'elitejob-depot-jeton';

const PIECES = {
  cni_recto: { ratio: 85.6 / 54, consigne: 'Recto de la carte dans le cadre', identite: true },
  cni_verso: { ratio: 85.6 / 54, consigne: 'Verso de la carte dans le cadre', identite: true },
  passeport: { ratio: 125 / 88, consigne: 'Page avec votre photo dans le cadre', identite: true },
  diplome: { ratio: 210 / 297, consigne: 'Le diplôme en entier dans le cadre' },
  attestation_travail: { ratio: 210 / 297, consigne: "L'attestation en entier dans le cadre" },
  casier_judiciaire: { ratio: 210 / 297, consigne: "L'extrait de casier en entier dans le cadre" },
};

const choisies = new Map(); // type -> { blob, format, source }
let jeton = null;

const $ = (sel, racine = document) => racine.querySelector(sel);
const formulaire = $('#formulaire');
const zoneMessage = $('#message');
const boutonEnvoyer = $('#envoyer');

function afficherMessage(texte, type = 'erreur', liste = []) {
  zoneMessage.hidden = !texte;
  zoneMessage.className = `message ${type}`;
  zoneMessage.textContent = texte;
  if (liste.length) {
    const ul = document.createElement('ul');
    for (const l of liste) {
      const li = document.createElement('li');
      li.textContent = l;
      ul.append(li);
    }
    zoneMessage.append(ul);
  }
}

function typePieceIdentite() {
  return formulaire.querySelector('input[name="typePiece"]:checked').value;
}

function majEtat(type, texte, classe = '') {
  const ligne = $(`[data-piece="${type}"]`);
  const etat = $('.etat', ligne);
  etat.textContent = texte;
  etat.className = `etat ${classe}`;
}

function majBouton() {
  boutonEnvoyer.disabled = choisies.size === 0;
}

function retenir(type, blob, format, source) {
  const ligne = $(`[data-piece="${type}"]`);
  const ancienne = choisies.get(type);
  if (ancienne?.apercu) URL.revokeObjectURL(ancienne.apercu);
  const apercu = format === 'pdf' || format === 'docx' ? null : URL.createObjectURL(blob);
  choisies.set(type, { blob, format, source, apercu });
  const vignette = $('.vignette', ligne);
  if (vignette && apercu) {
    vignette.src = apercu;
    vignette.hidden = false;
  }
  majEtat(type, 'Prête à envoyer', 'ok');
  majBouton();
}

// --- Appareil photo guidé ---------------------------------------------------------------

const camera = {
  dialogue: $('#camera'),
  video: $('#camera video'),
  apercu: $('#camera img'),
  cadre: $('#camera .cadre'),
  consigne: $('#camera .consigne'),
  avertissement: $('#camera .avertissement'),
  flux: null,
  type: null,
  photo: null,
};

function boutonCamera(nom) {
  return $(`[data-camera="${nom}"]`, camera.dialogue);
}

function modeCamera(prise) {
  camera.video.hidden = !prise;
  camera.cadre.hidden = !prise;
  camera.apercu.hidden = prise;
  boutonCamera('prendre').hidden = !prise;
  boutonCamera('reprendre').hidden = prise;
  boutonCamera('garder').hidden = prise;
}

function ajusterCadre() {
  const { ratio } = PIECES[camera.type];
  const zone = camera.video.getBoundingClientRect();
  let largeur = zone.width * 0.88;
  let hauteur = largeur / ratio;
  if (hauteur > zone.height * 0.8) {
    hauteur = zone.height * 0.8;
    largeur = hauteur * ratio;
  }
  camera.cadre.style.width = `${largeur}px`;
  camera.cadre.style.height = `${hauteur}px`;
  camera.cadre.style.aspectRatio = 'auto';
}

function fermerCamera() {
  camera.flux?.getTracks().forEach((piste) => piste.stop());
  camera.flux = null;
  camera.photo = null;
  camera.dialogue.hidden = true;
  window.removeEventListener('resize', ajusterCadre);
}

async function ouvrirCamera(type) {
  afficherMessage('');
  if (!navigator.mediaDevices?.getUserMedia) {
    repliSansCamera(type);
    return;
  }
  try {
    camera.flux = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
    });
  } catch {
    repliSansCamera(type);
    return;
  }
  camera.type = type;
  camera.cadre.dataset.type = type;
  camera.consigne.textContent = PIECES[type].consigne;
  camera.avertissement.hidden = true;
  camera.video.srcObject = camera.flux;
  camera.dialogue.hidden = false;
  modeCamera(true);
  await camera.video.play();
  ajusterCadre();
  window.addEventListener('resize', ajusterCadre);
}

// Sans appareil photo (ordinateur, autorisation refusée) : la pièce d'identité exige la photo
// guidée ; les autres pièces peuvent être choisies parmi les photos de l'appareil.
function repliSansCamera(type) {
  if (PIECES[type].identite) {
    afficherMessage(
      "L'appareil photo n'est pas disponible. Ouvrez ce lien sur votre téléphone et autorisez l'appareil photo quand il est demandé."
    );
    return;
  }
  const entree = document.createElement('input');
  entree.type = 'file';
  entree.accept = 'image/jpeg,image/png,image/webp';
  entree.addEventListener('change', () => {
    const fichier = entree.files?.[0];
    if (!fichier) return;
    const format = formatPhoto(fichier.type);
    if (!format) return majEtat(type, 'Photo JPEG, PNG ou WebP attendue', 'ko');
    if (fichier.size > TAILLE_MAX_OCTETS) return majEtat(type, 'Photo trop lourde (10 Mo au plus)', 'ko');
    retenir(type, fichier, format, 'fichier');
  });
  entree.click();
}

function mesurerNettete(source) {
  // Netteté mesurée au centre de la photo, réduite à 480 pixels de large.
  const largeur = 480;
  const hauteur = Math.round((source.height / source.width) * largeur);
  const toile = document.createElement('canvas');
  toile.width = largeur;
  toile.height = hauteur;
  const ctx = toile.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, largeur, hauteur);
  const x = Math.round(largeur * 0.2);
  const y = Math.round(hauteur * 0.2);
  const l = Math.round(largeur * 0.6);
  const h = Math.round(hauteur * 0.6);
  const donnees = ctx.getImageData(x, y, l, h).data;
  return nettete(versGris(donnees, l, h), l, h);
}

function enJpeg(toile, qualite) {
  return new Promise((resoudre) => toile.toBlob(resoudre, 'image/jpeg', qualite));
}

async function prendrePhoto() {
  const largeur = camera.video.videoWidth;
  const hauteur = camera.video.videoHeight;
  const avertissements = [];
  if (PIECES[camera.type].identite && !resolutionSuffisante(largeur, hauteur)) {
    afficherMessage(
      `L'appareil photo donne une image trop petite (${largeur} × ${hauteur}). Essayez un autre téléphone ou un autre navigateur (Chrome, Safari).`
    );
    fermerCamera();
    return;
  }
  const toile = document.createElement('canvas');
  toile.width = largeur;
  toile.height = hauteur;
  toile.getContext('2d').drawImage(camera.video, 0, 0, largeur, hauteur);
  if (mesurerNettete(toile) < NETTETE_MIN) {
    avertissements.push("La photo semble floue : reprenez-la si le texte n'est pas parfaitement lisible.");
  }
  let blob = await enJpeg(toile, 0.92);
  if (blob && blob.size > TAILLE_MAX_OCTETS) blob = await enJpeg(toile, 0.8);
  if (!blob || blob.size > TAILLE_MAX_OCTETS) {
    afficherMessage("La photo n'a pas pu être enregistrée. Réessayez.");
    fermerCamera();
    return;
  }
  camera.photo = blob;
  if (camera.apercu.src) URL.revokeObjectURL(camera.apercu.src);
  camera.apercu.src = URL.createObjectURL(blob);
  camera.avertissement.textContent = avertissements.join(' ');
  camera.avertissement.hidden = avertissements.length === 0;
  modeCamera(false);
}

boutonCamera('prendre').addEventListener('click', () => void prendrePhoto());
boutonCamera('reprendre').addEventListener('click', () => {
  camera.photo = null;
  camera.avertissement.hidden = true;
  modeCamera(true);
});
boutonCamera('garder').addEventListener('click', () => {
  if (camera.photo) retenir(camera.type, camera.photo, 'jpeg', 'camera_guidee');
  fermerCamera();
});
boutonCamera('annuler').addEventListener('click', fermerCamera);

// --- Formulaire -------------------------------------------------------------------------

function afficherTypePiece() {
  const passeport = typePieceIdentite() === 'passeport';
  $('[data-piece="cni_recto"]').hidden = passeport;
  $('[data-piece="cni_verso"]').hidden = passeport;
  $('[data-piece="passeport"]').hidden = !passeport;
}

for (const radio of formulaire.querySelectorAll('input[name="typePiece"]')) {
  radio.addEventListener('change', afficherTypePiece);
}
for (const bouton of formulaire.querySelectorAll('[data-photo]')) {
  bouton.addEventListener('click', () => void ouvrirCamera(bouton.dataset.photo));
}
$('[data-fichier="cv"]').addEventListener('change', (e) => {
  const fichier = e.target.files?.[0];
  if (!fichier) return;
  const format = formatCv(fichier.name);
  if (!format) return majEtat('cv', 'PDF ou Word (.docx) attendu', 'ko');
  if (fichier.size > TAILLE_MAX_OCTETS) return majEtat('cv', 'Fichier trop lourd (10 Mo au plus)', 'ko');
  retenir('cv', fichier, format, 'fichier');
  majEtat('cv', `${fichier.name} : prêt à envoyer`, 'ok');
});

async function appelApi(route, corps) {
  const reponse = await fetch(`${API}/api/depot-pieces/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jeton}` },
    body: JSON.stringify(corps),
  });
  const donnees = await reponse.json().catch(() => ({}));
  if (reponse.status === 401) {
    sessionStorage.removeItem(CLE_JETON);
    formulaire.hidden = true;
    $('#erreur-lien').hidden = false;
    throw new Error('lien');
  }
  if (!reponse.ok) {
    const erreur = new Error(donnees.erreur ?? "L'envoi n'a pas abouti. Réessayez.");
    erreur.problemes = donnees.problemes ?? [];
    throw erreur;
  }
  return donnees;
}

function piecesAEnvoyer() {
  const identite = typePieceIdentite() === 'cni' ? ['cni_recto', 'cni_verso'] : ['passeport'];
  const autres = ['cv', 'diplome', 'attestation_travail', 'casier_judiciaire'];
  const types = [...identite, ...autres].filter((t) => choisies.has(t));
  if (typePieceIdentite() === 'cni' && choisies.has('cni_recto') !== choisies.has('cni_verso')) {
    throw new Error('Prenez le recto et le verso de la carte.');
  }
  if (types.length === 0) throw new Error('Ajoutez au moins une pièce.');
  return types;
}

// A6 (contrôle des agents du 20/12/2026) : l'état du CV (reçu, en attente de la pièce ou de
// l'analyse, analysé, illisible) et l'action attendue sont toujours affichés.
const CLASSES_CV = { analyse: 'valide', illisible: 'suspendu', en_attente_piece: 'en_attente', en_attente_analyse: 'en_attente', recu: 'en_attente' };

function afficherResultats(niveaux, cv) {
  const liste = $('#resultats ul');
  liste.replaceChildren();
  if (cv) {
    const li = document.createElement('li');
    const titre = document.createElement('strong');
    titre.textContent = 'CV : ';
    const statut = document.createElement('span');
    statut.className = `statut-${CLASSES_CV[cv.statut] ?? 'en_attente'}`;
    statut.textContent = cv.message;
    li.append(titre, statut);
    liste.append(li);
  }
  for (const n of niveaux) {
    const li = document.createElement('li');
    const titre = document.createElement('strong');
    titre.textContent = `${NOMS_NIVEAUX[n.niveau] ?? `Niveau ${n.niveau}`} : `;
    const statut = document.createElement('span');
    statut.className = `statut-${n.statut}`;
    statut.textContent = n.message;
    li.append(titre, statut);
    liste.append(li);
  }
  $('#resultats').hidden = false;
  $('#resultats').scrollIntoView({ behavior: 'smooth' });
}

formulaire.addEventListener('submit', async (e) => {
  e.preventDefault();
  let types;
  try {
    types = piecesAEnvoyer();
  } catch (erreur) {
    afficherMessage(erreur.message);
    return;
  }
  boutonEnvoyer.disabled = true;
  try {
    afficherMessage('Préparation de l’envoi…', 'succes');
    const { pieces } = await appelApi('preparer', {
      pieces: types.map((type) => ({ type, format: choisies.get(type).format })),
    });
    const chemins = {};
    for (const [i, p] of pieces.entries()) {
      afficherMessage(`Envoi des pièces : ${i + 1} sur ${pieces.length}…`, 'succes');
      const envoi = await fetch(p.urlDepot, {
        method: 'PUT',
        headers: { 'Content-Type': p.typeMime, 'x-upsert': 'false' },
        body: choisies.get(p.type).blob,
      });
      if (!envoi.ok) throw new Error("L'envoi d'une pièce n'a pas abouti. Vérifiez votre connexion et réessayez.");
      chemins[p.type] = p.chemin;
    }

    afficherMessage('Vérification de vos pièces… Cela peut prendre quelques minutes, gardez cette page ouverte.', 'succes');
    const corps = {};
    const typePiece = typePieceIdentite();
    const recto = typePiece === 'cni' ? 'cni_recto' : 'passeport';
    if (chemins[recto]) {
      corps.pieceIdentite = { typePiece, recto: { chemin: chemins[recto], source: choisies.get(recto).source } };
      if (chemins.cni_verso && typePiece === 'cni') {
        corps.pieceIdentite.verso = { chemin: chemins.cni_verso, source: choisies.get('cni_verso').source };
      }
    }
    if (chemins.cv) corps.cv = { chemin: chemins.cv };
    if (chemins.diplome) corps.diplome = { chemin: chemins.diplome };
    if (chemins.attestation_travail) corps.attestationTravail = { chemin: chemins.attestation_travail };
    if (chemins.casier_judiciaire) corps.casierJudiciaire = { chemin: chemins.casier_judiciaire };

    const resultat = await appelApi('soumettre', corps);
    afficherMessage('Vos pièces ont bien été reçues.', 'succes');
    for (const type of types) {
      const p = choisies.get(type);
      if (p?.apercu) URL.revokeObjectURL(p.apercu);
      choisies.delete(type);
      majEtat(type, 'Envoyée', 'ok');
    }
    afficherResultats(resultat.niveaux ?? [], resultat.cv);
  } catch (erreur) {
    if (erreur.message !== 'lien') afficherMessage(erreur.message, 'erreur', erreur.problemes ?? []);
  } finally {
    majBouton();
  }
});

function ouvrirPieceVisee(piece) {
  if (!piece) return;
  const cible = piece === 'identite' ? $('#t-identite') : piece === 'cv' ? $('#t-cv') : document.querySelector(`[data-piece="${CSS.escape(piece)}"]`);
  if (!cible) return;
  cible.classList.add('a-corriger');
  cible.scrollIntoView({ block: 'center' });
  (cible.querySelector('button') ?? cible.closest('section')?.querySelector('button'))?.focus({ preventScroll: true });
}

// --- Démarrage --------------------------------------------------------------------------

// Le jeton est lu après « # » (jamais envoyé au serveur qui sert la page), gardé pour la
// durée de l'onglet, puis retiré de l'adresse affichée.
// Pièce à corriger choisie depuis l'espace candidat (« Corriger ma pièce ») : ouverte et
// signalée directement (interface 05, audit du 19/12/2026).
const pieceVisee = /(?:^#|&)piece=([a-z_]+)/.exec(window.location.hash)?.[1] ?? null;
jeton = jetonDepuisAdresse(window.location.hash) ?? sessionStorage.getItem(CLE_JETON);
if (jeton) {
  sessionStorage.setItem(CLE_JETON, jeton);
  history.replaceState(null, '', window.location.pathname);
  formulaire.hidden = false;
  afficherTypePiece();
  ouvrirPieceVisee(pieceVisee);
} else {
  $('#erreur-lien').hidden = false;
}
