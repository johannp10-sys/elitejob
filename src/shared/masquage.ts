// Coordonnées (courriels, téléphones, liens) masquées avant l'envoi d'un CV à l'IA quand
// elles sont inutiles à la tâche : analyse multi-CV (I3, audit du 19/12/2026) et extraction
// des compétences par l'Agent #8a (A1, contrôle des agents du 20/12/2026). Les dates restent.
/** Remplace courriels, liens et numéros de téléphone par « [coordonnée masquée] ». */
export function masquerCoordonneesCv(texte: string): string {
  return texte
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[coordonnée masquée]')
    .replace(/https?:\/\/\S+|www\.\S+|(?:linkedin|facebook|twitter|instagram)\.com\/\S*/gi, '[coordonnée masquée]')
    .replace(/(?:\+|\b00)\d{1,3}[\s.-]?(?:\d[\s.-]?){7,12}\d/g, '[coordonnée masquée]')
    .replace(/\b\d{2}(?:[\s.-]\d{2}){3,4}\b/g, '[coordonnée masquée]')
    .replace(/\b0\d{9}\b/g, '[coordonnée masquée]');
}

