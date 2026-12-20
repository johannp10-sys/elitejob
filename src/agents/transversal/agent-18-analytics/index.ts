import {
  lireStatistiquesCandidat,
  lireTableauDeBordBrut,
  type StatistiquesCandidatBrutes,
} from '../agent-21-supabase';

// Agent #18 Analytics (DT-031) : compteurs pour le candidat (réactions reçues)
// et tableau de bord du fondateur. Aucune IA, aucune donnée personnelle :
// la base agrège, l'agent met en forme.

export type Periode = 'jour' | 'semaine' | 'mois' | 'tout';

const DUREES_MS: Record<Exclude<Periode, 'tout'>, number> = {
  jour: 24 * 3600 * 1000,
  semaine: 7 * 24 * 3600 * 1000,
  mois: 30 * 24 * 3600 * 1000,
};

export function debutDePeriode(periode: Periode, maintenant: Date): Date | null {
  return periode === 'tout' ? null : new Date(maintenant.getTime() - DUREES_MS[periode]);
}

export interface DependancesStatistiques {
  lireCandidat?: (candidatId: string, depuis: Date | null) => Promise<StatistiquesCandidatBrutes>;
  lireTableau?: (debut: Date, fin: Date) => Promise<Record<string, unknown>>;
  maintenant?: () => Date;
}

export interface StatistiquesCandidat extends StatistiquesCandidatBrutes {
  periode: Periode;
  depuis: string | null;
}

// Ce que le candidat voit sur son espace : combien de recruteurs l'ont vu,
// aimé, mis en favori ou commenté (commentaires livrables seulement).
export async function statistiquesCandidat(
  candidatId: string,
  periode: Periode = 'mois',
  deps: DependancesStatistiques = {}
): Promise<StatistiquesCandidat> {
  const maintenant = (deps.maintenant ?? (() => new Date()))();
  const depuis = debutDePeriode(periode, maintenant);
  const brutes = await (deps.lireCandidat ?? lireStatistiquesCandidat)(candidatId, depuis);
  return { ...brutes, periode, depuis: depuis?.toISOString() ?? null };
}

export interface TableauDeBord {
  debut: string;
  fin: string;
  candidats: {
    total: number;
    nouveaux: number;
    visibles: number;
    tauxVisibles: number;
    parPalier: { sansPalier: number; bronze: number; argent: number; or: number; diamant: number };
  };
  entreprises: { total: number; certifiees: number; ifuDesactive: number };
  recettes: { transactions: number; montantTotal: number; montantAvoirs: number; parType: Record<string, number> };
  ia: { appels: number; echecs: number; tauxEchec: number; coutEstimeUsd: number; parTache: Record<string, number> };
  ifu: { desactivations: number; reactivations: number };
  reactions: { vues: number; likes: number; favoris: number; commentaires: number };
}

type Objet = Record<string, unknown>;

function objet(v: unknown): Objet {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Objet) : {};
}

function nombre(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function nombres(v: unknown): Record<string, number> {
  return Object.fromEntries(Object.entries(objet(v)).map(([k, x]) => [k, nombre(x)]));
}

function ratio(a: number, b: number): number {
  return b > 0 ? Math.round((a / b) * 1000) / 1000 : 0;
}

export function miseEnFormeTableau(brut: Objet, debut: Date, fin: Date): TableauDeBord {
  const c = objet(brut.candidats);
  const e = objet(brut.entreprises);
  const r = objet(brut.recettes);
  const ia = objet(brut.ia);
  const ifu = objet(brut.ifu);
  const re = objet(brut.reactions);
  const total = nombre(c.total);
  const visibles = nombre(c.visibles);
  const appels = nombre(ia.appels);
  const echecs = nombre(ia.echecs);
  return {
    debut: debut.toISOString(),
    fin: fin.toISOString(),
    candidats: {
      total,
      nouveaux: nombre(c.nouveaux),
      visibles,
      tauxVisibles: ratio(visibles, total),
      parPalier: {
        sansPalier: nombre(c.sans_palier),
        bronze: nombre(c.bronze),
        argent: nombre(c.argent),
        or: nombre(c.or),
        diamant: nombre(c.diamant),
      },
    },
    entreprises: { total: nombre(e.total), certifiees: nombre(e.certifiees), ifuDesactive: nombre(e.ifu_desactive) },
    recettes: {
      transactions: nombre(r.transactions),
      montantTotal: nombre(r.montant_total),
      montantAvoirs: nombre(r.montant_avoirs),
      parType: nombres(r.par_type),
    },
    ia: {
      appels,
      echecs,
      tauxEchec: ratio(echecs, appels),
      coutEstimeUsd: nombre(ia.cout_estime_usd),
      parTache: nombres(ia.par_tache),
    },
    ifu: { desactivations: nombre(ifu.desactivations), reactivations: nombre(ifu.reactivations) },
    reactions: { vues: nombre(re.vues), likes: nombre(re.likes), favoris: nombre(re.favoris), commentaires: nombre(re.commentaires) },
  };
}

// Tableau de bord du fondateur sur une période (par défaut : le dernier mois).
export async function tableauDeBord(
  periode: Exclude<Periode, 'tout'> | { debut: Date; fin: Date } = 'mois',
  deps: DependancesStatistiques = {}
): Promise<TableauDeBord> {
  const maintenant = (deps.maintenant ?? (() => new Date()))();
  const { debut, fin } =
    typeof periode === 'string'
      ? { debut: debutDePeriode(periode, maintenant) as Date, fin: maintenant }
      : periode;
  if (fin.getTime() <= debut.getTime()) throw new Error('Période invalide : la fin doit suivre le début');
  const brut = await (deps.lireTableau ?? lireTableauDeBordBrut)(debut, fin);
  return miseEnFormeTableau(brut, debut, fin);
}
