import {
  enregistrerDeclarationsCv,
  enregistrerNiveauSeniorite,
  lirePreferencesProfil,
  type PreferencesProfil,
} from '../../transversal/agent-21-supabase';
import { estAnalyseIAEnAttente } from '../../transversal/agent-22-deepseek';
import { enregistrerProfilEtScore, type ProfilNormalise } from '../../matching/agent-9-scoring';
import {
  calculerNiveauSeniorite,
  lireCvStructure,
  type OptionsLectureCv,
  type ProfilCv,
} from '../agent-8a-extraction';
import { diagnostiquerCv, type DiagnosticCv } from '../agent-8b-diagnostic';
import type { DocumentSoumis } from '../../certification/types';
import type { NiveauSeniorite } from '../../../shared/types';

// Agent #8 — Analyse de CV (superviseur). Une lecture du CV par l'Agent #8a, puis :
//  - `analyserCv` : enregistre le profil (secteurs, compétences) et son score (Agent #9),
//    la séniorité, et rend le diagnostic (#8b) ; les préférences déjà déclarées par le
//    candidat (contrats, lieux, pays visés) sont gardées, un CV ne les efface pas ;
//  - `diagnosticCvGratuit` : le diagnostic seul (DT-016), sans rien enregistrer.
// Clause d'analyse IA non acceptée, panne ou réponse peu sûre : `en_attente`, rien n'est
// écrit et rien n'est perdu (on relance plus tard). CV illisible : `illisible`.

export type IssueAnalyseCv =
  | { statut: 'en_attente' }
  | { statut: 'illisible' }
  | {
      statut: 'ok';
      diagnostic: DiagnosticCv;
      niveauSeniorite?: NiveauSeniorite;
      scoreProfil?: number;
    };

export interface DependancesAnalyseCv extends OptionsLectureCv {
  lirePreferences?: (candidatId: string) => Promise<PreferencesProfil | null>;
  enregistrerProfil?: (candidatId: string, profil: ProfilNormalise) => Promise<number>;
  enregistrerSeniorite?: (candidatId: string, niveau: NiveauSeniorite) => Promise<void>;
  enregistrerDeclarations?: typeof enregistrerDeclarationsCv;
  maintenant?: Date;
}

function mois(d: Date | undefined): string | undefined {
  return d ? `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}` : undefined;
}

async function lire(candidatId: string, document: DocumentSoumis, deps: OptionsLectureCv) {
  try {
    return await lireCvStructure(candidatId, document, deps);
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return null;
    throw erreur;
  }
}

export function versProfilNormalise(
  profil: ProfilCv,
  preferences: PreferencesProfil | null,
  niveauSeniorite: NiveauSeniorite | undefined
): ProfilNormalise {
  return {
    secteurs: profil.secteurs,
    competences: profil.competences,
    typesContrat: preferences?.typesContrat ?? [],
    localisations: preferences?.localisations ?? [],
    paysCibles: preferences?.paysCibles ?? [],
    niveauSeniorite,
    experiences: profil.experiences.map((e) => ({ entreprise: e.entreprise, debut: e.debut, fin: e.fin })),
    diplomes: profil.diplomes.map((d) => ({
      etablissement: d.etablissement,
      date: d.annee !== undefined ? new Date(Date.UTC(d.annee, 0, 1)) : undefined,
    })),
  };
}

export async function analyserCv(
  candidatId: string,
  document: DocumentSoumis,
  deps: DependancesAnalyseCv = {}
): Promise<IssueAnalyseCv> {
  const maintenant = deps.maintenant ?? new Date();
  const lecture = await lire(candidatId, document, deps);
  if (!lecture) return { statut: 'en_attente' };
  if (!lecture.lisible) return { statut: 'illisible' };

  const niveauSeniorite = calculerNiveauSeniorite(lecture.profil.experiences, maintenant);
  const preferences = await (deps.lirePreferences ?? lirePreferencesProfil)(candidatId);
  const scoreProfil = await (deps.enregistrerProfil ?? enregistrerProfilEtScore)(
    candidatId,
    versProfilNormalise(lecture.profil, preferences, niveauSeniorite)
  );
  if (niveauSeniorite) {
    await (deps.enregistrerSeniorite ?? enregistrerNiveauSeniorite)(candidatId, niveauSeniorite);
  }
  // Déclarations rattachées à cette version du CV (C2, DT-046) : les niveaux 2 et 3 les
  // comparent aux pièces, même déposées plus tard. Seul un CV rangé dans l'espace privé en a.
  if (document.chemin) {
    await (deps.enregistrerDeclarations ?? enregistrerDeclarationsCv)(
      candidatId,
      document.chemin,
      lecture.profil.diplomes.map((d) => ({ intitule: d.intitule, etablissement: d.etablissement, annee: d.annee })),
      lecture.profil.experiences.map((e) => ({
        poste: e.poste, entreprise: e.entreprise, debut: mois(e.debut), fin: mois(e.fin), enCours: e.enCours,
      }))
    );
  }
  return {
    statut: 'ok',
    diagnostic: diagnostiquerCv(lecture.profil, lecture.qualite, maintenant),
    niveauSeniorite,
    scoreProfil,
  };
}

export async function diagnosticCvGratuit(
  candidatId: string,
  document: DocumentSoumis,
  deps: OptionsLectureCv & { maintenant?: Date } = {}
): Promise<IssueAnalyseCv> {
  const lecture = await lire(candidatId, document, deps);
  if (!lecture) return { statut: 'en_attente' };
  if (!lecture.lisible) return { statut: 'illisible' };
  return { statut: 'ok', diagnostic: diagnostiquerCv(lecture.profil, lecture.qualite, deps.maintenant) };
}
