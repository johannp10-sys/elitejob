import { randomInt, randomUUID } from 'node:crypto';
import {
  getCandidat,
  existsCandidatByTelephone,
  existsCandidatByEmail,
  creerVerificationContact,
  invaliderVerificationsPrecedentes,
  getVerificationActive,
  getVerificationParValeur,
  marquerVerificationConsommee,
  marquerVerificationVerifiee,
  incrementerTentativesVerification,
  compterVerificationsDepuis,
  marquerTelephoneVerifie,
  marquerEmailVerifie,
  appliquerChangementContact,
  type VerificationContact,
} from '../../transversal/agent-21-supabase';
import { EnvoyeurSms, envoyeurCodeTelephoneNiveau1ParDefaut } from './sms';
import { EnvoyeurEmail, envoyeurEmailNiveau1ParDefaut } from './email';
import { urlPubliqueElitejob } from '../../../shared/configuration';

// Étape 0 (Agent #1) : vérification téléphone/email avant toute autre étape
// de certification. Cf. BACKEND_SPEC.md §4 : code SMS 5 chiffres, expiration
// 120s ; vérification email par lien.
//
// Changement de contact (DT-015) : TOUTE modification de téléphone, d'email ou de
// WhatsApp déclenche une re-vérification GRATUITE. Un code est envoyé au NOUVEAU
// contact ; tant qu'il n'est pas confirmé, l'ANCIEN contact reste en place et la
// modification n'a pas lieu (garanti aussi par la base : trigger
// fn_appliquer_changement_contact).

const TAILLE_CODE_SMS = 5;
const DUREE_EXPIRATION_SMS_MS = 120_000; // 120s, BACKEND_SPEC.md §4
const TENTATIVES_MAX_CODE = 5;
// Durée non spécifiée par BACKEND_SPEC.md pour le lien email — choix
// raisonnable (24h), à ajuster si besoin.
const DUREE_EXPIRATION_EMAIL_MS = 24 * 60 * 60 * 1000;

const FORMAT_E164 = /^\+[1-9][0-9]{7,14}$/;
const FORMAT_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class TelephoneOuEmailDejaUtiliseError extends Error {}
export class CodeInvalideOuExpireError extends Error {}
export class ContactInvalideError extends Error {}
export class TelephoneDejaVerifieError extends Error {}
export class CodeTropRapprocheError extends Error {}

// Délai minimal entre deux envois de code au même numéro (coût des SMS, abus).
const DELAI_ENTRE_DEUX_CODES_MS = 60_000;
/** Changements de contact : 10 demandes par jour au plus et par candidat (SMS payants, DT-054). */
const CHANGEMENTS_CONTACT_MAX_PAR_JOUR = 10;

export type CanalContact = 'telephone' | 'email' | 'whatsapp';

export async function verifierUnicite(telephone: string, email: string): Promise<void> {
  const [telephoneExiste, emailExiste] = await Promise.all([
    existsCandidatByTelephone(telephone),
    existsCandidatByEmail(email),
  ]);

  if (telephoneExiste) {
    throw new TelephoneOuEmailDejaUtiliseError('Ce numéro de téléphone est déjà utilisé');
  }
  if (emailExiste) {
    throw new TelephoneOuEmailDejaUtiliseError('Cet email est déjà utilisé');
  }
}

function genererCodeSms(): string {
  return String(randomInt(0, 10 ** TAILLE_CODE_SMS)).padStart(TAILLE_CODE_SMS, '0');
}

// Envoie un code à 5 chiffres au numéro donné (téléphone ou WhatsApp). Le code est
// lié à ce numéro précis (`cible`).
// Depuis le 21/12/2026 (décision du fondateur), le code part par WhatsApp (Meta Cloud API,
// pas encore branché) ; le SMS reste une option, non branchée par défaut.
async function demarrerVerificationNumero(
  candidatId: string,
  canal: 'telephone' | 'whatsapp',
  numero: string,
  envoyeur: EnvoyeurSms
): Promise<void> {
  await invaliderVerificationsPrecedentes(candidatId, canal);

  const code = genererCodeSms();
  const expireLe = new Date(Date.now() + DUREE_EXPIRATION_SMS_MS);

  await creerVerificationContact({ candidatId, canal, valeur: code, cible: numero, expireLe });
  await envoyeur.envoyer(
    numero,
    `Elite Job : votre code de vérification est ${code} (valable 2 minutes)`
  );
}

export function demarrerVerificationTelephone(
  candidatId: string,
  telephone: string,
  envoyeur: EnvoyeurSms = envoyeurCodeTelephoneNiveau1ParDefaut()
): Promise<void> {
  return demarrerVerificationNumero(candidatId, 'telephone', telephone, envoyeur);
}

// Espace candidat (C1, audit du 19/12/2026, DT-046) : envoie le code (WhatsApp) au numéro de
// l'inscription. Refusé si le numéro est déjà confirmé ou si un code vient de partir.
export async function envoyerCodeTelephoneInscrit(
  candidatId: string,
  envoyeur: EnvoyeurSms = envoyeurCodeTelephoneNiveau1ParDefaut(),
  maintenant: Date = new Date()
): Promise<void> {
  const candidat = await getCandidat(candidatId);
  if (candidat.telephoneVerifie) throw new TelephoneDejaVerifieError('Numéro déjà confirmé');
  const precedent = await getVerificationActive(candidatId, 'telephone');
  if (precedent && precedent.cible === candidat.telephone) {
    const envoyeLe = precedent.expireLe.getTime() - DUREE_EXPIRATION_SMS_MS;
    if (maintenant.getTime() - envoyeLe < DELAI_ENTRE_DEUX_CODES_MS) {
      throw new CodeTropRapprocheError('Un code vient d\'être envoyé : attendez une minute avant d\'en demander un autre');
    }
  }
  await demarrerVerificationNumero(candidatId, 'telephone', candidat.telephone, envoyeur);
}

export function demarrerVerificationWhatsapp(
  candidatId: string,
  numeroWhatsapp: string,
  envoyeur: EnvoyeurSms = envoyeurCodeTelephoneNiveau1ParDefaut()
): Promise<void> {
  return demarrerVerificationNumero(candidatId, 'whatsapp', numeroWhatsapp, envoyeur);
}

// Une fois le code/lien confirmé : soit c'est le contact actuel (première vérification
// à l'inscription / au niveau 1) et on le marque vérifié, soit c'est un NOUVEAU
// contact et on applique le changement (la base refuse si la vérification manque).
async function finaliserVerification(verification: VerificationContact): Promise<void> {
  await marquerVerificationConsommee(verification.id);
  await marquerVerificationVerifiee(verification.id);

  const candidat = await getCandidat(verification.candidatId);
  const actuel =
    verification.canal === 'telephone'
      ? candidat.telephone
      : verification.canal === 'email'
        ? candidat.email
        : candidat.numeroWhatsapp;

  if (verification.cible === actuel) {
    if (verification.canal === 'telephone') {
      await marquerTelephoneVerifie(verification.candidatId);
    } else if (verification.canal === 'email') {
      await marquerEmailVerifie(verification.candidatId);
    }
    return;
  }

  await appliquerChangementContact(verification.candidatId, verification.canal, verification.cible);
}

export async function confirmerCodeContact(
  candidatId: string,
  canal: 'telephone' | 'whatsapp',
  code: string
): Promise<void> {
  const verification = await getVerificationActive(candidatId, canal);

  if (!verification) {
    throw new CodeInvalideOuExpireError('Aucun code en attente pour ce candidat');
  }
  if (verification.expireLe.getTime() < Date.now()) {
    throw new CodeInvalideOuExpireError('Code expiré');
  }
  // Cinq essais au plus par code (un code à 5 chiffres ne doit pas pouvoir être deviné).
  if (verification.tentatives >= TENTATIVES_MAX_CODE) {
    throw new CodeInvalideOuExpireError('Trop d\'essais : demandez un nouveau code');
  }
  if (verification.valeur !== code) {
    await incrementerTentativesVerification(verification.id);
    throw new CodeInvalideOuExpireError('Code incorrect');
  }

  await finaliserVerification(verification);
}

export function confirmerCodeTelephone(candidatId: string, code: string): Promise<void> {
  return confirmerCodeContact(candidatId, 'telephone', code);
}

export function confirmerCodeWhatsapp(candidatId: string, code: string): Promise<void> {
  return confirmerCodeContact(candidatId, 'whatsapp', code);
}

export async function demarrerVerificationEmail(
  candidatId: string,
  email: string,
  envoyeur: EnvoyeurEmail = envoyeurEmailNiveau1ParDefaut()
): Promise<void> {
  await invaliderVerificationsPrecedentes(candidatId, 'email');

  const token = randomUUID();
  const expireLe = new Date(Date.now() + DUREE_EXPIRATION_EMAIL_MS);

  await creerVerificationContact({ candidatId, canal: 'email', valeur: token, cible: email, expireLe });
  await envoyeur.envoyer(
    email,
    `Confirmez votre email Elite Job : ${urlPubliqueElitejob()}/verifier-email.html?token=${token}`
  );
}

export async function confirmerLienEmail(token: string): Promise<void> {
  const verification = await getVerificationParValeur('email', token);

  if (!verification || verification.expireLe.getTime() < Date.now()) {
    throw new CodeInvalideOuExpireError('Lien invalide ou expiré');
  }

  await finaliserVerification(verification);
}

// Demande de changement de contact : valide le nouveau contact, puis envoie le code
// (ou le lien) au NOUVEAU contact. L'ancien contact n'est pas modifié ici.
export async function demarrerChangementContact(
  candidatId: string,
  canal: CanalContact,
  nouveauContact: string,
  envoyeurs: { sms?: EnvoyeurSms; email?: EnvoyeurEmail } = {}
): Promise<void> {
  // Limite de fréquence AVANT tout contrôle d'unicité (pas d'énumération, pas d'envois en masse) :
  // une demande par minute et par canal, 10 par jour.
  const maintenant = Date.now();
  if (await compterVerificationsDepuis(candidatId, new Date(maintenant - DELAI_ENTRE_DEUX_CODES_MS), canal) > 0) {
    throw new CodeTropRapprocheError('Une confirmation vient d\'être envoyée : attendez une minute avant d\'en demander une autre');
  }
  if (await compterVerificationsDepuis(candidatId, new Date(maintenant - 86_400_000)) >= CHANGEMENTS_CONTACT_MAX_PAR_JOUR) {
    throw new CodeTropRapprocheError('Trop de demandes aujourd\'hui : réessayez demain');
  }

  const candidat = await getCandidat(candidatId);
  const actuel =
    canal === 'telephone' ? candidat.telephone : canal === 'email' ? candidat.email : candidat.numeroWhatsapp;

  if (nouveauContact === actuel) {
    throw new ContactInvalideError('Le nouveau contact est identique au contact actuel');
  }

  if (canal === 'email') {
    if (!FORMAT_EMAIL.test(nouveauContact)) {
      throw new ContactInvalideError("Format d'email invalide");
    }
    if (await existsCandidatByEmail(nouveauContact)) {
      throw new TelephoneOuEmailDejaUtiliseError('Cet email est déjà utilisé');
    }
    return demarrerVerificationEmail(candidatId, nouveauContact, envoyeurs.email);
  }

  if (!FORMAT_E164.test(nouveauContact)) {
    throw new ContactInvalideError('Numéro invalide : format international attendu (ex. +22507000000)');
  }

  if (canal === 'telephone') {
    if (await existsCandidatByTelephone(nouveauContact)) {
      throw new TelephoneOuEmailDejaUtiliseError('Ce numéro de téléphone est déjà utilisé');
    }
    return demarrerVerificationTelephone(candidatId, nouveauContact, envoyeurs.sms);
  }

  return demarrerVerificationWhatsapp(candidatId, nouveauContact, envoyeurs.sms);
}
