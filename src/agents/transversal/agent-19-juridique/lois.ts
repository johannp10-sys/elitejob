import { extractText, getDocumentProxy } from 'unpdf';
import { DOMAINES, importerTexteDeLoi, type BilanImport, type DependancesJuridique, type Domaine } from '.';

// Chargement des lois sur les données dans la base de l'Agent #19 (DT-035), d'après le manifeste
// juridique/lois/manifeste.json : pour chaque pays, l'adresse du texte officiel, le nombre
// d'articles et leur classement par domaines (préparé à la main, 17/12/2026). Le texte est lu
// à sa source, découpé par le code, vérifié (nombre d'articles) puis importé : aucun appel IA.
// Un texte seulement scanné, ou introuvable en ligne, n'est pas importé et le bilan dit pourquoi ;
// on peut alors fournir un fichier texte (--fichier).

export interface LoiDuManifeste {
  pays: string;
  autorite: string;
  titre: string;
  reference: string;
  datePublication: string | null;
  /** Adresse https du texte officiel (PDF numérique ou texte). */
  url: string | null;
  /** Faux quand le seul texte en ligne est un scan que le code ne sait pas lire. */
  lisible: boolean;
  /** Pourquoi le texte n'est pas importable tel quel (scan, introuvable…). */
  remarque?: string;
  articlesAttendus: number | null;
  /** Domaines par plage d'articles : { "1-4": ["autre"], "5": ["definitions"] }. */
  classement: Record<string, string[]> | null;
}

export type BilanLoi =
  | ({ pays: string; reference: string; statut: 'importee' } & BilanImport)
  | { pays: string; reference: string; statut: 'non_importee'; raison: string };

const TAILLE_MAX_TEXTE = 20 * 1024 * 1024;
const DELAI_LECTURE_MS = 60_000;

/** Développe les plages (« 5-13 ») en domaines par numéro d'article ; refuse un domaine inconnu ou un trou. */
export function developperClassement(plages: Record<string, string[]>, articlesAttendus: number): Record<string, Domaine[]> {
  const parNumero: Record<string, Domaine[]> = {};
  for (const [plage, domaines] of Object.entries(plages)) {
    const m = /^(\d{1,4})(?:-(\d{1,4}))?$/.exec(plage.trim());
    if (!m) throw new Error(`Plage d'articles illisible : « ${plage} »`);
    const debut = Number(m[1]);
    const fin = m[2] ? Number(m[2]) : debut;
    if (fin < debut) throw new Error(`Plage d'articles inversée : « ${plage} »`);
    const inconnus = domaines.filter((d) => !(DOMAINES as readonly string[]).includes(d));
    if (inconnus.length || domaines.length === 0 || domaines.length > 3) {
      throw new Error(`Domaines invalides pour « ${plage} » : ${domaines.join(', ')}`);
    }
    for (let n = debut; n <= fin; n++) {
      if (parNumero[String(n)]) throw new Error(`Article ${n} classé deux fois`);
      parNumero[String(n)] = domaines as Domaine[];
    }
  }
  for (let n = 1; n <= articlesAttendus; n++) {
    if (!parNumero[String(n)]) throw new Error(`Article ${n} sans classement`);
  }
  if (Object.keys(parNumero).some((k) => Number(k) > articlesAttendus)) {
    throw new Error(`Classement au-delà de l'article ${articlesAttendus}`);
  }
  return parNumero;
}

/**
 * Remet chaque « Article 12 : » en début de ligne : l'extraction d'un PDF colle parfois le titre
 * d'un article à la fin de la ligne précédente. Seuls les intitulés suivis d'une ponctuation
 * (« : », « . », « - ») sont concernés ; un renvoi dans une phrase (« l'article 12 de… ») ne l'est pas.
 */
export function normaliserTexteDeLoi(texte: string): string {
  return texte
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(
      /([^\n])[ \t]+((?:ARTICLE|Article|Art\.)[ \t]+(?:premier|PREMIER|1er|1ER|\d{1,4})(?:[ \t-]?(?:bis|ter|quater|BIS|TER|QUATER))?[ \t]*[.:\-–—])/g,
      '$1\n$2'
    );
}

async function texteDuPdf(octets: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(octets), { verbosity: 0 });
  try {
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/** Lit un texte officiel à son adresse : PDF numérique ou texte brut. Un PDF scanné rend un texte vide. */
export async function lireTexteOfficiel(url: string, lire: typeof fetch = fetch): Promise<string> {
  if (!/^https:\/\/\S+$/.test(url)) throw new Error('Adresse https attendue');
  const reponse = await lire(url, { signal: AbortSignal.timeout(DELAI_LECTURE_MS), redirect: 'follow' });
  if (!reponse.ok) throw new Error(`Texte injoignable (${reponse.status})`);
  const octets = new Uint8Array(await reponse.arrayBuffer());
  if (octets.length > TAILLE_MAX_TEXTE) throw new Error('Texte trop volumineux');
  const pdf = octets.length > 4 && String.fromCharCode(...octets.slice(0, 5)) === '%PDF-';
  return normaliserTexteDeLoi(pdf ? await texteDuPdf(octets) : new TextDecoder('utf-8').decode(octets));
}

export interface DependancesLois extends DependancesJuridique {
  lire?: typeof fetch;
}

/**
 * Importe les lois du manifeste. `fichiers` donne, par pays, un texte déjà lu (fichier fourni à la
 * place d'un scan). Chaque loi est traitée seule : un échec n'arrête pas les autres.
 */
export async function importerLois(
  lois: LoiDuManifeste[],
  fichiers: Record<string, { texte: string; nom: string }> = {},
  deps: DependancesLois = {}
): Promise<BilanLoi[]> {
  const bilans: BilanLoi[] = [];
  for (const loi of lois) {
    const fourni = fichiers[loi.pays];
    const base = { pays: loi.pays, reference: loi.reference };
    if (!fourni && (!loi.url || !loi.lisible)) {
      bilans.push({ ...base, statut: 'non_importee', raison: loi.remarque ?? 'aucun texte numérique en ligne' });
      continue;
    }
    try {
      const texte = fourni ? normaliserTexteDeLoi(fourni.texte) : await lireTexteOfficiel(loi.url as string, deps.lire);
      const classement = loi.classement && loi.articlesAttendus
        ? developperClassement(loi.classement, loi.articlesAttendus)
        : undefined;
      const bilan = await importerTexteDeLoi({
        pays: loi.pays,
        autorite: loi.autorite,
        titre: loi.titre,
        reference: loi.reference,
        datePublication: loi.datePublication,
        origine: fourni ? `fichier:${fourni.nom.replace(/\s+/g, '_')}` : (loi.url as string),
        texte,
        classement,
        articlesAttendus: loi.articlesAttendus ?? undefined,
      }, deps);
      bilans.push({ ...base, statut: 'importee', ...bilan });
    } catch (erreur) {
      bilans.push({ ...base, statut: 'non_importee', raison: erreur instanceof Error ? erreur.message : 'erreur' });
    }
  }
  return bilans;
}
