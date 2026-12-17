import type { DocumentSoumis, ResultatVerificationNiveau } from '../types';
import type { PaysCode } from '../../../shared/types';
import { VerificateurCni, verificateurCniSimule, determinerRepliTariffCountry } from './verification-cni';
import {
  verifierPieceIdentite,
  LecteurNonConfigureError,
  type DossierPieceIdentite,
  type IdentiteInscrite,
  type LecteurPieceIdentite,
} from '../agent-1a-capture-identite';
import { estAnalyseIAEnAttente } from '../../transversal/agent-22-deepseek';
import { lireOuAttendre } from '../attente-ia';

export * from './etape0';
export * from './cv';
export * from './extracteur-cv';
export type { EnvoyeurSms } from './sms';
export { envoyeurSmsSimule } from './sms';
export type { EnvoyeurEmail } from './email';
export { envoyeurEmailSimule } from './email';
export type { VerificateurCni, ResultatVerificationCni } from './verification-cni';
export { verificateurCniSimule, determinerRepliTariffCountry } from './verification-cni';

// Suspension en cas d'incohérence : 72h, décision explicite de l'utilisateur.
// Aucune automatisation à l'expiration pour l'instant — cf. observations
// envoyées (certification-pipeline-notes.pdf) : le comportement réel sera
// décidé avec Agent #7 (Anti-Fraude), à qui cette règle appartient
// logiquement. On se contente ici de stocker suspendu_jusqu_a.
const DUREE_SUSPENSION_MS = 72 * 60 * 60 * 1000;

export interface ContexteVerificationIdentite {
  paysResidenceDeclare: PaysCode;
  telephone: string; // E.164, déjà vérifié à l'Étape 0
}

// Fonction appelée par Agent #23 dans le pipeline de certification (niveau 1).
// Ne renvoie qu'une PROPOSITION de tariff_country : Agent #1 n'écrit jamais ce
// champ lui-même (cf. observations — le trigger fn_lock_tariff_country
// verrouillerait la valeur avant qu'Agent #3 ait pu faire valoir sa priorité
// sur l'attestation de travail). C'est Agent #23 qui décide et écrit.
export async function verifierIdentite(
  documentCni: DocumentSoumis,
  contexte: ContexteVerificationIdentite,
  verificateur: VerificateurCni = verificateurCniSimule
): Promise<ResultatVerificationNiveau> {
  const lecture = await lireOuAttendre(1, () => verificateur.verifier(documentCni));
  if (!lecture.ok) return lecture.resultat;
  const resultatCni = lecture.valeur;

  if (!resultatCni.valide) {
    return {
      niveau: 1,
      statut: 'suspendu',
      motifBlocage: resultatCni.motif ?? 'Vérification CNI non concluante',
      suspenduJusquA: new Date(Date.now() + DUREE_SUSPENSION_MS),
    };
  }

  const repli = determinerRepliTariffCountry(contexte.paysResidenceDeclare, contexte.telephone);

  if (!repli.pays) {
    return {
      niveau: 1,
      statut: 'suspendu',
      motifBlocage: repli.motif,
      suspenduJusquA: new Date(Date.now() + DUREE_SUSPENSION_MS),
    };
  }

  return {
    niveau: 1,
    statut: 'valide',
    propositionTariffCountry: { pays: repli.pays, source: 'n1_fallback' },
  };
}

export interface ContexteVerificationCapture {
  identiteInscrite: IdentiteInscrite; // identité déclarée à l'inscription (DT-015)
  paysResidenceDeclare: PaysCode | null;
  telephone: string; // E.164
  telephoneVerifie: boolean;
}

// Niveau 1 par capture guidée de la CNI / du passeport (DT-015), via le sous-agent #1a
// (Capture d'identité). Le niveau 1 confirme le téléphone (code SMS) ET l'identité
// déclarée à l'inscription à partir de la pièce.
//
// NON COUVERT ENCORE : la confirmation du CV (cohérence avec l'identité, orthographe,
// style — DT-015). Ce niveau 1 ne vérifie donc pour l'instant que le téléphone et la pièce.
//
// Correspondance des états du sous-agent #1a :
//  - conforme    -> niveau validé (+ proposition de tariff_country de repli, comme avant) ;
//  - recapture   -> `en_attente` + recaptureDemandee (capture ou lecture inexploitable) ;
//  - incoherente -> `suspendu`, resoumission possible (l'identité d'inscription reste
//    modifiable tant que le niveau 1 n'est pas validé), non corrigible par le flux payant
//    (une incohérence d'identité n'en fait pas partie, DT-009).
// Si la lecture IA est indisponible (clause CGU non acceptée, panne, réponse peu sûre, ou aucun lecteur),
// le niveau reste `en_attente` : aucune donnée ne part et le candidat n'est pas pénalisé.
export async function verifierIdentiteParCapture(
  dossier: DossierPieceIdentite,
  contexte: ContexteVerificationCapture,
  lecteur: LecteurPieceIdentite
): Promise<ResultatVerificationNiveau> {
  if (!contexte.telephoneVerifie) {
    return {
      niveau: 1,
      statut: 'en_attente',
      motifBlocage: 'Téléphone non vérifié : le niveau 1 confirme le numéro par un code SMS',
    };
  }

  let resultat;
  try {
    resultat = await verifierPieceIdentite(dossier, contexte.identiteInscrite, lecteur);
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur) || erreur instanceof LecteurNonConfigureError) {
      return {
        niveau: 1,
        statut: 'en_attente',
        motifBlocage: 'Lecture de la pièce indisponible pour le moment (analyse IA non autorisée, non configurée ou non concluante)',
      };
    }
    throw erreur; // panne technique : on ne pénalise pas le candidat
  }

  if (resultat.etat === 'recapture') {
    return {
      niveau: 1,
      statut: 'en_attente',
      motifBlocage: resultat.motifs.join(' ; '),
      recaptureDemandee: true,
    };
  }

  if (resultat.etat === 'incoherente') {
    return {
      niveau: 1,
      statut: 'suspendu',
      motifBlocage: resultat.motifs.join(' ; '),
      suspenduJusquA: new Date(Date.now() + DUREE_SUSPENSION_MS),
      corrigible: false,
    };
  }

  return resultatConformeNiveau1(contexte, resultat.correctionCivilite);
}

// Niveau 1 « pièce et téléphone conformes » : repli de tariff_country (résidence déclarée +
// indicatif), en proposition seulement ; sans pays de résidence renseigné, pas de proposition.
export function resultatConformeNiveau1(
  contexte: ContexteVerificationCapture,
  correctionCivilite?: ResultatVerificationNiveau['correctionCivilite']
): ResultatVerificationNiveau {
  if (!contexte.paysResidenceDeclare) {
    return { niveau: 1, statut: 'valide', correctionCivilite };
  }

  const repli = determinerRepliTariffCountry(contexte.paysResidenceDeclare, contexte.telephone);
  if (!repli.pays) {
    return {
      niveau: 1,
      statut: 'suspendu',
      motifBlocage: repli.motif,
      suspenduJusquA: new Date(Date.now() + DUREE_SUSPENSION_MS),
    };
  }

  return {
    niveau: 1,
    statut: 'valide',
    propositionTariffCountry: { pays: repli.pays, source: 'n1_fallback' },
    correctionCivilite,
  };
}
