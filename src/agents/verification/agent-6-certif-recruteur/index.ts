import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  lisibiliteRenseignee,
  obtenirResultatTacheIA,
  PROMPT_IFU,
  PROMPT_RCCM,
  PROMPT_STRUCTURE,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import {
  commiterTariffCountryEntrepriseSiAbsent,
  enregistrerVerificationEntreprise,
  IfuDejaUtiliseError,
} from '../../transversal/agent-21-supabase';
import { normaliserTexte } from '../../../shared/normalisation';
import type { PaysCode } from '../../../shared/types';
import {
  codesRccm,
  creerVerificateurIfuOfficiel,
  denominationsConcordent,
  estNumeroIdu,
  numeroFiscal,
  type StatutIfuEnLigne,
  type StatutSite,
  type VerificateurIfuEnLigne,
} from './ifu-en-ligne';
import { classerStatut } from './statut-affiche';

export {
  creerVerificateurIfuOfficiel,
  chercherPageVerification,
  denominationsConcordent,
  domaineGouvernemental,
  verificateurIfuNonBranche,
  type ContexteIfu,
  type ResultatEnLigne,
  type StatutIfuEnLigne,
  type StatutSite,
  type VerificateurIfuEnLigne,
} from './ifu-en-ligne';
export { formulaireDeVerification, formulairesDePage, champNumero, soumettreNumero, type Requeteur } from './formulaire';

// Agent #6 — Certification des recruteurs (entreprises).
// Depuis le 21/12/2026 (DT-059), le chemin utilisé est `certifierStructure` (fin du fichier) : IFU
// seul pour une entreprise, agrément et statuts pour une ONG ou une association. Le chemin ci-dessous
// (RCCM + IFU) reste pour les anciennes demandes. À partir de deux documents photographiés
// (extrait RCCM, attestation IFU) et de l'identité du recruteur lue sur sa pièce (#1a) :
//  1. lecture IA de chaque document (tâches « analyse-rccm », « analyse-ifu ») ;
//  2. contrôles par le code : numéro RCCM au format OHADA, pays du registre (qui fixe le palier
//     tarifaire de l'entreprise, jamais l'IP ni le moyen de paiement), même dénomination sur les
//     deux documents et à l'inscription, IFU non radié, recruteur parmi les dirigeants inscrits ;
//  3. statut de l'IFU sur le site officiel du pays (ifu-en-ligne.ts) : lien imprimé sur
//     l'attestation, sinon page de vérification de l'administration fiscale.
// Rien n'est jamais certifié par défaut : panne IA, document peu sûr ou site officiel injoignable
// laissent le dossier « en_attente », comme un pays sans page de vérification en ligne (point 35,
// DT-064). Un écart réel (autre entreprise, recruteur absent des
// dirigeants, faux indices) le rend « a_corriger », avec un motif clair : le recruteur corrige et renvoie ses documents.

const PAYS: PaysCode[] = ['CI', 'SN', 'ML', 'BF', 'NE'];

export interface LectureRccm {
  numero?: string;
  denomination?: string;
  formeJuridique?: string;
  dirigeants: { nom?: string; prenoms?: string }[];
  suspicionFalsification: boolean;
  motif?: string;
}

export interface LectureIfu {
  numero?: string;
  denomination?: string;
  radie: boolean;
  lienVerification?: string;
  suspicionFalsification: boolean;
  motif?: string;
}

export interface IdentiteRecruteur {
  nom: string;
  prenoms: string;
}

export interface DossierEntreprise {
  entrepriseId: string;
  denominationDeclaree: string;
  rccmUrl: string;
  ifuUrl: string;
  recruteur: IdentiteRecruteur;
  /** Pays déclaré à l'inscription (pays tarifaire) : le RCCM doit en être (DT-053). */
  paysDeclare?: string | null;
}

export type TypeStructure = 'sarl_sa' | 'individuelle';

/** Ce qui prouve la décision : confirmation officielle en ligne, ou seulement les documents envoyés. */
export type NiveauPreuve = 'administration_fiscale' | 'registre_commerce' | 'documents';

export interface DecisionCertificationEntreprise {
  statut: 'certifiee' | 'en_attente' | 'a_corriger';
  motifs: string[];
  rccm?: string;
  ifu?: string;
  pays?: PaysCode;
  typeStructure?: TypeStructure;
  signataire?: string;
  ifuStatut?: 'actif' | 'desactive';
  niveauPreuve?: NiveauPreuve;
  /** Statut affiché par le site officiel : pour l'administrateur, jamais montré au recruteur ni aux candidats. */
  statutSite?: StatutSite;
}

function texte(v: unknown, max = 200): string | undefined {
  return typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : undefined;
}

export function interpreterRccm(r: Record<string, unknown>): LectureRccm | null {
  if (r.lisible !== true) return null;
  const dirigeants = Array.isArray(r.dirigeants)
    ? r.dirigeants
        .filter((d): d is Record<string, unknown> => typeof d === 'object' && d !== null)
        .slice(0, 20)
        .map((d) => ({ nom: texte(d.nom), prenoms: texte(d.prenoms) }))
    : [];
  return {
    numero: texte(r.numero, 60),
    denomination: texte(r.denomination),
    formeJuridique: texte(r.formeJuridique, 60),
    dirigeants,
    suspicionFalsification: r.suspicionFalsification === true,
    motif: texte(r.motif),
  };
}

export function interpreterIfu(r: Record<string, unknown>): LectureIfu | null {
  if (r.lisible !== true) return null;
  return {
    numero: texte(r.numero, 40),
    denomination: texte(r.denomination),
    // Même règle que sur les sites officiels (DT-066) : « inactif » ou « suspendu » ne bloque pas.
    radie: typeof r.statut === 'string' && classerStatut(r.statut.slice(0, 200)) === 'fin_activite',
    lienVerification: typeof r.lienVerification === 'string' && /^https:\/\/[^\s]+$/i.test(r.lienVerification.trim())
      ? r.lienVerification.trim().slice(0, 500)
      : undefined,
    suspicionFalsification: r.suspicionFalsification === true,
    motif: texte(r.motif),
  };
}

// Numéro RCCM OHADA : pays, ville, année, lettre de la forme (A personne physique, B personne
// morale…), numéro d'ordre. Ex. « BF-OUA-2019-B-1234 », « CI ABJ 2018 B 12345 », « RB/COT/… » exclu.
export function analyserNumeroRccm(numero: string | undefined): { pays: PaysCode; lettre: string } | null {
  if (!numero) return null;
  const n = numero.toUpperCase().replace(/^RCCM\s*[:.]?\s*/, '');
  const m = /^([A-Z]{2})[\s./-]*([A-Z]{2,4})[\s./-]*(\d{2}(?:\d{2})?)[\s./-]*([A-Z])[\s./-]*(\d{1,7})$/.exec(n.trim());
  if (!m) return null;
  const pays = PAYS.find((p) => p === m[1]);
  return pays ? { pays, lettre: m[4] } : null;
}

/**
 * Pays où l'entreprise donne aussi son numéro au registre officiel des entreprises : exigé là où le
 * site fiscal ne suffit pas (Côte d'Ivoire : test anti-robot ; Niger : décision du fondateur du
 * 25/12/2026, DT-065), facultatif au Burkina Faso (secours si le site des impôts est en panne).
 */
export const NUMERO_REGISTRE: Readonly<Record<string, { obligatoire: boolean; erreur: string }>> = {
  CI: { obligatoire: true, erreur: 'Numéro IDU invalide : recopiez-le comme sur votre document, par exemple CI-2020-0001234 A' },
  NE: { obligatoire: true, erreur: 'Numéro RCCM invalide : recopiez-le comme sur votre extrait, par exemple NE-NIM-01-2021-B12-01234' },
  BF: { obligatoire: false, erreur: 'Numéro RCCM invalide : recopiez-le comme sur votre extrait, par exemple BF-OUA-2019-B-1234, ou laissez vide' },
};

/** Numéro du registre saisi, remis en forme : IDU en Côte d'Ivoire, RCCM ailleurs ; null s'il est faux. */
export function numeroRegistreSaisi(saisie: unknown, pays: string): string | null {
  if (pays !== 'CI') return numeroRccmSaisi(saisie, pays);
  if (typeof saisie !== 'string' || saisie.length > 60) return null;
  const m = /^(?:IDU)?CI(\d{4})(\d{7})([A-Z])$/.exec(saisie.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  return m ? `CI-${m[1]}-${m[2]} ${m[3]}` : null;
}

/** Numéro RCCM saisi, remis en forme (« NE-NIM-01-2021-B12-01617 »), ou null s'il n'est pas du pays. */
export function numeroRccmSaisi(saisie: unknown, pays: string): string | null {
  if (typeof saisie !== 'string' || saisie.length > 60) return null;
  let n = saisie.toUpperCase().replace(/^\s*RCCM[\s:./-]*/, '').trim().replace(/[\s./-]+/g, '-');
  // Le fichier national du Burkina Faso affiche ses numéros sans séparateur : « BFOUA2016M0794 ».
  const colle = pays === 'BF' ? /^(BF)([A-Z]{2,4})(?:(\d{2})(\d{4})([A-Z]\d{2})(\d{5})|(\d{4})([A-Z])(\d{1,7}))$/.exec(n) : null;
  if (colle) n = colle.slice(1).filter(Boolean).join('-');
  const codes = codesRccm(pays);
  return /^[A-Z]{2}-[A-Z]{2,4}(-\d{1,2})?-\d{4}-[A-Z](\d{0,2}-)?\d{1,7}$/.test(n) && codes.some((c) => n.startsWith(`${c}-`)) ? n : null;
}

function jetonsNom(t: string | undefined): string[] {
  return (normaliserTexte((t ?? '').replace(/[-'’.,]/g, ' ')) ?? '').split(' ').filter(Boolean);
}

// Le recruteur doit être l'un des dirigeants inscrits au RCCM : même nom, et son premier prénom
// parmi les prénoms inscrits. Pas d'approximation (casse, accents et tirets ignorés seulement).
export function dirigeantCorrespondant(
  recruteur: IdentiteRecruteur,
  dirigeants: LectureRccm['dirigeants']
): string | undefined {
  const nom = jetonsNom(recruteur.nom).join(' ');
  const premierPrenom = jetonsNom(recruteur.prenoms)[0];
  if (!nom || !premierPrenom) return undefined;
  const trouve = dirigeants.find(
    (d) => jetonsNom(d.nom).join(' ') === nom && jetonsNom(d.prenoms).includes(premierPrenom)
  );
  return trouve ? `${trouve.prenoms ?? ''} ${trouve.nom ?? ''}`.trim() : undefined;
}

export function typeStructure(lettre: string, formeJuridique: string | undefined): TypeStructure {
  if (lettre === 'A') return 'individuelle';
  const f = normaliserTexte(formeJuridique ?? '') ?? '';
  if (/entreprise individuelle|\bei\b|personne physique/.test(f)) return 'individuelle';
  return 'sarl_sa';
}

export function evaluerDossier(
  dossier: Pick<DossierEntreprise, 'denominationDeclaree' | 'recruteur' | 'paysDeclare'>,
  rccm: LectureRccm | null,
  ifu: LectureIfu | null
): DecisionCertificationEntreprise {
  if (!rccm) return { statut: 'a_corriger', motifs: ['Extrait RCCM illisible : reprenez la photo'] };
  if (!ifu) return { statut: 'a_corriger', motifs: ['Attestation IFU illisible : reprenez la photo'] };

  const motifs: string[] = [];
  if (rccm.suspicionFalsification) motifs.push(`Extrait RCCM douteux${rccm.motif ? ` : ${rccm.motif}` : ''}`);
  if (ifu.suspicionFalsification) motifs.push(`Attestation IFU douteuse${ifu.motif ? ` : ${ifu.motif}` : ''}`);

  const numero = analyserNumeroRccm(rccm.numero);
  if (!numero) motifs.push("Numéro RCCM absent ou au format inconnu, ou d'un pays non couvert");
  else if (dossier.paysDeclare && numero.pays !== dossier.paysDeclare) {
    motifs.push(`Le RCCM est enregistré dans un autre pays (${numero.pays}) que le pays déclaré à l'inscription (${dossier.paysDeclare})`);
  }
  if (!ifu.numero) motifs.push("Numéro IFU absent de l'attestation");
  if (ifu.radie) motifs.push("L'attestation indique une fin d'activité (radiation, dissolution, liquidation, fermeture ou cessation)");
  if (!denominationsConcordent(rccm.denomination, ifu.denomination)) {
    motifs.push("La dénomination n'est pas la même sur le RCCM et sur l'attestation IFU");
  } else if (!denominationsConcordent(rccm.denomination, dossier.denominationDeclaree)) {
    motifs.push("La dénomination des documents n'est pas celle déclarée à l'inscription");
  }
  const signataire = dirigeantCorrespondant(dossier.recruteur, rccm.dirigeants);
  if (!signataire) motifs.push("Le recruteur ne figure pas parmi les dirigeants inscrits au RCCM");

  const base = {
    rccm: rccm.numero,
    ifu: ifu.numero,
    pays: numero?.pays,
    typeStructure: numero ? typeStructure(numero.lettre, rccm.formeJuridique) : undefined,
    signataire,
  };
  if (motifs.length > 0) return { statut: 'a_corriger', motifs, ...base };
  return { statut: 'en_attente', motifs: ["Vérification de l'IFU en ligne"], ...base };
}

function lire(
  tache: 'analyse-rccm' | 'analyse-ifu' | 'analyse-structure',
  url: string,
  deps: DependancesRouteurIA
): Promise<Record<string, unknown>> {
  return obtenirResultatTacheIA(
    {
      tache,
      agent: '#6',
      candidatId: null,
      prompt: tache === 'analyse-rccm' ? PROMPT_RCCM : tache === 'analyse-ifu' ? PROMPT_IFU : PROMPT_STRUCTURE,
      contenu: { imageUrl: url },
      suffisant: lisibiliteRenseignee,
    },
    deps
  );
}

export interface DependancesCertificationEntreprise {
  routeur?: DependancesRouteurIA;
  ifuEnLigne?: VerificateurIfuEnLigne;
}

export async function certifierEntreprise(
  dossier: DossierEntreprise,
  deps: DependancesCertificationEntreprise = {}
): Promise<DecisionCertificationEntreprise> {
  const routeur = deps.routeur ?? dependancesRouteurIAParDefaut();
  let rccm: LectureRccm | null;
  let ifu: LectureIfu | null;
  try {
    rccm = interpreterRccm(await lire('analyse-rccm', dossier.rccmUrl, routeur));
    ifu = interpreterIfu(await lire('analyse-ifu', dossier.ifuUrl, routeur));
  } catch (erreur) {
    if (!estAnalyseIAEnAttente(erreur)) throw erreur;
    return { statut: 'en_attente', motifs: ['Lecture des documents indisponible pour le moment, sans pénalité'] };
  }

  const decision = evaluerDossier(dossier, rccm, ifu);
  if (decision.statut !== 'en_attente' || !decision.pays || !decision.ifu) return decision;
  // Ici le numéro RCCM vient de l'extrait lu et contrôlé : il est gardé dans tous les cas.
  return { ...(await appliquerIfuEnLigne(decision, dossier.denominationDeclaree, ifu?.lienVerification, deps, routeur)), rccm: decision.rccm };
}

export interface PersistanceCertificationEntreprise {
  enregistrerVerification: typeof enregistrerVerificationEntreprise;
  commiterTariffCountry: typeof commiterTariffCountryEntrepriseSiAbsent;
}

const persistanceParDefaut: PersistanceCertificationEntreprise = {
  enregistrerVerification: enregistrerVerificationEntreprise,
  commiterTariffCountry: commiterTariffCountryEntrepriseSiAbsent,
};

// Un IFU déjà certifié pour un autre compte est refusé par la base (DT-062) : le dossier est à
// corriger, sans rien dire de l'autre compte. Le numéro refusé n'est pas gardé sur la fiche.
async function enregistrerOuRefuserIfu(
  persistance: PersistanceCertificationEntreprise,
  entrepriseId: string,
  decision: DecisionCertificationEntreprise,
  verification: Parameters<typeof enregistrerVerificationEntreprise>[1]
): Promise<DecisionCertificationEntreprise> {
  try {
    await persistance.enregistrerVerification(entrepriseId, verification);
    return decision;
  } catch (e) {
    if (!(e instanceof IfuDejaUtiliseError)) throw e;
    await persistance.enregistrerVerification(entrepriseId, { certifiee: false });
    return {
      ...decision,
      statut: 'a_corriger',
      motifs: ['Ce numéro IFU ou RCCM est déjà utilisé par un autre compte Elite Job. Si votre entreprise a déjà un compte, connectez-vous avec celui-ci ; sinon contactez le support'],
    };
  }
}

// Certifie puis enregistre le résultat sur la fiche de l'entreprise. Le pays du registre (palier
// tarifaire) n'est écrit qu'une fois l'entreprise certifiée, et une seule fois (trigger de
// verrouillage) : un document refusé ou non encore vérifié ne fige jamais le tarif.
export async function certifierEtEnregistrerEntreprise(
  dossier: DossierEntreprise,
  deps: DependancesCertificationEntreprise & { persistance?: PersistanceCertificationEntreprise } = {}
): Promise<DecisionCertificationEntreprise> {
  const lue = await certifierEntreprise(dossier, deps);
  const persistance = deps.persistance ?? persistanceParDefaut;
  const decision = await enregistrerOuRefuserIfu(persistance, dossier.entrepriseId, lue, {
    rccm: lue.rccm,
    ifu: lue.ifu,
    typeStructure: lue.typeStructure,
    signataire: lue.signataire,
    ifuStatut: lue.ifuStatut,
    certifiee: lue.statut === 'certifiee',
  });
  if (decision.statut === 'certifiee' && decision.pays) {
    await persistance.commiterTariffCountry(dossier.entrepriseId, decision.pays);
  }
  return decision;
}

// ---------------------------------------------------------------------------------------------
// Règles du fondateur du 21/12/2026 (DT-059) : le numéro IFU vérifié sur le site officiel suffit
// à prouver qu'une entreprise existe, le RCCM n'est plus demandé ; une ONG ou une association,
// qui n'a en principe pas d'IFU, fournit son agrément (ou procès-verbal d'ouverture) et ses
// statuts. La personne qui ouvre le compte est vérifiée à part (pièce, WhatsApp, email), avant
// toute demande : le contrôle « parmi les dirigeants du RCCM » disparaît de ce chemin.
// ---------------------------------------------------------------------------------------------

export type TypeOrganisation = 'entreprise' | 'association_ong';

export interface DossierStructure {
  entrepriseId: string;
  denominationDeclaree: string;
  /** Pays déclaré à l'inscription : pays tarifaire et pays où l'IFU est vérifié. */
  paysDeclare: string;
  type: TypeOrganisation;
  ifuUrl?: string | null;
  /** Numéro au registre officiel des entreprises (NUMERO_REGISTRE) : RCCM, ou IDU en Côte d'Ivoire. */
  rccm?: string | null;
  agrementUrl?: string | null;
  statutsUrl?: string | null;
}

export interface LecturePapierStructure {
  typeDocument?: 'agrement' | 'proces_verbal' | 'statuts' | 'autre';
  denomination?: string;
  numero?: string;
  suspicionFalsification: boolean;
  motif?: string;
}

export function interpreterPapierStructure(r: Record<string, unknown>): LecturePapierStructure | null {
  if (r.lisible !== true) return null;
  const types = ['agrement', 'proces_verbal', 'statuts', 'autre'] as const;
  return {
    typeDocument: types.find((t) => t === r.typeDocument),
    denomination: texte(r.denomination),
    numero: texte(r.numero, 60),
    suspicionFalsification: r.suspicionFalsification === true,
    motif: texte(r.motif),
  };
}

export function evaluerIfuSeul(
  dossier: Pick<DossierStructure, 'denominationDeclaree' | 'paysDeclare'>,
  ifu: LectureIfu | null
): DecisionCertificationEntreprise {
  if (!ifu) return { statut: 'a_corriger', motifs: ['Attestation IFU illisible : reprenez la photo'] };
  const pays = PAYS.find((p) => p === dossier.paysDeclare);
  const motifs: string[] = [];
  if (!pays) motifs.push("Pays de l'entreprise non couvert");
  if (ifu.suspicionFalsification) motifs.push(`Attestation IFU douteuse${ifu.motif ? ` : ${ifu.motif}` : ''}`);
  if (!ifu.numero) motifs.push("Numéro IFU absent de l'attestation");
  if (ifu.radie) motifs.push("L'attestation indique une fin d'activité (radiation, dissolution, liquidation, fermeture ou cessation)");
  if (!denominationsConcordent(ifu.denomination, dossier.denominationDeclaree)) {
    motifs.push("La dénomination de l'attestation IFU n'est pas celle déclarée à l'inscription");
  }
  const base = { ifu: ifu.numero && numeroFiscal(ifu.numero, dossier.paysDeclare), pays };
  if (motifs.length > 0) return { statut: 'a_corriger', motifs, ...base };
  return { statut: 'en_attente', motifs: ["Vérification de l'IFU en ligne"], ...base };
}

// Le nom d'une organisation se compare sans les mots « association », « ONG », « organisation
// non gouvernementale » (souvent omis à l'inscription), en plus de ce qu'ignore la comparaison
// des dénominations d'entreprise.
export function nomsOrganisationConcordent(a: string | undefined, b: string | undefined): boolean {
  const sans = (t: string | undefined) =>
    (t ?? '').replace(/\b(organisation non gouvernementale|association|ong)\b/giu, ' ');
  return denominationsConcordent(a, b) || denominationsConcordent(sans(a), sans(b));
}

export function evaluerPapiersAssociation(
  dossier: Pick<DossierStructure, 'denominationDeclaree' | 'paysDeclare'>,
  agrement: LecturePapierStructure | null,
  statuts: LecturePapierStructure | null
): DecisionCertificationEntreprise {
  if (!agrement) return { statut: 'a_corriger', motifs: ["Agrément ou procès-verbal illisible : reprenez la photo"] };
  if (!statuts) return { statut: 'a_corriger', motifs: ['Statuts illisibles : reprenez la photo'] };
  const pays = PAYS.find((p) => p === dossier.paysDeclare);
  const motifs: string[] = [];
  if (!pays) motifs.push("Pays de l'organisation non couvert");
  if (agrement.suspicionFalsification) motifs.push(`Agrément douteux${agrement.motif ? ` : ${agrement.motif}` : ''}`);
  if (statuts.suspicionFalsification) motifs.push(`Statuts douteux${statuts.motif ? ` : ${statuts.motif}` : ''}`);
  if (agrement.typeDocument !== 'agrement' && agrement.typeDocument !== 'proces_verbal') {
    motifs.push("Le premier document n'est ni un agrément ni un procès-verbal d'ouverture");
  }
  if (statuts.typeDocument !== 'statuts') motifs.push("Le second document n'est pas les statuts de l'organisation");
  if (!nomsOrganisationConcordent(agrement.denomination, statuts.denomination)) {
    motifs.push("Le nom de l'organisation n'est pas le même sur l'agrément et sur les statuts");
  } else if (!nomsOrganisationConcordent(agrement.denomination, dossier.denominationDeclaree)) {
    motifs.push("Le nom des documents n'est pas celui déclaré à l'inscription");
  }
  if (motifs.length > 0) return { statut: 'a_corriger', motifs, pays };
  return {
    statut: 'certifiee',
    motifs: ["Documents contrôlés seulement (agrément et statuts)"],
    niveauPreuve: 'documents',
    pays,
  };
}

export async function certifierStructure(
  dossier: DossierStructure,
  deps: DependancesCertificationEntreprise = {}
): Promise<DecisionCertificationEntreprise> {
  const routeur = deps.routeur ?? dependancesRouteurIAParDefaut();
  if (dossier.type === 'association_ong') {
    if (!dossier.agrementUrl || !dossier.statutsUrl) {
      return { statut: 'a_corriger', motifs: ['Agrément et statuts obligatoires'] };
    }
    try {
      const agrement = interpreterPapierStructure(await lire('analyse-structure', dossier.agrementUrl, routeur));
      const statuts = interpreterPapierStructure(await lire('analyse-structure', dossier.statutsUrl, routeur));
      return evaluerPapiersAssociation(dossier, agrement, statuts);
    } catch (erreur) {
      if (!estAnalyseIAEnAttente(erreur)) throw erreur;
      return { statut: 'en_attente', motifs: ['Lecture des documents indisponible pour le moment, sans pénalité'] };
    }
  }

  if (!dossier.ifuUrl) return { statut: 'a_corriger', motifs: ['Attestation IFU manquante'] };
  let ifu: LectureIfu | null;
  try {
    ifu = interpreterIfu(await lire('analyse-ifu', dossier.ifuUrl, routeur));
  } catch (erreur) {
    if (!estAnalyseIAEnAttente(erreur)) throw erreur;
    return { statut: 'en_attente', motifs: ['Lecture des documents indisponible pour le moment, sans pénalité'] };
  }
  const decision = evaluerIfuSeul(dossier, ifu);
  if (decision.statut !== 'en_attente' || !decision.pays || !decision.ifu) return decision;
  const avecRccm = dossier.rccm ? { ...decision, rccm: dossier.rccm } : decision;
  return appliquerIfuEnLigne(avecRccm, dossier.denominationDeclaree, ifu?.lienVerification, deps, routeur);
}

const numeroNomme = (d: DecisionCertificationEntreprise) =>
  (d.rccm ? estNumeroIdu(d.rccm) : d.pays === 'CI') ? 'IDU' : 'RCCM';

async function appliquerIfuEnLigne(
  decision: DecisionCertificationEntreprise,
  denomination: string,
  lienVerification: string | undefined,
  deps: DependancesCertificationEntreprise,
  routeur: DependancesRouteurIA
): Promise<DecisionCertificationEntreprise> {
  if (!decision.pays || !decision.ifu) return decision;
  const { statut: enLigne, statutSite, registreConfirme } = await (deps.ifuEnLigne ?? creerVerificateurIfuOfficiel({ routeur })).verifier(decision.pays, decision.ifu, {
    denomination,
    lienVerification,
    rccm: decision.rccm,
  });
  return {
    ...deciderDepuisSite(decision, enLigne),
    ...(statutSite ? { statutSite } : {}),
    // Numéro du registre que rien n'a confirmé : le garder le réserverait à ce compte (un numéro
    // certifié = un seul compte) et le refuserait à son vrai titulaire.
    ...(enLigne === 'actif' && !registreConfirme ? { rccm: undefined } : {}),
  };
}

function deciderDepuisSite(decision: DecisionCertificationEntreprise, enLigne: StatutIfuEnLigne): DecisionCertificationEntreprise {
  if (enLigne === 'desactive') {
    return {
      ...decision,
      statut: 'a_corriger',
      ifuStatut: 'desactive',
      motifs: ["Le site officiel indique que l'entreprise a cessé d'exister ou d'exercer (radiation, dissolution, liquidation, fermeture ou cessation)"],
    };
  }
  if (enLigne === 'non_confirme') {
    return {
      ...decision,
      statut: 'en_attente',
      niveauPreuve: 'documents',
      motifs: [
        "Le numéro IFU n'a pas été confirmé sur le site officiel de l'administration fiscale pour cette entreprise : " +
          'vérifiez le numéro et le nom déclaré, puis renvoyez votre demande',
      ],
    };
  }
  if (enLigne === 'actif') {
    return {
      ...decision,
      statut: 'certifiee',
      ifuStatut: 'actif',
      niveauPreuve: 'administration_fiscale',
      motifs: ["Confirmé par l'administration fiscale (site officiel)"],
    };
  }
  if (enLigne === 'registre_actif') {
    return {
      ...decision,
      statut: 'certifiee',
      // Efface une fin d'activité notée par une demande précédente : la révélation l'exige.
      ifuStatut: 'actif',
      niveauPreuve: 'registre_commerce',
      motifs: [`Numéro ${numeroNomme(decision)} confirmé par le registre officiel des entreprises ; numéro fiscal contrôlé sur l'attestation`],
    };
  }
  if (enLigne === 'registre_introuvable' || enLigne === 'rccm_manquant') {
    return {
      ...decision,
      statut: 'en_attente',
      niveauPreuve: 'documents',
      motifs: [
        enLigne === 'rccm_manquant'
          ? `Donnez votre numéro ${numeroNomme(decision)} : il doit être confirmé par le registre officiel des entreprises`
          : `Le registre officiel des entreprises ne confirme pas ce numéro ${numeroNomme(decision)} pour votre entreprise. Vérifiez le numéro et le nom déclaré, puis renvoyez votre demande`,
      ],
    };
  }
  // Ni confirmé ni infirmé : page illisible, incomplète, injoignable, ou pays sans service en ligne.
  return {
    ...decision,
    statut: 'en_attente',
    niveauPreuve: 'documents',
    motifs: [
      enLigne === 'sans_service'
        ? 'Documents contrôlés, confirmation officielle en attente : aucun site officiel de vérification trouvé pour ce pays'
        : "Documents contrôlés, confirmation officielle en attente : le site officiel n'a pas donné de preuve suffisante. Vous pourrez relancer la vérification plus tard",
    ],
  };
}

// Certifie la structure puis enregistre le résultat sur sa fiche (le pays tarifaire est celui
// déclaré à l'inscription, DT-053 ; écrit une seule fois si absent).
export async function certifierEtEnregistrerStructure(
  dossier: DossierStructure,
  deps: DependancesCertificationEntreprise & { persistance?: PersistanceCertificationEntreprise } = {}
): Promise<DecisionCertificationEntreprise> {
  const lue = await certifierStructure(dossier, deps);
  const persistance = deps.persistance ?? persistanceParDefaut;
  const decision = await enregistrerOuRefuserIfu(persistance, dossier.entrepriseId, lue, {
    ifu: lue.ifu,
    ...(lue.rccm ? { rccm: lue.rccm } : {}),
    ifuStatut: lue.ifuStatut,
    certifiee: lue.statut === 'certifiee',
  });
  if (decision.statut === 'certifiee' && decision.pays) {
    await persistance.commiterTariffCountry(dossier.entrepriseId, decision.pays);
  }
  return decision;
}

export {
  envoyerCodeTelephoneResponsable,
  confirmerCodeTelephoneResponsable,
  verifierEtEnregistrerPieceResponsable,
  type ResultatPieceResponsable,
  CodeResponsableInvalideError,
  TAILLE_CODE_RESPONSABLE,
  DUREE_CODE_RESPONSABLE_SECONDES,
  type DependancesCodeResponsable,
} from './responsable';
