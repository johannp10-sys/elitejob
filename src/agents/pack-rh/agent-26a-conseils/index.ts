import { lireCompetencesProfil, type Offre } from '../../transversal/agent-21-supabase';
import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  obtenirResultatTacheIA,
  PROMPT_CONSEILS_ENTRETIEN,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import { resoudrePoste, type PosteVise } from '../poste';

// Agent #26a — Conseils d'entretien gratuits (DT-030), produit d'appel. Entrée : le poste visé
// et le profil déjà enregistré (secteurs, compétences ; ni identité ni CV). Tâche IA
// « conseils-entretien » (Flash), clause IA des CGU vérifiée. Rien n'est conservé.

export type IssueConseils =
  | { statut: 'ok'; conseils: string[]; questionsProbables: string[]; aPreparer: string[] }
  | { statut: 'en_attente' }
  | { statut: 'refuse'; motif: string };

export interface DependancesConseils {
  routeur?: DependancesRouteurIA;
  lireProfil?: typeof lireCompetencesProfil;
  lireOffre?: (id: string) => Promise<Offre | null>;
}

function liste(v: unknown, max: number): string[] {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim().slice(0, 400)).slice(0, max)
    : [];
}

export async function conseillerEntretien(
  candidatId: string,
  poste: PosteVise,
  deps: DependancesConseils = {}
): Promise<IssueConseils> {
  const p = await resoudrePoste(poste, deps.lireOffre);
  if (!p) return { statut: 'refuse', motif: 'Poste introuvable ou intitulé trop court' };
  const profil = await (deps.lireProfil ?? lireCompetencesProfil)(candidatId);
  const texteProfil = profil
    ? `Secteurs : ${profil.secteurs.join(', ') || 'non renseignés'}\nCompétences : ${profil.competences.join(', ') || 'non renseignées'}`
    : 'Profil non encore analysé.';
  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'conseils-entretien',
        agent: '#26a',
        candidatId,
        prompt: PROMPT_CONSEILS_ENTRETIEN,
        contenu: { texte: `${p.texte}\n\nPROFIL DU CANDIDAT :\n${texteProfil}` },
        suffisant: (x) => Array.isArray(x.conseils) && Array.isArray(x.questionsProbables),
      },
      deps.routeur ?? dependancesRouteurIAParDefaut()
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return { statut: 'en_attente' };
    throw erreur;
  }
  const conseils = liste(r.conseils, 6);
  if (conseils.length === 0) return { statut: 'en_attente' };
  return { statut: 'ok', conseils, questionsProbables: liste(r.questionsProbables, 6), aPreparer: liste(r.aPreparer, 4) };
}
