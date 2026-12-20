import {
  campagnesAEnvoyer,
  ciblesActivation,
  cloturerCampagneActivation,
  creerCampagneActivation,
  lireCampagneActivation,
  noterSollicitation,
  issueSollicitation,
  type CampagneActivation,
  type CanalActivation,
  type CibleActivation,
  type SegmentActivation,
} from '../../transversal/agent-21-supabase';
import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  obtenirResultatTacheIA,
  PROMPT_MESSAGE_ACTIVATION,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import {
  envoyeurEmailParDefaut,
  envoyeurMessageInterneParDefaut,
  envoyeurEmailSimule,
  envoyeurSmsSimule,
  envoyeurSmsParDefaut,
  type EnvoyeurEmail,
  type EnvoyeurMessageInterne,
  type EnvoyeurSmsReel,
} from '../../communication/agent-16-notification';
import { signerJeton } from '../../../shared/jetons';
import { urlPubliqueElitejob } from '../../../shared/configuration';

// Agent #25 — Marketing & Activation (DT-036). Relance des candidats inscrits qui se sont arrêtés
// en chemin, par segment. Ces messages sont prévus par les CGU acceptées à l'inscription (pas d'accord
// séparé) ; le candidat peut les refuser par le lien de désabonnement. Au plus un message sur 14 jours.
// Chaque message est rédigé en brouillon (IA Flash, ou à la main), validé par un administrateur,
// puis envoyé par #16 avec un lien de désabonnement. Les réseaux sociaux sont confiés à l'agence
// IA du fondateur : cet agent ne publie rien en ligne.

export const DELAI_ENTRE_SOLLICITATIONS_JOURS = 14;
export const LIMITE_PAR_CAMPAGNE = 500;
export const DUREE_LIEN_DESABONNEMENT_JOURS = 90;
const LONGUEUR_MAX: Record<CanalActivation, number> = { email: 1200, sms: 160, interne: 1200 };

export const SEGMENTS: Record<SegmentActivation, string> = {
  profil_incomplet: 'Candidats dont le profil est vide ou peu rempli. Action : compléter le profil et faire le diagnostic gratuit du CV.',
  sans_palier: 'Inscrits depuis plus d\'une semaine sans certification. Action : découvrir la certification et ses niveaux.',
  certification_inachevee: 'Candidats qui ont payé un niveau mais n\'ont pas fini d\'envoyer leurs pièces. Action : envoyer les pièces manquantes (sans nouveau paiement).',
  non_visible: 'Candidats certifiés Bronze ou Argent, pas encore visibles des recruteurs (visibles à partir d\'Or). Action : passer au niveau supérieur.',
};

const INTERDITS = [
  /\d[\d\s.]*\s?(?:F\s?CFA|FCFA|XOF|francs?\s+CFA|F)\b/i,
  /https?:\/\/|www\./i,
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/,
  /\+?\d(?:[\s.-]?\d){7,}/,
  /garanti|embauche assur/i,
];

function messageAcceptable(canal: CanalActivation, sujet: unknown, message: unknown): message is string {
  if (typeof message !== 'string') return false;
  const m = message.trim();
  if (m.length < 20 || m.length > LONGUEUR_MAX[canal]) return false;
  if (canal === 'email' && (typeof sujet !== 'string' || sujet.trim().length < 3 || sujet.trim().length > 120)) return false;
  return !INTERDITS.some((r) => r.test(m) || (typeof sujet === 'string' && r.test(sujet)));
}

export interface DependancesActivation {
  routeur?: DependancesRouteurIA;
  creer?: typeof creerCampagneActivation;
  lire?: typeof lireCampagneActivation;
  cibles?: typeof ciblesActivation;
  noter?: typeof noterSollicitation;
  noterIssue?: typeof issueSollicitation;
  cloturer?: typeof cloturerCampagneActivation;
  email?: EnvoyeurEmail;
  sms?: EnvoyeurSmsReel;
  interne?: EnvoyeurMessageInterne;
  lienDesabonnement?: (candidatId: string) => string;
}

export type IssuePreparation = { statut: 'brouillon'; campagneId: string; sujet: string | null; message: string } | { statut: 'en_attente' };

/** Rédige un brouillon de campagne pour un segment ; rien n'est envoyé. */
export async function preparerCampagne(
  segment: SegmentActivation,
  canal: CanalActivation,
  deps: DependancesActivation = {}
): Promise<IssuePreparation> {
  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'message-activation',
        agent: '#25',
        candidatId: null,
        prompt: PROMPT_MESSAGE_ACTIVATION,
        contenu: { texte: `CANAL : ${canal}\nLONGUEUR MAXIMALE DU MESSAGE : ${LONGUEUR_MAX[canal]} caractères\nPUBLIC ET ACTION : ${SEGMENTS[segment]}` },
        suffisant: (x) => typeof x.confiance === 'number' && x.confiance >= 0.7 && messageAcceptable(canal, x.sujet, x.message),
      },
      deps.routeur ?? dependancesRouteurIAParDefaut()
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return { statut: 'en_attente' };
    throw erreur;
  }
  const sujet = canal === 'email' ? String(r.sujet).trim() : null;
  const message = String(r.message).trim();
  const campagneId = await (deps.creer ?? creerCampagneActivation)({ segment, canal, sujet, message });
  return { statut: 'brouillon', campagneId, sujet, message };
}

export function lienDesabonnement(candidatId: string, maintenant: Date = new Date()): string {
  const jeton = signerJeton(candidatId, 'desabonnement-marketing',
    new Date(maintenant.getTime() + DUREE_LIEN_DESABONNEMENT_JOURS * 24 * 3600 * 1000));
  return `${urlPubliqueElitejob()}/desabonnement.html#jeton=${jeton}`;
}

export interface BilanCampagne {
  campagneId: string;
  cibles: number;
  envoyes: number; // livrés (boîte du candidat, fournisseur d'email ou de SMS)
  ignores: number;
  echecs: number;
  simulations: number; // simulés (développement) : jamais comptés comme envoyés (A5)
}

type IssueEnvoi = 'livree' | 'simulee';

async function envoyer(c: CampagneActivation, cible: CibleActivation, lien: string, deps: DependancesActivation): Promise<IssueEnvoi> {
  if (c.canal === 'email') {
    const envoyeur = deps.email ?? envoyeurEmailParDefaut();
    await envoyeur.envoyer(cible.email, c.sujet ?? 'Elite Job',
      `${c.message}\n\nVous recevez ce message car vous êtes inscrit sur Elite Job. ` +
      `Pour ne plus les recevoir : ${lien}`);
    return envoyeur === envoyeurEmailSimule ? 'simulee' : 'livree';
  }
  if (c.canal === 'sms') {
    const envoyeur = deps.sms ?? envoyeurSmsParDefaut();
    await envoyeur.envoyer(cible.telephone, `${c.message} Stop : ${lien}`);
    return envoyeur === envoyeurSmsSimule ? 'simulee' : 'livree';
  }
  const issue = await (deps.interne ?? envoyeurMessageInterneParDefaut).envoyer(cible.candidatId, c.sujet ?? 'Elite Job',
    `${c.message}\n\nPour ne plus recevoir ces messages : ${lien}`, { origine: 'activation' });
  return issue === 'simule' ? 'simulee' : 'livree';
}

/** Envoie une campagne validée par un administrateur, une seule fois. */
export async function executerCampagne(campagneId: string, deps: DependancesActivation = {}): Promise<BilanCampagne> {
  const c = await (deps.lire ?? lireCampagneActivation)(campagneId);
  if (!c) throw new Error('Campagne inconnue');
  if (c.statut !== 'validee') throw new Error('Seule une campagne validée par un administrateur peut être envoyée');

  const cibles = await (deps.cibles ?? ciblesActivation)(c.segment, c.canal, DELAI_ENTRE_SOLLICITATIONS_JOURS, LIMITE_PAR_CAMPAGNE);
  const bilan: BilanCampagne = { campagneId, cibles: cibles.length, envoyes: 0, ignores: 0, echecs: 0, simulations: 0 };
  const lien = deps.lienDesabonnement ?? ((id: string) => lienDesabonnement(id));
  const noterIssue = deps.noterIssue ?? issueSollicitation;
  for (const cible of cibles) {
    // Noté avant l'envoi, sous verrou : accord retiré ou relance récente = ignoré.
    if (!(await (deps.noter ?? noterSollicitation)(campagneId, cible.candidatId, DELAI_ENTRE_SOLLICITATIONS_JOURS))) {
      bilan.ignores++;
      continue;
    }
    // Issue notée après l'envoi (A5) : une simulation ou un échec ne bloque pas la relance suivante.
    let issue: IssueEnvoi | 'echec';
    try {
      issue = await envoyer(c, cible, lien(cible.candidatId), deps);
    } catch (e) {
      issue = 'echec';
      console.error('[#25] envoi en échec :', e instanceof Error ? e.name : 'erreur');
    }
    if (issue === 'livree') bilan.envoyes++;
    else if (issue === 'simulee') bilan.simulations++;
    else bilan.echecs++;
    await noterIssue(campagneId, cible.candidatId, issue);
  }
  await (deps.cloturer ?? cloturerCampagneActivation)(campagneId, bilan.envoyes, bilan.echecs, bilan.simulations);
  return bilan;
}

// ---------------------------------------------------------------------------
// Déclenchement automatique (contrôle des agents du 20/12/2026) : la tâche planifiée
// `lancer.ts` envoie les campagnes validées par un administrateur, les plus anciennes
// d'abord. Une campagne en échec reste `validee` et sera reprise au passage suivant : les
// candidats déjà sollicités par cette campagne ne le sont jamais deux fois (base).
// ---------------------------------------------------------------------------

export interface DependancesEnvoiCampagnes {
  aEnvoyer?: (limite: number) => Promise<string[]>;
  executer?: (campagneId: string) => Promise<BilanCampagne>;
}

export interface BilanEnvoiCampagnes {
  campagnes: number;
  envoyees: number;
  echecs: number;
  messagesEnvoyes: number;
  simulations: number;
}

export async function envoyerCampagnesValidees(
  deps: DependancesEnvoiCampagnes = {},
  limite = 10
): Promise<BilanEnvoiCampagnes> {
  const ids = await (deps.aEnvoyer ?? ((l: number) => campagnesAEnvoyer(l)))(limite);
  const executer = deps.executer ?? ((id: string) => executerCampagne(id));
  const bilan: BilanEnvoiCampagnes = { campagnes: ids.length, envoyees: 0, echecs: 0, messagesEnvoyes: 0, simulations: 0 };
  for (const id of ids) {
    try {
      const b = await executer(id);
      bilan.envoyees++;
      bilan.messagesEnvoyes += b.envoyes;
      bilan.simulations += b.simulations;
    } catch (e) {
      bilan.echecs++;
      console.error('[#25] campagne en échec :', e instanceof Error ? e.name : 'erreur');
    }
  }
  return bilan;
}
