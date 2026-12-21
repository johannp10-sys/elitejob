import { validerImages } from './validation-images';
import { civiliteACorriger, comparerAvecInscription, comparerAvecResponsable, reconstituerIdentite } from './reconstitution';
import { LecteurPieceIdentite, lecteurNonConfigure } from './lecteur';
import type { DossierPieceIdentite, IdentiteInscrite, ResultatPieceIdentite } from './types';

export * from './types';
export { validerImages } from './validation-images';
export { analyserMrz, chiffreControle } from './mrz';
export { reconstituerIdentite, comparerAvecInscription, comparerAvecResponsable, civiliteACorriger, SEUIL_CONFIANCE_OCR } from './reconstitution';
export {
  creerLecteurPieceIdentiteIA,
  lecteurNonConfigure,
  LecteurNonConfigureError,
  type LecteurPieceIdentite,
} from './lecteur';
export { alpha3VersAlpha2 } from './pays';

// Sous-agent #1a (Capture d'identité) de l'Agent #1 (Certif N1 Identité) — DT-015.
//
// Chaîne : (1) images acceptables (capture guidée, résolution minimale, recto + verso) ;
// (2) lecture OCR : MRZ (contrôlée par ses chiffres) + zone visuelle (lieu de naissance,
// nom d'épouse…) ; (3) reconstitution de l'identité complète ; (4) comparaison avec
// l'identité fournie à l'inscription.
//
// Ce module ne DÉCIDE pas du niveau 1 : il renvoie un état (conforme / à recapturer /
// incohérente) que l'Agent #1 interprétera. Pas encore branché sur l'Agent #1 ni sur
// l'Agent #23 (en attente d'accord du fondateur).
export async function verifierPieceIdentite(
  dossier: DossierPieceIdentite,
  identiteInscrite: IdentiteInscrite,
  lecteur: LecteurPieceIdentite = lecteurNonConfigure,
  maintenant: Date = new Date()
): Promise<ResultatPieceIdentite> {
  // Étape 1 : images — aucune lecture (donc aucun envoi à l'IA) si elles sont inacceptables.
  const problemesImages = validerImages(dossier);
  if (problemesImages.length > 0) {
    return { etat: 'recapture', motifs: problemesImages };
  }

  // Étape 2 et 3 : lecture puis reconstitution.
  const lecture = await lecteur.lire(dossier);
  const { identite, anomalies } = reconstituerIdentite(lecture, maintenant);

  // Des indices de falsification ne se règlent pas par une nouvelle capture.
  const falsification = anomalies.find((a) => a.code === 'falsification');
  if (falsification) {
    return { etat: 'incoherente', motifs: [falsification.message] };
  }
  if (anomalies.length > 0) {
    return { etat: 'recapture', motifs: anomalies.map((a) => a.message) };
  }

  // Étape 4 : comparaison avec l'inscription.
  const ecarts = comparerAvecInscription(identite, identiteInscrite);
  if (ecarts.length > 0) {
    return {
      etat: 'incoherente',
      motifs: [`Identité de la pièce différente de l'inscription (${ecarts.join(', ')})`],
      identite,
    };
  }

  const correction = civiliteACorriger(identite, identiteInscrite);
  return { etat: 'conforme', motifs: [], identite, ...(correction ? { correctionCivilite: correction } : {}) };
}

/**
 * Pièce d'identité du responsable d'un compte recruteur (DT-059, 21/12/2026) : même capture
 * guidée et même lecture que pour un candidat ; comparée au nom et aux prénoms déclarés à
 * l'inscription du recruteur. Ne décide de rien d'autre que cette conformité.
 */
export async function verifierPieceResponsable(
  dossier: DossierPieceIdentite,
  declare: { nom: string; prenoms: string },
  lecteur: LecteurPieceIdentite = lecteurNonConfigure,
  maintenant: Date = new Date()
): Promise<ResultatPieceIdentite> {
  const problemesImages = validerImages(dossier);
  if (problemesImages.length > 0) {
    return { etat: 'recapture', motifs: problemesImages };
  }
  const lecture = await lecteur.lire(dossier);
  const { identite, anomalies } = reconstituerIdentite(lecture, maintenant);
  const falsification = anomalies.find((a) => a.code === 'falsification');
  if (falsification) {
    return { etat: 'incoherente', motifs: [falsification.message] };
  }
  // Sans lieu de naissance ni nationalité à comparer, ces deux lectures ne bloquent pas.
  const bloquantes = anomalies.filter((a) => a.code !== 'lieu_naissance_absent' && a.code !== 'nationalite_inconnue');
  if (bloquantes.length > 0) {
    return { etat: 'recapture', motifs: bloquantes.map((a) => a.message) };
  }
  const ecarts = comparerAvecResponsable(identite, declare);
  if (ecarts.length > 0) {
    return {
      etat: 'incoherente',
      motifs: [`Identité de la pièce différente de celle du compte (${ecarts.join(', ')})`],
      identite,
    };
  }
  return { etat: 'conforme', motifs: [], identite };
}
