import {
  dependancesRouteurIAParDefaut,
  analyseCvComplete,
  obtenirResultatTacheIA,
  PROMPT_ANALYSE_CV,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import { candidatDeLaPiece, getCandidat, PieceRefuseeError } from '../../transversal/agent-21-supabase';
import { creerExtracteurTexteCv } from '../../certification/agent-1-identite/extracteur-cv';
import type { ExtracteurTexteCv } from '../../certification/agent-1-identite/cv';
import type { DocumentSoumis } from '../../certification/types';
import type { NiveauSeniorite } from '../../../shared/types';
import { masquerAdresseCv, masquerCoordonneesCv, masquerIdentiteCvReversible } from '../../../shared/masquage';

// Agent #8a — Extraction structurée du CV (usage interne). Une seule lecture IA (tâche
// « analyse-cv », Flash puis Pro une fois) donne le parcours (#8a) et la qualité du CV
// (#8b, DT-016). Minimisation : aucune donnée d'identité ni de contact n'est demandée à l'IA,
// et sont masqués avant l'envoi : les coordonnées (courriels, téléphones, liens ; A1,
// 20/12/2026), le nom du candidat tel qu'inscrit et les lignes d'adresse (contrôle des agents
// du 20/12/2026). Le reste du texte part tel quel : une date de naissance, ou une adresse
// écrite sans intitulé, peuvent encore être lues par l'IA. L'identité reste le rôle du
// niveau 1 (#1). La séniorité est calculée ici, par le code,
// à partir des dates des expériences, jamais laissée à l'appréciation de l'IA.

export interface ExperienceCv {
  poste?: string;
  entreprise?: string;
  debut?: Date; // premier jour du mois
  fin?: Date; // premier jour du mois ; absente si en cours ou non indiquée
  enCours: boolean;
}

export interface DiplomeCv {
  intitule?: string;
  etablissement?: string;
  annee?: number;
}

export interface ProfilCv {
  secteurs: string[];
  competences: string[];
  langues: string[];
  experiences: ExperienceCv[];
  diplomes: DiplomeCv[];
}

export interface QualiteCv {
  professionnalisme?: 'bon' | 'moyen' | 'faible';
  presentation: string[];
  fautes: string[];
}

export type LectureCvStructuree =
  | { lisible: false }
  | { lisible: true; profil: ProfilCv; qualite: QualiteCv };

export interface OptionsLectureCv {
  extracteur?: ExtracteurTexteCv;
  deps?: DependancesRouteurIA;
  /** Nom du candidat à masquer (par défaut : nom, prénoms, nom complet et nom d'épouse de l'inscription). */
  identite?: (candidatId: string) => Promise<(string | null)[]>;
}

async function nomsDuCandidat(candidatId: string): Promise<(string | null)[]> {
  const c = await getCandidat(candidatId);
  return [c.nom, c.prenoms, c.nomComplet, c.nomEpoux];
}

const MAX_COMPETENCES = 30;
const MAX_ELEMENTS = 30;

function texte(v: unknown, max = 200): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : undefined;
}

function liste(v: unknown, max: number, longueur = 200): string[] {
  if (!Array.isArray(v)) return [];
  const vus = new Set<string>();
  const sortie: string[] = [];
  for (const x of v) {
    const t = texte(x, longueur);
    if (!t || vus.has(t.toLowerCase())) continue;
    vus.add(t.toLowerCase());
    sortie.push(t);
    if (sortie.length >= max) break;
  }
  return sortie;
}

function objets(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v)
    ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null).slice(0, MAX_ELEMENTS)
    : [];
}

// « 2019-03 » (ou « 2019-03-15 », ou « 2019 ») -> 1er jour du mois, en UTC.
export function moisIso(v: unknown): Date | undefined {
  const t = texte(v, 20);
  const m = t ? /^(\d{4})(?:-(\d{2}))?(?:-\d{2})?$/.exec(t) : null;
  if (!m) return undefined;
  const annee = Number(m[1]);
  const mois = m[2] ? Number(m[2]) : 1;
  if (annee < 1950 || annee > 2100 || mois < 1 || mois > 12) return undefined;
  return new Date(Date.UTC(annee, mois - 1, 1));
}

function annee(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : NaN;
  return Number.isInteger(n) && n >= 1950 && n <= 2100 ? n : undefined;
}

export function interpreterAnalyseCv(r: Record<string, unknown>): LectureCvStructuree {
  if (r.lisible !== true) return { lisible: false };
  const pro = r.professionnalisme;
  return {
    lisible: true,
    profil: {
      secteurs: liste(r.secteurs, 10, 80),
      competences: liste(r.competences, MAX_COMPETENCES, 80),
      langues: liste(r.langues, 10, 40),
      experiences: objets(r.experiences).map((e) => ({
        poste: texte(e.poste),
        entreprise: texte(e.entreprise),
        debut: moisIso(e.debut),
        fin: moisIso(e.fin),
        enCours: e.enCours === true,
      })),
      diplomes: objets(r.diplomes).map((d) => ({
        intitule: texte(d.intitule),
        etablissement: texte(d.etablissement),
        annee: annee(d.annee),
      })),
    },
    qualite: {
      professionnalisme: pro === 'bon' || pro === 'moyen' || pro === 'faible' ? pro : undefined,
      presentation: liste(r.presentation, 8, 300),
      fautes: liste(r.fautes, 20, 300),
    },
  };
}

export async function lireCvStructure(
  candidatId: string,
  document: DocumentSoumis,
  options: OptionsLectureCv = {}
): Promise<LectureCvStructuree> {
  // Une pièce déposée ne se lit que pour le candidat à qui elle appartient.
  if (document.chemin && candidatDeLaPiece(document.chemin) !== candidatId) {
    throw new PieceRefuseeError("Ce CV n'appartient pas à ce candidat");
  }
  const extracteur = options.extracteur ?? creerExtracteurTexteCv();
  const contenu = await extracteur.extraire(document);
  if (contenu.trim() === '') return { lisible: false };
  const noms = await (options.identite ?? nomsDuCandidat)(candidatId);
  // Le nom part masqué (« [nom masqué 1] ») ; s'il fait partie d'un employeur ou d'une école
  // (« Établissements Traoré »), il est remis dans la réponse, pour comparer le CV aux pièces.
  const identite = masquerIdentiteCvReversible(masquerCoordonneesCv(contenu), noms);

  const r = await obtenirResultatTacheIA(
    {
      tache: 'analyse-cv',
      agent: '#8a',
      candidatId,
      prompt: PROMPT_ANALYSE_CV,
      // A1 et contrôle du 20/12/2026 : coordonnées, nom et adresse sont inutiles à l'extraction.
      contenu: { texte: masquerAdresseCv(identite.texte) },
      // A3 : structure complète exigée, confiance trop basse refusée (escalade, sinon attente).
      suffisant: (r) => analyseCvComplete(r),
    },
    options.deps ?? dependancesRouteurIAParDefaut()
  );
  return interpreterAnalyseCv(restaurerNoms(r, identite.restaurer));
}

// Remet les mots du nom masqués dans les employeurs, postes, écoles et diplômes rendus par l'IA.
function restaurerNoms(r: Record<string, unknown>, restaurer: (t: string) => string): Record<string, unknown> {
  const champs = (liste: unknown, cles: string[]) =>
    Array.isArray(liste)
      ? liste.map((x) => {
          if (typeof x !== 'object' || x === null) return x;
          const copie: Record<string, unknown> = { ...(x as Record<string, unknown>) };
          for (const c of cles) if (typeof copie[c] === 'string') copie[c] = restaurer(copie[c] as string);
          return copie;
        })
      : liste;
  return {
    ...r,
    experiences: champs(r.experiences, ['entreprise', 'poste']),
    diplomes: champs(r.diplomes, ['etablissement', 'intitule']),
  };
}

// Séniorité (hypothèse du 17/12/2026, à valider par le fondateur) : mois d'expérience
// cumulés, périodes qui se chevauchent comptées une seule fois, une expérience en cours
// comptée jusqu'à aujourd'hui. Moins de 3 ans : junior ; de 3 à moins de 8 ans : confirmé ;
// 8 ans et plus : senior. Sans aucune expérience datée : pas de séniorité.
export const MOIS_CONFIRME = 36;
export const MOIS_SENIOR = 96;

export function moisExperience(experiences: ExperienceCv[], maintenant: Date = new Date()): number | undefined {
  const periodes: [number, number][] = [];
  for (const e of experiences) {
    if (!e.debut) continue;
    const fin = e.fin ?? (e.enCours ? maintenant : undefined);
    if (!fin || fin < e.debut || e.debut > maintenant) continue;
    const borneFin = fin > maintenant ? maintenant : fin;
    // Le mois de fin compte : de 2019-01 à 2019-12 = 12 mois.
    const debutMois = e.debut.getUTCFullYear() * 12 + e.debut.getUTCMonth();
    const finMois = borneFin.getUTCFullYear() * 12 + borneFin.getUTCMonth() + (e.fin ? 1 : 0);
    if (finMois > debutMois) periodes.push([debutMois, finMois]);
  }
  if (periodes.length === 0) return undefined;
  periodes.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [debut, fin] = periodes[0];
  for (const [d, f] of periodes.slice(1)) {
    if (d <= fin) {
      fin = Math.max(fin, f);
    } else {
      total += fin - debut;
      [debut, fin] = [d, f];
    }
  }
  return total + (fin - debut);
}

export function calculerNiveauSeniorite(
  experiences: ExperienceCv[],
  maintenant: Date = new Date()
): NiveauSeniorite | undefined {
  const mois = moisExperience(experiences, maintenant);
  if (mois === undefined) return undefined;
  if (mois >= MOIS_SENIOR) return 'senior';
  if (mois >= MOIS_CONFIRME) return 'confirme';
  return 'junior';
}
