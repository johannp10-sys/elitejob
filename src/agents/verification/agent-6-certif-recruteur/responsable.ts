import { randomInt } from 'node:crypto';
import {
  commencerIdentiteRecruteur,
  confirmerCodeTelephoneRecruteur,
  demanderCodeTelephoneRecruteur,
  enregistrerIdentiteRecruteur,
} from '../../transversal/agent-21-supabase';
import { envoyeurCodeTelephoneParDefaut, type EnvoyeurWhatsApp } from '../../communication/agent-16-notification';
import {
  verifierPieceResponsable,
  type DossierPieceIdentite,
  type LecteurPieceIdentite,
  type ResultatPieceIdentite,
} from '../../certification/agent-1a-capture-identite';
import { empreinteCode } from '../../../shared/jetons';

// Vérification du responsable d'un compte recruteur (règles du fondateur du 21/12/2026, DT-059) :
// « le plus important, c'est d'identifier la personne qui ouvre le compte ; là, c'est pas
// négociable ». Trois vérifications, toutes exigées par la base avant une demande de certification :
//  1. email : confirmé par le code de connexion (fn_verifier_code_connexion) ;
//  2. téléphone : code de 5 chiffres envoyé par WhatsApp (DT-058), lié au numéro du compte ;
//  3. pièce d'identité : même capture guidée et même lecture que le candidat (Agent #1a).

export const TAILLE_CODE_RESPONSABLE = 5;
export const DUREE_CODE_RESPONSABLE_SECONDES = 120;

export class CodeResponsableInvalideError extends Error {}

const empreinte = (recruteurId: string, code: string) => empreinteCode('recruteur-telephone', recruteurId, code);

export interface DependancesCodeResponsable {
  envoyeur?: EnvoyeurWhatsApp;
  genererCode?: () => string;
  demander?: typeof demanderCodeTelephoneRecruteur;
  confirmer?: typeof confirmerCodeTelephoneRecruteur;
}

/** Envoie le code par WhatsApp au numéro du compte (la base refuse sans numéro, s'il est déjà confirmé, ou trop tôt). */
export async function envoyerCodeTelephoneResponsable(recruteurId: string, deps: DependancesCodeResponsable = {}): Promise<void> {
  const envoyeur = deps.envoyeur ?? envoyeurCodeTelephoneParDefaut();
  const code = (deps.genererCode ?? (() => String(randomInt(0, 10 ** TAILLE_CODE_RESPONSABLE)).padStart(TAILLE_CODE_RESPONSABLE, '0')))();
  const numero = await (deps.demander ?? demanderCodeTelephoneRecruteur)(recruteurId, empreinte(recruteurId, code), DUREE_CODE_RESPONSABLE_SECONDES);
  await envoyeur.envoyer(numero, `Elite Job : votre code de vérification est ${code} (valable 2 minutes)`);
}

export async function confirmerCodeTelephoneResponsable(recruteurId: string, code: string, deps: DependancesCodeResponsable = {}): Promise<void> {
  if (!new RegExp(`^[0-9]{${TAILLE_CODE_RESPONSABLE}}$`).test(code)) throw new CodeResponsableInvalideError('Code faux ou expiré');
  if (!(await (deps.confirmer ?? confirmerCodeTelephoneRecruteur)(recruteurId, empreinte(recruteurId, code)))) {
    throw new CodeResponsableInvalideError('Code faux ou expiré');
  }
}

/** « depassee » : autre pièce envoyée ou nom changé pendant la lecture ; rien n'est enregistré. */
export type ResultatPieceResponsable = Pick<ResultatPieceIdentite, 'motifs' | 'identite'> & {
  etat: ResultatPieceIdentite['etat'] | 'depassee';
};

const PIECE_DEPASSEE: ResultatPieceResponsable = {
  etat: 'depassee',
  motifs: ['Le nom du compte a changé, ou une autre pièce a été envoyée, pendant la vérification'],
};

export interface PersistanceIdentiteResponsable {
  commencer: typeof commencerIdentiteRecruteur;
  enregistrer: typeof enregistrerIdentiteRecruteur;
}

/**
 * Lit la pièce du responsable et enregistre le résultat. Seul « conforme » coche la case ; une
 * nouvelle capture demandée ne change rien ; une pièce incohérente la laisse (ou la remet) à faux.
 * Seule la dernière pièce envoyée, pour le nom actuel du compte, peut changer la case (point 36).
 */
export async function verifierEtEnregistrerPieceResponsable(
  recruteurId: string,
  dossier: DossierPieceIdentite,
  declare: { nom: string; prenoms: string },
  lecteur: LecteurPieceIdentite,
  persistance: PersistanceIdentiteResponsable = { commencer: commencerIdentiteRecruteur, enregistrer: enregistrerIdentiteRecruteur }
): Promise<ResultatPieceResponsable> {
  const version = await persistance.commencer(recruteurId, declare);
  if (version === null) return PIECE_DEPASSEE;
  const resultat = await verifierPieceResponsable(dossier, declare, lecteur);
  if (resultat.etat === 'recapture') return resultat;
  return (await persistance.enregistrer(recruteurId, resultat.etat === 'conforme', version)) ? resultat : PIECE_DEPASSEE;
}
