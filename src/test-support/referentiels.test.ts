import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest } from './base-de-test';

// Lot T1 du Plan 2 du 25/12/2026 (DT-063) : listes de référence. Grille des diplômes et règles
// du type d'expérience dictées par le fondateur le 25/12/2026.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

let db: PGlite;
let admin: string;
let lecteur: string;
let sansDroit: string;

async function un<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<{ v: T }>(sql, params)).rows[0].v;
}
const rang = (diplome: string) => un<number | null>(`select fn_rang_diplome($1) as v`, [diplome]);
const metier = (texte: string) => un<string | null>(`select fn_terme_reconnu('metier', $1) as v`, [texte]);
const cadres = async (code: string) =>
  (await db.query<{ cadre: string; plus_riche: boolean }>(
    `select cadre, plus_riche from referentiel_metiers_cadres where metier = $1 order by cadre`, [code])).rows;

interface Fiche { code?: string | null; libelle?: string; synonymes?: string[]; actif?: boolean; niveau?: string | null; pays?: string | null;
  majLe?: string | null; citp?: string | null; secteurs?: string[] | null; cadres?: Json[] | null }
const enregistrer = (acteur: string, liste: string, f: Fiche) =>
  un<string>(`select fn_admin_enregistrer_terme($1, $2, $3, $4, $5::text[], $6, $7, $8, $9, $10::text[], $11::jsonb, $12::timestamptz) as v`, [
    acteur, liste, f.code ?? null, f.libelle ?? 'Essai', f.synonymes ?? [], f.actif ?? true, f.niveau ?? null, f.pays ?? null,
    f.citp ?? null, f.secteurs ?? null, f.cadres === undefined || f.cadres === null ? null : JSON.stringify(f.cadres), f.majLe ?? null,
  ]);

before(async () => {
  db = await creerBaseDeTest();
  admin = await un(`select fn_creer_super_admin('admin@t.local', 'Admin') as v`);
  lecteur = await un(`select fn_admin_creer_utilisateur($1, 'lecteur@t.local', 'Lecteur', array['referentiels.lire']) as v`, [admin]);
  sansDroit = await un(`select fn_admin_creer_utilisateur($1, 'autre@t.local', 'Autre', array['finance.lire']) as v`, [admin]);
});
after(async () => { await db.close(); });

// ---------------------------------------------------------------- Diplômes

test('diplômes : grille du fondateur, un rang par niveau', async () => {
  const memeNiveau: Record<string, string[]> = {
    primaire: ['Sans diplôme', 'Niveau primaire', 'CEPE', 'CFEE'],
    bepc: ['BEPC', 'BFEM', 'CAP', 'Qualification avant bac'],
    bac: ['BAC', 'Baccalauréat', 'BEP', 'BT', 'Brevet de technicien', 'Niveau terminale'],
    bac1: ['BAC+1'],
    bac2: ['BAC+2', 'BTS', 'DUT', 'DTS', 'Brevet de technicien supérieur', 'Diplôme de technicien supérieur'],
    bac3: ['BAC+3', 'Licence', 'Ingénieur des travaux'],
    bac4: ['BAC+4', 'Maîtrise', 'Master I', 'Master 1'],
    bac5: ['BAC+5', 'DESS', 'DEA', 'Master II', 'Master 2', 'Ingénieur de conception'],
    doctorat: ['Doctorat', 'PhD'],
  };
  let precedent = -1;
  for (const [niveau, intitules] of Object.entries(memeNiveau)) {
    const attendu = await un<number>(`select rang as v from referentiel_niveaux_diplome where code = $1`, [niveau]);
    assert.ok(attendu > precedent, `${niveau} doit être au-dessus du niveau précédent`);
    for (const i of intitules) assert.equal(await rang(i), attendu, i);
    precedent = attendu;
  }
});

test('diplômes : l\'intitulé complet écrit dans un CV est rattaché à son niveau', async () => {
  const r = async (n: string) => un<number>(`select rang as v from referentiel_niveaux_diplome where code = $1`, [n]);
  assert.equal(await rang('BTS Gestion commerciale'), await r('bac2'));
  assert.equal(await rang('Licence professionnelle en comptabilité'), await r('bac3'));
  assert.equal(await rang('Bac + 2 en électricité'), await r('bac2'));
  assert.equal(await rang('BAC série D'), await r('bac'));
  assert.equal(await rang('MASTER 1 Finance'), await r('bac4'));
  assert.equal(await rang('Brevet de Technicien Supérieur en froid'), await r('bac2'), 'BTS, pas BT');
  assert.equal(await rang('Ingénieur de conception en génie civil'), await r('bac5'));
});

test('diplômes : une année de licence ou de master n\'est pas le diplôme complet', async () => {
  const r = async (n: string) => un<number>(`select rang as v from referentiel_niveaux_diplome where code = $1`, [n]);
  for (const t of ['Licence 1 en droit', 'L1', '1ère année de licence']) assert.equal(await rang(t), await r('bac1'), t);
  for (const t of ['Licence 2', 'L2 Économie', '2ème année de licence']) assert.equal(await rang(t), await r('bac2'), t);
  for (const t of ['Licence 3', 'L3 Gestion', 'Licence']) assert.equal(await rang(t), await r('bac3'), t);
  assert.equal(await rang('1ère année de master'), await r('bac4'));
});

test('diplômes : plusieurs diplômes dans un même texte, le plus élevé compte', async () => {
  const r = async (n: string) => un<number>(`select rang as v from referentiel_niveaux_diplome where code = $1`, [n]);
  assert.equal(await rang('Bac G2 et BTS comptabilité'), await r('bac2'));
  assert.equal(await rang('Baccalauréat, BTS'), await r('bac2'));
  assert.equal(await rang('Diplôme d\'ingénieur (BAC+5)'), await r('bac5'), 'le niveau écrit précise « ingénieur »');
  assert.equal(await rang('Ingénieur des travaux publics, BAC+3'), await r('bac3'));
});

test('diplômes : ce qui ressemble à un diplôme sans en être un ne compte pas', async () => {
  const r = async (n: string | null) => (n ? un<number>(`select rang as v from referentiel_niveaux_diplome where code = $1`, [n]) : null);
  const cas: [string, string | null][] = [
    ['BTS Comptabilité, maîtrise de Sage et Excel', 'bac2'], ['Maîtrise d\'Excel', null], ['Maîtrise des outils bureautiques', null],
    ['Certified Scrum Master', null], ['Licence en gestion, certifié Scrum Master', 'bac3'], ['Licence de soudeur', null],
    ['BTS Transport + licence de cariste', 'bac2'], ['BAC + 2 ans d\'expérience', 'bac'], ['BAC+2 ans', 'bac2'],
    ['Licence en informatique, Master en cours', 'bac3'], ['Master 2 (en cours)', null], ['Licence, non obtenue', null],
    ['Licence de droit', 'bac3'], ['Maîtrise d\'économie', 'bac4'], ['Maîtrise en droit privé', 'bac4'],
    ['Master 1 & 2 Audit', 'bac5'], ['Licence 1 et 2', 'bac2'], ['Licence 1 à 3', 'bac3'], ['Master2', 'bac5'], ['DUT, puis Licence professionnelle, puis Master 2', 'bac5'],
    ['Certificat d\'aptitude pédagogique (CAP)', null], ['CAP Instituteur', null], ['CAP Maçonnerie', 'bepc'],
    ['Ingénieure de conception', 'bac5'], ['DIC génie civil', 'bac5'], ['Diplôme d\'État de docteur en médecine', 'doctorat'],
  ];
  const faux: string[] = [];
  for (const [t, n] of cas) { const v = await rang(t); if (v !== (await r(n))) faux.push(`${t} : ${v}, attendu ${n}`); }
  assert.deepEqual(faux, []);
});

test('diplômes : jamais de niveau deviné', async () => {
  for (const t of ['Ingénieur', 'Diplôme d\'ingénieur', 'Ingénieur des travaux publics', 'Diplôme de coiffure', 'BTP', '', '   ']) {
    assert.equal(await rang(t), null, t);
  }
  assert.equal(await un(`select fn_rang_diplome(null) as v`), null);
});

// Point 37 (DT-064) : seuls les diplômes obtenus comptent.
test('37 : diplôme abandonné, interrompu, en cours, prévu ou non obtenu : jamais compté', async () => {
  const r = async (n: string | null) => (n ? un<number>(`select rang as v from referentiel_niveaux_diplome where code = $1`, [n]) : null);
  const futur = new Date().getFullYear() + 2;
  const cas: [string, string | null][] = [
    ['Master 2 abandonné', null], ['Master 2 interrompu en 2024', null], ['Master 2 non obtenu', null],
    ['Titulaire du BTS, préparation du Master 2', 'bac2'], [`Licence en informatique, Master 2 prévu en ${futur}`, 'bac3'],
    ['Licence obtenue en 2024 - Master en cours', 'bac3'], ['Licence obtenue en 2024 ; Master 2 en cours', 'bac3'],
    ['Licence obtenue en 2024 – Master 2 en cours', 'bac3'], ['Licence obtenue en 2024. Master 2 en cours', 'bac3'],
    ['Licence obtenue\nMaster 2 en cours', 'bac3'], ['Licence puis Master 2 abandonné', 'bac3'], ['Licence et Master 2 en cours', 'bac3'],
    ['Master 2', 'bac5'], ['Master 2 obtenu en 2020', 'bac5'], ['Master 2 (2018 - 2020)', 'bac5'],
    ['Niveau Master', null], ['Niveau Master 2', null], ['Niveau licence', null], ['Niveau BAC', 'bac'], ['Niveau terminale', 'bac'],
    [`Master 2, ${futur}`, null], [`Master 2 (2024 - ${futur})`, null],
    ['MASTER 2 ABANDONNE', null], ['Master 2 : abandonné', null], ['Master 2 (abandonné)', null], ['Master 2, finance, abandonné', null],
    ['Master 2 commencé mais non terminé', null], ['Master 2 mais pas encore validé', null], ['Master 2 sans soutenance', null],
    ['Master 2, mémoire non soutenu', null], ['Inscrit en Master 2', null], ['Étudiant en Master 2', null], ['Licence et inscrite en Master 2', 'bac3'],
    ['Je prépare un Master 2', null], ['Master 2 (2025 - aujourd\'hui)', null], ['Admis en Master 2', null], ['Élève ingénieur de conception', null],
    ['Master 2 (in progress)', null], ['Master 2 dropped out', null], ['Master 2, not completed', null], ['Master 2 expected', null], ['Master 2 ongoing', null],
    ['Licence en droit, stage en cours', 'bac3'], ['BTS, permis de conduire en cours', 'bac2'], ['Licence, Master, en cours', 'bac3'],
    ['Licence avec projet de fin d\'études', 'bac3'], ['Master 2 en droit, inscrit au barreau', 'bac5'], ['Inscrit au barreau, Master 2 en droit', 'bac5'],
    ['Licence, actuellement comptable', 'bac3'], ['Doctorat (PhD)', 'doctorat'], ['Master 2 validé, mémoire soutenu', 'bac5'], ['Bachelor (Licence) - 2015', 'bac3'],
    ['BTS comptabilité (2010-2012), Licence (2012-2013), Master 2 (en cours)', 'bac3'], ['BTS / Licence en cours', 'bac2'], ['Licence, interrompue', null],
    // Relecture SQL : un emploi en cours ne touche pas le diplôme voisin.
    ['2012 - 2015 : Licence en économie ; 2016 - présent : chef de projet', 'bac3'], ['BTS obtenu en 2014, aujourd\'hui chef d\'équipe', 'bac2'],
    ['Master en gestion, 2019, en poste à ce jour', 'bac5'], ['BTS 2019, en cours de recherche d\'emploi', 'bac2'],
    ['Licence de droit obtenue, préparation du concours de la magistrature', 'bac3'], ['Master, mention Bien, sans interruption', 'bac5'],
    ['Expérience : 2018 - présent, comptable. Formation : Licence en droit', 'bac3'], ['Titulaire d\'un Master depuis 2015', 'bac5'],
    ['BTS, comptable, depuis 2015', 'bac2'],
    ['Préparation au BTS', null], ['Depuis 2025 : Master 2 Finance', null], ['BTS en alternance depuis 2025', null], ['Candidat au doctorat', null],
    ['Formation Master 2 suivie sans diplôme', null], ['Master 2, sans diplôme', null], ['Master 2 Finance, depuis 2025', null],
    ['Master 2 (2025 - présent)', null], ['Master 2, en cours de rédaction', null], ['Master 2, interrompu faute de moyens', null],
    ['Licence, Master 2, en cours depuis 2025', 'bac3'],
    // Relecture du code : élision, point final, « diplôme non obtenu » écrit à part.
    ['Master 2 Finance, en cours d\'obtention', null], ['Master 2 (en cours d’obtention)', null], ['Licence, Master 2, en cours.', 'bac3'],
    ['Master 2, prévu.', null], ['Master 2 Finance, diplôme non obtenu', null], ['Master 2 (diplôme en cours)', null],
    ['Master 2 non diplômé', null], ['Master 2, non diplômé', null], ['Licence, diplôme obtenu.', 'bac3'], ['Master 2.', 'bac5'],
    // Contre-audit du 26/12/2026 (DT-067) : un projet, une candidature ou un souhait n'est pas un diplôme.
    ['BTS obtenu, candidature au Master 2', 'bac2'], ['Projet de Master 2', null], ['BTS, projet de Master 2', 'bac2'], ['Candidature Master 2', null],
    ['Souhaite faire un Master 2', null], ['Dossier déposé pour un Master 2', null], ['En attente d’admission en Master 2', null], ['Objectif : Master 2', null],
    ['BTS, postule à un Master', 'bac2'], ['Master 2 visé', null], ['Recherche un Master 2', null], ['BTS avec projet de Master 2', 'bac2'],
    ['BTS obtenu et candidature au Master 2', 'bac2'], ['Projet professionnel : obtenir un Master 2', null], ['Licence, Master 2 souhaité', 'bac3'],
    ['Licence, Master 2 (candidature)', 'bac3'], ['Je souhaite intégrer un Master 2', null], ['Licence obtenue, je voudrais poursuivre en Master', 'bac3'],
    ['Demande d’admission en Master 2', null], ['Projet de Master 2, Licence obtenue', 'bac3'], ['Futur Master 2', null], ['Applying for a Master', null],
    ['Master 2 en gestion de projet', 'bac5'], ['Master 2 management de projets', 'bac5'], ['Chef de projet, Master 2', 'bac5'], ['Chef de projet Master 2', 'bac5'],
    ['Master 2, projet de fin d’études', 'bac5'], ['Projet de fin d’études de Master 2 soutenu', 'bac5'], ['Candidature : comptable. Master 2', 'bac5'],
    ['Candidature au poste de comptable, Master 2 obtenu', 'bac5'], ['Master 2 recherche', 'bac5'], ['Master 2, recherche d’emploi', 'bac5'],
    ['Objectif : devenir chef comptable. Licence', 'bac3'], ['Titulaire d’un Master, objectif Doctorat', 'bac5'], ['Master 2 en projet urbain', 'bac5'],
    ['Projet de MBA', null], ['Objectif : diplôme d’ingénieur', null], ['BTS, en vue d’un Master', 'bac2'], ['BTS en vue d’intégrer un Master 2', 'bac2'],
    ['Mon rêve : un Master 2', null], ['Admission en Master 2 demandée', null], ['Master 2 (non commencé)', null], ['Master 2 à obtenir', null],
    ['Licence ; souhait : Master 2', 'bac3'], ['Accepté en Master 2', null], ['Master 2, en attente', null], ['Dossier : Master 2 obtenu', 'bac5'],
    ['Titulaire d’un Master 2, je souhaite évoluer', 'bac5'], ['Titulaire d’un Master 2 souhaite un poste', 'bac5'], ['Projet tutoré, BTS', 'bac2'],
    ['Je vise un poste de DAF après mon Master 2', 'bac5'], ['Diplômé d’un Master, candidature spontanée', 'bac5'], ['Master 2 visé par le ministère', 'bac5'],
    ['Master 2, chef de projet, objectif atteint', 'bac5'], ['PROJETS\nMaster 2 Finance', 'bac5'], ['Licence obtenue avec un projet de recherche', 'bac3'],
    // Relecture SQL : titres de rubrique, diplôme déjà obtenu, « visé » par l'État, élisions.
    ['Master 2 Finance\nOBJECTIF\nTrouver un poste de DAF', 'bac5'], ['Licence en droit 2019\nObjectif :\nEvoluer', 'bac3'], ['BTS\nOBJECTIF\nMaster 2', 'bac2'],
    ['Master 2, stage en vue', 'bac5'], ['Licence, poste de DG en vue', 'bac3'], ['Admission au BEPC en 2010', 'bepc'], ['Admission au baccalauréat 2012', 'bac'],
    ['Dossier : Licence obtenue en 2019', 'bac3'], ['Diplôme visé : Master 2 obtenu en 2020', 'bac5'], ['Licence professionnelle, diplôme visé', 'bac3'],
    ['Je souhaite mettre à profit mon Master 2', 'bac5'], ['J’aimerais valoriser mon Master 2', 'bac5'], ['Je souhaite, fort de mon Master 2, intégrer votre équipe', 'bac5'],
    ['Je souhaite valoriser mon BTS', 'bac2'], ['Projet de thèse de doctorat soutenu en 2020', 'doctorat'], ['Projet professionnel de Licence validé', 'bac3'],
    ['Projet d’obtenir un Master 2', null], ['J’ai pour projet d’obtenir un Master 2', null], ['Projet d’un Master 2', null], ['Projet d’études : Master 2', null],
    ['Licence, projet d’obtenir un Master', 'bac3'], ['Je veux faire un Master 2', null], ['J’ambitionne un Master 2', null], ['Désireux d’obtenir un Master', null],
    ['Intéressé par un Master 2', null], ['Je prévois de faire un Master 2', null], ['Titulaire d’une Licence, je compte préparer un Master', 'bac3'],
    ['Licence et désir de faire un Master', 'bac3'], ['Mon objectif est d’obtenir un Master 2', null], ['I would like to do a Master', null], ['Licence, projet Master 2', 'bac3'],
    ['Formation souhaitée : Master 2', null], ['Diplôme préparé : Master 2', null], ['Recherche une alternance pour un Master 2', null], ['Inscription au Master 2', null],
    ['Préinscrit en Master 2', null], ['Master 2 en prévision', null], ['Master 2 - en attente des résultats', null], ['Projet professionnel\nMaster 2 Finance', null],
    ['BTS obtenu, Master 2 visé en 2026', 'bac2'], ['Master 2 souhaité en 2025', null], ['Master 2 en projet pour 2026', null], ['Master 2 en attente de réponse', null],
    ['Master 2 à faire en 2026', null], ['Titulaire d’un BTS intéressé par un Master 2', 'bac2'], ['BTS obtenu futur Master 2', 'bac2'], ['BTS obtenu demande de Master 2', 'bac2'],
    ['Titulaire d’un BTS en attente d’un Master 2', 'bac2'], ['Master 2, Finance, souhaité', null], ['Master 2 (Finance), visé', null],
    ['Coordinateur de projet : Master 2', 'bac5'], ['Ingénieur projet : diplôme ingénieur de conception', 'bac5'], ['Master 2 gestion des projets d’école', 'bac5'],
    ['Master 2\nCandidature', 'bac5'], ['OBJECTIF PROFESSIONNEL\nLicence en droit 2019', 'bac3'], ['Diplôme visé Bac+5', 'bac5'], ['Diplôme visé bac+5 par le Ministère', 'bac5'],
    ['Développeur application BTS', 'bac2'], ['BTS développement application Licence', 'bac3'],
    ['Admission en Master 2 obtenue', null], ['Inscription en Master 2 validée', null], ['Candidature au Master 2 validée', null], ['Projet de Master 2 après une Licence obtenue', 'bac3'],
    ['Je souhaite faire un Master 2 après mon BTS obtenu', 'bac2'], ['BTS obtenu avec une admission en Master 2', 'bac2'], ['BTS obtenu avec inscription en Master 2', 'bac2'],
    ['BTS obtenu dans l’attente d’un Master 2', 'bac2'], ['Licence obtenue en 2019 demande admission Master 2', 'bac3'], ['Diplômes visés : Licence et Master 2', null],
    ['Objectifs : Licence, Master 2', null], ['Licence obtenue, prochaine étape : Master 2', 'bac3'], ['Objectif : Master 2\nLicence en droit', 'bac3'], ['Objectif : devenir DAF, Master 2', 'bac5'],
    ['Licence en droit et économie en cours', null], ['Master 2 en cours, BTS obtenu', 'bac2'], ['En cours : Master 2', null],
  ];
  const faux: string[] = [];
  for (const [t, n] of cas) { const v = await rang(t); if (v !== (await r(n))) faux.push(`${t} : ${v}, attendu ${n}`); }
  assert.deepEqual(faux, []);
});

test('37 : chaque diplôme lu garde son statut, pour le faire préciser au candidat', async () => {
  const lus = async (t: string) => (await db.query<{ diplome: string; statut: string }>(`select diplome, statut from fn_diplomes_lus($1)`, [t])).rows
    .map((x) => `${x.diplome} ${x.statut}`);
  assert.deepEqual(await lus('BTS, Master 2 abandonné'), ['bts obtenu', 'master_2 abandonne']);
  assert.deepEqual(await lus('Master 2 interrompu en 2024'), ['master_2 interrompu']);
  assert.deepEqual(await lus('Master 2, en cours'), ['master_2 en_cours']);
  assert.deepEqual(await lus('Master 2 prévu'), ['master_2 prevu']);
  assert.deepEqual(await lus('Master 2 non obtenu'), ['master_2 non_obtenu']);
  assert.deepEqual(await lus('Niveau Master 2'), ['master_2 incertain']);
  assert.deepEqual(await lus('Permis B'), []);
});

test('diplômes : « BAC+2 minimum » accepte BTS, DUT, DTS ; « niveau BAC » accepte un BEP', async () => {
  const accepte = async (diplome: string, minimum: string) => (await rang(diplome))! >= (await rang(minimum))!;
  for (const d of ['BTS', 'DUT', 'DTS', 'Licence']) assert.equal(await accepte(d, 'BAC+2'), true, d);
  for (const d of ['BAC', 'BT', 'BEP', 'BAC+1']) assert.equal(await accepte(d, 'BAC+2'), false, d);
  assert.equal(await accepte('BEP', 'Niveau BAC'), true);
  assert.equal(await accepte('CAP', 'Niveau BAC'), false);
});

// ---------------------------------------------------------------- Métiers

test('métiers : les synonymes de l\'étude mènent au même métier', async () => {
  const groupes: Record<string, string[]> = {
    magasinier: ['Magasinier', 'Storekeeper', 'Gestionnaire de stock'],
    electricien: ['Électricien', 'Electrician', 'ELECTRICIEN'],
    conseiller_clientele: ['Conseiller client', 'Chargé de clientèle', 'Chargé(e) de clientèle H/F', 'Chargée de clientèle'],
    mecanicien_automobile: ['Mécanicien automobile', 'Technicien en mécanique automobile'],
    chef_d_atelier: ['Chef d\'atelier', 'Chef d’atelier', 'Workshop manager'],
    comptable: ['Comptable', 'Accountant', 'comptable (H/F)'],
  };
  for (const [code, noms] of Object.entries(groupes)) for (const n of noms) assert.equal(await metier(n), code, n);
});

test('métiers : la forme féminine est reconnue comme la forme masculine', async () => {
  for (const [f, m] of [['Technicienne de maintenance', 'Technicien de maintenance'], ['Ingénieure en génie civil', 'Ingénieur en génie civil'],
    ['Cheffe de projet', 'Chef de projet'], ['Mécanicienne automobile', 'Mécanicien automobile'], ['Directrice commerciale', 'Directeur commercial'],
    ['Développeuse web', 'Développeur web'], ['Infirmière', 'Infirmier'], ['Vendeuse', 'Vendeur'], ['Coordinatrice de projet', 'Chef de projet']]) {
    assert.ok(await metier(m), m);
    assert.equal(await metier(f), await metier(m), f);
  }
});

test('métiers : les formes féminines sont bien accordées', async () => {
  const fautes = await db.query<{ nom: string }>(`
    select nom from referentiel_termes_noms where liste = 'metier' and (nom ~
      '^(Chargée|Conseillère|Technicienne|Assistante|Ingénieure|Directrice|Agente|Déléguée|Attachée|Ouvrière|Enseignante|Dessinatrice|Électricienne|Mécanicienne) ([^ ]+ et )?(administratif|financier|général|commercial|médical|social|civil|minier|industriel|supérieur|électricien|électrotechnicien|électromécanicien|chercheur|projeteur|accountant|biomédical)( |$)'
      or nom in ('Cheffe cuisinier') or nom like '%génie civile%')`);
  assert.deepEqual(fautes.rows, []);
  for (const f of ['Directrice générale', 'Assistante administrative', 'Agente commerciale', 'Assistante sociale']) assert.ok(await metier(f), f);
});

test('noms : accents séparés (PDF, Mac), « .e », senior et junior sont compris', async () => {
  assert.equal(await metier('Électricien'.normalize('NFD')), 'electricien');
  assert.equal(await rang('Baccalauréat'.normalize('NFD')), await rang('BAC'));
  for (const [t, c] of [['Chargé.e de clientèle', 'conseiller_clientele'], ['Chargé·e de clientèle', 'conseiller_clientele'], ['Comptable senior', 'comptable'],
    ['Infirmier d\'État', 'infirmier'], ['Coordonnateur de projet', 'chef_projet'], ['Coordonnatrice de projet', 'chef_projet'], ['Responsable financier', 'directeur_financier'],
    ['Téléconseillère', 'teleoperateur'], ['Esthéticienne', 'estheticien']]) assert.equal(await metier(t), c, t);
  // Noms trop vagues : non reconnus, à faire préciser.
  for (const t of ['Technicien de laboratoire', 'Laborantin', 'Directeur d\'agence', 'Professeur', 'Mécanicien']) assert.equal(await metier(t), null, t);
  assert.equal(await un(`select fn_terme_reconnu('permis', 'Permis de conduire B') as v`), 'b');
  assert.equal(await un(`select fn_terme_reconnu('certificat', 'SST') as v`), null);
});

test('métiers : un métier voisin n\'est pas confondu, un inconnu n\'est pas deviné', async () => {
  assert.notEqual(await metier('Assistant comptable'), 'comptable');
  assert.notEqual(await metier('Chef comptable'), 'comptable');
  assert.equal(await metier('Dompteur de lions'), null);
  assert.equal(await metier(''), null);
});

test('métiers : chacun a au moins un secteur, un cadre d\'expérience et un groupe CITP', async () => {
  assert.ok((await un<number>(`select count(*)::int as v from referentiel_termes where liste = 'metier'`)) >= 100);
  const incomplets = await db.query<{ code: string }>(`
    select code from referentiel_termes t where liste = 'metier'
       and (citp is null
        or not exists (select 1 from referentiel_metiers_secteurs s where s.metier = t.code)
        or not exists (select 1 from referentiel_metiers_cadres c where c.metier = t.code))`);
  assert.deepEqual(incomplets.rows, []);
  const secteursVides = await db.query<{ libelle: string }>(`
    select libelle from referentiel_offres o where type = 'secteur' and not exists
      (select 1 from referentiel_metiers_secteurs s where s.secteur = o.libelle)`);
  assert.deepEqual(secteursVides.rows, [], 'aucun secteur sans métier');
});

test('type d\'expérience : règles du fondateur (comptable, juriste, informaticien)', async () => {
  assert.deepEqual((await cadres('comptable')).map((c) => c.cadre), ['cabinet', 'entreprise', 'ong']);
  assert.deepEqual(await cadres('juriste'), [{ cadre: 'cabinet', plus_riche: true }, { cadre: 'entreprise', plus_riche: false }]);
  const info = await cadres('informaticien');
  assert.equal(info.find((c) => c.cadre === 'societe_specialisee')?.plus_riche, true);
  assert.equal(info.find((c) => c.cadre === 'entreprise')?.plus_riche, false);
});

test('compétences, langues, permis : une seule orthographe', async () => {
  const t = (liste: string, x: string) => un<string | null>(`select fn_terme_reconnu($1, $2) as v`, [liste, x]);
  assert.equal(await t('competence', 'MS Excel'), 'excel');
  assert.equal(await t('competence', 'Microsoft Excel'), 'excel');
  assert.equal(await t('competence', 'C++'), 'c++');
  assert.notEqual(await t('competence', 'C#'), await t('competence', 'C++'));
  assert.equal(await t('langue', 'Wolof'), 'wolof');
  assert.equal(await t('permis', 'Permis B'), 'b');
  assert.equal(await t('certificat', 'BOSIET'), 'bosiet');
  const niveaux = await db.query<{ code: string }>(`select code from referentiel_termes where liste = 'niveau_langue' order by ordre`);
  assert.deepEqual(niveaux.rows.map((n) => n.code), ['notions', 'intermediaire', 'bon_niveau', 'courant', 'maternelle']);
});

// ---------------------------------------------------------------- Règles tenues par la base

test('un nom ne peut désigner qu\'un seul terme d\'une même liste', async () => {
  await assert.rejects(enregistrer(admin, 'competence', { libelle: 'Tableur maison', synonymes: ['ms  EXCEL'] }), /« ms {2}EXCEL » désigne déjà « Excel »/);
  await assert.rejects(enregistrer(admin, 'competence', { libelle: 'excel' }), /désigne déjà/);
  assert.equal(await un(`select count(*)::int as v from referentiel_termes where libelle = 'Tableur maison'`), 0);
});

test('un terme désactivé n\'est plus reconnu, sans être supprimé', async () => {
  const code = await enregistrer(admin, 'competence', { libelle: 'Télex' });
  const lire = () => un(`select fn_terme_reconnu('competence', 'telex') as v`);
  assert.equal(await lire(), code);
  await enregistrer(admin, 'competence', { code, libelle: 'Télex', actif: false });
  assert.equal(await lire(), null);
  assert.equal(await un(`select actif as v from referentiel_termes where liste = 'competence' and code = $1`, [code]), false);
});

// ---------------------------------------------------------------- Console

test('console : lecture et modification soumises aux droits', async () => {
  await assert.rejects(db.query(`select fn_admin_lire_referentiels($1)`, [sansDroit]), /Droit referentiels.lire requis/);
  await assert.rejects(enregistrer(lecteur, 'competence', { libelle: 'Interdit' }), /Droit referentiels.modifier requis/);
  const r = await un<Json>(`select fn_admin_lire_referentiels($1) as v`, [lecteur]);
  assert.equal(r.niveaux.length, 9);
  assert.equal(r.secteurs.length, 25);
  const c = r.termes.find((t: Json) => t.liste === 'metier' && t.code === 'comptable');
  assert.ok(c.synonymes.includes('Accountant') && !c.synonymes.includes('Comptable'));
  assert.deepEqual(c.cadres.map((x: Json) => x.code).sort(), ['cabinet', 'entreprise', 'ong']);
});

test('console : ajouter un métier, puis changer ses cadres et sa marque « plus riche »', async () => {
  const code = await enregistrer(admin, 'metier', {
    libelle: 'Fiscaliste', synonymes: ['Tax specialist', '', 'Tax specialist'], citp: '241', secteurs: ['Comptabilité et audit'],
    cadres: [{ code: 'cabinet', plusRiche: true, libelle: 'Cabinet fiscal' }, { code: 'entreprise' }],
  });
  assert.equal(code, 'fiscaliste');
  assert.equal(await metier('tax specialist'), code);
  assert.deepEqual(await cadres(code), [{ cadre: 'cabinet', plus_riche: true }, { cadre: 'entreprise', plus_riche: false }]);
  await enregistrer(admin, 'metier', { code, libelle: 'Conseiller fiscal', synonymes: [], citp: '241',
    secteurs: ['Juridique'], cadres: [{ code: 'entreprise', plusRiche: true }] });
  assert.deepEqual(await cadres(code), [{ cadre: 'entreprise', plus_riche: true }]);
  assert.equal(await metier('Conseiller fiscal'), code);
  assert.equal(await metier('tax specialist'), null, 'synonyme retiré');
  assert.ok((await un<number>(`select count(*)::int as v from journal_admin where action = 'referentiel_modifie' and detail->>'code' = $1`, [code])) === 2);
});

test('console : fiches incomplètes ou fausses refusées avec un motif clair', async () => {
  const m = { citp: '241', secteurs: ['Juridique'], cadres: [{ code: 'entreprise' }] };
  await assert.rejects(enregistrer(admin, 'metier', { ...m, libelle: 'Essai A', secteurs: [] }), /au moins un secteur/);
  await assert.rejects(enregistrer(admin, 'metier', { ...m, libelle: 'Essai B', cadres: [] }), /au moins un type d'expérience/);
  await assert.rejects(enregistrer(admin, 'metier', { ...m, libelle: 'Essai C', secteurs: ['Inconnu'] }), /Secteur inconnu : Inconnu/);
  await assert.rejects(enregistrer(admin, 'metier', { ...m, libelle: 'Essai D', cadres: [{ code: 'lune' }] }), /Type d'expérience inconnu : lune/);
  await assert.rejects(enregistrer(admin, 'metier', { ...m, code: 'inexistant', libelle: 'Essai E' }), /Fiche inconnue/);
  await assert.rejects(enregistrer(admin, 'planete', { libelle: 'Mars' }), /Liste inconnue/);
  await assert.rejects(enregistrer(admin, 'diplome', { libelle: 'Diplôme X', niveau: 'bac12' }), /Niveau de diplôme inconnu/);
  await assert.rejects(enregistrer(admin, 'competence', { libelle: ' ' }), /Nom obligatoire/);
  assert.equal(await un(`select count(*)::int as v from referentiel_termes where libelle like 'Essai _'`), 0, 'tout ou rien');
});

test('console : ajouter un intitulé de diplôme', async () => {
  await enregistrer(admin, 'diplome', { libelle: 'DEF', synonymes: ['Diplôme d\'études fondamentales'], niveau: 'bepc', pays: 'ML' });
  assert.equal(await rang('DEF'), await rang('BEPC'));
});

test('console : une fiche de diplôme « à faire préciser » se modifie sans recevoir de niveau', async () => {
  await enregistrer(admin, 'diplome', { code: 'ingenieur_a_preciser', libelle: 'Ingénieur (à préciser)', synonymes: ['Ingénieur'], niveau: null });
  assert.equal(await un(`select fn_diplome_reconnu('Ingénieur') as v`), 'ingenieur_a_preciser');
  assert.equal(await rang('Ingénieur'), null);
});

test('console : renommer une fiche garde l\'ancien nom comme autre nom', async () => {
  const code = await enregistrer(admin, 'competence', { libelle: 'Fax' });
  await enregistrer(admin, 'competence', { code, libelle: 'Télécopie' });
  assert.equal(await un(`select fn_terme_reconnu('competence', 'fax') as v`), code);
  await enregistrer(admin, 'competence', { code, libelle: 'Télécopie', synonymes: [] });
  assert.equal(await un(`select fn_terme_reconnu('competence', 'fax') as v`), null, 'retiré ensuite, à la demande');
});

test('console : un diplôme désactivé ne fait pas ressortir un niveau plus bas', async () => {
  await enregistrer(admin, 'diplome', { code: 'bts', libelle: 'BTS', synonymes: ['Brevet de technicien supérieur'], niveau: 'bac2', actif: false });
  assert.equal(await rang('Brevet de technicien supérieur'), null, 'surtout pas BT');
  await enregistrer(admin, 'diplome', { code: 'bts', libelle: 'BTS', synonymes: ['Brevet de technicien supérieur'], niveau: 'bac2' });
  assert.equal(await rang('BTS'), await rang('BAC+2'));
});

test('console : une fiche modifiée entre-temps n\'est pas écrasée', async () => {
  const lire = async () => (await un<Json>(`select fn_admin_lire_referentiels($1) as v`, [admin])).termes.find((t: Json) => t.code === 'magasinier');
  const t = await lire();
  const f = { code: 'magasinier', libelle: t.libelle, citp: t.citp, secteurs: t.secteurs, cadres: t.cadres, majLe: t.majLe };
  await enregistrer(admin, 'metier', { ...f, synonymes: [...t.synonymes, 'Pointeur'] });
  await assert.rejects(enregistrer(admin, 'metier', { ...f, synonymes: t.synonymes }), /modifiée entre-temps/);
  assert.equal(await metier('Pointeur'), 'magasinier');
});

test('console : lire puis enregistrer sans rien changer ne perd rien', async () => {
  const lire = () => un<Json>(`select fn_admin_lire_referentiels($1) as v`, [admin]);
  const sansDate = (r: Json) => r.termes.map((t: Json) => ({ ...t, majLe: null }));
  const avant = await lire();
  assert.ok(avant.pays.length >= 5);
  for (const t of avant.termes.filter((x: Json) => x.liste !== 'niveau_langue')) {
    await enregistrer(admin, t.liste, { ...t, secteurs: t.liste === 'metier' ? t.secteurs : null, cadres: t.liste === 'metier' ? t.cadres : null });
  }
  assert.deepEqual(sansDate(await lire()), sansDate(avant));
});

test('console : une fiche garde un secteur désactivé depuis', async () => {
  await db.query(`update referentiel_offres set actif = false where libelle = 'Télécommunications'`);
  const t = (await un<Json>(`select fn_admin_lire_referentiels($1) as v`, [admin])).termes.find((x: Json) => x.code === 'technicien_telecom');
  assert.deepEqual(t.secteurs, ['Télécommunications']);
  await enregistrer(admin, 'metier', { ...t });
  await db.query(`update referentiel_offres set actif = true where libelle = 'Télécommunications'`);
});

// ---------------------------------------------------------------- Accès

test('accès : tables fermées, fonctions réservées au serveur', async () => {
  const ouvertes = await db.query(`select relname from pg_class where relname like 'referentiel_%' and relkind = 'r' and not relrowsecurity`);
  assert.deepEqual(ouvertes.rows, []);
  const publiques = await db.query(`
    select p.proname from pg_proc p where p.proname in ('fn_normaliser_terme', 'fn_terme_reconnu', 'fn_rang_diplome', 'fn_diplome_reconnu', 'fn_texte_diplome',
      'fn_nettoyer_diplome', 'fn_diplome_dans', 'fn_segments_diplome', 'fn_diplomes_lus',
      'fn_admin_lire_referentiels', 'fn_admin_enregistrer_terme', 'fn_termes_nom_officiel', 'fn_ajouter_nom_terme')
      and has_function_privilege('public', p.oid, 'execute')`);
  assert.deepEqual(publiques.rows, []);
  // Comme dans Supabase : les rôles publics n'ont aucun accès, même s'ils existent.
  await db.exec('create role visiteur_test');
  const p = await db.query(`select p.proname from pg_proc p where p.proname ~ '^fn_(terme_reconnu|diplome_reconnu|rang_diplome|admin_enregistrer_terme|admin_lire_referentiels)$'
    and has_function_privilege('visiteur_test', p.oid, 'execute')`);
  assert.deepEqual(p.rows, []);
  const t = await db.query(`select relname from pg_class where relname like 'referentiel\\_%' and relkind = 'r' and has_table_privilege('visiteur_test', oid, 'select')`);
  assert.deepEqual(t.rows, []);
});
