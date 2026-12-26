import { normaliserTexte } from '../../../shared/normalisation';
import { texteBrut } from '../../sourcing/agent-24-sourcing/flux';
import { TERMES_FIN_ACTIVITE, TERMES_SANS_EFFET } from './statut-affiche';

// Fiche d'une entreprise sur la page d'un site officiel (point 35, DT-067). Le code vérifie lui-même,
// sans l'IA, que le numéro EXACT et le nom COMPLET sont sur la MÊME fiche : la même ligne d'un tableau,
// le même objet de données, ou des textes voisins sans autre entreprise entre eux. Une présentation
// ambiguë ne certifie pas : la fiche n'est pas reconnue et le dossier reste en attente.

const FORMES = new Set(
  'sarl sarlu unipersonnelle sa sas sasu suarl snc scs gie ets etablissement etablissements societe ste groupe cie compagnie et'.split(' ')
);

/** Minuscules sans accents ; sigles pointés resserrés (« S.A.R.L. » → « sarl »). */
export const nettoyer = (t: string): string =>
  (normaliserTexte(t.replace(/['’"_{}[\]]/g, ' ')) ?? '').replace(/\b([a-z])\.\s?(?=[a-z]\b)/g, '$1').replace(/\bsarl[ .-]?u\b/g, 'sarlu');

const mots = (t: string): string[] => t.match(/[a-z0-9]+/g) ?? [];

/** Dénomination sans ponctuation, accents ni forme juridique. */
export const nomSimplifie = (t: string | undefined): string => mots(nettoyer(t ?? '')).filter((m) => !FORMES.has(m)).join(' ');

const MOTS_STATUT = new Set([...TERMES_FIN_ACTIVITE, ...TERMES_SANS_EFFET].flatMap((t) => t.split(' ')).filter((m) => m.length > 2 && m !== 'jour'));
const MOTS_NEUTRES = new Set([
  ...MOTS_STATUT,
  ...('le la les l de du des d un une pour par a au en est votre ce cette n no numero ifu nif ninea ncc rccm idu statut etat regime reel ' +
    'simplifie date fin debut sommeil suspendu suspendue resultat resultats recherche rechercher recherchee verification verifier verifie fiche detail ' +
    'details contribuable contribuables entreprise entreprises trouve trouvee information informations imprimer retour accueil valider effacer ' +
    'attribue appartient correspond annuler envoyer saisir saisissez veuillez oui non neant null identification identifiant fiscal fiscale').split(' '),
]);
const neutre = (t: string): boolean => mots(t).every((m) => MOTS_NEUTRES.has(m) || /^\d+$/.test(m));
const aUneForme = (t: string): boolean => mots(t).some((m) => FORMES.has(m) && m !== 'et');

/** Mots de statut qui finissent aussi des noms (« Bits Genius Fermeture ») : dans le doute, en attente. */
const AUSSI_DES_NOMS = new Set(['ferme', 'fermeture', 'liquide', 'arret', 'fin']);

/** Ce qui peut suivre un nom complet : rien, un statut, une rubrique de la fiche ou un numéro. */
function suiteAdmise(suite: string[]): boolean {
  const [m, m2] = suite;
  if (m === undefined || /^\d{5,}[a-z]?$/.test(m)) return true;
  // « Bits Genius Date Palmier », « Bits Genius Actif Conseil » : un nom plus long, pas une rubrique.
  if (!suite.slice(1, 4).every((x) => x.length === 1 || neutre(x) || /\d/.test(x))) return false;
  if (MOTS_STATUT.has(m)) return !AUSSI_DES_NOMS.has(m);
  if (m === 'en') return ['regle', 'activite', 'sommeil', 'liquidation', 'cessation'].includes(m2);
  return ['regime', 'statut', 'etat', 'date', 'suspendu', 'suspendue'].includes(m);
}

/** Le texte contient ce nom en entier : ni « Nouvelle Bits Genius », ni « Bits Genius Distribution ». */
function porteLeNom(texte: string, nom: string): boolean {
  const cible = nom.replace(/ /g, '');
  const m = mots(texte);
  for (let debut = 0; debut < m.length; debut++) {
    if (FORMES.has(m[debut])) continue;
    let lu = '';
    let fin = debut;
    while (fin < m.length && lu.length < cible.length) {
      if (!FORMES.has(m[fin])) lu += m[fin];
      fin++;
    }
    if (lu !== cible) continue;
    while (fin < m.length && FORMES.has(m[fin])) fin++;
    if (suiteAdmise(m.slice(fin)) && m.slice(0, debut).every((x) => FORMES.has(x) || MOTS_NEUTRES.has(x) || /^\d+$/.test(x))) return true;
  }
  return false;
}

/** Ce numéro exact : jamais un morceau d'un numéro plus long, ni suivi d'un autre groupe de chiffres. */
function motifNumero(numero: string): RegExp {
  // Une lettre peut suivre un numéro tout en chiffres (régime « 94/R » au Niger), pas un numéro complet.
  const suite = /\d$/.test(numero)
    ? String.raw`(?![-/.][a-z]*\d)${numero.length < 5 ? String.raw`(?!\s\d)` : ''}`
    : String.raw`(?![-/.][a-z0-9])(?!\s\d{1,4}(?![a-z0-9]))(?!\s[bcefghijkmopqrtuvwxz](?![a-z0-9]))`;
  return new RegExp(
    String.raw`(?<![a-z0-9])(?<!\d[-/.])(?<!(?<![a-z0-9])\d{1,4}\s)${[...numero.toLowerCase()].join('[^a-z0-9]{0,3}')}(?![a-z0-9])${suite}`
  );
}

/** Un autre numéro de la même sorte (même forme, ou autre numéro RCCM) : une autre entreprise. */
function motifMemeSorte(numero: string): RegExp | null {
  if (numero.length < 5) return null;
  const forme = [...numero.toLowerCase()].map((c) => (/\d/.test(c) ? String.raw`\d` : '[a-z]')).join('[ .-]?');
  // Un numéro IDU (« CI » puis des chiffres) côtoie le RCCM de la même entreprise : ce n'est pas un rival.
  const rccm = /^[a-z]{4}/i.test(numero) ? String.raw`|${numero.slice(0, 2).toLowerCase()}[ -]?[a-z]{2,4}[ -]?\d[a-z0-9 -]{5,}` : '';
  return new RegExp(`(?<![a-z0-9])(?:${forme}${rccm})(?![a-z0-9])`, 'g');
}

const NUMERO_D_AUTRUI = new RegExp(
  String.raw`\b(?:mere|parente?|gerante?|dirigeante?|representante?|associee?|anciene?|ancienne|precedente?|comptable|fiduciaire|declarante?|signataire|filiale|actionnaire)\b`
);

type Rubrique = 'nom' | 'nom_possible' | 'numero' | 'autre';

const NOM_FORT = '(?:raison sociale|denomination(?: sociale)?(?! commerciale))(?: (?:du|de la|de l) (?:contribuable|entreprise|societe))?';
const OU = '(?: ?(?:ou|et|/) ?(?:la )?)';
const NOM = String.raw`(?:nom(?: ?(?:,|et|/) ?prenoms?)?(?:${OU}| ))?${NOM_FORT}(?:${OU}(?:${NOM_FORT}|nom\b(?! commercial)))*|nom (?:de |du )?(?:l |la )?(?:entreprise|societe|contribuable)`;
const IDENTIFIANT = String.raw`(?:(?:numero|num|code|n ?[°o]?) ?(?:de |d )?)?\b(?:ifu|nif|ninea|ncc|rccm|idu|compte contribuable)`;
const AUTRE = String.raw`nom commercial|denomination commerciale|sigle|enseigne|gerante?|dirigeante?|representant(?: legal)?|promoteur|adresse|ville|commune|telephone|tel|email|activite(?: principale)?|secteur|forme(?: juridique)?|regime|statut|etat|capital|date(?: d| de)?(?: [a-z]+)?|centre(?: des impots)?|pays`;
const NOM_POSSIBLE = 'nom|entreprise|societe|contribuable|libelle|designation|(?:company |business |legal )?name|company';
// « Raison sociale » et « IFU » se reconnaissent sans deux-points ; les autres rubriques, avec.
const RUBRIQUE = new RegExp(String.raw`\b(${NOM})\b\s*[:=]?|(${IDENTIFIANT})\b\s*[:=]?|\b(${AUTRE})\s*:|\b(${NOM_POSSIBLE})\s*:`, 'g');
const entier = (motif: string) => new RegExp(String.raw`^(?:${motif})\s*:?$`);
/** Titre d'une colonne ou d'une donnée qui porte le numéro de l'entreprise. */
const NUMERO_PRECIS = /\b(?:ifu|nif|ninea|ncc|rccm|idu|compte contribuable)\b/;
const NUMERO_GENERAL = /^(?:numero|num|n ?°|identifiant|matricule)(?: (?:d |de |du |l )*(?:immatriculation|contribuable|entreprise|identification|fiscale?|unique))*$|^immatriculation$/;
const [NOM_SEUL, NUMERO_SEUL, AUTRE_SEUL, NOM_POSSIBLE_SEUL] = [NOM, `${IDENTIFIANT}(?: ?(?:/|ou|et) ?${IDENTIFIANT})*`, AUTRE, NOM_POSSIBLE].map(entier);

const IDENTIFIANT_LU = new RegExp(IDENTIFIANT);
/** « Aucun contribuable trouvé » : la page répète la recherche, ce n'est pas une fiche. */
const RIEN_TROUVE = /\baucune? (?:contribuable|resultat|entreprise|donnee|enregistrement|correspondance|societe)|\bintrouvable|\bn existe pas|\bnot found|\bno results?\b/;

function rubriqueSeule(t: string): Rubrique | null {
  if (NOM_SEUL.test(t)) return 'nom';
  if (NUMERO_D_AUTRUI.test(t)) return 'autre';
  if (t.length < 60 && (NUMERO_SEUL.test(t) || NUMERO_GENERAL.test(t))) return 'numero';
  if (AUTRE_SEUL.test(t)) return 'autre';
  return NOM_POSSIBLE_SEUL.test(t) ? 'nom_possible' : null;
}

/** Une case, un paragraphe ou un titre de la page. */
interface Case {
  texte: string;
  /** Ligne de tableau et colonne ; null hors tableau. */
  ligne: number | null;
  tableau: number;
  colonne: number;
  entete: boolean;
  titre: boolean;
  /** Suite du texte précédent après un simple retour à la ligne. */
  suite: boolean;
}

const EN_LIGNE = new Set('span b strong em i a u small font abbr sup sub mark code s bdi time wbr'.split(' '));

const SANS_FIN = new Set('input br img hr meta link area base col embed source track wbr'.split(' '));

/** Découpe la page en cases, sans mélanger deux blocs ni deux cases de tableau. */
function decouper(page: string): { cases: Case[]; colonnes: Map<number, number> } {
  const propre = page
    .replace(/&([a-z])(?:acute|grave|circ|uml|cedil|tilde|ring);/gi, '$1')
    .replace(/&(?:rsquo|lsquo);/gi, "'")
    .replace(/&(?:n|m)dash;/gi, '-')
    .replace(/&deg;/gi, '°')
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(script|style|noscript|template|nav|header|footer|aside)\b[\s\S]*?(?:<\/\1>|$)/gi, ' ');
  const cases: Case[] = [];
  const colonnes = new Map<number, number>();
  const pile: { ligne: number | null; tableau: number; colonne: number }[] = [{ ligne: null, tableau: 0, colonne: 0 }];
  let [lignes, tableaux] = [0, 0];
  let [tampon, entete, titre, suite] = ['', false, false, false];
  let cache: { nom: string; niveau: number } | null = null;
  const vider = (apresRetour: boolean) => {
    const texte = nettoyer(texteBrut(tampon));
    tampon = '';
    if (mots(texte).length > 0) cases.push({ texte, ...pile[pile.length - 1], entete, titre, suite });
    else if (suite && apresRetour) return;
    suite = apresRetour;
  };
  for (const [morceau, fermante, balise] of propre.matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^<>]*>|[^<]+|</gi)) {
    if (balise === undefined) {
      if (cache) continue;
      tampon += morceau === '<' ? ' ' : morceau;
      continue;
    }
    const nom = balise.toLowerCase();
    // Élément caché (« Aucun résultat » prêt à être affiché) : rien n'en est lu.
    if (cache) {
      if (nom === cache.nom) cache.niveau += fermante ? -1 : 1;
      if (cache.niveau === 0) cache = null;
      continue;
    }
    if (!fermante && !SANS_FIN.has(nom) && /\shidden(?=[\s=>/])(?!\s*=\s*["']?false)|display\s*:\s*none|class\s*=\s*["'](?:[^"']*\s)?(?:hidden|hide|d-none|invisible|sr-only|visually-hidden)(?=[\s"'])/i.test(morceau.replace(/aria-hidden/gi, ''))) {
      cache = { nom, niveau: 1 };
      continue;
    }
    if (EN_LIGNE.has(nom)) {
      tampon += ' ';
      continue;
    }
    vider(nom === 'br');
    const ici = pile[pile.length - 1];
    if (nom === 'table') {
      if (!fermante) pile.push({ ligne: null, tableau: ++tableaux, colonne: 0 });
      else if (pile.length > 1) pile.pop();
      entete = false;
    } else if (nom === 'tr') {
      ici.ligne = fermante ? null : ++lignes;
      ici.colonne = 0;
      entete = false;
    } else if (nom === 'td' || nom === 'th') {
      entete = !fermante && nom === 'th';
      if (!fermante) {
        ici.colonne++;
        // Case fusionnée : les colonnes ne se correspondent plus d'une ligne à l'autre.
        if (ici.ligne !== null) colonnes.set(ici.ligne, /\bcolspan\b/i.test(morceau) || Number.isNaN(colonnes.get(ici.ligne)) ? NaN : ici.colonne);
      }
    } else if (/^(h[1-6]|legend|caption)$/.test(nom)) {
      titre = !fermante;
    }
  }
  vider(false);
  return { cases, colonnes };
}

/** Un texte de la page avec la rubrique qui l'annonce (« Raison sociale : … »), s'il y en a une. */
interface Champ {
  rubrique: Rubrique | null;
  /** Rubrique telle qu'écrite sur la page. */
  etiquette: string;
  texte: string;
  case: Case;
}

const FORMULAIRE = /^\W*(?:(?:rechercher|valider|effacer|annuler|envoyer|imprimer|retour|verifier|saisir|saisissez|veuillez)\W*)+$/;

const videOuNeutre = (t: string) => mots(t).length === 0 || neutre(t);

type Colonnes = Map<number, { rubrique: Rubrique; etiquette: string }>;
/** Colonnes de chaque ligne sous une ligne de titres ; null si elles ne se correspondent pas. */
type Titrees = Map<number, Colonnes | null>;

/** Colonnes titrées : rubrique de chaque colonne, par tableau, tant qu'une autre ligne de titres ne suit pas. */
function lignesTitrees(cases: Case[], colonnes: Map<number, number>, numero: RegExp): Titrees {
  const parLigne = new Map<number, Case[]>();
  for (const c of cases) if (c.ligne !== null) parLigne.set(c.ligne, [...(parLigne.get(c.ligne) ?? []), c]);
  const titres = new Map<number, { nombre: number; rubriques: Colonnes }>();
  const sorties: Titrees = new Map();
  for (const [ligne, contenu] of parLigne) {
    const tableau = contenu[0].tableau;
    if (contenu.length > 1 && contenu.every((c) => (c.entete || rubriqueSeule(c.texte) !== null) && !numero.test(c.texte))) {
      titres.set(tableau, {
        nombre: colonnes.get(ligne) ?? NaN,
        rubriques: new Map(contenu.map((c) => [c.colonne, { rubrique: rubriqueSeule(c.texte) ?? 'autre', etiquette: c.texte }])),
      });
      continue;
    }
    const t = titres.get(tableau);
    // Tableau vertical (« Raison sociale | Bits Genius ») : la première case de la ligne est la rubrique.
    if (!t || contenu[0].entete || rubriqueSeule(contenu[0].texte) !== null) continue;
    sorties.set(ligne, colonnes.get(ligne) === t.nombre ? t.rubriques : null);
  }
  return sorties;
}

function lireChamps(cases: Case[], titrees: Titrees, numero: RegExp): Champ[] {
  const champs: Champ[] = [];
  let attendue: { rubrique: Rubrique; etiquette: string } | null = null;
  for (const c of cases) {
    const colonnes = c.ligne === null ? undefined : titrees.get(c.ligne);
    if (colonnes) {
      champs.push({ ...(colonnes.get(c.colonne) ?? { rubrique: 'autre', etiquette: '' }), texte: c.texte, case: c });
      attendue = null;
      continue;
    }
    const seule = rubriqueSeule(c.texte) ?? (c.entete && !numero.test(c.texte) ? 'autre' : null);
    if (seule) {
      attendue = { rubrique: seule, etiquette: c.texte };
      continue;
    }
    if (c.titre) attendue = null;
    let position = 0;
    const ajouter = (texte: string) => {
      if (mots(texte).length === 0) return;
      // « Dénomination sociale : Rechercher » : une rubrique de formulaire, sans valeur.
      if (attendue === null || !FORMULAIRE.test(texte)) {
        champs.push({ rubrique: attendue?.rubrique ?? null, etiquette: attendue?.etiquette ?? '', texte, case: c });
      }
      attendue = null;
    };
    for (const m of c.texte.matchAll(RUBRIQUE)) {
      ajouter(c.texte.slice(position, m.index));
      attendue = { rubrique: m[1] ? 'nom' : m[2] ? 'numero' : m[4] ? 'nom_possible' : 'autre', etiquette: m[0].replace(/[:=]\s*$/, '') };
      position = m.index + m[0].length;
    }
    // Rubrique inconnue (« Capital social : 5 ») : ce qui suit est sa valeur, jamais un nom.
    const reste = c.texte.slice(position);
    const deuxPoints = reste.search(/:(?!\/\/)/);
    if (deuxPoints >= 0 && !numero.test(reste.slice(0, deuxPoints))) {
      const etiquette = reste.slice(0, deuxPoints);
      if (attendue !== null) ajouter(etiquette);
      attendue = { rubrique: 'autre', etiquette };
      ajouter(reste.slice(deuxPoints + 1));
    } else {
      ajouter(reste);
    }
  }
  return champs;
}

type Avis = 'confirme' | 'contredit' | 'incertain';

/** Noms annoncés par une rubrique : tous doivent être celui de l'entreprise, sans un mot de plus. */
function avisDesRubriques(champs: { rubrique: Rubrique | null; texte: string }[], nom: string, numero: RegExp): Avis {
  const memeNom = (t: string) => mots(t.replace(numero, ' ')).filter((m) => !FORMES.has(m)).join('') === nom.replace(/ /g, '');
  for (const rubrique of ['nom', 'nom_possible'] as const) {
    const noms = champs.filter((c) => c.rubrique === rubrique);
    if (noms.length > 0) return noms.every((c) => memeNom(c.texte)) ? 'confirme' : 'contredit';
  }
  return 'incertain';
}

/** Le numéro est dans la colonne (ou la donnée) du numéro de l'entreprise, pas dans une autre. */
function numeroASaPlace(champs: { rubrique: Rubrique | null; etiquette: string; texte: string }[], numero: RegExp): boolean {
  const numeros = champs.filter((c) => c.rubrique === 'numero');
  const precis = numeros.filter((c) => NUMERO_PRECIS.test(c.etiquette));
  return (precis.length > 0 ? precis : numeros).some((c) => numero.test(c.texte));
}

/** Premier texte sans rubrique, ni neutre, de ce côté du numéro. */
const premierTexte = (cote: Champ[]) => cote.find((c) => c.rubrique === null && !videOuNeutre(c.texte));

const texteDe = (c: { etiquette: string; texte: string }[]) => c.map((x) => (x.etiquette ? `${x.etiquette} : ${x.texte}` : x.texte)).join(' ; ');
/** La fiche ne va pas au-delà : un menu ou un lien plus loin ne dit rien de l'entreprise. */
const ETENDUE = 400;

function examiner(champs: Champ[], i: number, numero: RegExp, memeSorte: RegExp | null, titrees: Titrees, nom: string): { avis: Avis; fiche: FicheLue } {
  const ici = champs[i];
  const ligne = ici.case.ligne;
  const surLigne = ligne === null ? [] : champs.filter((c) => c.case.ligne === ligne);
  const autreNumero = (c: Champ) => porteUnAutreNumero(c, numero, memeSorte);
  if (ligne !== null && titrees.has(ligne)) {
    const lisible = titrees.get(ligne) !== null && numeroASaPlace(surLigne, numero) && !surLigne.some(autreNumero);
    return { avis: lisible ? avisDesRubriques(surLigne, nom, numero) : 'incertain', fiche: { texte: texteDe(surLigne), surUneLigne: true } };
  }
  const [avantIci, ...finIci] = ici.texte.split(numero);
  const apresIci = finIci.join(' ');

  // Les deux côtés du numéro, jusqu'à une autre entreprise (côté alors écarté : on ne sait pas à qui
  // est le nom), au titre suivant, ou au bout de la ligne quand la fiche tient sur une ligne.
  const parLigne = surLigne.some((c) => c !== ici && (c.rubrique === null ? !videOuNeutre(c.texte) : c.rubrique.startsWith('nom')));
  const cote = (pas: 1 | -1): Champ[] => {
    const lus: Champ[] = [];
    for (let k = i + pas; k >= 0 && k < champs.length; k += pas) {
      const c = champs[k];
      if (parLigne && c.case.ligne !== ligne) break;
      if (c.case.ligne !== null && titrees.has(c.case.ligne)) break;
      if (pas === 1 && c.case.titre) break;
      if (autreNumero(c)) return [];
      lus.push(c);
      if (pas === -1 && c.case.titre) break;
    }
    return lus;
  };
  const [avant, apres] = [cote(-1), cote(1)];
  const proches = (c: Champ[]) => {
    let taille = 0;
    return c.filter((x) => (taille += x.texte.length + x.etiquette.length) <= ETENDUE);
  };
  const fiche: FicheLue = { texte: texteDe([...proches(avant).reverse(), ici, ...proches(apres)]), surUneLigne: parLigne };
  // « IFU de la maison mère : … » : le numéro d'une autre entreprise.
  const precedente = i > 0 && !/\d/.test(champs[i - 1].case.texte) && IDENTIFIANT_LU.test(champs[i - 1].case.texte) ? champs[i - 1].case.texte : '';
  const annonce = `${precedente.slice(-80)} ${ici.case.texte.split(numero)[0].slice(-80)}`;
  if (autreNumero(ici) || NUMERO_D_AUTRUI.test(annonce) || RIEN_TROUVE.test(fiche.texte)) return { avis: 'incertain', fiche };

  const annonces = avisDesRubriques([...avant, ici, ...apres], nom, numero);
  if (annonces === 'confirme' && [...avant, ...apres].some((c) => c.rubrique?.startsWith('nom') && coupe(champs, champs.indexOf(c)))) {
    return { avis: 'incertain', fiche };
  }
  if (annonces !== 'incertain') return { avis: annonces, fiche };

  // Sans rubrique : le nom doit toucher le numéro.
  const [neutreAvant, neutreApres] = [videOuNeutre(avantIci), videOuNeutre(apresIci)];
  if (!neutreAvant || !neutreApres) {
    const surPlace = (neutreAvant && porteLeNom(apresIci, nom)) || (neutreApres && porteLeNom(avantIci, nom));
    return { avis: surPlace && !coupe(champs, i) ? 'confirme' : 'incertain', fiche };
  }
  const voisins = [premierTexte(avant), premierTexte(apres)];
  const trouve = voisins.find((c) => c && porteLeNom(c.texte, nom) && (parLigne || c.case.ligne === null) && !coupe(champs, champs.indexOf(c)));
  const autre = voisins.find((c) => c && c !== trouve);
  // De l'autre côté du numéro, un texte qui peut être le nom d'une autre entreprise. Seul un titre
  // (« Bits Genius », puis son numéro et son activité) dit clairement à qui est la fiche.
  const rival = autre !== undefined && (aUneForme(autre.texte) || !trouve?.case.titre);
  return { avis: trouve && !rival ? 'confirme' : 'incertain', fiche };
}

/**
 * Un autre numéro de la même sorte. Tout en chiffres, il peut être un téléphone, un capital ou une date :
 * il ne compte que sous une rubrique de numéro, ou seul dans sa case.
 */
function porteUnAutreNumero(c: { rubrique: Rubrique | null; texte: string }, numero: RegExp, memeSorte: RegExp | null): boolean {
  if (memeSorte === null) return false;
  return [...c.texte.matchAll(memeSorte)].some(
    (m) => !numero.test(m[0]) && (/[a-z]/.test(m[0]) || c.rubrique === 'numero' || (c.rubrique === null && c.texte.trim() === m[0]))
  );
}

/** Le texte continue sur la ligne d'avant ou d'après (« Bits Genius<br>Distribution ») : nom incomplet. */
function coupe(champs: Champ[], i: number): boolean {
  const [a, b] = [champs[i - 1], champs[i + 1]];
  const libre = (c: Champ | undefined) => c !== undefined && c.rubrique === null && !videOuNeutre(c.texte);
  const ici = champs[i].case;
  if (b && b.case !== ici && ici.ligne !== null && b.case.ligne === ici.ligne && b.case.colonne === ici.colonne && libre(b)) return true;
  return (champs[i].case.suite && a?.case !== champs[i].case && libre(a)) || (b !== undefined && b.case.suite && libre(b));
}

const RECHERCHE = /quer|recherch|request|requete|param|criter|input|search/i;
/** Ce que la réponse répète de la recherche n'est pas une fiche ; ses résultats, si. */
const estRecherche = (cle: string) => RECHERCHE.test(cle) && !/resul/i.test(cle);

type AvisLu = { avis: Avis; fiche: FicheLue };

/** Fiche reconnue : son texte, et si elle tient sur une ligne (les lignes voisines sont d'autres entreprises). */
export interface FicheLue {
  texte: string;
  surUneLigne: boolean;
}

function examinerObjet(o: Record<string, unknown>, numero: RegExp, memeSorte: RegExp | null, nom: string): AvisLu[] {
  const champs = Object.entries(o)
    .filter(([cle, v]) => !estRecherche(cle) && ((typeof v === 'string' && v.trim() !== '') || typeof v === 'number'))
    .map(([cle, v]) => {
      const etiquette = nettoyer(cle.replace(/([a-z])([A-Z])/g, '$1 $2'));
      return { etiquette, rubrique: rubriqueSeule(etiquette) ?? ('autre' as const), texte: nettoyer(String(v)) };
    });
  if (!numeroASaPlace(champs, numero)) return [];
  const refuse =
    champs.some((c) => porteUnAutreNumero(c, numero, memeSorte) || RIEN_TROUVE.test(c.texte)) ||
    Object.entries(o).some(([cle, v]) => v === false && /found|trouve|succe|exist/i.test(cle));
  return [{ avis: refuse ? 'incertain' : avisDesRubriques(champs, nom, numero), fiche: { texte: texteDe(champs), surUneLigne: true } }];
}

function examinerPage(page: string, numero: RegExp, memeSorte: RegExp | null, nom: string): AvisLu[] {
  const { cases, colonnes } = decouper(page);
  const titrees = lignesTitrees(cases, colonnes, numero);
  const champs = lireChamps(cases, titrees, numero);
  const places = champs.flatMap((c, i) => (numero.test(c.texte) ? [i] : []));
  if (places.length > REPETITIONS_MAX) return [];
  return places.map((i) => examiner(champs, i, numero, memeSorte, titrees, nom));
}

/** Réponse de données : objets, lignes de valeurs (« [numéro, nom, statut] ») et morceaux de page. */
function examinerDonnees(v: unknown, numero: RegExp, memeSorte: RegExp | null, nom: string): AvisLu[] {
  const suite = (x: unknown) => examinerDonnees(x, numero, memeSorte, nom);
  if (typeof v === 'string') return /<[a-z]/i.test(v) ? examinerPage(v, numero, memeSorte, nom) : [];
  if (v === null || typeof v !== 'object') return [];
  if (Array.isArray(v)) {
    if (v.length > 1 && v.every((x) => x === null || typeof x !== 'object')) {
      return examinerPage(`<table><tr>${v.map((x) => `<td>${String(x ?? '')}</td>`).join('')}</tr></table>`, numero, memeSorte, nom);
    }
    return v.flatMap(suite);
  }
  const o = v as Record<string, unknown>;
  return [...examinerObjet(o, numero, memeSorte, nom), ...Object.entries(o).flatMap(([cle, x]) => (estRecherche(cle) ? [] : suite(x)))];
}

const TAILLE_MAX = 1_000_000;
/** Une fiche répète peu son numéro ; au-delà, la page n'est pas une fiche. */
const REPETITIONS_MAX = 20;

/**
 * Fiche où figurent ce numéro exact et ce nom complet, ou null si la page ne le montre pas clairement.
 * Une page qui donne aussi un autre nom à ce numéro ne confirme rien.
 */
export function ficheOfficielle(page: string, numero: string, denomination: string): FicheLue | null {
  const nom = nomSimplifie(denomination);
  if (nom === '' || !/^[a-z0-9]+$/i.test(numero) || page.length > TAILLE_MAX) return null;
  const motif = motifNumero(numero);
  const memeSorte = motifMemeSorte(numero);
  let donnees: unknown = null;
  if (/^\s*[[{]/.test(page)) {
    try {
      donnees = JSON.parse(page);
    } catch {
      donnees = null; // une page ordinaire qui commence par une accolade
    }
  }
  const lus = donnees === null ? examinerPage(page, motif, memeSorte, nom) : examinerDonnees(donnees, motif, memeSorte, nom);
  if (lus.some((l) => l.avis === 'contredit')) return null;
  const fiches = lus.filter((l) => l.avis === 'confirme').map((l) => l.fiche);
  return fiches.length === 0 ? null : { texte: fiches.map((x) => x.texte).join(' ; '), surUneLigne: fiches.every((x) => x.surUneLigne) };
}
