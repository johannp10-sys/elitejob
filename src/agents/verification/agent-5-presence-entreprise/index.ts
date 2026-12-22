import { entrepriseCertifieeNommee, enregistrerPresenceEmployeur, getCandidat } from '../../transversal/agent-21-supabase';
import {
  dependancesRouteurIAParDefaut,
  estAnalyseIAEnAttente,
  obtenirResultatTacheIA,
  PROMPT_PRESENCE_ENTREPRISE,
  type DependancesRouteurIA,
} from '../../transversal/agent-22-deepseek';
import {
  rechercheWebParDefaut,
  RESEAUX_SOCIAUX,
  type ResultatRecherche,
  type SourceRechercheWeb,
} from '../../transversal/recherche-web';

export type { ResultatRecherche, SourceRechercheWeb } from '../../transversal/recherche-web';

// Agent #5 — Présence d'un employeur (DT-033), appelé après le niveau 3 (#3) :
// l'entreprise inscrite sur l'attestation existe-t-elle réellement ?
// 1. Entreprise certifiée sur EliteJob sous ce nom (gratuit, sûr).
// 2. Sinon, recherche web publique du nom et du pays (module recherche-web : accès libre sans
//    compte, décision du fondateur du 17/12/2026 « une simple recherche suffit »), puis l'IA
//    (Flash, « presence-entreprise ») dit si les résultats désignent bien cette entreprise.
//    Seul le nom de l'entreprise part, jamais une donnée du candidat.
// Indicateur seulement, montré au recruteur : il n'invalide jamais le niveau 3 (beaucoup de
// petites entreprises n'ont aucune présence en ligne). Aucun réseau social n'est lu.

export type PresenceEntreprise =
  | { statut: 'certifiee_elitejob' }
  | { statut: 'trouvee'; sources: string[] }
  | { statut: 'introuvable' }
  | { statut: 'non_verifiee'; raison: 'aucune_source' | 'recherche_indisponible' | 'ia_en_attente' | 'nom_absent' | 'nom_personnel' };

export interface DependancesPresence {
  estCertifiee?: (nom: string, pays: string | null) => Promise<boolean>;
  /** Par défaut, la recherche web du serveur ; null pour n'en utiliser aucune. */
  recherche?: SourceRechercheWeb | null;
  routeur?: DependancesRouteurIA;
}

const NOMS_PAYS: Record<string, string> = {
  CI: "Côte d'Ivoire",
  SN: 'Sénégal',
  ML: 'Mali',
  BF: 'Burkina Faso',
  NE: 'Niger',
};

const MAX_RESULTATS = 8;

function nettoyer(t: string, max: number): string {
  return t.replace(/\s+/g, ' ').trim().slice(0, max);
}

export async function verifierPresenceEntreprise(
  nom: string,
  pays: string | null,
  deps: DependancesPresence = {}
): Promise<PresenceEntreprise> {
  const nomPropre = nettoyer(nom ?? '', 200);
  if (nomPropre.length < 2) return { statut: 'non_verifiee', raison: 'nom_absent' };

  if (await (deps.estCertifiee ?? entrepriseCertifieeNommee)(nomPropre, pays)) {
    return { statut: 'certifiee_elitejob' };
  }

  const recherche = deps.recherche === undefined ? rechercheWebParDefaut() : deps.recherche;
  if (!recherche) return { statut: 'non_verifiee', raison: 'aucune_source' };

  const nomPays = pays ? (NOMS_PAYS[pays] ?? pays) : '';
  let resultats: ResultatRecherche[];
  try {
    resultats = (
      await recherche.rechercher(`"${nomPropre}" ${nomPays}`.trim(), { domainesExclus: RESEAUX_SOCIAUX, maxResultats: MAX_RESULTATS })
    ).slice(0, MAX_RESULTATS);
  } catch {
    return { statut: 'non_verifiee', raison: 'recherche_indisponible' };
  }
  const urls = resultats.map((r) => r.url).filter((u) => /^https:\/\//i.test(u));
  if (urls.length === 0) return { statut: 'introuvable' };

  const texte =
    `ENTREPRISE : ${nomPropre}\nPAYS : ${nomPays || 'non précisé'}\n\nRÉSULTATS :\n` +
    resultats
      .filter((r) => /^https:\/\//i.test(r.url))
      .map((r, i) => `${i + 1}. ${nettoyer(r.titre, 200)}\n   ${r.url}\n   ${nettoyer(r.extrait, 400)}`)
      .join('\n');

  let r: Record<string, unknown>;
  try {
    r = await obtenirResultatTacheIA(
      {
        tache: 'presence-entreprise',
        agent: '#5',
        candidatId: null,
        prompt: PROMPT_PRESENCE_ENTREPRISE,
        contenu: { texte },
        suffisant: (x) => typeof x.existe === 'boolean' && typeof x.confiance === 'number' && x.confiance >= 0.7,
      },
      deps.routeur ?? dependancesRouteurIAParDefaut()
    );
  } catch (erreur) {
    if (estAnalyseIAEnAttente(erreur)) return { statut: 'non_verifiee', raison: 'ia_en_attente' };
    throw erreur;
  }

  // Seules les adresses présentes dans les résultats sont gardées (l'IA n'invente pas de source).
  const connues = new Set(urls);
  const sources = Array.isArray(r.sources)
    ? r.sources.filter((s): s is string => typeof s === 'string' && connues.has(s)).slice(0, 5)
    : [];
  if (r.existe === true && sources.length > 0) return { statut: 'trouvee', sources };
  return { statut: 'introuvable' };
}

// ---------------------------------------------------------------------------
// Déclenchement automatique (contrôle des agents du 20/12/2026) : l'Agent #23 appelle cette
// fonction juste après un niveau 3 validé. Le résultat est gardé en base pour le recruteur.
// Il ne change jamais le niveau 3 : une erreur ici est sans effet sur la certification.
// ---------------------------------------------------------------------------

export interface DependancesPresenceNotee extends DependancesPresence {
  enregistrer?: typeof enregistrerPresenceEmployeur;
  /** Nom du candidat (par défaut : nom, prénoms, nom complet et nom d'épouse de l'inscription). */
  identite?: (candidatId: string) => Promise<(string | null)[]>;
}

function motsDe(t: string): string[] {
  return t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((m) => m.length >= 3);
}

// Une entreprise qui porte le nom du candidat (« Ets Koné Moussa », ou une erreur de lecture
// qui a pris le nom du salarié) ne part pas en recherche web : seule la base est consultée.
async function porteLeNomDuCandidat(candidatId: string, employeur: string, deps: DependancesPresenceNotee): Promise<boolean> {
  const noms = await (deps.identite ?? (async (id: string) => {
    const c = await getCandidat(id);
    return [c.nom, c.prenoms, c.nomComplet, c.nomEpoux];
  }))(candidatId);
  const motsNom = new Set(noms.flatMap((n) => motsDe(n ?? '')));
  return motsDe(employeur).some((m) => motsNom.has(m));
}

export async function verifierEtNoterPresenceEmployeur(
  candidatId: string,
  cheminAttestation: string | null,
  employeur: { nom: string; pays: string | null },
  deps: DependancesPresenceNotee = {}
): Promise<PresenceEntreprise> {
  const nomPersonnel = await porteLeNomDuCandidat(candidatId, employeur.nom, deps);
  const presence = await verifierPresenceEntreprise(employeur.nom, employeur.pays, nomPersonnel ? { ...deps, recherche: null } : deps);
  const issue: PresenceEntreprise =
    nomPersonnel && presence.statut === 'non_verifiee' && presence.raison === 'aucune_source'
      ? { statut: 'non_verifiee', raison: 'nom_personnel' }
      : presence;
  if (issue.statut === 'non_verifiee' && issue.raison === 'nom_absent') return issue;
  await (deps.enregistrer ?? enregistrerPresenceEmployeur)({
    candidatId,
    cheminAttestation,
    employeur: employeur.nom.replace(/\s+/g, ' ').trim().slice(0, 200),
    pays: employeur.pays,
    statut: issue.statut,
    raison: issue.statut === 'non_verifiee' ? issue.raison : null,
    sources: issue.statut === 'trouvee' ? issue.sources : [],
  });
  return issue;
}
