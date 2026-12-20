// Offres publiques : code commun au site pour ordinateur (index.html) et à l'application
// téléphone (app/). Listes (pays, secteurs, contrats) et offres lues en base par l'API, sans
// connexion. Une offre de la plateforme reste anonyme (ni entreprise ni lien) : le candidat passe
// par son compte, il ne contacte jamais un recruteur en premier. Une offre collectée par l'Agent #24
// renvoie vers sa page d'origine, déjà publique.
import { appeler, element, formatDate } from './espaces-outils.js';

/** Adresse sûre à ouvrir : https seulement (jamais javascript:, data: ni http). */
export function lienSur(adresse) {
  if (typeof adresse !== 'string') return null;
  try {
    const u = new URL(adresse);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * Ce qu'affiche la carte d'une offre. `racine` : chemin vers les pages du site
 * ('' depuis le site, '../' depuis l'application).
 */
export function resumeOffre(offre, nomsPays = {}, racine = '') {
  const lien = offre.source === 'agent_24' ? lienSur(offre.lien) : null;
  const lieu = [offre.localisation, nomsPays[offre.pays] ?? offre.pays].filter(Boolean).join(', ');
  return {
    titre: offre.titre,
    ligne: [offre.source === 'agent_24' ? offre.entreprise : null, lieu, offre.typeContrat].filter(Boolean).join(' · '),
    secteur: offre.secteur,
    echeance: offre.dateLimite ? `Jusqu’au ${formatDate(offre.dateLimite)}` : 'Sans date limite',
    origine: offre.source === 'agent_24' ? 'Offre relayée' : 'Offre Elite Job',
    action: lien
      ? { libelle: 'Voir l’offre', href: lien, externe: true }
      // S3 et interface 04 (audit du 19/12/2026) : le recruteur prend le premier contact ; le
      // candidat se fait repérer par son profil certifié, l'offre choisie est rappelée après connexion.
      : {
          libelle: 'Être repéré pour cette offre',
          href: `${racine}connexion.html?espace=candidat&suite=offres&offre=${encodeURIComponent(offre.id)}`,
          externe: false,
        },
  };
}

/** Pluriel simple pour les compteurs : « 1 offre », « 12 offres ». */
export function compte(nombre, singulier, pluriel = `${singulier}s`) {
  const n = Number(nombre) || 0;
  return `${n.toLocaleString('fr-FR')} ${n > 1 ? pluriel : singulier}`;
}

// ----------------------------------------------------------------------------
// Navigateur

export async function chargerReferentiel() {
  const r = await appeler('connexion/referentiel');
  if (!r.ok) return { pays: [], secteurs: [], typesContrat: [], nomsPays: {}, erreur: r.corps.erreur };
  const pays = r.corps.pays ?? [];
  return {
    pays,
    secteurs: r.corps.secteurs ?? [],
    typesContrat: r.corps.typesContrat ?? [],
    nomsPays: Object.fromEntries(pays.map((p) => [p.code, p.nom])),
  };
}

/** Filtres vides retirés ; l'API contrôle le reste. */
export async function chercherOffres(filtres = {}) {
  const corps = Object.fromEntries(Object.entries(filtres).filter(([, v]) => v !== '' && v !== null && v !== undefined));
  const r = await appeler('connexion/offres', corps);
  if (!r.ok) return { offres: [], total: 0, erreur: r.corps.erreur ?? 'Les offres sont momentanément indisponibles.' };
  return { offres: r.corps.offres ?? [], total: r.corps.total ?? 0 };
}

export function remplirChoix(select, options, premier) {
  select.replaceChildren(element('option', { value: '' }, premier), ...options.map((o) => element('option', { value: o.valeur }, o.libelle)));
}

export function carteOffre(offre, nomsPays, racine = '') {
  const r = resumeOffre(offre, nomsPays, racine);
  const lien = element(
    'a',
    r.action.externe
      ? { classe: 'action secondaire', href: r.action.href, target: '_blank', rel: 'noopener noreferrer' }
      : { classe: 'action', href: r.action.href },
    r.action.libelle,
  );
  return element(
    'article',
    { classe: 'offre' },
    element('div', { classe: 'offre-haut' }, element('span', { classe: 'offre-secteur' }, r.secteur), element('span', { classe: 'offre-origine' }, r.origine)),
    element('h3', {}, r.titre),
    element('p', { classe: 'offre-ligne' }, r.ligne),
    element('div', { classe: 'offre-bas' }, element('span', { classe: 'offre-echeance' }, r.echeance), lien),
  );
}
