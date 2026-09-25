import { EnvoyeurEmail, envoyeurEmailSimule } from './email';
import { EnvoyeurMessageInterne, envoyeurMessageInterneSimule } from './messagerie';

export type { EnvoyeurEmail } from './email';
export { envoyeurEmailSimule } from './email';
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
  envoyeur: EnvoyeurEmail = envoyeurEmailSimule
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

const LIBELLE_CHAMP: Record<string, string> = {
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
  envoyeur: EnvoyeurEmail = envoyeurEmailSimule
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
  niveau: 2 | 3;
}

// Étape 4 du flux de correction (gratuite ou payante) : confirmation une fois
// le document corrigé et revérifié.
export async function notifierCorrectionAppliquee(
  input: NotificationCorrectionAppliquee,
  envoyeur: EnvoyeurEmail = envoyeurEmailSimule
): Promise<void> {
  await envoyeur.envoyer(
    input.email,
    `Certification niveau ${input.niveau} — correction validée`,
    `Votre correction a été prise en compte et le niveau ${input.niveau} a été revérifié avec succès.`
  );
}
