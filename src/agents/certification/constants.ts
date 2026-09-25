// Durée de suspension en cas d'incohérence — DT-006 (72h, indicative,
// jamais comptée par un job planifié).
//
// Dupliquée volontairement plutôt que partagée avec Agent #1 : Agent #1 a sa
// propre copie locale dans agent-1-identite/index.ts, laissée intacte pour
// garantir qu'aucun fichier de ce module n'est modifié par l'ajout de #2/#3/#4.
export const DUREE_SUSPENSION_MS = 72 * 60 * 60 * 1000;
