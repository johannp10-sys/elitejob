// Agent #7 — détection, par le code, de tout moyen de contact ou de sortie de la plateforme
// dans le commentaire d'un recruteur (règle d'anonymat). Ce premier passage ne laisse rien
// passer : il ne fait que BLOQUER. Un texte qui n'y déclenche rien passe ensuite par la
// lecture IA ; ce n'est jamais le code seul qui déclare un commentaire sûr.
//
// Les contournements habituels sont ramenés à une forme simple avant la recherche :
// accents, majuscules, chiffres écrits en lettres (« zéro sept »), « arobase », « point com »,
// séparateurs entre les chiffres (07 08.09-10), lettres espacées (w h a t s a p p).

export type MotifContact =
  | 'telephone'
  | 'email'
  | 'lien'
  | 'reseau_social'
  | 'invitation_contact';

const CHIFFRES_EN_LETTRES: Record<string, string> = {
  zero: '0', un: '1', une: '1', deux: '2', trois: '3', quatre: '4', cinq: '5', six: '6',
  sept: '7', huit: '8', neuf: '9', dix: '10', onze: '11', douze: '12', treize: '13',
  quatorze: '14', quinze: '15', seize: '16', vingt: '20', trente: '30', quarante: '40',
  cinquante: '50', soixante: '60',
};

export function normaliserPourDetection(texte: string): string {
  return texte
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    // Chiffres « pleine largeur » et autres formes Unicode déjà ramenés par NFKD.
    .replace(/[’'`´]/g, ' ')
    .replace(/\b[a-z]+\b/g, (mot) => CHIFFRES_EN_LETTRES[mot] ?? mot)
    .replace(/\s+/g, ' ')
    .trim();
}

// Lettres isolées séparées par des espaces ou des points (« w h a t s a p p », « g.m.a.i.l ») :
// recollées pour la recherche des mots interdits.
function recollerLettresIsolees(t: string): string {
  return t.replace(/\b(?:[a-z0-9][\s._-]){2,}[a-z0-9]\b/g, (m) => m.replace(/[\s._-]/g, ''));
}

const MOTS_RESEAUX = [
  // Mots courants en français (« signal », « zoom », « teams ») laissés à la lecture IA.
  'whatsapp', 'whatsap', 'watsap', 'wattsap', 'wa.me', 'telegram', 'viber',
  'messenger', 'facebook', 'fb.com', 'instagram', 'insta', 'tiktok', 'linkedin', 'twitter',
  'snapchat', 'wechat', 'skype', 'gmail', 'yahoo', 'hotmail',
  'outlook', 'icloud', 'protonmail',
];

const INVITATIONS = [
  /\b(appelle|appelez|appeler|appel|bipe|bipez|joins|joignez|joindre|contacte|contactez|contacter|ecris|ecrivez|ecrire|envoie|envoyez|texte|textez|sms)[\s-]*(moi|nous|me|nous)\b/,
  /\b(mon|notre|ton|votre) (numero|num|tel|telephone|portable|cel|cellulaire|mail|email|e-mail|adresse|coordonnees|whatsapp)\b/,
  /\b(numero|telephone|tel|portable|mail|email|e-mail|contact)\s*:/,
  /\b(en prive|en dm|en mp|inbox|par message prive|hors (de la )?plateforme|en dehors de (la plateforme|elite ?job))\b/,
  /\b(rendez-vous|rdv) (a|au|chez|dans nos bureaux|a nos bureaux)\b/,
];

function chiffresTelephone(t: string): boolean {
  // Suites de chiffres éventuellement séparés (espaces, points, tirets, barres, parenthèses,
  // « + ») totalisant au moins 8 chiffres. Les années (19xx, 20xx) et les plages d'années
  // (« 2019-2021 ») ne comptent pas.
  const suites = t.match(/\+?[0-9][0-9\s.\-/()]{6,}[0-9]/g) ?? [];
  for (const suite of suites) {
    const groupes = suite.split(/[^0-9]+/).filter(Boolean);
    const sansAnnees = groupes.filter((g) => !/^(19|20)\d{2}$/.test(g));
    const chiffres = sansAnnees.join('');
    if (chiffres.length >= 8) return true;
  }
  return false;
}

export function detecterContact(texte: string): MotifContact[] {
  const n = normaliserPourDetection(texte);
  const recolle = recollerLettresIsolees(n);
  const motifs = new Set<MotifContact>();

  if (chiffresTelephone(n) || chiffresTelephone(n.replace(/\s+/g, ''))) motifs.add('telephone');

  const emailClair = /[a-z0-9._%+-]+\s*@\s*[a-z0-9-]+(\s*\.\s*[a-z]{2,})+/;
  const emailMasque = /[a-z0-9._%+-]+\s*[([{]?\s*(arobase|arobaz|at)\s*[)\]}]?\s*[a-z0-9-]+\s*[([{]?\s*(point|dot|\.)\s*[)\]}]?\s*(com|fr|net|org|ci|sn|ml|bf|ne|io|co)\b/;
  if (emailClair.test(n) || emailMasque.test(n) || /\barobase\b/.test(n)) motifs.add('email');

  const lien =
    /(https?:\/\/|www\s*\.|\b[a-z0-9-]{2,}\s*\.\s*(com|net|org|fr|ci|sn|ml|bf|ne|io|co|me|ly|app|biz|info)\b|\bpoint (com|net|org|fr|ci|sn)\b|\bbit\s*\.?\s*ly\b)/;
  if (lien.test(n)) motifs.add('lien');

  if (/(^|\s)@[a-z0-9_.]{3,}/.test(n)) motifs.add('reseau_social');
  for (const mot of MOTS_RESEAUX) {
    const motif = new RegExp(`\\b${mot.replace('.', '\\.')}\\b`);
    if (motif.test(n) || motif.test(recolle)) {
      motifs.add('reseau_social');
      break;
    }
  }

  if (INVITATIONS.some((r) => r.test(n))) motifs.add('invitation_contact');

  return [...motifs];
}
