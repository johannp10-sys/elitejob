import { randomInt } from 'node:crypto';
import {
  candidatVisible,
  commandeDuCompte,
  confirmerPaiement,
  creerCommande,
  creerCompteCandidat,
  creerCompteRecruteur,
  demanderCodeConnexion,
  entrepriseDuRecruteur,
  lireCommande,
  lireEspaceCandidat,
  lireEspaceRecruteur,
  lireOffresPourCandidat,
  lireReferentielOffres,
  lireVersionCguEnVigueur,
  offreDuRecruteur,
  publierOffreRecruteur,
  revelerProfilQuota,
  verifierCodeConnexion,
  type Espace,
  type Facture,
  type InscriptionCandidat,
  type PublicCgu,
} from '../agents/transversal/agent-21-supabase';
import {
  AgregateurNonConfigure,
  ouvrirPaiement,
  preparerFacture,
  type DependancesPaiement,
} from '../agents/transversal/agent-17-paiement';
import { notifierCodeConnexion, type NotificationCodeConnexion } from '../agents/communication/agent-16-notification';
import { enregistrerReaction, recommanderCandidats } from '../agents/matching/agent-12-recommandation-candidats';
import { statistiquesCandidat } from '../agents/transversal/agent-18-analytics';
import type { TypeReaction } from '../shared/types';
import { urlPubliqueElitejob } from '../shared/configuration';
import { empreinteCode, JetonInvalideError, signerJeton, verifierJeton } from '../shared/jetons';
import { lienDepotPieces } from './depot-pieces';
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
const TAILLE_MAX_REQUETE = 64 * 1024;
const LONGUEUR_COMMENTAIRE_MAX = 1000;

const PRODUITS_CANDIDAT = [
  'bronze', 'argent', 'or', 'diamant', 'correction_cv', 'cv_personnalise', 'lettre_motivation',
  'mail_recruteur', 'pack_complet', 'simulation_entretien',
];
const PRODUITS_RECRUTEUR = [
  'certif_entreprise', 'revelation_profil', 'abonnement_bronze', 'abonnement_argent', 'abonnement_or',
  'abonnement_diamant', 'abonnement_platinium',
];
const TYPES_REACTION: TypeReaction[] = ['vue', 'like', 'favori', 'commentaire'];

/** Accès base utilisés par les espaces (Agent #21 en production, simulés en test). */
export interface BaseEspaces {
  demanderCodeConnexion: typeof demanderCodeConnexion;
  verifierCodeConnexion: typeof verifierCodeConnexion;
  lireVersionCguEnVigueur: typeof lireVersionCguEnVigueur;
  creerCompteCandidat: typeof creerCompteCandidat;
  creerCompteRecruteur: typeof creerCompteRecruteur;
  lireEspaceCandidat: typeof lireEspaceCandidat;
  lireEspaceRecruteur: typeof lireEspaceRecruteur;
  lireOffresPourCandidat: typeof lireOffresPourCandidat;
  lireReferentielOffres: typeof lireReferentielOffres;
  entrepriseDuRecruteur: typeof entrepriseDuRecruteur;
  offreDuRecruteur: typeof offreDuRecruteur;
  candidatVisible: typeof candidatVisible;
  publierOffreRecruteur: typeof publierOffreRecruteur;
  revelerProfilQuota: typeof revelerProfilQuota;
  commandeDuCompte: typeof commandeDuCompte;
}

const baseParDefaut: BaseEspaces = {
  demanderCodeConnexion,
  verifierCodeConnexion,
  lireVersionCguEnVigueur,
  creerCompteCandidat,
  creerCompteRecruteur,
  lireEspaceCandidat,
  lireEspaceRecruteur,
  lireOffresPourCandidat,
  lireReferentielOffres,
  entrepriseDuRecruteur,
  offreDuRecruteur,
  candidatVisible,
  publierOffreRecruteur,
  revelerProfilQuota,
  commandeDuCompte,
};

// Aucun agrégateur réel n'est encore branché (DT-018) : son adaptateur sera ajouté ici.
const paiementParDefaut: DependancesPaiement = {
  depot: { creerCommande, lireCommande, confirmerPaiement },
  agregateurs: {},
};

export interface DependancesEspaces {
  base?: Partial<BaseEspaces>;
  paiement?: DependancesPaiement;
  envoyerCode?: (input: NotificationCodeConnexion) => Promise<void>;
  recommander?: typeof recommanderCandidats;
  reagir?: typeof enregistrerReaction;
  statistiques?: typeof statistiquesCandidat;
  genererCode?: () => string;
  maintenant?: () => Date;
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
  [/est déjà payé/i, 'Ce palier est déjà payé.', 409],
  [/déjà révélé/i, 'Ce profil vous est déjà révélé.', 409],
  [/pas visible des recruteurs/i, 'Profil introuvable.', 404],
  [/gratuit ou déjà réglé/i, 'Ce service est gratuit ou déjà réglé.', 409],
];

function reponseErreur(e: unknown): Response {
  if (e instanceof RequeteInvalideError) return json(e.statut, { erreur: e.message });
  if (e instanceof JetonInvalideError) return json(401, { erreur: 'Session expirée : reconnectez-vous.' });
  if (e instanceof AgregateurNonConfigure) {
    return json(503, { erreur: "Le paiement en ligne n'est pas encore ouvert. Votre commande est gardée." });
  }
  const message = e instanceof Error ? e.message : '';
  for (const [motif, texteErreur, statut] of MESSAGES_BASE) {
    if (motif.test(message)) return json(statut, { erreur: texteErreur });
  }
  console.error('[espaces] erreur', e instanceof Error ? e.name : typeof e);
  return json(500, { erreur: 'Service momentanément indisponible, réessayez plus tard.' });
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

// ----------------------------------------------------------------------------
// Inscriptions (CGU de la version en vigueur, acceptées en même temps que le compte est créé)

async function versionCgu(publicCgu: PublicCgu, corps: Record<string, unknown>, base: BaseEspaces): Promise<Response> {
  const p = pays(corps.pays);
  const v = await base.lireVersionCguEnVigueur(publicCgu, p);
  if (!v) return json(503, { erreur: "Les inscriptions ne sont pas encore ouvertes dans ce pays." });
  // Le texte publié par l'Agent #19 est servi à cette adresse, à côté des pages.
  const lien = `${urlPubliqueElitejob()}/cgu/${publicCgu}-${(v.pays ?? 'commun').toLowerCase()}-${encodeURIComponent(v.version)}.html`;
  return json(200, { versionCguId: v.id, version: v.version, lien });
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
  const { urlPaiement } = await ouvrirPaiement(paiement, facture);
  return json(200, { urlPaiement });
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
  switch (action) {
    case 'espace': {
      const espaceCandidat = await base.lireEspaceCandidat(candidat);
      if (!espaceCandidat) throw new JetonInvalideError('Compte introuvable');
      const [statistiques, offres] = await Promise.all([
        (deps.statistiques ?? statistiquesCandidat)(candidat, 'mois'),
        base.lireOffresPourCandidat(candidat, 20),
      ]);
      return json(200, { ...espaceCandidat, statistiques, offres, lienDepotPieces: lienDepotPieces(candidat, maintenant).lien });
    }
    case 'commande': {
      const lignes = produits(corps.produits, PRODUITS_CANDIDAT).map((produit) => ({ produit }));
      return json(200, { facture: factureAffichee(await preparerFacture(paiement, { candidatId: candidat, lignes })) });
    }
    case 'payer':
      return payer('candidat', candidat, corps, base, paiement);
    default:
      return json(404, { erreur: 'Adresse inconnue' });
  }
}

// ----------------------------------------------------------------------------
// Espace recruteur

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
  switch (action) {
    case 'espace': {
      const espaceRecruteur = await base.lireEspaceRecruteur(recruteur);
      if (!espaceRecruteur) throw new JetonInvalideError('Compte introuvable');
      return json(200, { ...espaceRecruteur, referentiel: await base.lireReferentielOffres() });
    }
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
      const facture = await preparerFacture(paiement, { entrepriseId, lignes: liste.map((produit) => ({ produit })) });
      return json(200, { facture: factureAffichee(facture) });
    }
    case 'payer':
      return payer('recruteur', recruteur, corps, base, paiement);
    default:
      return json(404, { erreur: 'Adresse inconnue' });
  }
}

// ----------------------------------------------------------------------------
// Aiguillage

export async function traiterRequeteEspaces(requete: Request, deps: DependancesEspaces = {}): Promise<Response> {
  const origine = requete.headers.get('origin');
  const chemin = new URL(requete.url).pathname.replace(/\/+$/, '');
  const m = /^\/api\/(connexion|candidat|recruteur)\/([a-z]+)$/.exec(chemin);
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
