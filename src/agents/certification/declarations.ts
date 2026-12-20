import type { DiplomeDeclare, ExperienceDeclaree } from '../transversal/agent-21-supabase';
import { DUREE_SUSPENSION_MS } from './constants';
import type { ChampCorrige, ResultatVerificationNiveau } from './types';

// Déclarations du CV comparées aux pièces des niveaux 2 et 3 (C2, audit du 19/12/2026,
// DT-046). Trois issues distinctes :
//  - indéterminé : aucun CV lu → `en_attente` (jamais validé ni suspendu par défaut) ;
//  - contradictoire : la pièce ne correspond à aucune déclaration → suspendu, corrigible ;
//  - conforme : une déclaration correspond (établissement ou employeur, puis dates).
// Une information absente d'un côté ou de l'autre n'est pas comparée (pas d'invention).

export type DeclarationsDiplomes = { cvLu: false } | { cvLu: true; diplomes: DiplomeDeclare[] };
export type DeclarationsExperiences = { cvLu: false } | { cvLu: true; experiences: ExperienceDeclaree[] };

const MOTS_VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'd', 'l', 'sa', 'sarl', 'sas', 'suarl', 'ecole', 'universite', 'institut']);

function mots(texte: string): string[] {
  return texte
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((m) => m.length > 1 && !MOTS_VIDES.has(m));
}

/** Même établissement ou même employeur : égalité, inclusion, ou au moins la moitié des mots en commun. */
export function nomsProches(a: string, b: string): boolean {
  const ma = mots(a);
  const mb = mots(b);
  if (ma.length === 0 || mb.length === 0) return false;
  const ja = ma.join(' ');
  const jb = mb.join(' ');
  if (ja === jb || ja.includes(jb) || jb.includes(ja)) return true;
  const communs = ma.filter((m) => mb.includes(m)).length;
  return communs / Math.min(ma.length, mb.length) >= 0.5;
}

function moisDe(valeur: string | undefined): number | undefined {
  const m = valeur ? /^(\d{4})-(\d{2})/.exec(valeur) : null;
  return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : undefined;
}

function moisDeDate(d: Date): number {
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

function enAttente(niveau: 2 | 3, motif: string): ResultatVerificationNiveau {
  return { niveau, statut: 'en_attente', motifBlocage: motif };
}

function suspendu(niveau: 2 | 3, motif: string, champCorrige: ChampCorrige): ResultatVerificationNiveau {
  return {
    niveau,
    statut: 'suspendu',
    motifBlocage: motif,
    suspenduJusquA: new Date(Date.now() + DUREE_SUSPENSION_MS),
    corrigible: true,
    champCorrige,
  };
}

const CV_NON_LU = 'Votre CV n\'a pas encore été lu : la pièce sera comparée à votre CV dès sa lecture';

/** Diplôme lu sur la pièce, comparé aux diplômes déclarés au CV. */
export function comparerDiplome(
  piece: { dateDiplome?: Date; nomEtablissement?: string },
  declarations: DeclarationsDiplomes
): ResultatVerificationNiveau {
  if (!declarations.cvLu) return enAttente(2, CV_NON_LU);
  const diplomes = declarations.diplomes;
  if (diplomes.length === 0) {
    return suspendu(2, 'Aucun diplôme n\'est indiqué sur votre CV : ajoutez celui que vous avez envoyé', 'nom_etablissement');
  }
  const candidats = piece.nomEtablissement
    ? diplomes.filter((d) => d.etablissement && nomsProches(d.etablissement, piece.nomEtablissement as string))
    : diplomes;
  if (candidats.length === 0) {
    return suspendu(2, `L'établissement du diplôme ("${piece.nomEtablissement}") n'apparaît pas sur votre CV`, 'nom_etablissement');
  }
  if (piece.dateDiplome) {
    const annee = piece.dateDiplome.getUTCFullYear();
    const avecAnnee = candidats.filter((d) => d.annee !== undefined);
    if (avecAnnee.length > 0 && !avecAnnee.some((d) => d.annee === annee)) {
      return suspendu(
        2,
        `Année du diplôme (${annee}) différente de celle indiquée sur votre CV (${avecAnnee.map((d) => d.annee).join(', ')})`,
        'date'
      );
    }
  }
  return { niveau: 2, statut: 'valide' };
}

/** Expérience lue sur l'attestation, comparée aux expériences déclarées au CV (au mois près). */
export function comparerExperience(
  piece: { dateDebut?: Date; dateFin?: Date; nomEntreprise?: string },
  declarations: DeclarationsExperiences
): ResultatVerificationNiveau {
  if (!declarations.cvLu) return enAttente(3, CV_NON_LU);
  const experiences = declarations.experiences;
  if (experiences.length === 0) {
    return suspendu(3, 'Aucune expérience n\'est indiquée sur votre CV : ajoutez celle de l\'attestation', 'nom_etablissement');
  }
  const candidats = piece.nomEntreprise
    ? experiences.filter((e) => e.entreprise && nomsProches(e.entreprise, piece.nomEntreprise as string))
    : experiences;
  if (candidats.length === 0) {
    return suspendu(3, `L'employeur de l'attestation ("${piece.nomEntreprise}") n'apparaît pas sur votre CV`, 'nom_etablissement');
  }
  const ecartOk = (declare: string | undefined, lu: Date | undefined): boolean => {
    const m = moisDe(declare);
    return m === undefined || !lu || Math.abs(m - moisDeDate(lu)) <= 1;
  };
  const conforme = candidats.some((e) => ecartOk(e.debut, piece.dateDebut) && (e.enCours || ecartOk(e.fin, piece.dateFin)));
  if (!conforme) {
    const periodes = candidats.map((e) => `${e.debut ?? '?'} à ${e.enCours ? 'aujourd\'hui' : (e.fin ?? '?')}`).join(', ');
    return suspendu(3, `Période de l'attestation différente de celle indiquée sur votre CV (${periodes})`, 'periode');
  }
  return { niveau: 3, statut: 'valide' };
}
