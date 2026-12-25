import { randomInt } from 'node:crypto';
import {
  candidatDeLaPiece,
  cheminPieceValide,
  creerAnalyseMultiCv,
  donnerAvis,
  lireAnalyseMultiCv,
  lireAvisPublies,
  lireMonAvis,
  PieceRefuseeError,
  preparerDepotPiece,
  candidatVisible,
  commandeDuCompte,
  creerCompteCandidat,
  creerCompteRecruteur,
  demanderCodeConnexion,
  entrepriseDuRecruteur,
  lireEspaceCandidat,
  lireEspaceRecruteur,
  certificationEntreprisePayee,
  lireOffresPourCandidat,
  lireOffresPubliques,
  lireReferentielOffres,
  lireVersionCguEnVigueur,
  offreDuRecruteur,
  publierOffreRecruteur,
  revelerProfilQuota,
  verifierCodeConnexion,
  type Espace,
  type Facture,
  type FormatPiece,
  type PalierPays,
  type InscriptionCandidat,
  type PublicCgu,
  lireTexteCgu,
  lireTexteCguEnVigueur,
  lireHistoriqueRecruteur,
  ouvrirDemandeCertificationStructure,
  stockagePiecesSupabase,
  type StockagePieces,
  type TypeOrganisation,
  modifierProfilRecruteur,
  commandesNonLivrees,
  demanderChangementEmailRecruteur,
  confirmerChangementEmailRecruteur,
  deciderDemandeCertification,
  noterStatutSiteDemande,
  commiterTariffCountryEntrepriseSiAbsent,
  DemandeDepasseeError,
  enregistrerVerificationDemande,
  lirePieceDeposee,
  type TypeHistoriqueRecruteur,
  preparerReprisePaiement,
  dernierCvCandidat,
  lireDocumentCandidat,
  type ModificationProfilRecruteur,
  lireMessagesCandidat,
  marquerMessageLu,
} from '../agents/transversal/agent-21-supabase';
import {
  certifierEtEnregistrerStructure,
  numeroRegistreSaisi,
  NUMERO_REGISTRE,
  CodeResponsableInvalideError,
  confirmerCodeTelephoneResponsable,
  envoyerCodeTelephoneResponsable,
  verifierEtEnregistrerPieceResponsable,
  type ResultatPieceResponsable,
  type DecisionCertificationEntreprise,
} from '../agents/verification/agent-6-certif-recruteur';
import {
  creerLecteurPieceIdentiteIA,
  validerImages,
  type DossierPieceIdentite,
} from '../agents/certification/agent-1a-capture-identite';
import {
  AgregateurNonConfigure,
  CommandeDejaReglee,
  OuvertureEnCours,
  PageOuverteAutreMontant,
  StatutIndisponible,
  agregateursDuServeur,
  ouvrirPaiement,
  preparerFacture,
  type DependancesPaiement,
  relancerStatut,
} from '../agents/transversal/agent-17-paiement';
import { depotPaiementsServeur } from '../agents/transversal/agent-17-paiement/depot-serveur';
import { notifierChangementEmailRecruteur, notifierCodeConnexion, type NotificationChangementEmail, type NotificationCodeConnexion } from '../agents/communication/agent-16-notification';
import { enregistrerReaction, recommanderCandidats } from '../agents/matching/agent-12-recommandation-candidats';
import { redigerDocument } from '../agents/communication/agent-15-redaction';
import { statistiquesCandidat } from '../agents/transversal/agent-18-analytics';
import { diagnosticCvGratuit } from '../agents/analyse-cv/agent-8-analyse-cv';
import {
  analyserLotMultiCv,
  AnalyseNonPreteError,
  CV_PAR_ENVOI_MAX,
  CV_PAR_LOT_MAX,
  preparerEnvoisMultiCv,
} from '../agents/analyse-cv/analyse-multi-cv';
import { conseillerEntretien } from '../agents/pack-rh/agent-26a-conseils';
import {
  demarrerSimulation,
  evaluerSimulation,
  repondreQuestion as repondreQuestionSimulation,
} from '../agents/pack-rh/agent-26b-simulation';
import type { PosteVise } from '../agents/pack-rh/poste';
import { repondreCandidat, repondreVisiteur } from '../agents/communication/agent-13-aide-candidats';
import { repondreRecruteur } from '../agents/communication/agent-14-aide-recruteurs';
import { creerFiltreCommentaireAntiFraude } from '../agents/verification/agent-7-anti-fraude';
import { documentPourLecture } from '../agents/certification/documents';
import {
  CodeInvalideOuExpireError,
  CodeTropRapprocheError,
  ContactInvalideError,
  TelephoneOuEmailDejaUtiliseError,
  confirmerCodeContact,
  confirmerLienEmail,
  demarrerChangementContact,
  type CanalContact,
  confirmerCodeTelephone,
  envoyerCodeTelephoneInscrit,
  TelephoneDejaVerifieError,
} from '../agents/certification/agent-1-identite';
import type { TypeReaction } from '../shared/types';
import { urlPubliqueElitejob } from '../shared/configuration';
import { empreinteCode, JetonInvalideError, signerJeton, verifierJeton } from '../shared/jetons';
import { imageCapturee, lienDepotPieces } from './depot-pieces';
import { avecCors, json } from './http';

// Espaces candidat et recruteur (DT-040), appelés par web/connexion.html, web/inscription-*.html
// et web/espace-*.html.
//  * Connexion sans mot de passe : un code de 6 chiffres envoyé par email (Brevo, #16), valable
//    10 minutes, 5 essais, 5 codes par heure au plus ; la base ne garde que son empreinte (HMAC).
//    La réponse est la même que l'adresse existe ou non.
//  * Après le code : un jeton de session signé de 12 heures (Authorization: Bearer <jeton>).
//  * Le recruteur ne voit un candidat que s'il est visible (Or ou Diamant validé) et anonymisé
//    (#12) ; son identité n'apparaît qu'après révélation (quota d'abonnement, sinon paiement #17).
//  * Les prix viennent de la grille (base) ; la facture est calculée par la base (#17).

export const DUREE_CODE_MINUTES = 10;
export const DUREE_SESSION_HEURES = 12;
const TAILLE_MAX_REQUETE = 256 * 1024;
const LONGUEUR_COMMENTAIRE_MAX = 1000;
const LONGUEUR_QUESTION_AIDE_MAX = 500;
const LONGUEUR_REPONSE_SIMULATION_MAX = 4000;
const FORMATS_CV: FormatPiece[] = ['pdf', 'docx'];

// S1 (DT-049) : la correction de CV par la plateforme n'est pas commandable tant qu'elle n'est
// pas livrée (la base la refuse aussi).
const PRODUITS_CANDIDAT = [
  'bronze', 'argent', 'or', 'diamant', 'cv_personnalise', 'lettre_motivation',
  'mail_recruteur', 'pack_complet', 'simulation_entretien',
];
const PRODUITS_RECRUTEUR = [
  'certif_entreprise', 'revelation_profil', 'abonnement_bronze', 'abonnement_argent', 'abonnement_or',
  'abonnement_diamant', 'abonnement_platinium',
];
// Palier tarifaire d'un pays (même découpage que la grille) : pour afficher le bon prix dans l'aide.
const PAYS_PALIER_1 = ['CI', 'SN'];
const TYPES_REACTION: TypeReaction[] = ['vue', 'like', 'favori', 'commentaire'];

/** Accès base utilisés par les espaces (Agent #21 en production, simulés en test). */
export interface BaseEspaces {
  commandesNonLivrees: typeof commandesNonLivrees;
  modifierProfilRecruteur: typeof modifierProfilRecruteur;
  demanderChangementEmailRecruteur: typeof demanderChangementEmailRecruteur;
  confirmerChangementEmailRecruteur: typeof confirmerChangementEmailRecruteur;
  demanderCodeConnexion: typeof demanderCodeConnexion;
  verifierCodeConnexion: typeof verifierCodeConnexion;
  lireVersionCguEnVigueur: typeof lireVersionCguEnVigueur;
  lireTexteCgu: typeof lireTexteCgu;
  lireTexteCguEnVigueur: typeof lireTexteCguEnVigueur;
  creerCompteCandidat: typeof creerCompteCandidat;
  creerCompteRecruteur: typeof creerCompteRecruteur;
  lireEspaceCandidat: typeof lireEspaceCandidat;
  lireEspaceRecruteur: typeof lireEspaceRecruteur;
  certificationEntreprisePayee: typeof certificationEntreprisePayee;
  lireOffresPourCandidat: typeof lireOffresPourCandidat;
  lireReferentielOffres: typeof lireReferentielOffres;
  lireOffresPubliques: typeof lireOffresPubliques;
  entrepriseDuRecruteur: typeof entrepriseDuRecruteur;
  offreDuRecruteur: typeof offreDuRecruteur;
  candidatVisible: typeof candidatVisible;
  publierOffreRecruteur: typeof publierOffreRecruteur;
  revelerProfilQuota: typeof revelerProfilQuota;
  commandeDuCompte: typeof commandeDuCompte;
  preparerReprisePaiement: typeof preparerReprisePaiement;
  dernierCvCandidat: typeof dernierCvCandidat;
  lireDocumentCandidat: typeof lireDocumentCandidat;
}

const baseParDefaut: BaseEspaces = {
  commandesNonLivrees,
  modifierProfilRecruteur,
  demanderChangementEmailRecruteur,
  confirmerChangementEmailRecruteur,
  demanderCodeConnexion,
  verifierCodeConnexion,
  lireVersionCguEnVigueur,
  lireTexteCgu,
  lireTexteCguEnVigueur,
  creerCompteCandidat,
  creerCompteRecruteur,
  lireEspaceCandidat,
  lireEspaceRecruteur,
  certificationEntreprisePayee,
  lireOffresPourCandidat,
  lireReferentielOffres,
  lireOffresPubliques,
  entrepriseDuRecruteur,
  offreDuRecruteur,
  candidatVisible,
  publierOffreRecruteur,
  revelerProfilQuota,
  commandeDuCompte,
  preparerReprisePaiement,
  dernierCvCandidat,
  lireDocumentCandidat,
};

// Agrégateurs réels réglés sur ce serveur (PayDunya, choisi le 18/12/2026) : branchés seulement
// si leurs clés sont définies ; sinon le paiement répond « pas encore ouvert ».
const paiementParDefaut: DependancesPaiement = {
  depot: depotPaiementsServeur,
  agregateurs: agregateursDuServeur(),
};

/** Services des agents appelés par les espaces (réels en production, simulés en test). */
export interface ServicesEspaces {
  diagnostic: typeof diagnosticCvGratuit;
  conseils: typeof conseillerEntretien;
  demarrerSimulation: typeof demarrerSimulation;
  repondreSimulation: typeof repondreQuestionSimulation;
  reprendreSimulation: typeof evaluerSimulation;
  aideCandidat: typeof repondreCandidat;
  aideRecruteur: typeof repondreRecruteur;
  aideVisiteur: typeof repondreVisiteur;
  filtrerAvis: (texte: string) => Promise<{ statut: 'ok' | 'bloque' | 'en_attente_validation' }>;
  donnerAvis: typeof donnerAvis;
  lireMonAvis: typeof lireMonAvis;
  lireAvisPublies: typeof lireAvisPublies;
  preparerDepotCv: (candidatId: string, format: FormatPiece) => ReturnType<typeof preparerDepotPiece>;
  documentCv: (chemin: string) => ReturnType<typeof documentPourLecture>;
  creerAnalyse: typeof creerAnalyseMultiCv;
  lireAnalyse: typeof lireAnalyseMultiCv;
  preparerEnvoisAnalyse: typeof preparerEnvoisMultiCv;
  analyserLot: typeof analyserLotMultiCv;
  envoyerCodeTelephone: (candidatId: string) => Promise<void>;
  confirmerTelephone: (candidatId: string, code: string) => Promise<void>;
  /** Changement de contact du candidat (DT-054) : code ou lien envoyé au NOUVEAU contact. */
  changerContact: (candidatId: string, canal: CanalContact, valeur: string) => Promise<void>;
  confirmerContact: (candidatId: string, canal: 'telephone' | 'whatsapp', code: string) => Promise<void>;
  confirmerEmail: (jeton: string) => Promise<void>;
  preparerDepotEntreprise: (entrepriseId: string, type: PieceStructure, format: FormatPiece) => ReturnType<typeof preparerDepotPiece>;
  certifierEntreprise: (input: DemandeCertificationEntreprise) => Promise<DecisionCertificationEntreprise>;
  /** Responsable du compte recruteur (DT-059) : code WhatsApp, puis pièce d'identité. */
  envoyerCodeResponsable: (recruteurId: string) => Promise<void>;
  confirmerCodeResponsable: (recruteurId: string, code: string) => Promise<void>;
  preparerDepotResponsable: (recruteurId: string, type: PieceResponsable, format: FormatPiece) => ReturnType<typeof preparerDepotPiece>;
  verifierPieceResponsable: (input: PieceResponsableSoumise) => Promise<ResultatPieceResponsable>;
  historiqueRecruteur: typeof lireHistoriqueRecruteur;
  rediger: typeof redigerDocument;
  /** Messagerie interne du candidat (A5, contrôle des agents du 20/12/2026). */
  lireMessages: typeof lireMessagesCandidat;
  marquerMessageLu: typeof marquerMessageLu;
}

type PieceStructure = 'ifu' | 'agrement' | 'statuts';
type PieceResponsable = 'responsable_cni_recto' | 'responsable_cni_verso' | 'responsable_passeport';

/** Demande de certification de la structure (DT-059) : IFU pour une entreprise, agrément et statuts pour une ONG. */
export interface DemandeCertificationEntreprise {
  entrepriseId: string;
  recruteurId: string;
  denomination: string;
  type: TypeOrganisation;
  cheminIfu: string | null;
  cheminAgrement: string | null;
  cheminStatuts: string | null;
  /** Pays déclaré à l'inscription (DT-053) : pays tarifaire et pays où l'IFU est vérifié. */
  paysDeclare: string;
  /** Numéro RCCM, dans les pays vérifiés au registre du commerce ; null ailleurs. */
  rccm: string | null;
}

export interface PieceResponsableSoumise {
  recruteurId: string;
  declare: { nom: string; prenoms: string };
  dossier: DossierPieceIdentite;
}

/** Dépendances de la certification d'entreprise : stockage des pièces et lecture par l'Agent #6. */
export interface DependancesCertificationEspace {
  lirePiece?: (input: { candidatId: string; type: PieceStructure; chemin: string }) => Promise<unknown>;
  documentPourLecture?: (d: { chemin: string; type: PieceStructure }) => Promise<{ url: string }>;
  certification?: Parameters<typeof certifierEtEnregistrerStructure>[1];
  ouvrirDemande?: typeof ouvrirDemandeCertificationStructure;
  deciderDemande?: typeof deciderDemandeCertification;
  noterStatutSite?: typeof noterStatutSiteDemande;
}

/**
 * Certification de la structure depuis l'espace (R1, DT-047 ; pièces selon DT-059) : pièces relues
 * dans l'espace privé, demande ouverte (la base exige le paiement et le responsable vérifié),
 * lecture par l'Agent #6, décision enregistrée. Une panne laisse la demande « en attente », sans
 * pénalité. Les dépendances servent aux tests ; par défaut, tout est réel.
 */
export function creerCertificationEntreprise(
  deps: DependancesCertificationEspace = {}
): (d: DemandeCertificationEntreprise) => Promise<DecisionCertificationEntreprise> {
  const lirePiece = deps.lirePiece ?? lirePieceDeposee;
  const lirePourIa = deps.documentPourLecture ?? documentPourLecture;
  const ouvrir = deps.ouvrirDemande ?? ouvrirDemandeCertificationStructure;
  const decider = deps.deciderDemande ?? deciderDemandeCertification;
  const noterStatut = deps.noterStatutSite ?? noterStatutSiteDemande;
  return async function certifierEntrepriseDepuisEspace(d: DemandeCertificationEntreprise): Promise<DecisionCertificationEntreprise> {
    const pieces: [PieceStructure, string][] = d.type === 'entreprise'
      ? [['ifu', d.cheminIfu ?? '']]
      : [['agrement', d.cheminAgrement ?? ''], ['statuts', d.cheminStatuts ?? '']];
    for (const [type, chemin] of pieces) await lirePiece({ candidatId: d.entrepriseId, type, chemin });
    const demande = await ouvrir({
      entrepriseId: d.entrepriseId,
      recruteurId: d.recruteurId,
      type: d.type,
      cheminIfu: d.type === 'entreprise' ? d.cheminIfu : null,
      cheminAgrement: d.type === 'association_ong' ? d.cheminAgrement : null,
      cheminStatuts: d.type === 'association_ong' ? d.cheminStatuts : null,
    });
    let decision: DecisionCertificationEntreprise;
    try {
      const urls = await Promise.all(pieces.map(([type, chemin]) => lirePourIa({ chemin, type })));
      decision = await certifierEtEnregistrerStructure({
        entrepriseId: d.entrepriseId,
        denominationDeclaree: d.denomination,
        paysDeclare: d.paysDeclare,
        type: d.type,
        ifuUrl: d.type === 'entreprise' ? urls[0].url : null,
        rccm: d.rccm,
        agrementUrl: d.type === 'association_ong' ? urls[0].url : null,
        statutsUrl: d.type === 'association_ong' ? urls[1].url : null,
      }, {
        // Point 36 : le résultat n'est écrit que s'il porte encore sur la dernière demande et l'état courant.
        persistance: {
          enregistrerVerification: (_entreprise, v) =>
            enregistrerVerificationDemande(demande, { denomination: d.denomination, pays: d.paysDeclare }, v),
          commiterTariffCountry: commiterTariffCountryEntrepriseSiAbsent,
        },
        ...deps.certification,
      });
    } catch (e) {
      if (e instanceof DemandeDepasseeError) {
        const motifs = ["Une nouvelle demande a été envoyée ou vos informations ont changé pendant la vérification : rien n'a été validé pour cette demande"];
        await decider(demande, 'en_attente', motifs);
        return { statut: 'en_attente', motifs };
      }
      await decider(demande, 'en_attente', ['Vérification momentanément impossible : elle sera reprise sans nouvel envoi de votre part']);
      throw e;
    }
    if (decision.statutSite) {
      try {
        await noterStatut(demande, decision.statutSite);
      } catch {
        // Information pour l'administrateur seulement : la décision ne doit pas en dépendre.
        console.error('[espaces] statut affiché par le site officiel non enregistré');
      }
    }
    await decider(demande, decision.statut, decision.motifs);
    return decision;
  };
}

const servicesParDefaut: ServicesEspaces = {
  diagnostic: (c, d, o) => diagnosticCvGratuit(c, d, o),
  conseils: (c, p, o) => conseillerEntretien(c, p, o),
  demarrerSimulation: (d, o) => demarrerSimulation(d, o),
  repondreSimulation: (id, c, r, o) => repondreQuestionSimulation(id, c, r, o),
  reprendreSimulation: (id, c, o) => evaluerSimulation(id, c, o),
  aideCandidat: (q, p, o) => repondreCandidat(q, p, o),
  aideRecruteur: (q, p, o) => repondreRecruteur(q, p, o),
  aideVisiteur: (q, o) => repondreVisiteur(q, o),
  filtrerAvis: (t) => creerFiltreCommentaireAntiFraude().filtrer(t),
  donnerAvis,
  lireMonAvis,
  lireAvisPublies,
  preparerDepotCv: (candidatId, format) => preparerDepotPiece({ candidatId, type: 'cv', format }),
  documentCv: (chemin) => documentPourLecture({ chemin, type: 'cv' }),
  creerAnalyse: creerAnalyseMultiCv,
  lireAnalyse: lireAnalyseMultiCv,
  preparerEnvoisAnalyse: (a, f, st) => preparerEnvoisMultiCv(a, f, st),
  analyserLot: (a, l, d) => analyserLotMultiCv(a, l, d),
  envoyerCodeTelephone: (c) => envoyerCodeTelephoneInscrit(c),
  confirmerTelephone: (c, code) => confirmerCodeTelephone(c, code),
  changerContact: (c, canal, valeur) => demarrerChangementContact(c, canal, valeur),
  confirmerContact: (c, canal, code) => confirmerCodeContact(c, canal, code),
  confirmerEmail: (jeton) => confirmerLienEmail(jeton),
  preparerDepotEntreprise: (entrepriseId, type, format) => preparerDepotPiece({ candidatId: entrepriseId, type, format }),
  certifierEntreprise: creerCertificationEntreprise(),
  envoyerCodeResponsable: (r) => envoyerCodeTelephoneResponsable(r),
  confirmerCodeResponsable: (r, code) => confirmerCodeTelephoneResponsable(r, code),
  preparerDepotResponsable: (r, type, format) => preparerDepotPiece({ candidatId: r, type, format }),
  verifierPieceResponsable: (p) => verifierEtEnregistrerPieceResponsable(p.recruteurId, p.dossier, p.declare, creerLecteurPieceIdentiteIA(null)),
  historiqueRecruteur: lireHistoriqueRecruteur,
  rediger: (d, o) => redigerDocument(d, o),
  lireMessages: (c, l, avant) => lireMessagesCandidat(c, l, avant),
  marquerMessageLu: (c, m) => marquerMessageLu(c, m),
};

export interface DependancesEspaces {
  base?: Partial<BaseEspaces>;
  services?: Partial<ServicesEspaces>;
  paiement?: DependancesPaiement;
  envoyerCode?: (input: NotificationCodeConnexion) => Promise<void>;
  recommander?: typeof recommanderCandidats;
  reagir?: typeof enregistrerReaction;
  statistiques?: typeof statistiquesCandidat;
  genererCode?: () => string;
  maintenant?: () => Date;
  /** Point 9 (20/12/2026) : prévient l'ancienne adresse d'un changement d'email du recruteur. */
  notifierChangementEmail?: (input: NotificationChangementEmail) => Promise<void>;
  /** Stockage des pièces (photos de la pièce du responsable recruteur, DT-059) ; simulé en test. */
  stockage?: StockagePieces;
}

class RequeteInvalideError extends Error {
  constructor(message: string, readonly statut = 400) {
    super(message);
  }
}

// ----------------------------------------------------------------------------
// Lecture de la requête

async function lireCorps(requete: Request): Promise<Record<string, unknown>> {
  const texte = await requete.text();
  if (texte.length > TAILLE_MAX_REQUETE) throw new RequeteInvalideError('Requête trop longue');
  if (texte.trim() === '') return {};
  let v: unknown;
  try {
    v = JSON.parse(texte);
  } catch {
    throw new RequeteInvalideError('Requête illisible');
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new RequeteInvalideError('Requête illisible');
  return v as Record<string, unknown>;
}

function texte(v: unknown, quoi: string, max = 200, obligatoire = true): string | null {
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
    if (obligatoire) throw new RequeteInvalideError(`${quoi} : obligatoire`);
    return null;
  }
  if (typeof v !== 'string' || v.length > max) throw new RequeteInvalideError(`${quoi} : ${max} caractères au plus`);
  return v.trim();
}

function exige(v: unknown, quoi: string, max = 200): string {
  return texte(v, quoi, max, true) as string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function identifiant(v: unknown, quoi: string): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw new RequeteInvalideError(`${quoi} : identifiant attendu`);
  return v.toLowerCase();
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function email(v: unknown): string {
  const e = exige(v, 'Adresse email', 254).toLowerCase();
  if (!EMAIL.test(e)) throw new RequeteInvalideError('Adresse email invalide');
  return e;
}

function espace(v: unknown): Espace {
  if (v !== 'candidat' && v !== 'recruteur') throw new RequeteInvalideError('Espace : candidat ou recruteur');
  return v;
}

function pays(v: unknown): string {
  const p = exige(v, 'Pays', 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(p)) throw new RequeteInvalideError('Pays : code à deux lettres');
  return p;
}

function produits(v: unknown, permis: string[]): string[] {
  if (!Array.isArray(v) || v.length === 0 || v.length > 10) throw new RequeteInvalideError('Choisissez au moins un service');
  for (const p of v) if (typeof p !== 'string' || !permis.includes(p)) throw new RequeteInvalideError('Service inconnu');
  return v as string[];
}

/** Adresse IP posée par l'adaptateur Lambda (jamais par le navigateur : il efface cet en-tête). */
function adresseIp(requete: Request): string {
  const ip = requete.headers.get('x-elitejob-ip');
  if (!ip) throw new RequeteInvalideError("Adresse IP introuvable : l'inscription ne peut pas être enregistrée", 500);
  return ip;
}

function compteDeLaSession(requete: Request, usage: 'session-candidat' | 'session-recruteur', maintenant: Date): string {
  const m = /^Bearer\s+(\S+)$/i.exec(requete.headers.get('authorization') ?? '');
  if (!m) throw new JetonInvalideError('Session absente');
  return verifierJeton(m[1], usage, maintenant);
}

// ----------------------------------------------------------------------------
// Erreurs de la base : seuls nos propres messages, connus, sont rendus au navigateur.

const MESSAGES_BASE: [RegExp, string, number][] = [
  [/existe déjà avec cette adresse email|duplicate key|unique/i, 'Un compte existe déjà avec cette adresse email ou ce numéro.', 409],
  [/accepter la version des CGU en vigueur/i, 'Les conditions générales ont changé : rechargez la page et acceptez la nouvelle version.', 409],
  [/Pays de l'entreprise inconnu|Pays inconnu/i, 'Pays inconnu.', 422],
  [/Nom de l'entreprise obligatoire/i, "Nom de l'entreprise obligatoire (200 caractères au plus).", 422],
  [/Seule une entreprise certifiée peut publier/i, "Votre entreprise doit d'abord être certifiée pour publier une offre.", 403],
  [/Seule une entreprise certifiée peut révéler/i, 'Votre entreprise doit être certifiée pour révéler un profil.', 403],
  [/Titre de l'offre/i, "Titre de l'offre : 3 à 200 caractères.", 422],
  [/Description de l'offre/i, "Description de l'offre : 20 à 8 000 caractères.", 422],
  [/Secteur inconnu/i, 'Secteur inconnu : choisissez-le dans la liste.', 422],
  [/Type de contrat inconnu/i, 'Type de contrat inconnu : choisissez-le dans la liste.', 422],
  [/date limite est déjà passée/i, 'La date limite est déjà passée.', 422],
  [/violates check constraint|chk_/i, 'Une information du formulaire est invalide : vérifiez-la.', 422],
  [/Aucun agrégateur actif|n'est pas ouvert à la vente/i, "Le paiement en ligne n'est pas encore ouvert dans votre pays.", 503],
  [/Pays de facturation non déterminé/i, "Votre pays de facturation n'est pas encore connu : terminez d'abord le niveau 1.", 409],
  [/Prix de .* non renseigné/i, "Ce service n'a pas encore de prix dans votre pays.", 503],
  [/non proposé aux/i, 'Service inconnu.', 422],
  [/Un seul palier par commande/i, 'Un seul palier par commande.', 422],
  [/Un seul abonnement par commande/i, 'Un seul abonnement par commande.', 422],
  [/abonnement a été payé depuis cette commande/i, 'Cet abonnement a déjà été payé : refaites votre commande si vous voulez le renouveler.', 409],
  [/certification de cette entreprise est déjà payée/i, 'La certification de votre entreprise est déjà payée.', 409],
  [/commande est déjà réglée/i, 'Cette commande est déjà réglée : vous n’avez rien à repayer.', 409],
  [/Montant calculé avant un autre paiement/i, 'Le montant a changé depuis votre dernier paiement : refaites votre commande.', 409],
  [/est déjà payé/i, 'Ce palier est déjà payé.', 409],
  [/déjà révélé/i, 'Ce profil vous est déjà révélé.', 409],
  [/pas visible des recruteurs/i, 'Profil introuvable.', 404],
  [/CGU du nouveau pays non acceptées/i, 'Les conditions générales de ce pays sont différentes : le changement de pays n’est pas possible depuis votre profil. Contactez le support.', 409],
  [/Entreprise certifiée : son nom et son pays/i, 'Entreprise certifiée : son nom et son pays ne se modifient plus. Pour une autre entreprise, ouvrez un autre compte.', 409],
  [/Un code vient d'être envoyé/i, 'Un code vient d’être envoyé : attendez une minute avant d’en demander un autre.', 429],
  [/Téléphone invalide/i, 'Téléphone invalide : format international attendu (ex. +22670000000).', 422],
  [/Nom du responsable|Prénoms du responsable|Fonction : 2 à 100|Email invalide|Champ non modifiable/i, 'Une information du profil est invalide : vérifiez-la.', 422],
  [/Ajoutez d'abord votre numéro de téléphone/i, 'Ajoutez d’abord votre numéro de téléphone dans votre profil.', 409],
  [/Numéro déjà confirmé/i, 'Votre numéro est déjà confirmé.', 409],
  [/Trop de demandes aujourd'hui/i, 'Trop de demandes aujourd’hui : réessayez demain.', 429],
  [/Vérifiez d'abord votre identité/i, 'Vérifiez d’abord votre pièce d’identité, votre numéro WhatsApp et votre email.', 409],
  [/Attestation IFU manquante|Agrément et statuts obligatoires|Type de structure inconnu/i, 'Pièces de la structure incomplètes : envoyez-les à nouveau.', 422],
  [/Certification de l'entreprise non réglée/i, 'Réglez la certification de votre entreprise avant d’envoyer vos pièces.', 402],
  [/gratuit ou déjà réglé/i, 'Ce service est gratuit ou déjà réglé.', 409],
  [/Nombre de CV : 1 à 500/i, 'Nombre de CV : de 1 à 500 par analyse.', 422],
  [/Poste visé obligatoire/i, 'Indiquez le poste visé (ou choisissez une offre) pour classer les CV.', 422],
  [/Offre introuvable/i, 'Offre introuvable.', 404],
  [/Analyse multi-CV introuvable ou déjà réglée/i, 'Cette analyse est déjà réglée.', 409],
  [/Analyse multi-CV introuvable/i, 'Analyse introuvable.', 404],
  [/Analyse multi-CV non réglée/i, "Réglez d'abord l'analyse.", 409],
  [/Simulation introuvable/i, 'Simulation introuvable.', 404],
  [/avoir prévu pour cette commande a déjà servi/i, 'L’avoir prévu pour cette commande a déjà servi : refaites votre commande pour obtenir le bon montant.', 409],
  [/pas encore disponible/i, 'Ce service n’est pas encore disponible.', 409],
];

function reponseErreur(e: unknown): Response {
  if (e instanceof RequeteInvalideError) return json(e.statut, { erreur: e.message });
  if (e instanceof JetonInvalideError) return json(401, { erreur: 'Session expirée : reconnectez-vous.' });
  if (e instanceof PieceRefuseeError || e instanceof AnalyseNonPreteError) return json(422, { erreur: e.message });
  if (e instanceof CodeInvalideOuExpireError) return json(422, { erreur: 'Code faux ou expiré. Demandez un nouveau code.' });
  if (e instanceof CodeTropRapprocheError) return json(429, { erreur: e.message });
  if (e instanceof ContactInvalideError) return json(422, { erreur: e.message });
  if (e instanceof TelephoneOuEmailDejaUtiliseError) return json(409, { erreur: e.message });
  if (e instanceof TelephoneDejaVerifieError) return json(409, { erreur: 'Votre numéro est déjà confirmé.' });
  if (e instanceof CodeResponsableInvalideError) return json(422, { erreur: 'Code faux ou expiré. Demandez un nouveau code.' });
  if (e instanceof AgregateurNonConfigure) {
    return json(503, { erreur: "Le paiement en ligne n'est pas encore ouvert. Votre commande est gardée." });
  }
  if (e instanceof CommandeDejaReglee) return json(409, { erreur: 'Cette commande est déjà réglée : vous n’avez rien à repayer.' });
  if (e instanceof OuvertureEnCours) return json(409, { erreur: 'Votre page de paiement s’ouvre déjà : réessayez dans quelques secondes.' });
  if (e instanceof PageOuverteAutreMontant) {
    const f = (n: number) => `${n.toLocaleString('fr-FR')} F`;
    return json(409, {
      erreur: `Une page de paiement de ${f(e.montantOuvert)} est déjà ouverte pour ce service. Annulez-la, ou attendez qu’elle expire, puis réessayez pour payer ${f(e.montantDemande)}.`,
    });
  }
  if (e instanceof StatutIndisponible) return json(503, { erreur: 'Le service de paiement ne répond pas : réessayez dans quelques minutes.' });
  const message = e instanceof Error ? e.message : '';
  for (const [motif, texteErreur, statut] of MESSAGES_BASE) {
    if (motif.test(message)) return json(statut, { erreur: texteErreur });
  }
  console.error('[espaces] erreur', e instanceof Error ? e.name : typeof e);
  return json(500, { erreur: 'Service momentanément indisponible, réessayez plus tard.' });
}

function formatCv(v: unknown): FormatPiece {
  if (typeof v !== 'string' || !FORMATS_CV.includes(v as FormatPiece)) {
    throw new RequeteInvalideError('Le CV doit être un PDF ou un Word (.docx)');
  }
  return v as FormatPiece;
}

function entier(v: unknown, quoi: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new RequeteInvalideError(`${quoi} : nombre entier de ${min} à ${max}`);
  }
  return v;
}

/** CV déjà envoyé par ce candidat (chemin rangé sous son identifiant). */
function cheminCvDuCandidat(v: unknown, candidat: string): string {
  const chemin = exige(v, 'CV', 300);
  if (!cheminPieceValide(chemin) || candidatDeLaPiece(chemin) !== candidat || chemin.split('/')[1] !== 'cv') {
    throw new RequeteInvalideError('CV introuvable : envoyez-le à nouveau');
  }
  return chemin;
}

function posteVise(corps: Record<string, unknown>): PosteVise {
  if (corps.offreId) return { offreId: identifiant(corps.offreId, 'Offre') };
  return {
    titre: exige(corps.titre, 'Poste visé', 200),
    description: texte(corps.description, 'Description du poste', 8000, false) ?? undefined,
  };
}

function palierDuPays(p: string | null | undefined): PalierPays | undefined {
  if (!p) return undefined;
  return PAYS_PALIER_1.includes(p) ? 'palier_1' : 'palier_2';
}

const AIDE_INDISPONIBLE = {
  statut: 'sans_reponse',
  reponse: "L'aide en ligne est momentanément indisponible. Réessayez dans quelques minutes.",
};

async function aide(repondre: () => Promise<unknown>): Promise<Response> {
  try {
    return json(200, await repondre());
  } catch (e) {
    console.error('[espaces] aide', e instanceof Error ? e.name : typeof e);
    return json(200, AIDE_INDISPONIBLE);
  }
}

async function avis(esp: Espace, compte: string, corps: Record<string, unknown>, services: ServicesEspaces): Promise<Response> {
  const note = entier(corps.note, 'Note', 1, 5);
  const t = exige(corps.texte, 'Avis', LONGUEUR_COMMENTAIRE_MAX);
  if (t.length < 10) throw new RequeteInvalideError('Avis : 10 caractères au moins');
  const { statut } = await services.filtrerAvis(t);
  await services.donnerAvis({ espace: esp, compteId: compte, note, texte: t, statutFiltre: statut });
  const message =
    statut === 'bloque'
      ? "Votre avis contient un moyen de contact ou un lien : il ne peut pas être publié. Reformulez-le sans coordonnées."
      : 'Merci ! Votre avis sera publié après relecture.';
  return json(200, { ok: true, statut, message });
}

// ----------------------------------------------------------------------------
// Connexion

function codeAleatoire(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

async function envoyerCode(
  esp: Espace,
  adresse: string,
  base: BaseEspaces,
  deps: DependancesEspaces
): Promise<void> {
  const code = (deps.genererCode ?? codeAleatoire)();
  const compte = await base.demanderCodeConnexion({
    espace: esp,
    email: adresse,
    empreinte: empreinteCode(esp, adresse, code),
    dureeMinutes: DUREE_CODE_MINUTES,
  });
  // Adresse inconnue ou trop de codes dans l'heure : rien n'est envoyé, la réponse est la même.
  if (compte) await (deps.envoyerCode ?? ((n) => notifierCodeConnexion(n)))({ email: adresse, code, dureeMinutes: DUREE_CODE_MINUTES });
}

const REPONSE_CODE = {
  ok: true,
  message: `Si un compte existe avec cette adresse, un code valable ${DUREE_CODE_MINUTES} minutes vient d'y être envoyé.`,
};

async function demanderCode(corps: Record<string, unknown>, base: BaseEspaces, deps: DependancesEspaces): Promise<Response> {
  await envoyerCode(espace(corps.espace), email(corps.email), base, deps);
  return json(200, REPONSE_CODE);
}

async function verifierCode(corps: Record<string, unknown>, base: BaseEspaces, maintenant: Date): Promise<Response> {
  const esp = espace(corps.espace);
  const adresse = email(corps.email);
  const code = exige(corps.code, 'Code', 6);
  if (!/^[0-9]{6}$/.test(code)) throw new RequeteInvalideError('Le code a 6 chiffres');
  const compte = await base.verifierCodeConnexion({ espace: esp, email: adresse, empreinte: empreinteCode(esp, adresse, code) });
  if (!compte) return json(401, { erreur: 'Code faux ou expiré. Demandez un nouveau code.' });
  const expireLe = new Date(maintenant.getTime() + DUREE_SESSION_HEURES * 3600 * 1000);
  const usage = esp === 'candidat' ? 'session-candidat' : 'session-recruteur';
  return json(200, { session: signerJeton(compte, usage, expireLe), expireLe: expireLe.toISOString(), espace: esp });
}

/** Pays ouverts ou en préparation, pour les formulaires d'inscription (lus en base). */
async function listePays(base: BaseEspaces): Promise<Response> {
  const r = await base.lireReferentielOffres();
  return json(200, { pays: r.pays.map((code) => ({ code, nom: r.nomsPays[code] ?? code })) });
}

/** Listes de la recherche d'offres (site et application) : pays, secteurs et contrats lus en base. */
async function referentielPublic(base: BaseEspaces): Promise<Response> {
  const r = await base.lireReferentielOffres();
  return json(200, {
    pays: r.pays.map((code) => ({ code, nom: r.nomsPays[code] ?? code })),
    secteurs: r.secteurs,
    typesContrat: r.typesContrat,
  });
}

const RECHERCHE_OFFRES_MAX = 80;
const LIBELLE_FILTRE_MAX = 120;

function filtreTexte(v: unknown, nom: string, max: number): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw new RequeteInvalideError(`${nom} : texte attendu`);
  const t = v.trim();
  if (t.length > max) throw new RequeteInvalideError(`${nom} : ${max} caractères au plus`);
  return t || null;
}

/** Offres publiques : filtres contrôlés, aucune donnée d'entreprise pour une offre de la plateforme. */
async function offresPubliques(corps: Record<string, unknown>, base: BaseEspaces): Promise<Response> {
  const p = filtreTexte(corps.pays, 'Pays', 2);
  if (p && !/^[A-Z]{2}$/.test(p)) throw new RequeteInvalideError('Pays : code à deux lettres attendu');
  const limite = corps.limite === undefined ? 24 : Number(corps.limite);
  if (!Number.isInteger(limite) || limite < 1 || limite > 50) throw new RequeteInvalideError('Limite : de 1 à 50');
  const r = await base.lireOffresPubliques({
    recherche: filtreTexte(corps.recherche, 'Recherche', RECHERCHE_OFFRES_MAX),
    pays: p,
    secteur: filtreTexte(corps.secteur, 'Secteur', LIBELLE_FILTRE_MAX),
    typeContrat: filtreTexte(corps.typeContrat, 'Type de contrat', LIBELLE_FILTRE_MAX),
    limite,
  });
  return json(200, r);
}

// ----------------------------------------------------------------------------
// Inscriptions (CGU de la version en vigueur, acceptées en même temps que le compte est créé)

async function versionCgu(publicCgu: PublicCgu, corps: Record<string, unknown>, base: BaseEspaces): Promise<Response> {
  const p = pays(corps.pays);
  const v = await base.lireVersionCguEnVigueur(publicCgu, p);
  if (!v) {
    return json(503, {
      erreur: 'Les conditions générales de ce pays ne sont pas encore publiées : les inscriptions y ouvriront dès leur publication.',
    });
  }
  // E1 (DT-046) : le texte de la version, publié depuis la console avec son empreinte, est
  // servi par la page cgu.html (lien vers cette version précise).
  const lien = `${urlPubliqueElitejob()}/cgu.html?version=${encodeURIComponent(v.id)}`;
  return json(200, { versionCguId: v.id, version: v.version, lien });
}

/** Texte des CGU : une version précise (lien de l'inscription) ou la version en vigueur d'un public et d'un pays. */
async function texteCgu(corps: Record<string, unknown>, base: BaseEspaces): Promise<Response> {
  const t = corps.version
    ? await base.lireTexteCgu(identifiant(corps.version, 'Version des CGU'))
    : await base.lireTexteCguEnVigueur(
        espace(corps.public) as PublicCgu,
        corps.pays ? pays(corps.pays) : null
      );
  if (!t) {
    return json(404, {
      erreur: 'Les conditions générales demandées ne sont pas encore publiées pour ce pays. Les inscriptions y ouvriront dès leur publication.',
    });
  }
  return json(200, t);
}

const CIVILITES = ['mr', 'mlle', 'mme'];
const STATUTS_MATRIMONIAUX = ['celibataire', 'marie', 'veuf', 'divorce'];

function identiteCandidat(v: unknown): InscriptionCandidat {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new RequeteInvalideError('Identité : objet attendu');
  const i = v as Record<string, unknown>;
  const civilite = exige(i.civilite, 'Civilité', 4);
  if (!CIVILITES.includes(civilite)) throw new RequeteInvalideError('Civilité inconnue');
  const statut = exige(i.statut_matrimonial, 'Situation matrimoniale', 12);
  if (!STATUTS_MATRIMONIAUX.includes(statut)) throw new RequeteInvalideError('Situation matrimoniale inconnue');
  const date = exige(i.date_naissance, 'Date de naissance', 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RequeteInvalideError('Date de naissance : AAAA-MM-JJ');
  return {
    telephone: exige(i.telephone, 'Téléphone', 20),
    numero_whatsapp: exige(i.numero_whatsapp, 'Numéro WhatsApp', 20),
    email: email(i.email),
    civilite: civilite as InscriptionCandidat['civilite'],
    nom: exige(i.nom, 'Nom', 100),
    prenoms: exige(i.prenoms, 'Prénoms', 150),
    date_naissance: date,
    lieu_naissance: exige(i.lieu_naissance, 'Lieu de naissance', 150),
    nationalite: exige(i.nationalite, 'Nationalité', 100),
    statut_matrimonial: statut as InscriptionCandidat['statut_matrimonial'],
    pays_residence_declare: pays(i.pays_residence_declare),
    nom_epoux: texte(i.nom_epoux, "Nom de l'époux", 100, false),
  };
}

async function inscrireCandidat(requete: Request, corps: Record<string, unknown>, base: BaseEspaces, deps: DependancesEspaces): Promise<Response> {
  const identite = identiteCandidat(corps.identite);
  await base.creerCompteCandidat({
    identite,
    versionCguId: identifiant(corps.versionCguId, 'Version des CGU'),
    adresseIp: adresseIp(requete),
    appareil: requete.headers.get('user-agent')?.slice(0, 300) ?? null,
  });
  await envoyerCode('candidat', identite.email, base, deps);
  return json(201, { ok: true, message: 'Compte créé. Un code de connexion vient de vous être envoyé par email.' });
}

async function inscrireRecruteur(requete: Request, corps: Record<string, unknown>, base: BaseEspaces, deps: DependancesEspaces): Promise<Response> {
  const e = (corps.entreprise ?? {}) as Record<string, unknown>;
  const r = (corps.recruteur ?? {}) as Record<string, unknown>;
  const adresse = email(r.email);
  await base.creerCompteRecruteur({
    entreprise: { nom: exige(e.nom, "Nom de l'entreprise"), pays: pays(e.pays) },
    recruteur: {
      email: adresse,
      nom: exige(r.nom, 'Nom', 100),
      prenoms: exige(r.prenoms, 'Prénoms', 150),
      telephone: texte(r.telephone, 'Téléphone', 20, false),
      fonction: texte(r.fonction, 'Fonction', 100, false),
    },
    versionCguId: identifiant(corps.versionCguId, 'Version des CGU'),
    adresseIp: adresseIp(requete),
    appareil: requete.headers.get('user-agent')?.slice(0, 300) ?? null,
  });
  await envoyerCode('recruteur', adresse, base, deps);
  return json(201, { ok: true, message: 'Compte créé. Un code de connexion vient de vous être envoyé par email.' });
}

// ----------------------------------------------------------------------------
// Commandes (#17) : facture calculée par la base, puis page de paiement de l'agrégateur.

function factureAffichee(f: Facture): Record<string, unknown> {
  return {
    commandeId: f.commandeId,
    reference: f.referencePaiement,
    devise: f.devise,
    montantTotal: f.montantTotal,
    montantAvoir: f.montantAvoir,
    statut: f.statut,
    lignes: f.lignes.map((l) => ({ produit: l.produit, montant: l.montant, montantAvoir: l.montantAvoir })),
  };
}

async function payer(
  esp: Espace,
  compte: string,
  corps: Record<string, unknown>,
  base: BaseEspaces,
  paiement: DependancesPaiement
): Promise<Response> {
  const commandeId = identifiant(corps.commandeId, 'Commande');
  if (!(await base.commandeDuCompte(esp, compte, commandeId))) return json(404, { erreur: 'Commande introuvable' });
  const facture = await paiement.depot.lireCommande(commandeId);
  if (facture.montantTotal === 0) return json(200, { regle: true, message: 'Commande déjà réglée par vos avoirs.' });
  if (facture.statut !== 'en_attente') return json(409, { erreur: "Cette commande n'est plus à payer." });
  // F3 : un avoir rendu (nouveau panier, délai dépassé) est repris s'il est encore libre.
  await base.preparerReprisePaiement(commandeId);
  return json(200, await ouvrirPaiement(paiement, facture, undefined, esp));
}

/**
 * F2 : au retour de la page de paiement, la plateforme relit le statut chez l'agrégateur, sans
 * attendre sa notification (perdue ou en retard). Une relance qui échoue laisse la commande
 * telle quelle ; la tâche planifiée relira plus tard.
 */
async function verifierPaiement(
  esp: Espace,
  compte: string,
  corps: Record<string, unknown>,
  base: BaseEspaces,
  paiement: DependancesPaiement
): Promise<Response> {
  const commandeId = identifiant(corps.commandeId, 'Commande');
  if (!(await base.commandeDuCompte(esp, compte, commandeId))) return json(404, { erreur: 'Commande introuvable' });
  const facture = await paiement.depot.lireCommande(commandeId);
  let statut = facture.statut;
  try {
    statut = await relancerStatut(paiement, facture);
  } catch {
    // L'agrégateur ne répond pas : rien n'est décidé.
  }
  // Avoir prévu déjà utilisé ailleurs : le service n'est pas livré, le client doit le savoir.
  const rendu = statut === 'reussi' ? (await base.commandesNonLivrees([commandeId]))[commandeId] : undefined;
  return json(200, { statut, ...(rendu !== undefined ? { renduEnAvoir: rendu } : {}) });
}

/** Liste de commandes : `renduEnAvoir` ajouté à celles dont un service n'a pas été livré. */
async function avecNonLivrees(liste: unknown, base: BaseEspaces): Promise<unknown> {
  if (!Array.isArray(liste)) return liste;
  const commandes = liste as { id: string; statut: string }[];
  const rendus = await base.commandesNonLivrees(commandes.filter((c) => c.statut === 'reussi').map((c) => c.id));
  return commandes.map((c) => (rendus[c.id] === undefined ? c : { ...c, renduEnAvoir: rendus[c.id] }));
}

/** Commande de certification d'entreprise qui attend encore son paiement (la plus récente), s'il y en a une. */
async function commandeCertificationOuverte(recruteur: string, base: BaseEspaces, paiement: DependancesPaiement): Promise<Facture | null> {
  const espace = (await base.lireEspaceRecruteur(recruteur)) as { commandes?: { id?: unknown; statut?: unknown }[] } | null;
  for (const c of espace?.commandes ?? []) {
    if (c.statut !== 'en_attente' || typeof c.id !== 'string') continue;
    const f = await paiement.depot.lireCommande(c.id);
    if (f.statut === 'en_attente' && f.lignes.some((l) => l.produit === 'certif_entreprise')) return f;
  }
  return null;
}

// ----------------------------------------------------------------------------
// Espace candidat

async function routeCandidat(
  action: string,
  candidat: string,
  corps: Record<string, unknown>,
  base: BaseEspaces,
  deps: DependancesEspaces,
  maintenant: Date
): Promise<Response> {
  const paiement = deps.paiement ?? paiementParDefaut;
  const services: ServicesEspaces = { ...servicesParDefaut, ...deps.services };
  switch (action) {
    case 'espace': {
      const espaceCandidat = await base.lireEspaceCandidat(candidat);
      if (!espaceCandidat) throw new JetonInvalideError('Compte introuvable');
      const [statistiques, offres, monAvis, avisPublies] = await Promise.all([
        (deps.statistiques ?? statistiquesCandidat)(candidat, 'mois'),
        base.lireOffresPourCandidat(candidat, 20),
        services.lireMonAvis('candidat', candidat),
        services.lireAvisPublies(12),
      ]);
      return json(200, {
        ...espaceCandidat, commandes: await avecNonLivrees(espaceCandidat.commandes, base), statistiques, offres, monAvis, avisPublies,
        lienDepotPieces: lienDepotPieces(candidat, maintenant).lien,
      });
    }
    // Messagerie interne (A5) : offres recommandées et messages de la plateforme, déposés dans
    // la boîte du candidat ; lus depuis son espace.
    case 'messages': {
      // Page suivante (contre-audit de la PR n° 10) : messages plus anciens que ce curseur.
      let avant: { deposeLe: string; id: string } | undefined;
      if (corps.avant !== undefined && corps.avant !== null) {
        const a = corps.avant as Record<string, unknown>;
        if (
          typeof a !== 'object' || typeof a.deposeLe !== 'string' || a.deposeLe.length > 40 ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(a.deposeLe) ||
          Number.isNaN(Date.parse(a.deposeLe))
        ) {
          throw new RequeteInvalideError('Curseur invalide');
        }
        avant = { deposeLe: a.deposeLe, id: identifiant(a.id, 'Curseur') };
      }
      return json(200, await services.lireMessages(candidat, 50, avant));
    }
    case 'message-lu': {
      const id = identifiant(corps.messageId, 'Message');
      if (!(await services.marquerMessageLu(candidat, id))) throw new RequeteInvalideError('Message introuvable');
      // Nombre de non-lus après cette lecture : l'écran le prend tel quel (contre-audit de la PR n° 10).
      return json(200, { ok: true, nonLus: (await services.lireMessages(candidat, 1)).nonLus });
    }
    // Lien d'envoi direct du CV (diagnostic gratuit, simulation d'entretien).
    case 'cv': {
      const d = await services.preparerDepotCv(candidat, formatCv(corps.format));
      return json(200, { chemin: d.chemin, urlDepot: d.urlDepot, typeMime: d.typeMime });
    }
    // Confirmation du numéro (C1, DT-046) : condition du niveau 1. L'email est confirmé par le
    // code de connexion ; le téléphone, seulement par ce code, envoyé par WhatsApp depuis le
    // 21/12/2026 (décision du fondateur ; le SMS reste une option non branchée).
    case 'telephone-code':
      await services.envoyerCodeTelephone(candidat);
      return json(200, { ok: true, message: 'Un code à 5 chiffres vient de partir par WhatsApp. Il est valable 2 minutes.' });
    case 'telephone-confirmer': {
      const code = exige(corps.code, 'Code', 5);
      if (!/^[0-9]{5}$/.test(code)) throw new RequeteInvalideError('Le code a 5 chiffres');
      await services.confirmerTelephone(candidat, code);
      return json(200, { ok: true, message: 'Numéro confirmé.' });
    }
    // Changement de contact (DT-054) : l'identité vérifiée ne change pas (DT-015) ; le nouveau
    // téléphone, WhatsApp ou email n'est appliqué qu'une fois confirmé.
    case 'contact-changer': {
      const canal = corps.canal as CanalContact;
      if (canal !== 'telephone' && canal !== 'whatsapp' && canal !== 'email') throw new RequeteInvalideError('Contact inconnu');
      const valeur = canal === 'email' ? email(corps.valeur) : exige(corps.valeur, 'Numéro', 20);
      await services.changerContact(candidat, canal, valeur);
      return json(200, {
        ok: true,
        message: canal === 'email'
          ? 'Un lien de confirmation vient de partir vers votre nouvel email.'
          : 'Un code à 5 chiffres vient de partir par WhatsApp vers votre nouveau numéro.',
      });
    }
    case 'contact-confirmer': {
      const canal = corps.canal;
      if (canal !== 'telephone' && canal !== 'whatsapp') throw new RequeteInvalideError('Contact inconnu');
      const code = exige(corps.code, 'Code', 5);
      if (!/^[0-9]{5}$/.test(code)) throw new RequeteInvalideError('Le code a 5 chiffres');
      await services.confirmerContact(candidat, canal, code);
      return json(200, { ok: true, message: 'Nouveau numéro confirmé.' });
    }
    // Diagnostic du CV gratuit (#8b) : rien n'est enregistré.
    case 'diagnostic': {
      const document = await services.documentCv(cheminCvDuCandidat(corps.chemin, candidat));
      return json(200, await services.diagnostic(candidat, document));
    }
    // Conseils RH personnalisés gratuits (#26a) : rien n'est conservé.
    case 'conseils':
      return json(200, await services.conseils(candidat, posteVise(corps)));
    // Simulation d'entretien payante (#26b).
    case 'simulation': {
      const document = await services.documentCv(cheminCvDuCandidat(corps.chemin, candidat));
      return json(200, await services.demarrerSimulation({ candidatId: candidat, cv: document, poste: posteVise(corps) }));
    }
    case 'simulation-reponse': {
      const id = identifiant(corps.simulationId, 'Simulation');
      const r = exige(corps.reponse, 'Réponse', LONGUEUR_REPONSE_SIMULATION_MAX);
      return json(200, await services.repondreSimulation(id, candidat, r));
    }
    case 'simulation-suite':
      return json(200, await services.reprendreSimulation(identifiant(corps.simulationId, 'Simulation'), candidat));
    // Assistant d'aide (#13).
    case 'aide': {
      const q = exige(corps.question, 'Question', LONGUEUR_QUESTION_AIDE_MAX);
      const c = ((await base.lireEspaceCandidat(candidat))?.candidat ?? {}) as Record<string, string | null>;
      const palier = palierDuPays(c.paysTarif ?? c.paysResidence);
      return aide(() => services.aideCandidat(q, palier));
    }
    case 'avis':
      return avis('candidat', candidat, corps, services);
    case 'commande': {
      const lignes = produits(corps.produits, PRODUITS_CANDIDAT).map((produit) => ({ produit }));
      return json(200, { facture: factureAffichee(await preparerFacture(paiement, { candidatId: candidat, lignes })) });
    }
    case 'payer':
      return payer('candidat', candidat, corps, base, paiement);
    case 'paiement-verifier':
      return verifierPaiement('candidat', candidat, corps, base, paiement);
    // Documents rédigés (S1, DT-049) : rédaction depuis le dernier CV lu, retrouvée à chaque
    // connexion ; le droit n'est consommé qu'au document enregistré.
    case 'redaction': {
      const produit = corps.produit;
      if (produit !== 'cv_personnalise' && produit !== 'lettre_motivation' && produit !== 'mail_recruteur') {
        throw new RequeteInvalideError('Document : CV personnalisé, lettre de motivation ou mail au recruteur');
      }
      const offreId = corps.offreId ? identifiant(corps.offreId, 'Offre') : undefined;
      const chemin = await base.dernierCvCandidat(candidat);
      if (!chemin) return json(409, { erreur: 'Envoyez d’abord votre CV depuis l’écran des pièces : la rédaction part de votre CV.' });
      const r = await services.rediger({ candidatId: candidat, produit, cv: await services.documentCv(chemin), offreId });
      switch (r.statut) {
        case 'livre':
          return json(201, { document: { id: r.redactionId, contenu: r.contenu, manques: r.manques ?? [] } });
        case 'non_paye':
          return json(402, { erreur: 'Ce document n’est pas encore payé.' });
        case 'en_attente':
          return json(202, { message: 'La rédaction n’a pas pu se faire pour le moment. Votre droit est gardé : réessayez dans quelques minutes.' });
        case 'illisible':
          return json(422, { erreur: 'Votre CV n’a pas pu être lu. Envoyez une version PDF ou Word plus nette depuis l’écran des pièces.' });
        default:
          return json(422, { erreur: r.motif });
      }
    }
    case 'document': {
      const d = await base.lireDocumentCandidat(candidat, identifiant(corps.documentId, 'Document'));
      if (!d) return json(404, { erreur: 'Document introuvable.' });
      return json(200, { document: d });
    }
    default:
      return json(404, { erreur: 'Adresse inconnue' });
  }
}

// ----------------------------------------------------------------------------
// Espace recruteur

function typeOrganisation(v: unknown): TypeOrganisation {
  if (v === 'entreprise' || v === 'association_ong') return v;
  throw new RequeteInvalideError('Type de structure : entreprise, ou ONG / association');
}

function formatPhoto(v: unknown): 'jpeg' | 'png' | 'webp' {
  if (v === 'jpeg' || v === 'png' || v === 'webp') return v;
  throw new RequeteInvalideError('Les pièces sont des photos (JPEG, PNG ou WebP)');
}

function depotAffiche(d: { chemin: string; urlDepot: string; typeMime: string }): { chemin: string; urlDepot: string; typeMime: string } {
  return { chemin: d.chemin, urlDepot: d.urlDepot, typeMime: d.typeMime };
}

async function entreprise(recruteur: string, base: BaseEspaces): Promise<string> {
  const id = await base.entrepriseDuRecruteur(recruteur);
  if (!id) throw new JetonInvalideError('Compte introuvable');
  return id;
}

async function routeRecruteur(
  action: string,
  recruteur: string,
  corps: Record<string, unknown>,
  base: BaseEspaces,
  deps: DependancesEspaces
): Promise<Response> {
  const paiement = deps.paiement ?? paiementParDefaut;
  const services: ServicesEspaces = { ...servicesParDefaut, ...deps.services };
  switch (action) {
    case 'espace': {
      const espaceRecruteur = await base.lireEspaceRecruteur(recruteur);
      if (!espaceRecruteur) throw new JetonInvalideError('Compte introuvable');
      const ent = espaceRecruteur.entreprise as { id?: string; certifiee?: boolean } | undefined;
      const [referentiel, monAvis, avisPublies, certificationPayee] = await Promise.all([
        base.lireReferentielOffres(),
        services.lireMonAvis('recruteur', recruteur),
        services.lireAvisPublies(12),
        // DT-053 : l'écran propose de régler la certification avant d'envoyer les pièces.
        // Lecture en échec : null (l'écran montre alors l'envoi des pièces, que la base refuse s'il n'est pas réglé).
        ent?.certifiee ? Promise.resolve(true) : typeof ent?.id === 'string' ? base.certificationEntreprisePayee(ent.id).catch(() => null) : Promise.resolve(false),
      ]);
      return json(200, { ...espaceRecruteur, commandes: await avecNonLivrees(espaceRecruteur.commandes, base), certificationPayee, referentiel, monAvis, avisPublies });
    }
    // Analyse multi-CV (DT-041) : création (prix de la grille, ou incluse dans l'abonnement).
    case 'analyse': {
      const mode = corps.mode === 'diagnostic' ? 'diagnostic' : corps.mode === 'classement' ? 'classement' : null;
      if (!mode) throw new RequeteInvalideError("Mode d'analyse : classement ou diagnostic");
      const offreId = corps.offreId ? identifiant(corps.offreId, 'Offre') : undefined;
      if (offreId && !(await base.offreDuRecruteur(recruteur, offreId))) return json(404, { erreur: 'Offre introuvable' });
      const criteres = Array.isArray(corps.criteres) ? corps.criteres : [];
      if (criteres.length > 8 || criteres.some((c) => typeof c !== 'string' || c.length > 100)) {
        throw new RequeteInvalideError('Critères : 8 au plus, 100 caractères chacun');
      }
      const a = await services.creerAnalyse({
        recruteurId: recruteur,
        mode,
        offreId,
        poste: texte(corps.poste, 'Poste visé', 200, false) ?? undefined,
        description: texte(corps.description, 'Description du poste', 8000, false) ?? undefined,
        criteres: criteres as string[],
        nbCv: entier(corps.nbCv, 'Nombre de CV', 1, 500),
      });
      if (a.incluse || a.statut !== 'a_payer') return json(201, { analyse: a });
      const entrepriseId = await entreprise(recruteur, base);
      const facture = await preparerFacture(paiement, { entrepriseId, lignes: [{ produit: 'analyse_multi_cv', analyseId: a.id }] });
      return json(201, { analyse: a, facture: factureAffichee(facture) });
    }
    case 'analyse-resultats': {
      const a = await services.lireAnalyse(recruteur, identifiant(corps.analyseId, 'Analyse'));
      if (!a) return json(404, { erreur: 'Analyse introuvable.' });
      return json(200, { analyse: a });
    }
    case 'analyse-fichiers': {
      const a = await services.lireAnalyse(recruteur, identifiant(corps.analyseId, 'Analyse'));
      if (!a) return json(404, { erreur: 'Analyse introuvable.' });
      if (!Array.isArray(corps.fichiers) || corps.fichiers.length === 0 || corps.fichiers.length > CV_PAR_ENVOI_MAX) {
        throw new RequeteInvalideError(`De 1 à ${CV_PAR_ENVOI_MAX} CV par envoi`);
      }
      const fichiers = (corps.fichiers as Record<string, unknown>[]).map((f) => ({
        numero: entier(f?.numero, 'Numéro de CV', 1, 500),
        format: formatCv(f?.format),
        // Nom du fichier sur l'appareil du recruteur : sert à reprendre l'envoi (M2).
        nom: texte(f?.nom, 'Nom du fichier', 200, false),
      }));
      return json(200, { envois: await services.preparerEnvoisAnalyse(a, fichiers) });
    }
    // M1 : une analyse restée à payer (facture non créée, fenêtre fermée) se règle d'ici, avec
    // une seule commande payable à la fois.
    case 'analyse-payer': {
      const a = await services.lireAnalyse(recruteur, identifiant(corps.analyseId, 'Analyse'));
      if (!a) return json(404, { erreur: 'Analyse introuvable.' });
      if (a.statut !== 'a_payer') return json(409, { erreur: 'Cette analyse est déjà réglée.' });
      if (a.commandeActive) {
        // Paiement déjà ouvert (page de l'agrégateur fermée, par exemple) : on le reprend, sans
        // seconde commande (recette du 20/12/2026 ; une seule commande payable à la fois, M1).
        const ouverte = await paiement.depot.lireCommande(a.commandeActive);
        if (ouverte.statut === 'en_attente') return json(200, { analyse: a, facture: factureAffichee(ouverte), reprise: true });
        return json(409, { erreur: 'Le paiement de cette analyse est en cours de confirmation : elle s’ouvrira toute seule.' });
      }
      const entrepriseId = await entreprise(recruteur, base);
      const facture = await preparerFacture(paiement, { entrepriseId, lignes: [{ produit: 'analyse_multi_cv', analyseId: a.id }] });
      return json(201, { analyse: a, facture: factureAffichee(facture) });
    }
    case 'analyse-lancer': {
      const a = await services.lireAnalyse(recruteur, identifiant(corps.analyseId, 'Analyse'));
      if (!a) return json(404, { erreur: 'Analyse introuvable.' });
      if (!Array.isArray(corps.fichiers) || corps.fichiers.length === 0 || corps.fichiers.length > CV_PAR_LOT_MAX) {
        throw new RequeteInvalideError(`De 1 à ${CV_PAR_LOT_MAX} CV par lot`);
      }
      const lot = (corps.fichiers as Record<string, unknown>[]).map((f) => ({
        numero: entier(f?.numero, 'Numéro de CV', 1, 500),
        nom: exige(f?.nom, 'Nom du fichier', 200),
        chemin: exige(f?.chemin, 'Fichier', 300),
      }));
      return json(200, await services.analyserLot(a, lot));
    }
    // Responsable du compte (DT-059, 21/12/2026) : numéro WhatsApp confirmé par un code, puis
    // pièce d'identité (même capture guidée que le candidat), avant la certification.
    case 'responsable-telephone-code':
      await services.envoyerCodeResponsable(recruteur);
      return json(200, { ok: true, message: 'Un code de 5 chiffres vient de partir par WhatsApp sur votre numéro.' });
    case 'responsable-telephone-confirmer': {
      const code = exige(corps.code, 'Code', 5);
      if (!/^[0-9]{5}$/.test(code)) throw new RequeteInvalideError('Le code a 5 chiffres');
      await services.confirmerCodeResponsable(recruteur, code);
      return json(200, { ok: true, message: 'Numéro WhatsApp confirmé.' });
    }
    case 'responsable-identite-depot': {
      const typePiece = corps.typePiece;
      if (typePiece !== 'cni' && typePiece !== 'passeport') throw new RequeteInvalideError('Pièce : CNI ou passeport');
      const format = formatPhoto(corps.format);
      if (typePiece === 'passeport') {
        const recto = await services.preparerDepotResponsable(recruteur, 'responsable_passeport', format);
        return json(200, { recto: depotAffiche(recto) });
      }
      const [recto, verso] = await Promise.all([
        services.preparerDepotResponsable(recruteur, 'responsable_cni_recto', format),
        services.preparerDepotResponsable(recruteur, 'responsable_cni_verso', format),
      ]);
      return json(200, { recto: depotAffiche(recto), verso: depotAffiche(verso) });
    }
    case 'responsable-identite-soumettre': {
      const espaceRecruteur = (await base.lireEspaceRecruteur(recruteur)) as { recruteur?: { nom?: string; prenoms?: string } } | null;
      const nom = espaceRecruteur?.recruteur?.nom;
      const prenoms = espaceRecruteur?.recruteur?.prenoms;
      if (!nom || !prenoms) throw new JetonInvalideError('Compte introuvable');
      const typePiece = corps.typePiece;
      if (typePiece !== 'cni' && typePiece !== 'passeport') throw new RequeteInvalideError('Pièce : CNI ou passeport');
      const stockage = deps.stockage ?? stockagePiecesSupabase();
      const lireFace = async (brut: unknown, type: PieceResponsable, libelle: string) => {
        const face = (brut && typeof brut === 'object' ? brut : {}) as Record<string, unknown>;
        const chemin = exige(face.chemin, libelle, 300);
        if (!cheminPieceValide(chemin) || chemin.split('/')[0] !== recruteur || chemin.split('/')[1] !== type) {
          throw new RequeteInvalideError('Photo introuvable : reprenez-la');
        }
        return imageCapturee(await lirePieceDeposee({ candidatId: recruteur, type, chemin }, stockage), face.source, stockage);
      };
      const dossier: DossierPieceIdentite = typePiece === 'passeport'
        ? { typePiece, recto: await lireFace(corps.recto, 'responsable_passeport', 'Page du passeport') }
        : {
            typePiece,
            recto: await lireFace(corps.recto, 'responsable_cni_recto', 'Recto'),
            verso: await lireFace(corps.verso, 'responsable_cni_verso', 'Verso'),
          };
      const problemes = validerImages(dossier);
      if (problemes.length > 0) return json(422, { erreur: 'Photos à reprendre', problemes });
      const r = await services.verifierPieceResponsable({ recruteurId: recruteur, declare: { nom, prenoms }, dossier });
      const message = r.etat === 'conforme'
        ? "Pièce d'identité vérifiée."
        : r.etat === 'depassee'
          ? 'Votre nom a changé ou une autre pièce a été envoyée pendant la vérification. Envoyez à nouveau votre pièce.'
        : r.etat === 'recapture'
          ? "La photo de votre pièce n'a pas pu être lue. Reprenez-la, bien à plat et sans reflet."
          : "La pièce ne correspond pas au nom et aux prénoms de votre compte. Corrigez votre profil ou envoyez votre propre pièce.";
      return json(200, { etat: r.etat, message });
    }
    // Certification de la structure (R1, DT-047 ; pièces selon DT-059) : photos envoyées directement
    // dans l'espace privé, puis lues par l'Agent #6. Entreprise : attestation IFU (et
    // numéro RCCM au Niger, DT-065) ; ONG ou association : agrément (ou procès-verbal d'ouverture) et statuts. Plus de RCCM.
    case 'certification-depot': {
      const entrepriseId = await entreprise(recruteur, base);
      const type = typeOrganisation(corps.type);
      const format = formatPhoto(corps.format);
      if (type === 'entreprise') {
        return json(200, { ifu: depotAffiche(await services.preparerDepotEntreprise(entrepriseId, 'ifu', format)) });
      }
      const [agrement, statuts] = await Promise.all([
        services.preparerDepotEntreprise(entrepriseId, 'agrement', format),
        services.preparerDepotEntreprise(entrepriseId, 'statuts', format),
      ]);
      return json(200, { agrement: depotAffiche(agrement), statuts: depotAffiche(statuts) });
    }
    case 'certification-soumettre': {
      const espaceRecruteur = (await base.lireEspaceRecruteur(recruteur)) as
        | { entreprise?: { id?: string; nom?: string; certifiee?: boolean; paysTarif?: string | null } }
        | null;
      const ent = espaceRecruteur?.entreprise;
      if (!ent?.id || !ent.nom) throw new JetonInvalideError('Compte introuvable');
      if (ent.certifiee) return json(409, { erreur: 'Votre structure est déjà certifiée.' });
      // DT-053 : on certifie ce qui est déclaré ; sans pays déclaré, rien à vérifier.
      if (!ent.paysTarif) return json(409, { erreur: 'Pays de votre structure inconnu : contactez le support.' });
      const type = typeOrganisation(corps.type);
      let rccm: string | null = null;
      const registre = type === 'entreprise' ? NUMERO_REGISTRE[ent.paysTarif] : undefined;
      const saisi = corps.rccm !== undefined && corps.rccm !== null && corps.rccm !== '';
      if (registre && (registre.obligatoire || saisi)) {
        rccm = numeroRegistreSaisi(corps.rccm, ent.paysTarif);
        if (!rccm) throw new RequeteInvalideError(registre.erreur);
      }
      const pieces: [PieceStructure, string][] = type === 'entreprise'
        ? [['ifu', exige(corps.ifu, 'Attestation IFU', 300)]]
        : [['agrement', exige(corps.agrement, 'Agrément ou procès-verbal', 300)], ['statuts', exige(corps.statuts, 'Statuts', 300)]];
      for (const [piece, chemin] of pieces) {
        if (!cheminPieceValide(chemin) || chemin.split('/')[0] !== ent.id || chemin.split('/')[1] !== piece) {
          throw new RequeteInvalideError('Pièce introuvable : envoyez-la à nouveau');
        }
      }
      const chemin = (p: PieceStructure) => pieces.find(([x]) => x === p)?.[1] ?? null;
      const decision = await services.certifierEntreprise({
        entrepriseId: ent.id,
        recruteurId: recruteur,
        denomination: ent.nom,
        type,
        cheminIfu: chemin('ifu'),
        cheminAgrement: chemin('agrement'),
        cheminStatuts: chemin('statuts'),
        paysDeclare: ent.paysTarif,
        rccm,
      });
      return json(200, { statut: decision.statut, motifs: decision.motifs });
    }
    // Profil (DT-054) : responsable, téléphone, fonction ; nom et pays de l'entreprise avant la
    // certification seulement (la base l'impose).
    case 'profil': {
      const modifs: ModificationProfilRecruteur = {};
      if (corps.nom !== undefined) modifs.nom = exige(corps.nom, 'Nom', 100);
      if (corps.prenoms !== undefined) modifs.prenoms = exige(corps.prenoms, 'Prénoms', 150);
      if (corps.telephone !== undefined) modifs.telephone = texte(corps.telephone, 'Téléphone', 20, false);
      if (corps.fonction !== undefined) modifs.fonction = texte(corps.fonction, 'Fonction', 100, false);
      if (corps.entreprise !== undefined) modifs.entreprise = exige(corps.entreprise, "Nom de l'entreprise", 200);
      if (corps.pays !== undefined) modifs.pays = pays(corps.pays);
      if (Object.keys(modifs).length === 0) throw new RequeteInvalideError('Aucune modification');
      await base.modifierProfilRecruteur(recruteur, modifs);
      return json(200, { ok: true, message: 'Profil enregistré.' });
    }
    // Nouvel email : code envoyé au nouvel email, puis confirmation ; il sert ensuite à se connecter.
    case 'email-code': {
      const adresse = email(corps.email);
      const code = (deps.genererCode ?? codeAleatoire)();
      await base.demanderChangementEmailRecruteur({
        recruteurId: recruteur, email: adresse, empreinte: empreinteCode('recruteur', adresse, code), dureeMinutes: DUREE_CODE_MINUTES,
      });
      await (deps.envoyerCode ?? ((n) => notifierCodeConnexion(n)))({ email: adresse, code, dureeMinutes: DUREE_CODE_MINUTES });
      return json(200, { ok: true, message: 'Un code vient de partir vers votre nouvel email.' });
    }
    case 'email-confirmer': {
      const adresse = email(corps.email);
      const code = exige(corps.code, 'Code', 6);
      if (!/^[0-9]{6}$/.test(code)) throw new RequeteInvalideError('Le code a 6 chiffres');
      const avant = (await base.lireEspaceRecruteur(recruteur)) as { recruteur?: { email?: unknown } } | null;
      const ok = await base.confirmerChangementEmailRecruteur({ recruteurId: recruteur, empreinte: empreinteCode('recruteur', adresse, code) });
      if (!ok) throw new CodeInvalideOuExpireError('Code faux ou expiré');
      const ancien = avant?.recruteur?.email;
      if (typeof ancien === 'string' && ancien !== adresse) {
        try {
          await (deps.notifierChangementEmail ?? ((n) => notifierChangementEmailRecruteur(n)))({ ancienEmail: ancien, nouvelEmail: adresse });
        } catch {
          // Le changement est enregistré ; l'avis à l'ancienne adresse n'a pas pu partir.
          console.error('[espaces] avis de changement d’email non envoyé');
        }
      }
      return json(200, { ok: true, message: 'Nouvel email enregistré : utilisez-le pour vous connecter.' });
    }
    // Historiques complets (R2, DT-047) : pages, recherche, total indépendant de la page.
    case 'historique': {
      const types: TypeHistoriqueRecruteur[] = ['revelations', 'offres', 'commandes', 'analyses'];
      const type = corps.type as TypeHistoriqueRecruteur;
      if (!types.includes(type)) throw new RequeteInvalideError('Historique inconnu');
      const page = await services.historiqueRecruteur(recruteur, type, {
        recherche: filtreTexte(corps.recherche, 'Recherche', RECHERCHE_OFFRES_MAX),
        decalage: corps.decalage === undefined ? 0 : entier(corps.decalage, 'Décalage', 0, 100_000),
        limite: corps.limite === undefined ? 20 : entier(corps.limite, 'Limite', 1, 100),
      });
      return json(200, type === 'commandes' ? { ...page, elements: await avecNonLivrees(page.elements, base) } : page);
    }
    // Assistant d'aide (#14).
    case 'aide': {
      const q = exige(corps.question, 'Question', LONGUEUR_QUESTION_AIDE_MAX);
      const e = ((await base.lireEspaceRecruteur(recruteur))?.entreprise ?? {}) as Record<string, string | null>;
      return aide(() => services.aideRecruteur(q, palierDuPays(e.paysTarif)));
    }
    case 'avis':
      return avis('recruteur', recruteur, corps, services);
    case 'offre': {
      const offreId = await base.publierOffreRecruteur(recruteur, {
        titre: exige(corps.titre, 'Titre', 200),
        secteur: exige(corps.secteur, 'Secteur'),
        typeContrat: exige(corps.typeContrat, 'Type de contrat'),
        pays: pays(corps.pays),
        localisation: texte(corps.localisation, 'Lieu', 200, false),
        description: exige(corps.description, 'Description', 8000),
        dateLimite: texte(corps.dateLimite, 'Date limite', 10, false),
      });
      return json(201, { offreId });
    }
    case 'candidats': {
      const offreId = identifiant(corps.offreId, 'Offre');
      if (!(await base.offreDuRecruteur(recruteur, offreId))) return json(404, { erreur: 'Offre introuvable' });
      return json(200, { candidats: await (deps.recommander ?? recommanderCandidats)(offreId) });
    }
    case 'reaction': {
      const candidatId = identifiant(corps.candidatId, 'Candidat');
      const type = corps.type as TypeReaction;
      if (!TYPES_REACTION.includes(type)) throw new RequeteInvalideError('Réaction inconnue');
      const commentaireTexte = type === 'commentaire' ? exige(corps.commentaire, 'Commentaire', LONGUEUR_COMMENTAIRE_MAX) : undefined;
      if (!(await base.candidatVisible(candidatId))) return json(404, { erreur: 'Profil introuvable' });
      const r = await (deps.reagir ?? enregistrerReaction)({ candidatId, recruteurId: recruteur, type, commentaireTexte });
      if (type !== 'commentaire') return json(200, { ok: true });
      const message =
        r.commentaireFiltreStatut === 'ok'
          ? 'Commentaire transmis au candidat.'
          : r.commentaireFiltreStatut === 'bloque'
            ? "Ce commentaire contient un moyen de contact : il ne sera pas transmis. L'identité du candidat s'obtient par la révélation."
            : 'Commentaire reçu : il sera relu avant d’être transmis.';
      return json(200, { ok: true, statut: r.commentaireFiltreStatut, message });
    }
    case 'reveler': {
      const candidatId = identifiant(corps.candidatId, 'Candidat');
      if (!(await base.candidatVisible(candidatId))) return json(404, { erreur: 'Profil introuvable' });
      const entrepriseId = await entreprise(recruteur, base);
      try {
        await base.revelerProfilQuota({ entrepriseId, candidatId });
        return json(200, { revele: true, message: 'Profil révélé : son identité est dans vos révélations.' });
      } catch (e) {
        if (!(e instanceof Error) || !/Quota épuisé/i.test(e.message)) throw e;
      }
      // Hors quota : révélation payante (prix lu dans la grille par la base).
      const facture = await preparerFacture(paiement, {
        entrepriseId,
        lignes: [{ produit: 'revelation_profil', cibleCandidatId: candidatId }],
      });
      return json(200, { revele: false, facture: factureAffichee(facture) });
    }
    case 'commande': {
      const liste = produits(corps.produits, PRODUITS_RECRUTEUR.filter((p) => p !== 'revelation_profil'));
      const entrepriseId = await entreprise(recruteur, base);
      // DT-053 : la certification (non remboursable) ne se paie qu'une fois ; une commande ouverte est reprise.
      if (liste.includes('certif_entreprise')) {
        if (await base.certificationEntreprisePayee(entrepriseId)) {
          return json(409, { erreur: 'La certification de votre entreprise est déjà réglée : envoyez vos pièces.' });
        }
        const ouverte = await commandeCertificationOuverte(recruteur, base, paiement);
        if (ouverte) return json(200, { facture: factureAffichee(ouverte), reprise: true });
      }
      const facture = await preparerFacture(paiement, { entrepriseId, lignes: liste.map((produit) => ({ produit })) });
      return json(200, { facture: factureAffichee(facture) });
    }
    case 'payer':
      return payer('recruteur', recruteur, corps, base, paiement);
    case 'paiement-verifier':
      return verifierPaiement('recruteur', recruteur, corps, base, paiement);
    default:
      return json(404, { erreur: 'Adresse inconnue' });
  }
}

// ----------------------------------------------------------------------------
// Aiguillage

export async function traiterRequeteEspaces(requete: Request, deps: DependancesEspaces = {}): Promise<Response> {
  const origine = requete.headers.get('origin');
  const chemin = new URL(requete.url).pathname.replace(/\/+$/, '');
  const m = /^\/api\/(connexion|candidat|recruteur)\/([a-z]+(?:-[a-z]+)*)$/.exec(chemin);
  if (!m) return avecCors(json(404, { erreur: 'Adresse inconnue' }), origine);
  if (requete.method === 'OPTIONS') return avecCors(new Response(null, { status: 204 }), origine);
  if (requete.method !== 'POST') return avecCors(json(405, { erreur: 'Méthode non permise' }), origine);

  const [, zone, action] = m;
  const base: BaseEspaces = { ...baseParDefaut, ...deps.base };
  const maintenant = (deps.maintenant ?? (() => new Date()))();
  try {
    const corps = await lireCorps(requete);
    let reponse: Response;
    if (zone === 'connexion') {
      if (action === 'code') reponse = await demanderCode(corps, base, deps);
      else if (action === 'verifier') reponse = await verifierCode(corps, base, maintenant);
      else if (action === 'pays') reponse = await listePays(base);
      else if (action === 'referentiel') reponse = await referentielPublic(base);
      else if (action === 'offres') reponse = await offresPubliques(corps, base);
      else if (action === 'cgu-texte') reponse = await texteCgu(corps, base);
      // Lien de confirmation d'un nouvel email de candidat (DT-054).
      else if (action === 'verifier-email') {
        await ({ ...servicesParDefaut, ...deps.services }).confirmerEmail(identifiant(corps.token, 'Lien'));
        reponse = json(200, { ok: true, message: 'Nouvel email confirmé.' });
      }
      // Visiteur du site : assistant d'aide sur les fiches seulement (sans IA) et avis publiés.
      else if (action === 'aide') {
        const q = exige(corps.question, 'Question', LONGUEUR_QUESTION_AIDE_MAX);
        reponse = await aide(() => ({ ...servicesParDefaut, ...deps.services }).aideVisiteur(q));
      } else if (action === 'avis') reponse = json(200, await ({ ...servicesParDefaut, ...deps.services }).lireAvisPublies(12));
      else reponse = json(404, { erreur: 'Adresse inconnue' });
    } else if (action === 'cgu') {
      reponse = await versionCgu(zone as PublicCgu, corps, base);
    } else if (action === 'inscription') {
      reponse = zone === 'candidat'
        ? await inscrireCandidat(requete, corps, base, deps)
        : await inscrireRecruteur(requete, corps, base, deps);
    } else if (zone === 'candidat') {
      reponse = await routeCandidat(action, compteDeLaSession(requete, 'session-candidat', maintenant), corps, base, deps, maintenant);
    } else {
      reponse = await routeRecruteur(action, compteDeLaSession(requete, 'session-recruteur', maintenant), corps, base, deps);
    }
    return avecCors(reponse, origine);
  } catch (e) {
    return avecCors(reponseErreur(e), origine);
  }
}
