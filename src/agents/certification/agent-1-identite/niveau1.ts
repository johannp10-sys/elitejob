import type { DocumentSoumis, ResultatVerificationNiveau } from '../types';
import { DUREE_SUSPENSION_MS } from '../constants';
import {
  verifierIdentiteParCapture,
  resultatConformeNiveau1,
  type ContexteVerificationCapture,
} from './index';
import {
  comparerCvAvecIdentite,
  construireRapportCv,
  ExtracteurCvNonConfigureError,
  type EcartCv,
  type LecteurCv,
} from './cv';
import { TelechargementCvImpossibleError } from './extracteur-cv';
import { estAnalyseIAEnAttente } from '../../transversal/agent-22-deepseek';
import type { DossierPieceIdentite, LecteurPieceIdentite } from '../agent-1a-capture-identite';

// Niveau 1 complet (DT-015) : téléphone + pièce d'identité + confirmation du CV.
// Le CV n'est lu QU'APRÈS une pièce conforme : si la pièce pose problème, elle prime et le
// CV n'est pas envoyé à l'IA (décision du fondateur, 26/09/2026).

export interface ContexteNiveau1 extends ContexteVerificationCapture {
  email: string;
  numeroWhatsapp: string;
}

export interface ConfirmationCv {
  document: DocumentSoumis;
  lecteur: LecteurCv;
}

const PRIORITE_CHAMP: EcartCv['champ'][] = ['nom', 'contact', 'date_naissance'];

export async function verifierNiveau1(
  dossier: DossierPieceIdentite,
  contexte: ContexteNiveau1,
  lecteurPiece: LecteurPieceIdentite,
  cv?: ConfirmationCv
): Promise<ResultatVerificationNiveau> {
  const base = await verifierIdentiteParCapture(dossier, contexte, lecteurPiece);
  if (base.statut !== 'valide') return base; // la pièce prime : le CV n'est pas lu
  return confirmerCv(base, contexte, cv);
}

// Resoumission du seul CV corrigé : la pièce a déjà été jugée conforme lors d'un passage
// précédent (une correction de niveau 1 est ouverte), l'identité en base est donc confirmée.
export async function verifierNiveau1CvSeul(
  contexte: ContexteNiveau1,
  cv: ConfirmationCv
): Promise<ResultatVerificationNiveau> {
  if (!contexte.telephoneVerifie) {
    return {
      niveau: 1,
      statut: 'en_attente',
      motifBlocage: 'Téléphone non vérifié : le niveau 1 confirme le numéro par un code SMS',
    };
  }
  return confirmerCv(resultatConformeNiveau1(contexte), contexte, cv);
}

async function confirmerCv(
  base: ResultatVerificationNiveau,
  contexte: ContexteNiveau1,
  cv?: ConfirmationCv
): Promise<ResultatVerificationNiveau> {
  const commun = { niveau: 1 as const, correctionCivilite: base.correctionCivilite, pieceConforme: true };

  if (!cv) {
    return { ...commun, statut: 'en_attente', motifBlocage: 'CV requis : le niveau 1 confirme aussi le CV' };
  }

  let lecture;
  try {
    lecture = await cv.lecteur.lire(cv.document);
  } catch (erreur) {
    if (
      estAnalyseIAEnAttente(erreur) ||
      erreur instanceof ExtracteurCvNonConfigureError ||
      erreur instanceof TelechargementCvImpossibleError
    ) {
      return {
        ...commun,
        statut: 'en_attente',
        motifBlocage: 'Lecture du CV indisponible pour le moment (fichier indisponible, ou analyse IA non autorisée, non configurée ou non concluante)',
      };
    }
    throw erreur; // panne technique : on ne pénalise pas le candidat
  }

  if (!lecture.lisible) {
    return {
      ...commun,
      statut: 'en_attente',
      motifBlocage: 'CV illisible : merci de renvoyer un PDF ou un Word exploitable',
      cvIllisible: true,
    };
  }

  const ecarts = comparerCvAvecIdentite(lecture, {
    nom: contexte.identiteInscrite.nom,
    prenoms: contexte.identiteInscrite.prenoms,
    // La pièce fait foi : si la civilité vient d'être corrigée, le nom de l'époux est celui de la pièce.
    nomEpoux: base.correctionCivilite ? base.correctionCivilite.nomEpoux : contexte.identiteInscrite.nomEpoux,
    dateNaissance: contexte.identiteInscrite.dateNaissance,
    email: contexte.email,
    telephone: contexte.telephone,
    numeroWhatsapp: contexte.numeroWhatsapp,
  });
  const rapportCv = construireRapportCv(lecture, ecarts);

  if (ecarts.length > 0) {
    return {
      ...commun,
      statut: 'suspendu',
      motifBlocage: rapportCv.ecarts.join(' ; '),
      suspenduJusquA: new Date(Date.now() + DUREE_SUSPENSION_MS),
      corrigible: true,
      champCorrige: PRIORITE_CHAMP.find((c) => ecarts.some((e) => e.champ === c)),
      rapportCv,
    };
  }

  // CV cohérent : niveau 1 validé. Les fautes ne bloquent jamais (règle A4) ; elles sont
  // signalées dans le rapport.
  return { ...base, pieceConforme: true, ...(rapportCv.fautes.length > 0 ? { rapportCv } : {}) };
}
