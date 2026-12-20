import type { OffreCollectee, ReferentielOffres } from '../../transversal/agent-21-supabase';
import {
  estAnalyseIAEnAttente,
  obtenirResultatTacheIA,
  PROMPT_TRI_OFFRE,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import type { OffreBrute } from './flux';

// Tri d'une annonce (Agent #24, DT-034) : l'IA (Flash, « tri-offre ») dit si c'est une offre et la
// range dans le référentiel ; le code contrôle tout (listes, pays, date, coordonnées retirées).

export type IssueTri =
  | { statut: 'offre'; offre: OffreCollectee }
  | { statut: 'rejetee'; motif: string }
  | { statut: 'en_attente' };

const COORDONNEES = [
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  /\+?\d(?:[\s.-]?\d){7,}/g,
];

function sansCoordonnees(t: string): string {
  return COORDONNEES.reduce((s, r) => s.replace(r, '[coordonnée retirée]'), t);
}

function chaine(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

function choisir(v: unknown, liste: string[]): string {
  const s = chaine(v, 80);
  return (s && liste.find((x) => x.toLowerCase() === s.toLowerCase())) || 'Autre';
}

/** Date limite plausible : AAAA-MM-JJ valide, pas plus d'un an après aujourd'hui. */
function dateLimite(v: unknown, aujourdhui: Date): string | null {
  const s = chaine(v, 10);
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;
  if (d.getTime() > aujourdhui.getTime() + 366 * 24 * 3600 * 1000) return null;
  return s;
}

export async function trierOffre(
  brute: OffreBrute,
  referentiel: ReferentielOffres,
  paysDefaut: string | null,
  routeur: DependancesRouteurIA,
  aujourdhui: Date = new Date()
): Promise<IssueTri> {
  const texte =
    `SECTEURS POSSIBLES : ${referentiel.secteurs.join(' | ')}\n` +
    `TYPES DE CONTRAT POSSIBLES : ${referentiel.typesContrat.join(' | ')}\n` +
    `PAYS POSSIBLES : ${referentiel.pays.join(', ')}\n` +
    `DATE DU JOUR : ${aujourdhui.toISOString().slice(0, 10)}\n\n` +
    `ANNONCE\nTitre : ${brute.titre}\n${brute.description.slice(0, 6000)}`;
  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'tri-offre',
        agent: '#24',
        candidatId: null,
        prompt: PROMPT_TRI_OFFRE,
        contenu: { texte },
        suffisant: (x) => typeof x.estOffre === 'boolean' && typeof x.confiance === 'number' && x.confiance >= 0.7,
      },
      routeur
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return { statut: 'en_attente' };
    throw erreur;
  }
  if (r.estOffre !== true) return { statut: 'rejetee', motif: 'pas une offre d\'emploi' };

  const paysLu = chaine(r.pays, 2)?.toUpperCase() ?? null;
  const pays = paysLu && referentiel.pays.includes(paysLu) ? paysLu : paysLu ? null : paysDefaut;
  if (!pays || !referentiel.pays.includes(pays)) return { statut: 'rejetee', motif: 'pays hors zone' };

  const limite = dateLimite(r.dateLimite, aujourdhui);
  if (limite && limite < aujourdhui.toISOString().slice(0, 10)) return { statut: 'rejetee', motif: 'date limite passée' };

  const resume = chaine(r.resume, 3000) ?? brute.description.slice(0, 3000);
  if (resume.length < 20) return { statut: 'rejetee', motif: 'description trop courte' };

  return {
    statut: 'offre',
    offre: {
      titre: sansCoordonnees(chaine(r.titre, 200) ?? brute.titre.slice(0, 200)),
      secteur: choisir(r.secteur, referentiel.secteurs),
      typeContrat: choisir(r.typeContrat, referentiel.typesContrat),
      pays,
      localisation: chaine(r.localisation, 120),
      description: sansCoordonnees(resume),
      nomEntreprise: chaine(r.nomEntreprise, 200),
      lien: brute.lien,
      dateLimite: limite,
      publieeLe: brute.publieeLe,
    },
  };
}
