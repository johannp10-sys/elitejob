import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  lisibiliteRenseignee,
  obtenirResultatTacheIA,
  PROMPT_IFU,
  PROMPT_RCCM,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import {
  commiterTariffCountryEntrepriseSiAbsent,
  enregistrerVerificationEntreprise,
} from '../../transversal/agent-21-supabase';
import { normaliserTexte } from '../../../shared/normalisation';
import type { PaysCode } from '../../../shared/types';
import {
  creerVerificateurIfuOfficiel,
  denominationsConcordent,
  type VerificateurIfuEnLigne,
} from './ifu-en-ligne';

export {
  creerVerificateurIfuOfficiel,
  chercherPageVerification,
  denominationsConcordent,
  domaineGouvernemental,
  verificateurIfuNonBranche,
  type ContexteIfu,
  type StatutIfuEnLigne,
  type VerificateurIfuEnLigne,
} from './ifu-en-ligne';
export { formulaireDeVerification, formulairesDePage, champNumero, soumettreNumero, type Requeteur } from './formulaire';

// Agent #6 — Certification des recruteurs (entreprises). À partir de deux documents photographiés
// (extrait RCCM, attestation IFU) et de l'identité du recruteur lue sur sa pièce (#1a) :
//  1. lecture IA de chaque document (tâches « analyse-rccm », « analyse-ifu ») ;
//  2. contrôles par le code : numéro RCCM au format OHADA, pays du registre (qui fixe le palier
//     tarifaire de l'entreprise, jamais l'IP ni le moyen de paiement), même dénomination sur les
//     deux documents et à l'inscription, IFU non radié, recruteur parmi les dirigeants inscrits ;
//  3. statut de l'IFU sur le site officiel du pays (ifu-en-ligne.ts) : lien imprimé sur
//     l'attestation, sinon page de vérification de l'administration fiscale.
// Rien n'est jamais certifié par défaut : panne IA, document peu sûr ou site officiel injoignable
// laissent le dossier « en_attente ». Seul un pays sans aucune page de vérification en ligne
// trouvée est certifié sur pièces, avec revérification chaque mois. Un écart réel (autre entreprise, recruteur absent des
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

export interface DecisionCertificationEntreprise {
  statut: 'certifiee' | 'en_attente' | 'a_corriger';
  motifs: string[];
  rccm?: string;
  ifu?: string;
  pays?: PaysCode;
  typeStructure?: TypeStructure;
  signataire?: string;
  ifuStatut?: 'actif' | 'desactive';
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
    radie: r.radie === true,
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
  if (ifu.radie) motifs.push("L'attestation indique un IFU radié ou suspendu");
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
  tache: 'analyse-rccm' | 'analyse-ifu',
  url: string,
  deps: DependancesRouteurIA
): Promise<Record<string, unknown>> {
  return obtenirResultatTacheIA(
    {
      tache,
      agent: '#6',
      candidatId: null,
      prompt: tache === 'analyse-rccm' ? PROMPT_RCCM : PROMPT_IFU,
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

  const enLigne = await (deps.ifuEnLigne ?? creerVerificateurIfuOfficiel({ routeur })).verifier(decision.pays, decision.ifu, {
    denomination: dossier.denominationDeclaree,
    lienVerification: ifu?.lienVerification,
  });
  if (enLigne === 'desactive') {
    return { ...decision, statut: 'a_corriger', ifuStatut: 'desactive', motifs: ["L'IFU est désactivé auprès de l'administration fiscale"] };
  }
  if (enLigne === 'non_confirme') {
    return {
      ...decision,
      statut: 'a_corriger',
      motifs: [
        "Le numéro IFU n'a pas été confirmé sur le site officiel de l'administration fiscale pour cette entreprise : " +
          "vérifiez le numéro, ou envoyez l'attestation délivrée en ligne avec sa référence de vérification",
      ],
    };
  }
  if (enLigne === 'actif') return { ...decision, statut: 'certifiee', ifuStatut: 'actif', motifs: [] };
  if (enLigne === 'sans_service') {
    return {
      ...decision,
      statut: 'certifiee',
      motifs: ["IFU contrôlé sur document : aucune vérification officielle en ligne trouvée pour ce pays, nouvelle vérification chaque mois"],
    };
  }
  return decision;
}

export interface PersistanceCertificationEntreprise {
  enregistrerVerification: typeof enregistrerVerificationEntreprise;
  commiterTariffCountry: typeof commiterTariffCountryEntrepriseSiAbsent;
}

const persistanceParDefaut: PersistanceCertificationEntreprise = {
  enregistrerVerification: enregistrerVerificationEntreprise,
  commiterTariffCountry: commiterTariffCountryEntrepriseSiAbsent,
};

// Certifie puis enregistre le résultat sur la fiche de l'entreprise. Le pays du registre (palier
// tarifaire) n'est écrit qu'une fois l'entreprise certifiée, et une seule fois (trigger de
// verrouillage) : un document refusé ou non encore vérifié ne fige jamais le tarif.
export async function certifierEtEnregistrerEntreprise(
  dossier: DossierEntreprise,
  deps: DependancesCertificationEntreprise & { persistance?: PersistanceCertificationEntreprise } = {}
): Promise<DecisionCertificationEntreprise> {
  const decision = await certifierEntreprise(dossier, deps);
  const persistance = deps.persistance ?? persistanceParDefaut;
  await persistance.enregistrerVerification(dossier.entrepriseId, {
    rccm: decision.rccm,
    ifu: decision.ifu,
    typeStructure: decision.typeStructure,
    signataire: decision.signataire,
    ifuStatut: decision.ifuStatut,
    certifiee: decision.statut === 'certifiee',
  });
  if (decision.statut === 'certifiee' && decision.pays) {
    await persistance.commiterTariffCountry(dossier.entrepriseId, decision.pays);
  }
  return decision;
}
