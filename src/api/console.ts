import { randomInt } from 'node:crypto';
import {
  accepterTotpConsole,
  appelerFonctionConsole,
  compterEssaiTotpConsole,
  demanderCodeConnexion,
  lireProfilConsole,
  lireTotpConsole,
  preparerTotpConsole,
  verifierCodeConnexion,
  type FonctionConsole,
  type ProfilConsole,
} from '../agents/transversal/agent-21-supabase';
import { notifierCodeConnexion, type NotificationCodeConnexion } from '../agents/communication/agent-16-notification';
import { empreinteCode, JetonInvalideError, signerJeton, verifierJeton } from '../shared/jetons';
import {
  adresseOtpauth,
  chiffrerCleTotp,
  dechiffrerCleTotp,
  nouvelleCleTotp,
  verifierCodeTotp,
} from '../shared/totp';
import { avecCors, json } from './http';

// Console de l'équipe de la plateforme (ARCHITECTURE.md §5, DT-043), appelée par web/console.html.
//  * Connexion en deux temps : code de 6 chiffres envoyé par email (comptes actifs de l'équipe
//    seulement), puis code de l'application d'authentification du membre (TOTP). À la première
//    connexion, la clé est montrée une seule fois pour l'ajouter à l'application.
//  * Session de 2 heures. L'acteur vient toujours de la session, jamais du navigateur ; chaque
//    action rappelle une fonction fn_admin_* qui vérifie elle-même le droit du membre.
//  * Le membre est relu à chaque requête : un compte désactivé perd la console aussitôt.

export const DUREE_CODE_MINUTES = 10;
export const DUREE_ETAPE_MINUTES = 10;
export const DUREE_SESSION_CONSOLE_HEURES = 2;
const TAILLE_MAX_REQUETE = 256 * 1024;
const JOUR = 24 * 3600 * 1000;

export interface BaseConsole {
  demanderCodeConnexion: typeof demanderCodeConnexion;
  verifierCodeConnexion: typeof verifierCodeConnexion;
  lireProfilConsole: typeof lireProfilConsole;
  lireTotpConsole: typeof lireTotpConsole;
  preparerTotpConsole: typeof preparerTotpConsole;
  compterEssaiTotpConsole: typeof compterEssaiTotpConsole;
  accepterTotpConsole: typeof accepterTotpConsole;
  appeler: typeof appelerFonctionConsole;
}

const baseParDefaut: BaseConsole = {
  demanderCodeConnexion,
  verifierCodeConnexion,
  lireProfilConsole,
  lireTotpConsole,
  preparerTotpConsole,
  compterEssaiTotpConsole,
  accepterTotpConsole,
  appeler: appelerFonctionConsole,
};

export interface DependancesConsole {
  base?: Partial<BaseConsole>;
  envoyerCode?: (input: NotificationCodeConnexion) => Promise<void>;
  genererCode?: () => string;
  genererCleTotp?: () => string;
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
  const t = await requete.text();
  if (t.length > TAILLE_MAX_REQUETE) throw new RequeteInvalideError('Requête trop longue');
  if (t.trim() === '') return {};
  let v: unknown;
  try {
    v = JSON.parse(t);
  } catch {
    throw new RequeteInvalideError('Requête illisible');
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new RequeteInvalideError('Requête illisible');
  return v as Record<string, unknown>;
}

function texte(v: unknown, quoi: string, max = 200): string {
  if (typeof v !== 'string' || v.trim() === '') throw new RequeteInvalideError(`${quoi} : obligatoire`);
  if (v.length > max) throw new RequeteInvalideError(`${quoi} : ${max} caractères au plus`);
  return v.trim();
}

function texteFacultatif(v: unknown, quoi: string, max = 200): string | null {
  return v === undefined || v === null || v === '' ? null : texte(v, quoi, max);
}

function code(v: unknown, quoi: string): string {
  const c = texte(v, quoi, 40);
  if (!/^[a-z0-9._-]+$/i.test(c)) throw new RequeteInvalideError(`${quoi} : code invalide`);
  return c;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function identifiant(v: unknown, quoi: string): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw new RequeteInvalideError(`${quoi} : identifiant attendu`);
  return v.toLowerCase();
}
function identifiantFacultatif(v: unknown, quoi: string): string | null {
  return v === undefined || v === null || v === '' ? null : identifiant(v, quoi);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function email(v: unknown): string {
  const e = texte(v, 'Adresse email', 254).toLowerCase();
  if (!EMAIL.test(e)) throw new RequeteInvalideError('Adresse email invalide');
  return e;
}

function nombre(v: unknown, quoi: string, min: number, max: number, entier = false): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (entier && !Number.isInteger(v))) {
    throw new RequeteInvalideError(`${quoi} : nombre ${entier ? 'entier ' : ''}de ${min} à ${max}`);
  }
  return v;
}

function booleen(v: unknown, quoi: string): boolean {
  if (typeof v !== 'boolean') throw new RequeteInvalideError(`${quoi} : oui ou non`);
  return v;
}

function listeCodes(v: unknown, quoi: string): string[] {
  if (!Array.isArray(v) || v.length > 50) throw new RequeteInvalideError(`${quoi} : liste attendue`);
  return v.map((x) => code(x, quoi));
}

function choix<T extends string>(v: unknown, quoi: string, permis: readonly T[]): T {
  if (typeof v !== 'string' || !permis.includes(v as T)) throw new RequeteInvalideError(`${quoi} : valeur inconnue`);
  return v as T;
}

/** Période demandée (dates AAAA-MM-JJ ou ISO) ; 30 derniers jours par défaut, un an au plus. */
function periode(corps: Record<string, unknown>, maintenant: Date): { debut: string; fin: string } {
  const lire = (v: unknown, quoi: string, defaut: Date): Date => {
    if (v === undefined || v === null || v === '') return defaut;
    const d = new Date(texte(v, quoi, 40));
    if (Number.isNaN(d.getTime())) throw new RequeteInvalideError(`${quoi} : date invalide`);
    return d;
  };
  const fin = lire(corps.fin, 'Fin', maintenant);
  const debut = lire(corps.debut, 'Début', new Date(fin.getTime() - 30 * JOUR));
  if (debut >= fin) throw new RequeteInvalideError('La période doit commencer avant de finir');
  if (fin.getTime() - debut.getTime() > 366 * JOUR) throw new RequeteInvalideError('Période : un an au plus');
  return { debut: debut.toISOString(), fin: fin.toISOString() };
}

function dateFacultative(v: unknown, quoi: string): string | null {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(texte(v, quoi, 40));
  if (Number.isNaN(d.getTime())) throw new RequeteInvalideError(`${quoi} : date invalide`);
  return d.toISOString();
}

function jeton(requete: Request): string {
  const m = /^Bearer\s+(\S+)$/i.exec(requete.headers.get('authorization') ?? '');
  if (!m) throw new JetonInvalideError('Session absente');
  return m[1];
}

// ----------------------------------------------------------------------------
// Erreurs : un droit manquant donne 403 ; seuls les messages de nos propres fonctions passent.

function reponseErreur(e: unknown): Response {
  if (e instanceof RequeteInvalideError) return json(e.statut, { erreur: e.message });
  if (e instanceof JetonInvalideError) return json(401, { erreur: 'Session expirée : reconnectez-vous.' });
  const message = e instanceof Error ? e.message : '';
  if (/Droit .* requis|réservée au super-administrateur/i.test(message)) {
    return json(403, { erreur: "Votre compte n'a pas le droit d'ouvrir ou de modifier cette partie de la console." });
  }
  if (/violates|duplicate key|constraint|syntax|does not exist|permission denied/i.test(message)) {
    return json(422, { erreur: 'Valeur refusée par la base : vérifiez le formulaire.' });
  }
  const propre = /^fn_(?:admin|console)_\w+ : ([^\n]{1,200})$/.exec(message);
  if (propre) return json(422, { erreur: propre[1] });
  console.error('[console] erreur', e instanceof Error ? e.name : typeof e);
  return json(500, { erreur: 'Service momentanément indisponible, réessayez plus tard.' });
}

// ----------------------------------------------------------------------------
// Connexion : code email, puis application d'authentification

function codeAleatoire(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

async function demanderCode(corps: Record<string, unknown>, base: BaseConsole, deps: DependancesConsole): Promise<Response> {
  const adresse = email(corps.email);
  const c = (deps.genererCode ?? codeAleatoire)();
  const compte = await base.demanderCodeConnexion({
    espace: 'console',
    email: adresse,
    empreinte: empreinteCode('console', adresse, c),
    dureeMinutes: DUREE_CODE_MINUTES,
  });
  if (compte) await (deps.envoyerCode ?? ((n) => notifierCodeConnexion(n)))({ email: adresse, code: c, dureeMinutes: DUREE_CODE_MINUTES });
  return json(200, {
    ok: true,
    message: `Si cette adresse appartient à l'équipe, un code valable ${DUREE_CODE_MINUTES} minutes vient d'y être envoyé.`,
  });
}

async function verifierCode(
  corps: Record<string, unknown>,
  base: BaseConsole,
  deps: DependancesConsole,
  maintenant: Date
): Promise<Response> {
  const adresse = email(corps.email);
  const c = texte(corps.code, 'Code', 6);
  if (!/^[0-9]{6}$/.test(c)) throw new RequeteInvalideError('Le code a 6 chiffres');
  const membre = await base.verifierCodeConnexion({ espace: 'console', email: adresse, empreinte: empreinteCode('console', adresse, c) });
  if (!membre) return json(401, { erreur: 'Code faux ou expiré. Demandez un nouveau code.' });
  const totp = await base.lireTotpConsole(membre);
  if (!totp) return json(401, { erreur: 'Compte désactivé.' });
  const etape = signerJeton(membre, 'console-etape', new Date(maintenant.getTime() + DUREE_ETAPE_MINUTES * 60_000));
  if (totp.active) return json(200, { etape, enrolement: false });
  // Première connexion (ou clé réinitialisée) : nouvelle clé, montrée une seule fois.
  const cle = (deps.genererCleTotp ?? nouvelleCleTotp)();
  await base.preparerTotpConsole(membre, chiffrerCleTotp(cle));
  return json(200, { etape, enrolement: true, cle, adresse: adresseOtpauth(cle, adresse) });
}

async function authentifier(
  requete: Request,
  corps: Record<string, unknown>,
  base: BaseConsole,
  maintenant: Date
): Promise<Response> {
  const membre = verifierJeton(jeton(requete), 'console-etape', maintenant);
  const c = texte(corps.code, 'Code', 6);
  const totp = await base.lireTotpConsole(membre);
  if (!totp?.secretChiffre) return json(401, { erreur: 'Reconnectez-vous depuis le début.' });
  // DT-062 : l'essai est compté avant la vérification ; 5 au plus par connexion.
  if (!(await base.compterEssaiTotpConsole(membre))) {
    return json(429, { erreur: 'Trop d’essais : reprenez la connexion depuis le début, avec un nouveau code reçu par email.' });
  }
  const pas = verifierCodeTotp(dechiffrerCleTotp(totp.secretChiffre), c, maintenant);
  if (pas === null || !(await base.accepterTotpConsole(membre, pas, !totp.active))) {
    return json(401, { erreur: "Code de l'application faux ou déjà utilisé. Attendez le suivant." });
  }
  const profil = await base.lireProfilConsole(membre);
  if (!profil) return json(401, { erreur: 'Compte désactivé.' });
  const expireLe = new Date(maintenant.getTime() + DUREE_SESSION_CONSOLE_HEURES * 3600_000);
  return json(200, { session: signerJeton(membre, 'session-console', expireLe), expireLe: expireLe.toISOString(), profil });
}

// ----------------------------------------------------------------------------
// Listes de référence (DT-063) : métiers, types d'expérience, diplômes, compétences…

const LISTES_REFERENCE = ['metier', 'diplome', 'specialite', 'competence', 'certificat', 'langue', 'permis', 'cadre'] as const;

function codeTerme(v: unknown, quoi: string): string {
  const c = texte(v, quoi, 60);
  if (/\s/.test(c)) throw new RequeteInvalideError(`${quoi} : code invalide`);
  return c;
}

function listeTextes(v: unknown, quoi: string, max: number): string[] {
  if (!Array.isArray(v) || v.length > max) throw new RequeteInvalideError(`${quoi} : liste de ${max} au plus`);
  return v.map((x) => texte(x, quoi, 120));
}

function lireFicheReference(corps: Record<string, unknown>): Record<string, unknown> {
  const liste = choix(corps.liste, 'Liste', LISTES_REFERENCE);
  const metier = liste === 'metier';
  const citp = texteFacultatif(corps.citp, 'Groupe CITP', 3);
  if (citp !== null && !/^[0-9]{3}$/.test(citp)) throw new RequeteInvalideError('Groupe CITP : 3 chiffres');
  if (metier && (!Array.isArray(corps.cadres) || corps.cadres.length > 20)) throw new RequeteInvalideError("Types d'expérience : liste attendue");
  // Modifier une fiche existante : la date de la fiche lue est obligatoire (rien n'est écrasé sans être vu).
  const majLe = corps.code === undefined || corps.code === null ? null : texte(corps.majLe, 'Date de la fiche', 40);
  if (majLe !== null && Number.isNaN(Date.parse(majLe))) throw new RequeteInvalideError('Date de la fiche : invalide');
  return {
    p_liste: liste,
    p_code: corps.code === undefined || corps.code === null ? null : codeTerme(corps.code, 'Fiche'),
    p_libelle: texte(corps.nom, 'Nom', 120),
    p_synonymes: listeTextes(corps.synonymes, 'Autres noms', 100),
    p_actif: booleen(corps.actif, 'Actif'),
    p_niveau: corps.niveau ? code(corps.niveau, 'Niveau') : null,
    p_pays: corps.pays ? code(corps.pays, 'Pays').toUpperCase() : null,
    p_citp: citp,
    p_secteurs: metier ? listeTextes(corps.secteurs, 'Secteurs', 25) : null,
    p_cadres: metier
      ? (corps.cadres as unknown[]).map((c) => {
          if (!c || typeof c !== 'object') throw new RequeteInvalideError("Type d'expérience : invalide");
          const x = c as Record<string, unknown>;
          return {
            code: codeTerme(x.code, "Type d'expérience"),
            libelle: texteFacultatif(x.nom, "Nom du type d'expérience", 120),
            plusRiche: x.plusRiche === undefined ? false : booleen(x.plusRiche, 'Expérience plus riche'),
          };
        })
      : null,
    p_maj_le: majLe,
  };
}

// ----------------------------------------------------------------------------
// Actions de la console (une fonction fn_admin_* chacune, droits vérifiés en base)

type Appel = (f: FonctionConsole, params?: Record<string, unknown>) => Promise<unknown>;

const PUBLICS_CGU = ['candidat', 'recruteur'] as const;
const ETATS_PAYS = ['en_preparation', 'ouvert', 'ferme'] as const;
const DIFFICULTES = ['simple', 'moyen', 'difficile'] as const;

async function action(
  nom: string,
  corps: Record<string, unknown>,
  profil: ProfilConsole,
  appel: Appel,
  maintenant: Date
): Promise<Response> {
  switch (nom) {
    case 'profil':
      return json(200, profil);

    case 'tableau': {
      const p = periode(corps, maintenant);
      const [indicateurs, fil] = await Promise.all([
        appel('fn_admin_tableau_de_bord', { p_debut: p.debut, p_fin: p.fin }),
        appel('fn_admin_fil_activite', { p_depuis: p.debut, p_limite: 50 }),
      ]);
      return json(200, { periode: p, indicateurs, fil });
    }

    case 'prix':
      return json(200, await appel('fn_admin_lire_grille'));
    case 'prix-modifier':
      await appel('fn_admin_modifier_prix', {
        p_produit: code(corps.produit, 'Produit'),
        p_palier_pays: code(corps.palierPays, 'Palier'),
        p_prix: nombre(corps.prix, 'Prix', 0, 100_000_000),
      });
      return json(200, { ok: true });
    case 'tranche-modifier':
      await appel('fn_admin_modifier_tranche_analyse', {
        p_min_cv: nombre(corps.minCv, 'Tranche', 1, 100_000, true),
        p_prix_par_cv: nombre(corps.prixParCv, 'Prix par CV', 0, 1_000_000),
      });
      return json(200, { ok: true });
    case 'historique':
      return json(200, await appel('fn_admin_lire_historique', { p_limite: 200 }));

    case 'finance': {
      const p = periode(corps, maintenant);
      const [etat, revenus, offerts, versements] = await Promise.all([
        appel('fn_admin_etat_paiements', { p_debut: p.debut, p_fin: p.fin }),
        appel('fn_admin_revenus_par_service', { p_debut: p.debut, p_fin: p.fin }),
        appel('fn_admin_services_offerts', { p_debut: p.debut, p_fin: p.fin }),
        appel('fn_admin_synthese_versements', { p_debut: p.debut, p_fin: p.fin }),
      ]);
      return json(200, { periode: p, etat, revenus, offerts, versements });
    }
    case 'paiements': {
      const p = periode(corps, maintenant);
      return json(200, await appel('fn_admin_liste_paiements', {
        p_debut: p.debut, p_fin: p.fin, p_statut: texteFacultatif(corps.statut, 'Statut', 30),
      }));
    }
    case 'anomalies': {
      const [anomalies, avoirs, ecarts] = await Promise.all([
        appel('fn_admin_anomalies_paiement', { p_limite: 100 }),
        appel('fn_admin_avoirs', { p_limite: 100 }),
        appel('fn_admin_lister_ecarts'),
      ]);
      return json(200, { anomalies, avoirs, ecarts });
    }
    case 'avoir-emettre': {
      const candidat = identifiantFacultatif(corps.candidat, 'Candidat');
      const entreprise = identifiantFacultatif(corps.entreprise, 'Entreprise');
      if ((candidat === null) === (entreprise === null)) {
        throw new RequeteInvalideError('Indiquez un candidat ou une entreprise (un seul)');
      }
      const numero = await appel('fn_admin_emettre_avoir', {
        p_candidat: candidat, p_entreprise: entreprise,
        p_montant: nombre(corps.montant, 'Montant', 1, 100_000_000),
        p_motif: texte(corps.motif, 'Motif', 500),
      });
      return json(200, { ok: true, avoir: numero });
    }
    case 'ecart-traiter':
      await appel('fn_admin_traiter_ecart', {
        p_agregateur: code(corps.agregateur, 'Agrégateur'),
        p_reference: texte(corps.reference, 'Référence', 120),
        p_type: code(corps.type, "Type d'écart"),
        p_etat: code(corps.etat, 'État'),
        p_motif: texte(corps.motif, 'Motif', 500),
      });
      return json(200, { ok: true });

    case 'equipe':
      return json(200, await appel('fn_admin_lister_equipe'));
    case 'membre-creer': {
      const id = await appel('fn_admin_creer_utilisateur', {
        p_email: email(corps.email), p_nom: texte(corps.nom, 'Nom', 120), p_droits: listeCodes(corps.droits ?? [], 'Droits'),
      });
      return json(200, { ok: true, id });
    }
    case 'membre-droits':
      await appel('fn_admin_definir_droits', { p_cible: identifiant(corps.cible, 'Membre'), p_droits: listeCodes(corps.droits, 'Droits') });
      return json(200, { ok: true });
    case 'membre-statut':
      await appel('fn_admin_changer_statut_utilisateur', { p_cible: identifiant(corps.cible, 'Membre'), p_actif: booleen(corps.actif, 'Actif') });
      return json(200, { ok: true });
    case 'membre-reinitialiser':
      await appel('fn_admin_reinitialiser_totp', { p_cible: identifiant(corps.cible, 'Membre') });
      return json(200, { ok: true });

    case 'pays': {
      // E3 (DT-050) : conditions d'ouverture vérifiées par la base, pays par pays.
      const [pays, agregateurs, prets] = await Promise.all([
        appel('fn_admin_lister_pays'), appel('fn_admin_lister_agregateurs'), appel('fn_admin_pays_prets'),
      ]);
      return json(200, { pays, agregateurs, prets });
    }
    case 'pays-etat':
      await appel('fn_admin_changer_etat_pays', { p_code: code(corps.code, 'Pays'), p_etat: choix(corps.etat, 'État', ETATS_PAYS) });
      return json(200, { ok: true });
    case 'agregateur-actif':
      await appel('fn_admin_changer_actif_agregateur', { p_code: code(corps.code, 'Agrégateur'), p_actif: booleen(corps.actif, 'Actif') });
      return json(200, { ok: true });
    case 'agregateur-ajouter':
      // Un agrégateur ajouté depuis la console encaisse de l'argent réel ; le mode démonstration
      // reste réservé au code d'origine (super-administrateur, en base).
      await appel('fn_admin_ajouter_agregateur', { p_code: code(corps.code, 'Agrégateur'), p_nom: texte(corps.nom, 'Nom', 120), p_mode: 'reel' });
      return json(200, { ok: true });
    case 'agregateur-pays':
      await appel('fn_admin_associer_agregateur_pays', {
        p_agregateur: code(corps.agregateur, 'Agrégateur'),
        p_pays: code(corps.pays, 'Pays').toUpperCase(),
        p_priorite: nombre(corps.priorite ?? 1, 'Priorité', 1, 99, true),
        p_actif: booleen(corps.actif ?? true, 'Actif'),
      });
      return json(200, { ok: true });

    case 'ia': {
      const depuis = new Date(maintenant.getTime() - JOUR).toISOString();
      const [routeur, journal] = await Promise.all([
        appel('fn_admin_lister_ia'),
        appel('fn_admin_journal_appels_ia', { p_depuis: depuis }),
      ]);
      return json(200, { ...(routeur as object), journal });
    }
    case 'route-ia':
      await appel('fn_admin_modifier_route_ia', {
        p_tache: code(corps.tache, 'Tâche'),
        p_difficulte: choix(corps.difficulte, 'Difficulté', DIFFICULTES),
        p_principal: code(corps.principal, 'Modèle principal'),
        p_escalade: corps.escalade ? code(corps.escalade, "Modèle d'escalade") : null,
        p_secours: corps.secours ? code(corps.secours, 'Modèle de secours') : null,
        p_max_jetons: nombre(corps.maxJetons, 'Jetons de sortie', 1, 32000, true),
        p_delai_ms: nombre(corps.delaiMs, 'Délai', 1000, 600000, true),
        p_active: booleen(corps.active, 'Active'),
      });
      return json(200, { ok: true });
    case 'modele-ia':
      await appel('fn_admin_modifier_modele_ia', {
        p_code: code(corps.code, 'Modèle'),
        p_prix_entree: nombre(corps.prixEntree, "Prix d'entrée", 0, 1000),
        p_prix_sortie: nombre(corps.prixSortie, 'Prix de sortie', 0, 1000),
        p_actif: booleen(corps.actif, 'Actif'),
      });
      return json(200, { ok: true });

    // DT-066 : statut des entreprises tel qu'affiché par les sites officiels.
    case 'entreprises-statuts':
      return json(200, await appel('fn_admin_statuts_entreprises', { p_limite: 100 }));

    case 'avis':
      return json(200, await appel('fn_admin_lister_avis', { p_limite: 200 }));
    case 'avis-publier':
      await appel('fn_admin_publier_avis', { p_avis: identifiant(corps.avis, 'Avis'), p_publier: booleen(corps.publier, 'Publier') });
      return json(200, { ok: true });

    // S4 (DT-049) : commentaires des recruteurs que le filtre n'a pas su trancher.
    case 'commentaires':
      return json(200, await appel('fn_admin_commentaires_a_relire', { p_limite: 100 }));
    case 'commentaire-prendre':
      await appel('fn_admin_prendre_commentaire', { p_reaction: identifiant(corps.commentaire, 'Commentaire') });
      return json(200, { ok: true });
    case 'commentaire-decider':
      await appel('fn_admin_decider_commentaire', {
        p_reaction: identifiant(corps.commentaire, 'Commentaire'),
        p_transmettre: booleen(corps.transmettre, 'Transmettre'),
        p_motif: corps.motif === undefined || corps.motif === null || corps.motif === '' ? null : texte(corps.motif, 'Motif', 300),
      });
      return json(200, { ok: true });

    case 'cgu':
      return json(200, await appel('fn_admin_lister_versions_cgu'));
    case 'cgu-publier': {
      // Le texte validé est collé ici : la base le garde avec la version et contrôle son
      // empreinte SHA-256 (preuve de ce qui est accepté) ; la page publique le sert (E1, DT-046).
      const t = texte(corps.texte, 'Texte des CGU', 200_000);
      const id = await appel('fn_admin_publier_cgu_avec_texte', {
        p_public: choix(corps.public, 'Public', PUBLICS_CGU),
        p_pays: corps.pays ? code(corps.pays, 'Pays').toUpperCase() : null,
        p_version: texte(corps.version, 'Version', 40),
        p_texte: t,
        p_clause_ia: booleen(corps.clauseIa, 'Clause IA'),
        p_en_vigueur_le: dateFacultative(corps.enVigueurLe, 'Entrée en vigueur'),
      });
      return json(200, { ok: true, id });
    }

    case 'referentiels':
      return json(200, await appel('fn_admin_lire_referentiels'));
    case 'referentiel-enregistrer':
      return json(200, { ok: true, code: await appel('fn_admin_enregistrer_terme', lireFicheReference(corps)) });

    case 'journal':
      return json(200, await appel('fn_admin_lire_journal', { p_limite: 200 }));

    default:
      return json(404, { erreur: 'Adresse inconnue' });
  }
}

export async function traiterRequeteConsole(requete: Request, deps: DependancesConsole = {}): Promise<Response> {
  const origine = requete.headers.get('origin');
  const chemin = new URL(requete.url).pathname.replace(/\/+$/, '');
  const m = /^\/api\/console\/([a-z]+(?:-[a-z]+)*)$/.exec(chemin);
  if (!m) return avecCors(json(404, { erreur: 'Adresse inconnue' }), origine);
  if (requete.method === 'OPTIONS') return avecCors(new Response(null, { status: 204 }), origine);
  if (requete.method !== 'POST') return avecCors(json(405, { erreur: 'Méthode non permise' }), origine);

  const nom = m[1];
  const base: BaseConsole = { ...baseParDefaut, ...deps.base };
  const maintenant = (deps.maintenant ?? (() => new Date()))();
  try {
    const corps = await lireCorps(requete);
    let reponse: Response;
    if (nom === 'code') reponse = await demanderCode(corps, base, deps);
    else if (nom === 'verifier') reponse = await verifierCode(corps, base, deps, maintenant);
    else if (nom === 'authentifier') reponse = await authentifier(requete, corps, base, maintenant);
    else {
      const membre = verifierJeton(jeton(requete), 'session-console', maintenant);
      const profil = await base.lireProfilConsole(membre);
      if (!profil) throw new JetonInvalideError('Compte désactivé');
      reponse = await action(nom, corps, profil, (f, params) => base.appeler(f, membre, params), maintenant);
    }
    return avecCors(reponse, origine);
  } catch (e) {
    return avecCors(reponseErreur(e), origine);
  }
}
