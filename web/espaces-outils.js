// Outils communs des espaces candidat et recruteur (DT-040). Les fonctions pures sont testées
// dans Node (espaces-outils.test.mjs) ; celles qui touchent le navigateur sont en bas.

export const LIBELLES_PRODUITS = {
  bronze: 'Certification Bronze (niveau 1)',
  argent: 'Certification Argent (niveau 2)',
  or: 'Certification Or (niveau 3)',
  diamant: 'Certification Diamant (niveau 4)',
  correction_cv: 'Correction de cohérence du dossier',
  cv_personnalise: 'CV personnalisé',
  lettre_motivation: 'Lettre de motivation',
  mail_recruteur: 'Mail au recruteur',
  pack_complet: 'Pack complet (CV, lettre et mail)',
  simulation_entretien: "Simulation d'entretien",
  certif_entreprise: "Certification de l'entreprise",
  revelation_profil: "Révélation d'un profil",
  abonnement_bronze: 'Abonnement Bronze',
  abonnement_argent: 'Abonnement Argent',
  abonnement_or: 'Abonnement Or',
  abonnement_diamant: 'Abonnement Diamant',
  abonnement_platinium: 'Abonnement Platinium',
};

export const LIBELLES_PALIERS = { bronze: 'Bronze', argent: 'Argent', or: 'Or', diamant: 'Diamant', platinium: 'Platinium' };

export const LIBELLES_STATUTS_NIVEAU = {
  valide: 'Validé',
  en_attente: 'En cours de vérification',
  suspendu: 'À corriger',
  rejete: 'Non validé',
};

export const LIBELLES_STATUTS_COMMANDE = { en_attente: 'À payer', reussi: 'Payée' };

export function libelleProduit(code) {
  return LIBELLES_PRODUITS[code] ?? code;
}

export function libellePalier(code) {
  return code ? (LIBELLES_PALIERS[code] ?? code) : 'Aucun';
}

/** Montant en francs CFA, avec espaces fines entre milliers : « 16 900 F CFA ». */
export function formatMontant(montant, devise = 'XOF') {
  const n = Math.round(Number(montant));
  if (!Number.isFinite(n)) return '';
  const chiffres = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  return `${n < 0 ? '-' : ''}${chiffres} ${devise === 'XOF' ? 'F CFA' : devise}`;
}

/** Date courte en français, sans heure : « 18/12/2026 ». */
export function formatDate(valeur) {
  if (!valeur) return '';
  const d = new Date(valeur);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('fr-FR', { timeZone: 'UTC' });
}

export function emailValide(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function codeValide(code) {
  return typeof code === 'string' && /^\d{6}$/.test(code.trim());
}

/** Session encore utilisable (au moins une minute de marge). */
export function sessionValide(session, maintenant = Date.now()) {
  if (!session || typeof session.jeton !== 'string' || !session.expireLe) return false;
  return new Date(session.expireLe).getTime() - 60_000 > maintenant;
}

/** Numéro au format international : « +226 70 00 00 00 » devient « +22670000000 ». */
export function telephoneInternational(saisie) {
  const t = String(saisie ?? '').replace(/[\s.\-()]/g, '');
  return /^\+[0-9]{8,15}$/.test(t) ? t : null;
}

// ----------------------------------------------------------------------------
// Navigateur

const CLE_SESSION = (espace) => `elitejob-session-${espace}`;

export function adresseApi() {
  if (typeof document === 'undefined') return '';
  return (document.querySelector('meta[name="elitejob-api"]')?.getAttribute('content') ?? '').replace(/\/+$/, '');
}

export function lireSession(espace) {
  try {
    const s = JSON.parse(sessionStorage.getItem(CLE_SESSION(espace)) ?? 'null');
    return sessionValide(s) ? s : null;
  } catch {
    return null;
  }
}

export function garderSession(espace, jeton, expireLe) {
  sessionStorage.setItem(CLE_SESSION(espace), JSON.stringify({ jeton, expireLe }));
}

export function oublierSession(espace) {
  sessionStorage.removeItem(CLE_SESSION(espace));
}

/** Appel POST à l'API ; renvoie { ok, statut, corps }. Une session expirée renvoie vers la connexion. */
export async function appeler(chemin, corps = {}, espace = null) {
  const entetes = { 'Content-Type': 'application/json' };
  if (espace) {
    const s = lireSession(espace);
    if (!s) {
      allerConnexion(espace);
      return { ok: false, statut: 401, corps: {} };
    }
    entetes.Authorization = `Bearer ${s.jeton}`;
  }
  let reponse;
  try {
    reponse = await fetch(`${adresseApi()}/api/${chemin}`, { method: 'POST', headers: entetes, body: JSON.stringify(corps) });
  } catch {
    return { ok: false, statut: 0, corps: { erreur: 'Connexion impossible. Vérifiez votre réseau et réessayez.' } };
  }
  const contenu = await reponse.json().catch(() => ({}));
  if (reponse.status === 401 && espace) {
    oublierSession(espace);
    allerConnexion(espace);
  }
  return { ok: reponse.ok, statut: reponse.status, corps: contenu };
}

export function allerConnexion(espace) {
  window.location.href = `connexion.html?espace=${encodeURIComponent(espace)}`;
}

/** Crée un élément avec son texte (jamais de HTML venant du serveur). */
export function element(nom, attributs = {}, ...enfants) {
  const el = document.createElement(nom);
  for (const [cle, valeur] of Object.entries(attributs)) {
    if (valeur === undefined || valeur === null || valeur === false) continue;
    if (cle === 'classe') el.className = valeur;
    else if (cle.startsWith('on')) el.addEventListener(cle.slice(2), valeur);
    else el.setAttribute(cle, valeur === true ? '' : valeur);
  }
  for (const enfant of enfants.flat()) {
    if (enfant === null || enfant === undefined || enfant === false) continue;
    el.append(typeof enfant === 'string' || typeof enfant === 'number' ? String(enfant) : enfant);
  }
  return el;
}

export function afficherMessage(zone, texte, type = 'erreur') {
  zone.hidden = !texte;
  zone.className = `message ${type}`;
  zone.textContent = texte ?? '';
}

/** Facture à valider, puis page de paiement de l'agrégateur. */
export function blocFacture(espace, facture, zoneMessage) {
  const bouton = element('button', { type: 'button', classe: 'action' }, 'Payer');
  const bloc = element(
    'div',
    { classe: 'facture' },
    element('h3', {}, 'Votre commande'),
    element(
      'table',
      {},
      element('tbody', {}, ...facture.lignes.map((l) => element('tr', {}, element('td', {}, libelleProduit(l.produit)), element('td', { classe: 'prix' }, formatMontant(l.montant, facture.devise))))),
    ),
    facture.montantAvoir > 0 ? element('p', {}, `Vos avoirs règlent ${formatMontant(facture.montantAvoir, facture.devise)}.`) : null,
    element('p', { classe: 'total' }, `À payer : ${formatMontant(facture.montantTotal, facture.devise)}`),
    element('p', { classe: 'aide' }, 'Aucun paiement n’est remboursable. Le paiement se fait sur la page sécurisée de notre partenaire (Orange Money, Wave, Moov…).'),
    facture.montantTotal > 0 ? bouton : element('p', { classe: 'message succes' }, 'Commande réglée par vos avoirs : le service est actif.'),
  );
  bouton.addEventListener('click', async () => {
    bouton.disabled = true;
    const r = await appeler(`${espace}/payer`, { commandeId: facture.commandeId }, espace);
    if (r.ok && r.corps.urlPaiement) {
      window.location.href = r.corps.urlPaiement;
      return;
    }
    if (r.ok && r.corps.regle) afficherMessage(zoneMessage, r.corps.message, 'succes');
    else afficherMessage(zoneMessage, r.corps.erreur ?? 'Le paiement n’a pas pu être ouvert.');
    bouton.disabled = false;
  });
  return bloc;
}
