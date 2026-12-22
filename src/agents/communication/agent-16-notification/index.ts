import type { EnvoyeurEmail } from './email';
import { envoyeurEmailParDefaut } from './fournisseurs';
import { EnvoyeurMessageInterne, envoyeurMessageInterneParDefaut, type IssueMessageInterne } from './messagerie';

export type { EnvoyeurEmail } from './email';
export { envoyeurEmailSimule } from './email';
export * from './fournisseurs';
export type { EnvoyeurMessageInterne, IssueMessageInterne, ContexteMessageInterne } from './messagerie';
export { envoyeurMessageInterneSimule, envoyeurMessageInterneParDefaut } from './messagerie';

export interface NotificationRecommandationOffre {
  candidatId: string;
  offreId: string; // une recommandation par candidat et par offre (A5)
  titre: string;
  secteur: string;
  localisation: string | null;
  pays: string;
  scoreCompatibilite: number;
  // null = l'offre n'indique pas de date limite.
  dateLimiteSoumission: Date | null;
  lienExterne: string | null;
}

// Agent #11 : dépose une offre recommandée dans la messagerie interne du candidat (gratuit,
// tous paliers). La date limite de soumission est toujours visible. Une même offre n'est
// déposée qu'une fois par candidat (A5) : la seconde fois, 'deja_depose'.
export async function notifierRecommandationOffre(
  input: NotificationRecommandationOffre,
  envoyeur: EnvoyeurMessageInterne = envoyeurMessageInterneParDefaut
): Promise<IssueMessageInterne> {
  const dateLimite = input.dateLimiteSoumission
    ? `Date limite de soumission : ${input.dateLimiteSoumission.toISOString().slice(0, 10)}`
    : "Date limite de soumission : non précisée par l'offre";
  const lieu = input.localisation ? `${input.localisation} (${input.pays})` : input.pays;

  return envoyeur.envoyer(
    input.candidatId,
    `Offre recommandée : ${input.titre}`,
    `Une offre correspond à votre profil (compatibilité ${input.scoreCompatibilite}/100).\n\n` +
      `${input.titre} — ${input.secteur} — ${lieu}\n` +
      `${dateLimite}` +
      (input.lienExterne ? `\nLien : ${input.lienExterne}` : ''),
    { origine: 'recommandation_offre', offreId: input.offreId }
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
// anomalies du CV. S'il y a des incohérences, le niveau 1 est suspendu et le candidat corrige et
// renvoie son CV (gratuit) ; s'il n'y a que des fautes, le niveau 1 est validé.
// Audit du 19/12/2026 (S1, DT-049) : la correction payante par la plateforme n'est plus proposée
// tant qu'elle n'est pas livrée (et aucun prix n'est écrit dans le code).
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
        ? `Corrigez ces points et renvoyez votre CV depuis votre espace (gratuit) : la vérification reprendra aussitôt.`
        : `Votre niveau 1 est déjà validé. Vous pouvez corriger ces points et renvoyer votre CV quand vous le souhaitez.`)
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

// Incohérence "corrigible" (Agent #2/#3) : le candidat corrige et resoumet (gratuit) plutôt que
// la simple notification DT-006. La correction payante n'est plus proposée tant qu'elle n'est pas
// livrée (audit du 19/12/2026, S1, DT-049).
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
      `Corrigez ce point et renvoyez la pièce depuis votre espace (gratuit) : la vérification reprendra aussitôt.`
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

// Point 9 de la recette (20/12/2026) : l'ancienne adresse est prévenue quand le recruteur change
// d'email, pour qu'un changement fait à son insu se voie. La nouvelle adresse est masquée.
export interface NotificationChangementEmail {
  ancienEmail: string;
  nouvelEmail: string;
}

export function masquerEmail(adresse: string): string {
  const [local, domaine] = adresse.split('@');
  if (!domaine) return '***';
  return `${local.slice(0, 1)}***@${domaine}`;
}

export async function notifierChangementEmailRecruteur(
  input: NotificationChangementEmail,
  envoyeur: EnvoyeurEmail = envoyeurEmailParDefaut()
): Promise<void> {
  await envoyeur.envoyer(
    input.ancienEmail,
    'Votre email de connexion Elite Job a été changé',
    `L'email de connexion de votre compte recruteur Elite Job vient d'être remplacé par ${masquerEmail(input.nouvelEmail)}.\n\n` +
      `Cette adresse-ci ne permet plus de vous connecter. Si vous n'êtes pas à l'origine de ce changement, ` +
      `répondez à ce message ou écrivez au support Elite Job sans attendre.`
  );
}

