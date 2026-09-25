import type { DossierPieceIdentite, FormatImage, ImageCapturee } from './types';

// Résolution minimale imposée (fondateur, DT-015). Valeurs par défaut proposées
// par Claude Code (1280 × 720), à confirmer : modifiables ici, en un seul endroit.
export const RESOLUTION_MIN_GRAND_COTE = 1280;
export const RESOLUTION_MIN_PETIT_COTE = 720;
// Limite de taille choisie par Claude Code (DeepSeek accepte jusqu'à 32 Mio par image).
export const TAILLE_MAX_OCTETS = 10 * 1024 * 1024;

const FORMATS_ACCEPTES: FormatImage[] = ['jpeg', 'png', 'webp'];

function validerImage(image: ImageCapturee, face: string): string[] {
  const problemes: string[] = [];

  if (image.sourceCapture !== 'camera_guidee') {
    problemes.push(
      `${face} : l'image ne provient pas de la capture guidée (les fichiers téléversés ne sont pas acceptés)`
    );
  }
  if (!FORMATS_ACCEPTES.includes(image.format)) {
    problemes.push(`${face} : format non accepté (${image.format})`);
  }
  if (image.octets <= 0 || image.octets > TAILLE_MAX_OCTETS) {
    problemes.push(`${face} : taille de fichier invalide`);
  }

  const grand = Math.max(image.largeur, image.hauteur);
  const petit = Math.min(image.largeur, image.hauteur);
  if (grand < RESOLUTION_MIN_GRAND_COTE || petit < RESOLUTION_MIN_PETIT_COTE) {
    problemes.push(
      `${face} : résolution insuffisante (${image.largeur} × ${image.hauteur} px, minimum ` +
        `${RESOLUTION_MIN_GRAND_COTE} × ${RESOLUTION_MIN_PETIT_COTE})`
    );
  }

  return problemes;
}

// Retourne la liste des problèmes (vide = images acceptables). Ne dit rien de la
// qualité du contenu : c'est la lecture (OCR, MRZ) qui décide si la pièce est lisible.
export function validerImages(dossier: DossierPieceIdentite): string[] {
  const problemes = validerImage(dossier.recto, 'Recto');

  if (dossier.typePiece === 'cni') {
    if (!dossier.verso) {
      problemes.push('Verso manquant : une CNI se capture recto et verso');
    } else {
      problemes.push(...validerImage(dossier.verso, 'Verso'));
      if (dossier.verso.empreinte === dossier.recto.empreinte) {
        problemes.push('Le verso est identique au recto');
      }
    }
  }

  return problemes;
}
