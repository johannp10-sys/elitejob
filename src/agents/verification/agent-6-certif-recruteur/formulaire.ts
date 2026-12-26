// Soumission d'un formulaire public de vérification (Agent #6) : page de l'administration
// fiscale qui affiche la fiche d'un numéro IFU. Pas de navigateur : la page est lue, son
// formulaire relevé (champs cachés compris), le numéro saisi, puis la réponse lue. Une page
// protégée par un test anti-robot n'est jamais contournée : la vérification reste en attente.

export interface ReponseHttp {
  status: number;
  /** Adresse finale, après redirections. */
  url: string;
  texte: string;
  cookies: string[];
}

export type Requeteur = (
  url: string,
  init?: { methode?: 'GET' | 'POST'; corps?: string; cookies?: string[] }
) => Promise<ReponseHttp>;

/** Place du numéro dans l'adresse d'un service public sans formulaire. */
export const MARQUE_NUMERO = '{numero}';

/** Réponse d'un service à adresse directe qui ne connaît pas ce numéro (404) : ce n'est pas une panne. */
export const NUMERO_INCONNU = Symbol('numéro inconnu');

const DELAI_MS = 20_000;
const TAILLE_MAX = 2 * 1024 * 1024;

export const requeteurParDefaut: Requeteur = async (url, init = {}) => {
  if (!/^https:\/\//i.test(url)) throw new Error('Adresse refusée : non https');
  const entetes: Record<string, string> = {
    'User-Agent': 'EliteJob-Verification/1.0',
    Accept: 'text/html, application/xhtml+xml, application/json;q=0.9, */*;q=0.5',
  };
  if (init.cookies?.length) entetes.Cookie = init.cookies.join('; ');
  if (init.methode === 'POST') entetes['Content-Type'] = 'application/x-www-form-urlencoded';
  const reponse = await fetch(url, {
    method: init.methode ?? 'GET',
    body: init.methode === 'POST' ? init.corps ?? '' : undefined,
    headers: entetes,
    redirect: 'follow',
    signal: AbortSignal.timeout(DELAI_MS),
  });
  if (!reponse.url.startsWith('https://')) throw new Error('Redirection refusée : non https');
  const brut = await reponse.text();
  const cookies = (reponse.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).filter((c) => c.includes('='));
  return { status: reponse.status, url: reponse.url, texte: brut.slice(0, TAILLE_MAX), cookies };
};

export interface ChampFormulaire {
  nom: string;
  valeur: string;
  type: string;
  indice: string;
  /** Texte du <label for> du champ, sinon du <label> sans « for » placé juste avant lui. */
  libelle: string;
}

export interface Formulaire {
  action: string;
  methode: 'GET' | 'POST';
  champs: ChampFormulaire[];
  /** Bouton d'envoi nommé : un navigateur l'envoie avec le reste (exigé par l'annuaire IDU). */
  bouton: { nom: string; valeur: string } | null;
}

function attribut(balise: string, nom: string): string | null {
  const m = new RegExp(`\\b${nom}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(balise);
  return m ? m[1] ?? m[2] ?? m[3] ?? '' : null;
}

export function contientTestAntiRobot(html: string): boolean {
  return /g-recaptcha|h-captcha|cf-turnstile|captcha/i.test(html);
}

export function formulairesDePage(html: string, base: string): Formulaire[] {
  const formulaires: Formulaire[] = [];
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    let action: string;
    try {
      action = new URL(attribut(m[1], 'action') || base, base).toString();
    } catch {
      continue;
    }
    const methode = (attribut(m[1], 'method') ?? 'get').toUpperCase() === 'POST' ? 'POST' : 'GET';
    const libelles = new Map<string, string>();
    for (const l of m[2].matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/gi)) {
      const pour = attribut(l[1], 'for');
      if (pour) libelles.set(pour, l[2].replace(/<[^>]*>/g, ' ').trim());
    }
    const champs: ChampFormulaire[] = [];
    let bouton: Formulaire['bouton'] = null;
    let libelleAvant = '';
    // Le texte du libellé s'arrête au champ qu'il contient : ce champ doit être vu lui aussi.
    for (const c of m[2].matchAll(/<label\b([^>]*)>((?:(?!<\/label>|<input\b|<button\b)[\s\S])*)|<(?:input|button)\b[^>]*>/gi)) {
      if (c[2] !== undefined) {
        libelleAvant = attribut(c[1], 'for') ? '' : c[2].replace(/<[^>]*>/g, ' ').trim();
        continue;
      }
      const estBouton = /^<button/i.test(c[0]);
      if (estBouton || /^submit$/i.test(attribut(c[0], 'type') ?? '')) {
        const nomBouton = attribut(c[0], 'name');
        if (!bouton && nomBouton && /^submit$/i.test(attribut(c[0], 'type') ?? 'submit')) bouton = { nom: nomBouton, valeur: attribut(c[0], 'value') ?? '' };
        continue;
      }
      const nom = attribut(c[0], 'name');
      if (!nom) continue;
      const type = (attribut(c[0], 'type') ?? 'text').toLowerCase();
      if (['submit', 'button', 'image', 'reset', 'file', 'checkbox', 'radio'].includes(type)) continue;
      const indice = [nom, attribut(c[0], 'id'), attribut(c[0], 'placeholder'), attribut(c[0], 'aria-label')].filter(Boolean).join(' ');
      champs.push({ nom, valeur: attribut(c[0], 'value') ?? '', type, indice, libelle: libelles.get(attribut(c[0], 'id') ?? '') ?? (type === 'hidden' ? '' : libelleAvant) });
      if (type !== 'hidden') libelleAvant = '';
    }
    formulaires.push({ action, methode, champs, bouton });
  }
  return formulaires;
}

const TEXTE = ['text', 'search', 'number', 'tel'];
const INDICE_NUMERO = /ifu|nif|ncc|ninea|num|identif|contrib|fiscal|recherche|search|^q$/i;

/** Le champ où saisir le numéro : celui dont le nom l'évoque, sinon le seul champ de saisie. */
export function champNumero(f: Formulaire): string | null {
  const saisie = f.champs.filter((c) => TEXTE.includes(c.type));
  const evoque = saisie.find((c) => INDICE_NUMERO.test(c.indice));
  if (evoque) return evoque.nom;
  return saisie.length === 1 ? saisie[0].nom : null;
}

/** Le champ où saisir un numéro RCCM (registre du commerce) : celui dont le nom ou le libellé le dit. */
export function champRccm(f: Formulaire): string | null {
  return f.champs.find((c) => TEXTE.includes(c.type) && /rccm/i.test(`${c.indice} ${c.libelle}`))?.nom ?? null;
}

/** Le champ où saisir un numéro IDU (annuaire des entreprises de Côte d'Ivoire). */
export function champIdu(f: Formulaire): string | null {
  return f.champs.find((c) => TEXTE.includes(c.type) && /\bidu\b/i.test(`${c.indice} ${c.libelle}`))?.nom ?? null;
}

/** Formulaire de la page qui prend un numéro, ou null (aucun, ou test anti-robot). */
export function formulaireDeVerification(
  html: string,
  base: string,
  choisirChamp: (f: Formulaire) => string | null = champNumero
): { formulaire: Formulaire; champ: string } | null {
  if (contientTestAntiRobot(html)) return null;
  for (const f of formulairesDePage(html, base)) {
    const champ = choisirChamp(f);
    if (champ) return { formulaire: f, champ };
  }
  return null;
}

/**
 * Ouvre la page, remplit le numéro et soumet. Rend le texte de la réponse, ou null si la page
 * n'a pas de formulaire utilisable. L'adresse finale doit rester sur un domaine permis.
 * Une adresse qui contient « {numero} » (service public sans formulaire) est lue directement.
 */
export async function soumettreNumero(
  urlPage: string,
  numero: string,
  domainePermis: (url: string) => boolean,
  requeteur: Requeteur,
  choisirChamp: (f: Formulaire) => string | null = champNumero
): Promise<string | typeof NUMERO_INCONNU | null> {
  if (urlPage.includes(MARQUE_NUMERO)) {
    const directe = await requeteur(urlPage.replace(MARQUE_NUMERO, encodeURIComponent(numero)));
    if (directe.status === 404 && domainePermis(directe.url)) return NUMERO_INCONNU;
    return directe.status >= 400 || !domainePermis(directe.url) || contientTestAntiRobot(directe.texte) ? null : directe.texte;
  }
  const page = await requeteur(urlPage);
  if (page.status >= 400 || !domainePermis(page.url)) return null;
  const trouve = formulaireDeVerification(page.texte, page.url, choisirChamp);
  if (!trouve || !domainePermis(trouve.formulaire.action)) return null;
  const params = new URLSearchParams();
  for (const c of trouve.formulaire.champs) params.set(c.nom, c.nom === trouve.champ ? numero : c.valeur);
  const { action, methode, bouton } = trouve.formulaire;
  if (bouton) params.set(bouton.nom, bouton.valeur);
  const cible = methode === 'GET' ? `${action.split('?')[0]}?${params.toString()}` : action;
  const reponse = await requeteur(cible, { methode, corps: params.toString(), cookies: page.cookies });
  if (reponse.status >= 400 || !domainePermis(reponse.url)) return null;
  return reponse.texte;
}
