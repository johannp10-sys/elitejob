import { createHmac, timingSafeEqual } from 'node:crypto';
import type { StatutPaiement } from '../agent-21-supabase';
import type { Agregateur, AvisPaiement, DemandePaiement, NotificationPaiement, PaiementOuvert } from './agregateur';

// Adaptateur de démonstration (agrégateur `demo`, sans argent réel). Il imite le circuit réel :
// une page de paiement, puis une notification signée (HMAC-SHA256 du corps brut).
// Le secret vient de la configuration (coffre de secrets), jamais du code.

const STATUTS: StatutPaiement[] = ['en_attente', 'reussi', 'echoue', 'expire'];
export const ENTETE_SIGNATURE = 'x-elitejob-signature';

export class AgregateurSimule implements Agregateur {
  readonly code: string;
  private readonly secret: string;
  private readonly statuts = new Map<string, NotificationPaiement>();

  constructor(options: { secret: string; code?: string }) {
    if (!options.secret || options.secret.length < 16) {
      throw new Error('Secret de signature absent ou trop court (16 caractères au moins)');
    }
    this.secret = options.secret;
    this.code = options.code ?? 'demo';
  }

  async ouvrirPaiement(demande: DemandePaiement): Promise<PaiementOuvert> {
    this.statuts.set(demande.reference, {
      reference: demande.reference,
      statut: 'en_attente',
      montant: demande.montant,
      devise: demande.devise,
    });
    return { urlPaiement: `https://paiement.demo.invalid/payer/${encodeURIComponent(demande.reference)}` };
  }

  signer(corpsBrut: string): string {
    return createHmac('sha256', this.secret).update(corpsBrut, 'utf8').digest('hex');
  }

  /** Fabrique la notification qu'enverrait l'agrégateur (démonstration et tests). */
  notifier(n: NotificationPaiement): { corpsBrut: string; entetes: Record<string, string> } {
    this.statuts.set(n.reference, n);
    const corpsBrut = JSON.stringify(n);
    return { corpsBrut, entetes: { [ENTETE_SIGNATURE]: this.signer(corpsBrut) } };
  }

  /** Avis signé sans statut, comme CinetPay : la plateforme doit interroger `lireStatut`. */
  notifierSansStatut(reference: string): { corpsBrut: string; entetes: Record<string, string> } {
    const corpsBrut = JSON.stringify({ reference });
    return { corpsBrut, entetes: { [ENTETE_SIGNATURE]: this.signer(corpsBrut) } };
  }

  verifierNotification(
    corpsBrut: string,
    entetes: Record<string, string | undefined>
  ): NotificationPaiement | AvisPaiement | null {
    const recue = entetes[ENTETE_SIGNATURE];
    if (!recue) {
      return null;
    }
    const attendue = Buffer.from(this.signer(corpsBrut), 'utf8');
    const fournie = Buffer.from(recue, 'utf8');
    if (attendue.length !== fournie.length || !timingSafeEqual(attendue, fournie)) {
      return null;
    }
    let brut: unknown;
    try {
      brut = JSON.parse(corpsBrut);
    } catch {
      return null;
    }
    return lireNotification(brut);
  }

  async lireStatut(reference: string): Promise<NotificationPaiement | null> {
    return this.statuts.get(reference) ?? null;
  }
}

function lireNotification(brut: unknown): NotificationPaiement | AvisPaiement | null {
  if (typeof brut !== 'object' || brut === null) {
    return null;
  }
  const o = brut as Record<string, unknown>;
  if (o.statut === undefined) {
    return typeof o.reference === 'string' && o.reference !== '' ? { reference: o.reference } : null;
  }
  if (typeof o.reference !== 'string' || typeof o.devise !== 'string' || typeof o.montant !== 'number'
      || !STATUTS.includes(o.statut as StatutPaiement)) {
    return null;
  }
  return {
    reference: o.reference,
    statut: o.statut as StatutPaiement,
    montant: o.montant,
    devise: o.devise,
    moyenPaiement: typeof o.moyenPaiement === 'string' ? o.moyenPaiement : undefined,
  };
}
