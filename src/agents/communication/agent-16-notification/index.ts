import type { EnvoyeurEmail } from './email';
import { envoyeurEmailParDefaut } from './fournisseurs';
import { EnvoyeurMessageInterne, envoyeurMessageInterneSimule } from './messagerie';

export type { EnvoyeurEmail } from './email';
export { envoyeurEmailSimule } from './email';
export * from './fournisseurs';
export type { EnvoyeurMessageInterne } from './messagerie';
export { envoyeurMessageInterneSimule } from './messagerie';

export interface NotificationRecommandationOffre {
  candidatId: string;
  titre: string;
  secteur: string;
  localisation: string | null;
  pays: string;
  scoreCompatibilite: number;
  // null = l'offre n'indique pas de date limite.
  dateLimiteSoumission: Date | null;
  lienExterne: string | null;
}

// Agent #11 : pousse une offre recommandée en messagerie interne (gratuit,
// tous paliers). La date limite de soumission est toujours visible.
export async function notifierRecommandationOffre(
  input: NotificationRecommandationOffre,
  envoyeur: EnvoyeurMessageInterne = envoyeurMessageInterneSimule
): Promise<void> {
  const dateLimite = input.dateLimiteSoumission
    ? `Date limite de soumission : ${input.dateLimiteSoumission.toISOString().slice(0, 10)}`
    : "Date limite de soumission : non précisée par l'offre";
  const lieu = input.localisation ? `${input.localisation} (${input.pays})` : input.pays;

  await envoyeur.envoyer(
    input.candidatId,
    `Offre recommandée : ${input.titre}`,
    `Une offre correspond à votre profil (compatibilité ${input.scoreCompatibilite}/100).\n\n` +
      `${input.titre} — ${input.secteur} — ${lieu}\n` +
      `${dateLimite}` +
      (input.lienExterne ? `\nLien : ${input.lienExterne}` : '')
  );
}

export interface NotificationSuspensionNiveau {
  email: string;
  niveau: 1 | 2 | 3 | 4;
  motif: string;
  suspenduJusquA: Date;
}

// DT-006 : dès qu'une incohérence suspend un niveau de certification, notifie
// le candidat par email — motif, corrections nécessaires, délai habituel.
// Le délai (72h) n'est qu'une indication donnée dans le texte de l'email,
// jamais une règle système : aucun job planifié, aucun rejet automatique.
// Le candidat peut resoumettre à tout moment.
export async function notifierSuspensionNiveau(
  input: NotificationSuspensionNiveau,
  envoyeur: EnvoyeurEmail = envoyeurEmailParDefaut()
): Promise<void> {
  const delaiHeures = Math.max(
    0,
    Math.round((input.suspenduJusquA.getTime() - Date.now()) / (60 * 60 * 1000))
  );

  await envoyeur.envoyer(
    input.email,
    `Certification niveau ${input.niveau} suspendue — action requise`,
    `Votre niveau ${input.niveau} a été suspendu.\n\n` +
      `Motif : ${input.motif}\n\n` +
      `Vous pouvez resoumettre une correction à tout moment, sans limite ` +
      `stricte — le délai habituel pour ce type de correction est d'environ ` +
      `${delaiHeures}h.`
  );
}

export interface NotificationRecapturePiece {
  email: string;
  motif: string;
}

// Niveau 1 : la capture de la pièce d'identité est inexploitable (image trop petite,
// verso manquant, lecture peu fiable, pièce expirée…) : le candidat refait la capture.
// Aucune suspension, aucun frais.
export async function notifierRecapturePiece(
  input: NotificationRecapturePiece,
  envoyeur: EnvoyeurEmail = envoyeurEmailParDefaut()
): Promise<void> {
  await envoyeur.envoyer(
    input.email,
    "Niveau 1 — merci de refaire la capture de votre pièce d'identité",
    `Nous n'avons pas pu exploiter la capture de votre pièce d'identité.\n\n` +
      `Motif : ${input.motif}\n\n` +
      `Refaites la capture avec l'appareil photo de l'application, la pièce bien à plat, ` +
      `entièrement visible et alignée sur le cadre (recto et verso pour une carte d'identité). ` +
      `C'est gratuit et sans limite.`
  );
}

export interface NotificationRapportCv {
  email: string;
  ecarts: string[]; // incohérences avec l'identité (bloquantes)
  fautes: string[]; // orthographe, grammaire, style (jamais bloquantes)
}

// Niveau 1 : UN SEUL rapport, général et complet (DT-015, règle A5), qui regroupe toutes les
// anomalies du CV. S'il y a des incohérences, le niveau 1 est suspendu et deux options sont
// proposées (gratuite, ou correction par la plateforme pour 1 000 F, produit correction_cv) ;
// s'il n'y a que des fautes, le niveau 1 est validé et la correction est seulement proposée.
export async function notifierRapportCv(
  input: NotificationRapportCv,
  envoyeur: EnvoyeurEmail = envoyeurEmailParDefaut()
): Promise<void> {
  const bloquant = input.ecarts.length > 0;
  const lignes = (titre: string, items: string[]) =>
    items.length > 0 ? `${titre}\n${items.map((i) => `- ${i}`).join('\n')}\n\n` : '';

  await envoyeur.envoyer(
    input.email,
    bloquant
      ? 'Niveau 1 — correction de votre CV nécessaire'
      : 'Niveau 1 validé — votre CV peut être amélioré',
    lignes('Incohérences entre votre CV et votre identité :', input.ecarts) +
      lignes('Fautes et améliorations possibles :', input.fautes) +
      (bloquant
        ? `Deux options :\n1. Corrigez et renvoyez votre CV vous-même (gratuit).\n` +
          `2. Laissez notre équipe corriger pour vous (1 000 F) : votre nom, votre email et votre ` +
          `téléphone seront alignés sur ceux confirmés, et la vérification reprendra dès le paiement confirmé.`
        : `Notre équipe peut corriger ces points pour 1 000 F. Votre niveau 1 est déjà validé.`)
  );
}

export interface NotificationCvIllisible {
  email: string;
  motif: string;
}

export async function notifierCvIllisible(
  input: NotificationCvIllisible,
  envoyeur: EnvoyeurEmail = envoyeurEmailParDefaut()
): Promise<void> {
  await envoyeur.envoyer(
    input.email,
    'Niveau 1 — merci de renvoyer votre CV',
    `Nous n'avons pas pu lire votre CV.\n\nMotif : ${input.motif}\n\n` +
      `Renvoyez-le en PDF ou en Word. C'est gratuit et sans limite.`
  );
}

export interface NotificationCorrectionCivilite {
  email: string;
  civilite: 'mr' | 'mlle' | 'mme';
}

// Information seulement : la civilité de l'inscription a été alignée sur la pièce d'identité.
export async function notifierCorrectionCivilite(
  input: NotificationCorrectionCivilite,
  envoyeur: EnvoyeurEmail = envoyeurEmailParDefaut()
): Promise<void> {
  const libelle = { mr: 'M.', mlle: 'Mlle', mme: 'Mme' }[input.civilite];
  await envoyeur.envoyer(
    input.email,
    'Niveau 1 — votre civilité a été mise à jour',
    `D'après votre pièce d'identité, votre civilité a été enregistrée comme « ${libelle} ». ` +
      `Aucune action n'est nécessaire.`
  );
}

const LIBELLE_CHAMP: Record<string, string> = {
  nom: 'le nom',
  contact: 'le contact (email ou téléphone)',
  date_naissance: 'la date de naissance',
  qualite: 'la qualité du CV',
  date: 'une date',
  nom_etablissement: "le nom de l'établissement/entreprise",
  periode: 'la période déclarée',
  lieu_travail: 'le lieu de travail',
  autre: 'un champ',
};

export interface NotificationChoixCorrection {
  email: string;
  niveau: 2 | 3;
  champCorrige: string;
  motif: string;
}

// Incohérence "corrigible" (Agent #2/#3) : propose les 2 options (gratuite
// par le candidat, ou payante 1 000 F via Agent #15) plutôt que la simple
// notification DT-006.
export async function notifierChoixCorrection(
  input: NotificationChoixCorrection,
  envoyeur: EnvoyeurEmail = envoyeurEmailParDefaut()
): Promise<void> {
  const libelle = LIBELLE_CHAMP[input.champCorrige] ?? 'un champ';

  await envoyeur.envoyer(
    input.email,
    `Certification niveau ${input.niveau} — correction nécessaire`,
    `Une incohérence a été détectée sur ${libelle}.\n\n` +
      `Motif : ${input.motif}\n\n` +
      `Deux options :\n` +
      `1. Corrigez et resoumettez votre CV vous-même (gratuit).\n` +
      `2. Laissez notre équipe corriger pour vous (1 000 F) — la vérification ` +
      `reprendra automatiquement dès le paiement confirmé.`
  );
}

export interface NotificationCorrectionAppliquee {
  email: string;
  niveau: 1 | 2 | 3;
}

// Étape 4 du flux de correction (gratuite ou payante) : confirmation une fois
// le document corrigé et revérifié.
export async function notifierCorrectionAppliquee(
  input: NotificationCorrectionAppliquee,
  envoyeur: EnvoyeurEmail = envoyeurEmailParDefaut()
): Promise<void> {
  await envoyeur.envoyer(
    input.email,
    `Certification niveau ${input.niveau} — correction validée`,
    `Votre correction a été prise en compte et le niveau ${input.niveau} a été revérifié avec succès.`
  );
}

export interface NotificationLienDepotPieces {
  email: string;
  lien: string; // lien personnel signé, valable quelques jours (DT-024)
  expireLe: Date;
}

// Lien personnel vers l'écran d'envoi des pièces (pièce d'identité, CV, diplôme, attestation,
// casier). Le lien vaut accès : il n'est envoyé qu'à l'adresse vérifiée du candidat.
export async function notifierLienDepotPieces(
  input: NotificationLienDepotPieces,
  envoyeur: EnvoyeurEmail = envoyeurEmailParDefaut()
): Promise<void> {
  const date = input.expireLe.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  await envoyeur.envoyer(
    input.email,
    'Envoyez vos pièces pour votre certification Elite Job',
    `Votre lien personnel pour envoyer vos pièces :\n${input.lien}\n\n` +
      `Ouvrez-le sur votre téléphone : la photo de votre pièce d'identité se prend avec l'appareil photo.\n\n` +
      `Ce lien est valable jusqu'au ${date}. Ne le transmettez à personne.`
  );
}

// Code de connexion à l'espace candidat ou recruteur (DT-040) : 6 chiffres, 10 minutes.
export interface NotificationCodeConnexion {
  email: string;
  code: string;
  dureeMinutes: number;
}

export async function notifierCodeConnexion(
  input: NotificationCodeConnexion,
  envoyeur: EnvoyeurEmail = envoyeurEmailParDefaut()
): Promise<void> {
  await envoyeur.envoyer(
    input.email,
    `Votre code de connexion Elite Job : ${input.code}`,
    `Votre code de connexion à Elite Job : ${input.code}\n\n` +
      `Il est valable ${input.dureeMinutes} minutes et ne sert qu'une fois. Ne le communiquez à personne : ` +
      `Elite Job ne vous le demandera jamais par téléphone.\n\n` +
      `Si vous n'avez pas demandé ce code, ignorez ce message.`
  );
}
