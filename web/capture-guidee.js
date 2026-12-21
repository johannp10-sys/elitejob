// Appareil photo guidé, pour la pièce d'identité du responsable d'un compte recruteur (DT-059,
// 21/12/2026) : même règle que pour le candidat (web/depot-pieces.js) : caméra arrière, cadre à la
// taille de la pièce, résolution minimale exigée par le serveur, avertissement si la photo semble
// floue. Pas d'appareil photo (ordinateur, autorisation refusée) : aucune photo, l'écran demande
// d'ouvrir l'espace sur un téléphone. Aucune bibliothèque, aucun service tiers.
import { NETTETE_MIN, TAILLE_MAX_OCTETS, nettete, resolutionSuffisante, versGris } from './capture-outils.js';

export const FORMATS_PIECES = {
  cni_recto: { ratio: 85.6 / 54, consigne: 'Recto de la carte dans le cadre' },
  cni_verso: { ratio: 85.6 / 54, consigne: 'Verso de la carte dans le cadre' },
  passeport: { ratio: 125 / 88, consigne: 'Page avec votre photo dans le cadre' },
};

function creerDialogue() {
  const dialogue = document.createElement('div');
  dialogue.id = 'camera';
  dialogue.hidden = true;
  dialogue.setAttribute('role', 'dialog');
  dialogue.setAttribute('aria-modal', 'true');
  dialogue.setAttribute('aria-label', 'Appareil photo');
  dialogue.innerHTML =
    '<div class="zone"><video playsinline muted></video><img alt="Photo prise" hidden>' +
    '<div class="cadre"><i class="coin hg"></i><i class="coin hd"></i><i class="coin bg"></i><i class="coin bd"></i></div>' +
    '<p class="consigne"></p></div><p class="avertissement" hidden></p>' +
    '<div class="commandes">' +
    '<button type="button" class="action secondaire" data-camera="annuler">Annuler</button>' +
    '<button type="button" class="action" data-camera="prendre">Prendre la photo</button>' +
    '<button type="button" class="action secondaire" data-camera="reprendre" hidden>Reprendre</button>' +
    '<button type="button" class="action" data-camera="garder" hidden>Utiliser cette photo</button></div>';
  document.body.append(dialogue);
  return dialogue;
}

function mesurerNettete(source) {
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
  return nettete(versGris(ctx.getImageData(x, y, l, h).data, l, h), l, h);
}

const enJpeg = (toile, qualite) => new Promise((resoudre) => toile.toBlob(resoudre, 'image/jpeg', qualite));

/**
 * Ouvre l'appareil photo guidé pour une face de la pièce. Résout avec la photo (JPEG) gardée,
 * ou avec { erreur } (pas d'appareil photo, image trop petite), ou null si la personne annule.
 */
export async function capturerPiece(type) {
  const format = FORMATS_PIECES[type];
  if (!navigator.mediaDevices?.getUserMedia) {
    return { erreur: "L'appareil photo n'est pas disponible. Ouvrez votre espace sur votre téléphone et autorisez l'appareil photo." };
  }
  let flux;
  try {
    flux = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
    });
  } catch {
    return { erreur: "L'appareil photo n'est pas disponible. Ouvrez votre espace sur votre téléphone et autorisez l'appareil photo." };
  }
  const dialogue = document.querySelector('#camera') ?? creerDialogue();
  const video = dialogue.querySelector('video');
  const apercu = dialogue.querySelector('img');
  const cadre = dialogue.querySelector('.cadre');
  const avertissement = dialogue.querySelector('.avertissement');
  const bouton = (nom) => dialogue.querySelector(`[data-camera="${nom}"]`);
  let photo = null;

  const mode = (prise) => {
    video.hidden = !prise;
    cadre.hidden = !prise;
    apercu.hidden = prise;
    bouton('prendre').hidden = !prise;
    bouton('reprendre').hidden = prise;
    bouton('garder').hidden = prise;
  };
  const ajusterCadre = () => {
    const zone = video.getBoundingClientRect();
    let largeur = zone.width * 0.88;
    let hauteur = largeur / format.ratio;
    if (hauteur > zone.height * 0.8) {
      hauteur = zone.height * 0.8;
      largeur = hauteur * format.ratio;
    }
    cadre.style.width = `${largeur}px`;
    cadre.style.height = `${hauteur}px`;
    cadre.style.aspectRatio = 'auto';
  };

  dialogue.querySelector('.consigne').textContent = format.consigne;
  avertissement.hidden = true;
  video.srcObject = flux;
  dialogue.hidden = false;
  mode(true);
  await video.play();
  ajusterCadre();
  window.addEventListener('resize', ajusterCadre);

  return new Promise((resoudre) => {
    const fermer = (resultat) => {
      flux.getTracks().forEach((piste) => piste.stop());
      dialogue.hidden = true;
      window.removeEventListener('resize', ajusterCadre);
      for (const nom of ['prendre', 'reprendre', 'garder', 'annuler']) bouton(nom).onclick = null;
      resoudre(resultat);
    };
    bouton('prendre').onclick = async () => {
      const largeur = video.videoWidth;
      const hauteur = video.videoHeight;
      if (!resolutionSuffisante(largeur, hauteur)) {
        fermer({ erreur: `L'appareil photo donne une image trop petite (${largeur} × ${hauteur}). Essayez un autre téléphone ou un autre navigateur (Chrome, Safari).` });
        return;
      }
      const toile = document.createElement('canvas');
      toile.width = largeur;
      toile.height = hauteur;
      toile.getContext('2d').drawImage(video, 0, 0, largeur, hauteur);
      const floue = mesurerNettete(toile) < NETTETE_MIN;
      let blob = await enJpeg(toile, 0.92);
      if (blob && blob.size > TAILLE_MAX_OCTETS) blob = await enJpeg(toile, 0.8);
      if (!blob || blob.size > TAILLE_MAX_OCTETS) {
        fermer({ erreur: "La photo n'a pas pu être enregistrée. Réessayez." });
        return;
      }
      photo = blob;
      if (apercu.src) URL.revokeObjectURL(apercu.src);
      apercu.src = URL.createObjectURL(blob);
      avertissement.textContent = floue ? "La photo semble floue : reprenez-la si le texte n'est pas parfaitement lisible." : '';
      avertissement.hidden = !floue;
      mode(false);
    };
    bouton('reprendre').onclick = () => {
      photo = null;
      avertissement.hidden = true;
      mode(true);
    };
    bouton('garder').onclick = () => fermer(photo ? { blob: photo } : null);
    bouton('annuler').onclick = () => fermer(null);
  });
}
