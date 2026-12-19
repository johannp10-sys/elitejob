import { createHash, timingSafeEqual } from 'node:crypto';
import type { StatutPaiement } from '../agent-21-supabase';
import { estEnProduction, urlApiElitejob, urlPubliqueElitejob } from '../../../shared/configuration';
import type { Agregateur, AvisPaiement, DemandePaiement, NotificationPaiement, PaiementOuvert } from './agregateur';

// Adaptateur PayDunya (choisi par le fondateur le 18/12/2026). PayDunya (Dunya Digital Payment) est
// agréé par la BCEAO en Côte d'Ivoire et au Sénégal ; sa documentation (SOFTPAY) montre aussi
// Orange Money et Moov au Burkina et au Mali. Les pays où il est actif sont un réglage de la
// console (agregateurs_pays), jamais du code.
//
// Circuit : la plateforme crée une facture PayDunya (« checkout invoice ») et renvoie le client sur
// la page PayDunya ; PayDunya notifie ensuite l'adresse de rappel. La notification n'est jamais
// crue sur parole : son « hash » (SHA-512 de la clé principale) prouve seulement qu'elle vient de
// PayDunya, puis la plateforme relit le vrai statut par l'API (confirm) avant de confirmer quoi
// que ce soit. Les clés viennent de l'environnement du serveur, définies par le fondateur.

const URL_LIVE = 'https://app.paydunya.com/api/v1';
const URL_TEST = 'https://app.paydunya.com/sandbox-api/v1';
const DELAI_MS = 15_000;
const CODE = 'paydunya';

export interface ConfigurationPayDunya {
  cleMaitre: string;
  clePrivee: string;
  jeton: string;
  /** `test` : bac à sable PayDunya, sans argent réel. `live` : paiements réels. */
  mode: 'test' | 'live';
  /** Adresse publique des pages (retour du client). */
  urlPublique: string;
  /** Adresse de l'API (notification de PayDunya). */
  urlApi: string;
  nomBoutique?: string;
}

export class PayDunyaRefuseError extends Error {
  constructor(message: string, readonly statut?: number) {
    super(message);
    this.name = 'PayDunyaRefuseError';
  }
}

const STATUTS_PAYDUNYA: Record<string, StatutPaiement> = {
  completed: 'reussi',
  pending: 'en_attente',
  cancelled: 'echoue',
  failed: 'echoue',
  expired: 'expire',
};

export class AgregateurPayDunya implements Agregateur {
  readonly code = CODE;
  private readonly base: string;
  private readonly empreinteCle: Buffer;

  constructor(
    private readonly config: ConfigurationPayDunya,
    private readonly fetchImpl: typeof fetch = fetch
  ) {
    if (!config.cleMaitre || !config.clePrivee || !config.jeton) throw new Error('Clés PayDunya manquantes');
    if (config.mode !== 'test' && config.mode !== 'live') throw new Error('Mode PayDunya invalide');
    this.base = config.mode === 'live' ? URL_LIVE : URL_TEST;
    this.empreinteCle = Buffer.from(createHash('sha512').update(config.cleMaitre, 'utf8').digest('hex'), 'utf8');
  }

  private entetes(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'PAYDUNYA-MASTER-KEY': this.config.cleMaitre,
      'PAYDUNYA-PRIVATE-KEY': this.config.clePrivee,
      'PAYDUNYA-TOKEN': this.config.jeton,
    };
  }

  async ouvrirPaiement(demande: DemandePaiement): Promise<PaiementOuvert> {
    if (demande.devise !== 'XOF') throw new PayDunyaRefuseError(`Devise ${demande.devise} non prise en charge par PayDunya`);
    if (!Number.isInteger(demande.montant) || demande.montant <= 0) throw new PayDunyaRefuseError('Montant invalide');
    const page = `${this.config.urlPublique}/espace-${demande.espace ?? 'candidat'}.html`;
    const corps = {
      invoice: { total_amount: demande.montant, description: demande.description.slice(0, 200) },
      store: { name: this.config.nomBoutique ?? 'Elite Job', website_url: this.config.urlPublique },
      custom_data: { reference: demande.reference },
      actions: {
        callback_url: `${this.config.urlApi}/api/paiement/notification/${CODE}`,
        return_url: `${page}?paiement=retour`,
        cancel_url: `${page}?paiement=annule`,
      },
    };
    const r = await this.fetchImpl(`${this.base}/checkout-invoice/create`, {
      method: 'POST',
      headers: this.entetes(),
      body: JSON.stringify(corps),
      signal: AbortSignal.timeout(DELAI_MS),
    });
    const reponse = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    if (!r.ok || !reponse || reponse.response_code !== '00' || typeof reponse.response_text !== 'string') {
      throw new PayDunyaRefuseError('PayDunya a refusé la facture', r.status);
    }
    const url = new URL(reponse.response_text);
    if (url.protocol !== 'https:' || !(url.hostname === 'paydunya.com' || url.hostname.endsWith('.paydunya.com'))) {
      throw new PayDunyaRefuseError('Adresse de paiement PayDunya inattendue');
    }
    // F2 (audit du 19/12/2026) : le jeton de la facture est rendu pour être gardé en base ; sans
    // lui, une notification perdue ne pourrait plus être rattrapée.
    const jeton = typeof reponse.token === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(reponse.token) ? reponse.token : undefined;
    return jeton ? { urlPaiement: url.toString(), jeton } : { urlPaiement: url.toString() };
  }

  verifierNotification(corpsBrut: string, entetes: Record<string, string | undefined>): AvisPaiement | null {
    const type = (entetes['content-type'] ?? entetes['Content-Type'] ?? '').toLowerCase();
    const brut = type.includes('json') ? lireJson(corpsBrut) : lireFormulaire(corpsBrut) ?? lireJson(corpsBrut);
    const data = objet(objet(brut)?.data);
    if (!data || typeof data.hash !== 'string') return null;
    const fourni = Buffer.from(data.hash.toLowerCase(), 'utf8');
    if (fourni.length !== this.empreinteCle.length || !timingSafeEqual(fourni, this.empreinteCle)) return null;
    const reference = objet(data.custom_data)?.reference;
    const jeton = objet(data.invoice)?.token;
    if (typeof reference !== 'string' || reference === '' || typeof jeton !== 'string' || jeton === '') return null;
    // Aucun statut retenu ici : la plateforme relit le statut chez PayDunya (lireStatut).
    return { reference, jeton };
  }

  async lireStatut(reference: string, jeton?: string): Promise<NotificationPaiement | null> {
    // PayDunya ne retrouve un paiement que par son jeton : sans lui, rien n'est lu.
    if (!jeton || !/^[A-Za-z0-9_-]{1,100}$/.test(jeton)) return null;
    const r = await this.fetchImpl(`${this.base}/checkout-invoice/confirm/${encodeURIComponent(jeton)}`, {
      method: 'GET',
      headers: this.entetes(),
      signal: AbortSignal.timeout(DELAI_MS),
    });
    if (r.status >= 500) throw new PayDunyaRefuseError('PayDunya indisponible', r.status);
    const reponse = objet(await r.json().catch(() => null));
    if (!r.ok || !reponse || reponse.response_code !== '00') return null;
    if (objet(reponse.custom_data)?.reference !== reference) return null;
    const statut = typeof reponse.status === 'string' ? STATUTS_PAYDUNYA[reponse.status] : undefined;
    const montant = Number(objet(reponse.invoice)?.total_amount);
    if (!statut || !Number.isFinite(montant)) return null;
    return { reference, statut, montant, devise: 'XOF' };
  }
}

function objet(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function lireJson(texte: string): unknown {
  try {
    return JSON.parse(texte);
  } catch {
    return null;
  }
}

/** Formulaire encodé « data[invoice][token]=… » (format des notifications PayDunya) en objet. */
export function lireFormulaire(texte: string): Record<string, unknown> | null {
  if (!texte.includes('=')) return null;
  const racine: Record<string, unknown> = {};
  for (const [cle, valeur] of new URLSearchParams(texte)) {
    const m = /^([^[\]]+)((?:\[[^[\]]*\])*)$/.exec(cle);
    if (!m) continue;
    const chemin = [m[1], ...[...m[2].matchAll(/\[([^[\]]*)\]/g)].map((x) => x[1])];
    if (chemin.some((p) => p === '' || p === '__proto__' || p === 'constructor' || p === 'prototype')) continue;
    let noeud = racine;
    for (let i = 0; i < chemin.length - 1; i++) {
      const suivant = objet(noeud[chemin[i]]) ?? {};
      noeud[chemin[i]] = suivant;
      noeud = suivant;
    }
    noeud[chemin[chemin.length - 1]] = valeur;
  }
  // `data` peut aussi arriver en un seul champ JSON.
  if (typeof racine.data === 'string') racine.data = lireJson(racine.data);
  return racine;
}

/**
 * Adaptateurs réels réglés sur ce serveur. PayDunya n'est branché que si ses trois clés et
 * l'adresse de l'API sont définies ; en production, seul le mode `live` est accepté (un paiement de
 * bac à sable ne doit jamais activer un service).
 */
export function agregateursDuServeur(env: Record<string, string | undefined> = process.env): Record<string, Agregateur> {
  const agregateurs: Record<string, Agregateur> = {};
  try {
    brancherPayDunya(env, agregateurs);
  } catch (e) {
    // Réglage invalide (adresse non https…) : PayDunya reste débranché, le paiement répond
    // « pas encore ouvert » au lieu de faire tomber l'API.
    console.error('[paiement] PayDunya non branché :', e instanceof Error ? e.message : typeof e);
  }
  return agregateurs;
}

function brancherPayDunya(env: Record<string, string | undefined>, agregateurs: Record<string, Agregateur>): void {
  const cleMaitre = env.PAYDUNYA_MASTER_KEY?.trim();
  const clePrivee = env.PAYDUNYA_PRIVATE_KEY?.trim();
  const jeton = env.PAYDUNYA_TOKEN?.trim();
  const mode = env.PAYDUNYA_MODE?.trim() === 'live' ? 'live' : 'test';
  const urlApi = urlApiElitejob(env);
  if (cleMaitre && clePrivee && jeton && urlApi && (mode === 'live' || !estEnProduction())) {
    agregateurs[CODE] = new AgregateurPayDunya({
      cleMaitre, clePrivee, jeton, mode, urlApi, urlPublique: urlPubliqueElitejob(),
    });
  }
}
