import type { DocumentSoumis, ResultatVerificationNiveau } from '../types';
import { datesIncoherentes, textesIncoherents } from '../coherence';
import { DUREE_SUSPENSION_MS } from '../constants';
import { lireOuAttendre } from '../attente-ia';
import { comparerDiplome, type DeclarationsDiplomes } from '../declarations';
import {
  VerificateurDiplome,
  verificateurDiplomeSimule,
} from './verificateur-diplome';

export type { VerificateurDiplome, ResultatVerificationDiplome } from './verificateur-diplome';
export { verificateurDiplomeSimule } from './verificateur-diplome';

// Données CV nécessaires au croisement (extraction Agent #8a — n'existe pas
// encore). En attendant, elles sont fournies par l'appelant de
// verifierDiplome() plutôt que simulées : inventer une date OCR n'aurait pas
// de sens, contrairement à un simple bouchon pass/fail comme pour la CNI.
export interface DonneesCvPourDiplome {
  dateDiplomeDeclaree?: Date;
  nomEtablissementDeclare?: string;
  /** Diplômes lus au CV (C2, DT-046). Fournis par l'Agent #23 : ils remplacent les deux champs ci-dessus. */
  declarations?: DeclarationsDiplomes;
}

function suspendu(motif: string, corrigible: boolean, champCorrige?: ResultatVerificationNiveau['champCorrige']): ResultatVerificationNiveau {
  return {
    niveau: 2,
    statut: 'suspendu',
    motifBlocage: motif,
    suspenduJusquA: new Date(Date.now() + DUREE_SUSPENSION_MS),
    corrigible,
    champCorrige,
  };
}

export async function verifierDiplome(
  documentDiplome: DocumentSoumis,
  donneesCv: DonneesCvPourDiplome,
  verificateur: VerificateurDiplome = verificateurDiplomeSimule
): Promise<ResultatVerificationNiveau> {
  const lecture = await lireOuAttendre(2, () => verificateur.verifier(documentDiplome));
  if (!lecture.ok) return lecture.resultat;
  const resultat = lecture.valeur;

  if (!resultat.valide) {
    // Document manquant / non authentique : jamais corrigible (DT-006 seul).
    return suspendu(resultat.motif ?? 'Vérification du diplôme non concluante', false);
  }

  const donnees = resultat.donnees ?? {};

  if (donneesCv.declarations) return comparerDiplome(donnees, donneesCv.declarations);

  if (
    donnees.dateDiplome &&
    donneesCv.dateDiplomeDeclaree &&
    datesIncoherentes(donnees.dateDiplome, donneesCv.dateDiplomeDeclaree)
  ) {
    return suspendu(
      `Date du diplôme (${donnees.dateDiplome.toISOString().slice(0, 10)}) incohérente ` +
        `avec la date déclarée au CV (${donneesCv.dateDiplomeDeclaree.toISOString().slice(0, 10)})`,
      true,
      'date'
    );
  }

  if (
    donnees.nomEtablissement &&
    donneesCv.nomEtablissementDeclare &&
    textesIncoherents(donnees.nomEtablissement, donneesCv.nomEtablissementDeclare)
  ) {
    return suspendu(
      `Nom de l'établissement déclaré au CV ("${donneesCv.nomEtablissementDeclare}") ` +
        `différent du diplôme ("${donnees.nomEtablissement}")`,
      true,
      'nom_etablissement'
    );
  }

  return { niveau: 2, statut: 'valide' };
}
