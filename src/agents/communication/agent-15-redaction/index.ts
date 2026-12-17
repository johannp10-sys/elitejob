import {
  candidatDeLaPiece,
  enregistrerRedaction,
  fournitureRedactionDisponible,
  getCandidat,
  getOffre,
  PieceRefuseeError,
  type Candidat,
  type Offre,
  type ProduitRedaction,
} from '../../transversal/agent-21-supabase';
import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  lisibiliteRenseignee,
  obtenirResultatTacheIA,
  PROMPT_REDACTION_CV,
  PROMPT_REDACTION_LETTRE,
  PROMPT_REDACTION_MAIL,
  type DependancesRouteurIA,
  type PromptVersionne,
} from '../../transversal/agent-22-deepseek';
import { creerExtracteurTexteCv } from '../../certification/agent-1-identite/extracteur-cv';
import type { ExtracteurTexteCv } from '../../certification/agent-1-identite/cv';
import type { DocumentSoumis } from '../../certification/types';
import { normaliserTexte } from '../../../shared/normalisation';

// Agent #15 — Rédaction payante (DT-028) : CV personnalisé, lettre de motivation, mail au
// recruteur ; le pack complet donne droit aux trois, chacun une fois.
//  1. droit : une fourniture de service payée (ou offerte) et pas encore utilisée pour ce
//     document ; sans elle, rien n'est rédigé ;
//  2. source unique : le texte du CV du candidat (et l'offre visée, s'il y en a une) ; l'IA
//     (tâche « redaction-cv », « redaction-lettre » ou « redaction-mail ») passe par le
//     routeur, donc par la clause d'analyse IA des CGU ;
//  3. le code ajoute lui-même l'en-tête et la signature (identité de la fiche du candidat),
//     et refuse une rédaction qui cite un employeur ou un établissement absent du CV ;
//  4. le document est enregistré une fois : la fourniture est alors consommée.
// Clause IA non acceptée, panne, réponse peu sûre ou inventée : `en_attente`, rien n'est
// consommé. Règle d'anonymat : pas de lettre ni de mail pour une offre publiée sur la
// plateforme, car un candidat ne contacte jamais un recruteur en premier.

export type IssueRedaction =
  | { statut: 'livre'; redactionId: string; contenu: string; manques?: string[] }
  | { statut: 'non_paye' }
  | { statut: 'en_attente' }
  | { statut: 'illisible' }
  | { statut: 'refuse'; motif: string };

export interface DemandeRedaction {
  candidatId: string;
  produit: ProduitRedaction;
  cv: DocumentSoumis;
  offreId?: string;
}

export interface DependancesRedaction {
  routeur?: DependancesRouteurIA;
  extracteur?: ExtracteurTexteCv;
  fournitureDisponible?: typeof fournitureRedactionDisponible;
  enregistrer?: typeof enregistrerRedaction;
  lireCandidat?: (id: string) => Promise<Candidat | null>;
  lireOffre?: (id: string) => Promise<Offre | null>;
}

const TACHES: Record<ProduitRedaction, { tache: string; prompt: PromptVersionne }> = {
  cv_personnalise: { tache: 'redaction-cv', prompt: PROMPT_REDACTION_CV },
  lettre_motivation: { tache: 'redaction-lettre', prompt: PROMPT_REDACTION_LETTRE },
  mail_recruteur: { tache: 'redaction-mail', prompt: PROMPT_REDACTION_MAIL },
};

class RedactionDouteuseError extends Error {}

function texte(v: unknown, max = 600): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : undefined;
}

function textes(v: unknown, max: number, longueur = 600): string[] {
  return Array.isArray(v) ? v.map((x) => texte(x, longueur)).filter((x): x is string => !!x).slice(0, max) : [];
}

function objets(v: unknown, max: number): Record<string, unknown>[] {
  return Array.isArray(v)
    ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null).slice(0, max)
    : [];
}

// Un nom propre (employeur, établissement) rendu par l'IA doit figurer dans le CV.
export function presentDansCv(nom: string | undefined, cvNormalise: string): boolean {
  if (!nom) return true;
  const n = normaliserTexte(nom) ?? '';
  const mots = n.split(/[^a-z0-9]+/).filter((m) => m.length >= 3);
  if (mots.length === 0) return true;
  return mots.some((m) => cvNormalise.includes(m));
}

export function nomComplet(c: Pick<Candidat, 'prenoms' | 'nom'>): string {
  return `${c.prenoms} ${c.nom.toUpperCase()}`;
}

export function composerCv(r: Record<string, unknown>, candidat: Candidat, cvNormalise: string): { contenu: string; manques: string[] } {
  const experiences = objets(r.experiences, 15);
  const formations = objets(r.formations, 10);
  for (const e of experiences) {
    if (!presentDansCv(texte(e.entreprise, 120), cvNormalise)) throw new RedactionDouteuseError('employeur absent du CV');
  }
  for (const f of formations) {
    if (!presentDansCv(texte(f.etablissement, 120), cvNormalise)) throw new RedactionDouteuseError('établissement absent du CV');
  }
  const titre = texte(r.titre, 120);
  const resume = texte(r.resume, 1200);
  if (!titre || !resume || experiences.length + formations.length === 0) {
    throw new RedactionDouteuseError('CV rédigé incomplet');
  }

  const lignes: string[] = [nomComplet(candidat), [candidat.telephone, candidat.email].join(' · '), '', titre.toUpperCase(), '', resume];
  const competences = textes(r.competences, 20, 80);
  if (competences.length) lignes.push('', 'COMPÉTENCES', ...competences.map((c) => `- ${c}`));
  if (experiences.length) {
    lignes.push('', 'EXPÉRIENCE PROFESSIONNELLE');
    for (const e of experiences) {
      const entete = [texte(e.periode, 60), texte(e.poste, 120), texte(e.entreprise, 120), texte(e.lieu, 80)]
        .filter(Boolean)
        .join(' · ');
      lignes.push('', entete, ...textes(e.realisations, 5, 300).map((x) => `- ${x}`));
    }
  }
  if (formations.length) {
    lignes.push('', 'FORMATION');
    for (const f of formations) {
      lignes.push([texte(f.annee, 20), texte(f.intitule, 160), texte(f.etablissement, 120)].filter(Boolean).join(' · '));
    }
  }
  const langues = textes(r.langues, 8, 60);
  if (langues.length) lignes.push('', 'LANGUES', langues.join(', '));
  return { contenu: lignes.join('\n'), manques: textes(r.manques, 5, 300) };
}

export function composerCourrier(
  produit: 'lettre_motivation' | 'mail_recruteur',
  r: Record<string, unknown>,
  candidat: Candidat
): string {
  const objet = texte(r.objet, 200);
  const paragraphes = textes(r.paragraphes, produit === 'mail_recruteur' ? 3 : 4, 1500);
  if (!objet || paragraphes.length < 2) throw new RedactionDouteuseError('courrier incomplet');
  const signature = produit === 'mail_recruteur'
    ? [nomComplet(candidat), candidat.telephone]
    : [nomComplet(candidat)];
  return [`Objet : ${objet}`, '', paragraphes.join('\n\n'), '', ...signature].join('\n');
}

function descriptionOffre(o: Offre): string {
  return [
    `Poste : ${o.titre}`,
    `Entreprise : ${o.nomEntrepriseExterne ?? 'non précisée'}`,
    `Secteur : ${o.secteur} · Contrat : ${o.typeContrat}${o.localisation ? ` · Lieu : ${o.localisation}` : ''}`,
    `Description : ${o.description.slice(0, 4000)}`,
  ].join('\n');
}

export async function redigerDocument(demande: DemandeRedaction, deps: DependancesRedaction = {}): Promise<IssueRedaction> {
  const { candidatId, produit } = demande;
  if (demande.cv.chemin && candidatDeLaPiece(demande.cv.chemin) !== candidatId) {
    throw new PieceRefuseeError("Ce CV n'appartient pas à ce candidat");
  }

  let offre: Offre | null = null;
  if (demande.offreId) {
    offre = await (deps.lireOffre ?? getOffre)(demande.offreId);
    if (!offre) return { statut: 'refuse', motif: 'Offre introuvable' };
    if (produit !== 'cv_personnalise' && offre.source === 'plateforme') {
      return {
        statut: 'refuse',
        motif: "Sur Elite Job, c'est le recruteur qui contacte le candidat : pas de lettre ni de mail pour cette offre",
      };
    }
  }

  const fourniture = await (deps.fournitureDisponible ?? fournitureRedactionDisponible)(candidatId, produit);
  if (!fourniture) return { statut: 'non_paye' };

  const candidat = await (deps.lireCandidat ?? getCandidat)(candidatId);
  if (!candidat) throw new Error('Candidat introuvable');

  let cv: string;
  try {
    cv = (await (deps.extracteur ?? creerExtracteurTexteCv()).extraire(demande.cv)).trim();
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return { statut: 'en_attente' };
    throw erreur;
  }
  if (cv === '') return { statut: 'illisible' };

  const { tache, prompt } = TACHES[produit];
  const entree = offre ? `CV DU CANDIDAT :\n${cv}\n\nOFFRE VISÉE :\n${descriptionOffre(offre)}` : `CV DU CANDIDAT :\n${cv}`;
  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      { tache, agent: '#15', candidatId, prompt, contenu: { texte: entree }, suffisant: lisibiliteRenseignee },
      deps.routeur ?? dependancesRouteurIAParDefaut()
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return { statut: 'en_attente' };
    throw erreur;
  }
  if (r.lisible !== true) return { statut: 'illisible' };

  let contenu: string;
  let manques: string[] | undefined;
  try {
    if (produit === 'cv_personnalise') {
      ({ contenu, manques } = composerCv(r, candidat, normaliserTexte(cv) ?? ''));
    } else {
      contenu = composerCourrier(produit, r, candidat);
    }
  } catch (erreur) {
    if (erreur instanceof RedactionDouteuseError) return { statut: 'en_attente' };
    throw erreur;
  }

  const redactionId = await (deps.enregistrer ?? enregistrerRedaction)({
    candidatId,
    fournitureId: fourniture,
    produit,
    offreId: offre?.id,
    contenu,
  });
  return manques ? { statut: 'livre', redactionId, contenu, manques } : { statut: 'livre', redactionId, contenu };
}
