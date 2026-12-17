import { getSupabaseClient } from './client';

// Base juridique de l'Agent #19 (DT-035). Schéma `juridique` non exposé par l'API :
// tout passe par les fonctions fn_juridique_* (clé serveur, DT-005).

export interface SourceJuridique {
  pays: string;
  autorite: string;
  titre: string;
  reference: string;
  datePublication: string | null;
  origine: string;
  empreinteSha256: string;
}

export interface ArticleAImporter {
  ordre: number;
  numero: string;
  texte: string;
  domaines: string[];
}

export interface ArticleJuridique {
  id: string;
  reference: string;
  titre: string;
  autorite: string;
  numero: string;
  texte: string;
  domaines: string[];
}

export interface RegleJuridique {
  id: string;
  domaine: string;
  enonce: string;
  articles: string[];
  reluPar: string;
  reluLe: string;
}

export type TypeDocumentJuridique = 'cgu_candidat' | 'cgu_recruteur' | 'confidentialite';

async function rpc<T>(nom: string, params: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(nom, params);
  if (error) throw error;
  return data as T;
}

export async function importerSourceJuridique(
  source: SourceJuridique,
  articles: ArticleAImporter[]
): Promise<{ sourceId: string; version: number; nouveau: boolean }> {
  const lignes = await rpc<{ source_id: string; version: number; nouveau: boolean }[]>('fn_juridique_importer_source', {
    p_source: {
      pays: source.pays,
      autorite: source.autorite,
      titre: source.titre,
      reference: source.reference,
      date_publication: source.datePublication,
      origine: source.origine,
      empreinte_sha256: source.empreinteSha256,
    },
    p_articles: articles,
  });
  const l = lignes[0];
  return { sourceId: l.source_id, version: l.version, nouveau: l.nouveau };
}

export async function lireArticlesDeSource(
  sourceId: string
): Promise<{ id: string; ordre: number; numero: string; texte: string; domaines: string[] }[]> {
  return (await rpc<{ id: string; ordre: number; numero: string; texte: string; domaines: string[] }[] | null>(
    'fn_juridique_articles_de_source', { p_source: sourceId })) ?? [];
}

export async function classerArticlesJuridiques(classement: { id: string; domaines: string[] }[]): Promise<number> {
  return Number(await rpc<number>('fn_juridique_classer_articles', { p_classement: classement }));
}

export async function chercherArticlesJuridiques(
  pays: string,
  requete: string,
  domaines: string[],
  limite: number
): Promise<ArticleJuridique[]> {
  const lignes = await rpc<ArticleJuridique[] | null>('fn_juridique_chercher_articles', {
    p_pays: pays, p_requete: requete, p_domaines: domaines, p_limite: limite,
  });
  return (lignes ?? []).map((a) => ({
    id: a.id, reference: a.reference, titre: a.titre, autorite: a.autorite, numero: a.numero, texte: a.texte, domaines: a.domaines,
  }));
}

export async function lireReglesRelues(pays: string, domaines: string[]): Promise<RegleJuridique[]> {
  const lignes = await rpc<{ id: string; domaine: string; enonce: string; articles: string[]; relu_par: string; relu_le: string }[] | null>(
    'fn_juridique_regles_relues', { p_pays: pays, p_domaines: domaines });
  return (lignes ?? []).map((r) => ({ id: r.id, domaine: r.domaine, enonce: r.enonce, articles: r.articles, reluPar: r.relu_par, reluLe: r.relu_le }));
}

export async function noterVerificationJuridique(v: {
  demandeur: string;
  pays: string;
  question: string;
  statut: 'repondue' | 'sans_reponse';
  reponse: string | null;
  articles: string[];
  regles: string[];
  modele: string | null;
}): Promise<string> {
  return rpc<string>('fn_juridique_noter_verification', {
    p_demandeur: v.demandeur, p_pays: v.pays, p_question: v.question, p_statut: v.statut,
    p_reponse: v.reponse, p_articles: v.articles, p_regles: v.regles, p_modele: v.modele,
  });
}

export async function enregistrerBrouillonJuridique(d: {
  type: TypeDocumentJuridique;
  pays: string;
  texte: string;
  articles: string[];
  regles: string[];
  modele: string | null;
}): Promise<{ id: string; version: number }> {
  const lignes = await rpc<{ id: string; version: number }[]>('fn_juridique_enregistrer_brouillon', {
    p_type: d.type, p_pays: d.pays, p_texte: d.texte, p_articles: d.articles, p_regles: d.regles, p_modele: d.modele,
  });
  return { id: lignes[0].id, version: lignes[0].version };
}

// Console (fondateur, juriste) : règles et cycle de vie des documents.
export async function proposerRegleJuridique(pays: string, domaine: string, enonce: string, articles: string[]): Promise<string> {
  return rpc<string>('fn_juridique_proposer_regle', { p_pays: pays, p_domaine: domaine, p_enonce: enonce, p_articles: articles });
}

export async function relireRegleJuridique(id: string, statut: 'relue_juriste' | 'retiree', reluPar: string | null): Promise<void> {
  await rpc<null>('fn_juridique_relire_regle', { p_id: id, p_statut: statut, p_relu_par: reluPar });
}

export async function changerStatutDocumentJuridique(id: string, statut: 'relu' | 'publie' | 'retire', reluPar: string | null = null): Promise<void> {
  await rpc<null>('fn_juridique_changer_statut_document', { p_id: id, p_statut: statut, p_relu_par: reluPar });
}
