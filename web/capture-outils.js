// Outils purs de l'écran d'envoi des pièces (sans accès au navigateur) : testés dans Node.

// Résolution minimale exigée par le serveur (DT-015, agent-1a validation-images.ts).
export const RESOLUTION_MIN_GRAND_COTE = 1280;
export const RESOLUTION_MIN_PETIT_COTE = 720;
export const TAILLE_MAX_OCTETS = 10 * 1024 * 1024;
// En dessous, la photo est probablement floue : l'écran propose de la reprendre.
export const NETTETE_MIN = 60;

export function resolutionSuffisante(largeur, hauteur) {
  return (
    Math.max(largeur, hauteur) >= RESOLUTION_MIN_GRAND_COTE && Math.min(largeur, hauteur) >= RESOLUTION_MIN_PETIT_COTE
  );
}

/** Niveaux de gris (0-255) d'une image RGBA. */
export function versGris(rgba, largeur, hauteur) {
  const gris = new Float32Array(largeur * hauteur);
  for (let i = 0, j = 0; j < gris.length; i += 4, j += 1) {
    gris[j] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  }
  return gris;
}

/** Netteté : variance du laplacien. Une photo nette a beaucoup de contours, donc une forte variance. */
export function nettete(gris, largeur, hauteur) {
  let somme = 0;
  let sommeCarres = 0;
  let n = 0;
  for (let y = 1; y < hauteur - 1; y += 1) {
    for (let x = 1; x < largeur - 1; x += 1) {
      const i = y * largeur + x;
      const l = gris[i - largeur] + gris[i + largeur] + gris[i - 1] + gris[i + 1] - 4 * gris[i];
      somme += l;
      sommeCarres += l * l;
      n += 1;
    }
  }
  if (n === 0) return 0;
  const moyenne = somme / n;
  return sommeCarres / n - moyenne * moyenne;
}

/** Format d'un CV d'après son nom : seuls PDF et Word (.docx) sont acceptés. */
export function formatCv(nom) {
  const extension = String(nom).toLowerCase().split('.').pop();
  if (extension === 'pdf') return 'pdf';
  if (extension === 'docx') return 'docx';
  return null;
}

/** Format d'une photo d'après son type. */
export function formatPhoto(typeMime) {
  return { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }[typeMime] ?? null;
}

/** Jeton du lien personnel, placé après « # » dans l'adresse. */
export function jetonDepuisAdresse(fragment) {
  const m = /(?:^#|&)jeton=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/.exec(fragment);
  return m ? m[1] : null;
}

export const NOMS_NIVEAUX = {
  1: 'Identité et CV (Bronze)',
  2: 'Diplôme (Argent)',
  3: 'Expérience (Or)',
  4: 'Casier judiciaire (Diamant)',
};
