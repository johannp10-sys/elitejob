import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import { creerBaseDeTest, insererCandidat } from '../../../test-support/base-de-test';
import type { Candidat, Offre } from '../../transversal/agent-21-supabase';
import { presentDansCv, redigerDocument, type DependancesRedaction } from '.';

const CANDIDAT = '11111111-1111-4111-8111-111111111111';
const CV = { type: 'cv', url: 'https://exemple.test/cv.pdf' };
const TEXTE_CV =
  'Awa Traoré, +226 70 00 00 00. Conducteur de travaux chez Sogea (2015-2019), chef de projet chez Colas ' +
  "depuis 2020. Ingénieur génie civil, Institut 2iE, 2014. Français, anglais.";
const FICHE = { id: CANDIDAT, nom: 'Traoré', prenoms: 'Awa', telephone: '+22670000000', email: 'awa@exemple.test' } as Candidat;

const CV_REDIGE = {
  lisible: true,
  titre: 'Chef de projet BTP',
  resume: 'Ingénieure génie civil, dix ans de chantiers.',
  competences: ['Gestion de chantier', 'AutoCAD'],
  experiences: [
    { poste: 'Chef de projet', entreprise: 'Colas', lieu: null, periode: 'depuis 2020', realisations: ['Pilotage de trois chantiers'] },
    { poste: 'Conducteur de travaux', entreprise: 'Sogea', lieu: 'Ouagadougou', periode: '2015-2019', realisations: [] },
  ],
  formations: [{ intitule: 'Ingénieur génie civil', etablissement: 'Institut 2iE', annee: '2014' }],
  langues: ['Français', 'Anglais'],
  manques: ['Chiffrer les budgets gérés'],
};
const LETTRE = {
  lisible: true,
  objet: 'Candidature au poste de chef de projet',
  paragraphes: ['Madame, Monsieur,', 'Je souhaite rejoindre votre équipe.', 'Veuillez agréer mes salutations distinguées.'],
};
const OFFRE_EXTERNE = {
  id: 'o-1', source: 'agent_24', nomEntrepriseExterne: 'Bouygues', titre: 'Chef de projet', secteur: 'BTP',
  typeContrat: 'CDI', localisation: 'Abidjan', description: 'Pilotage de chantiers routiers',
} as Offre;

function deps(reponses: unknown[], extra: Partial<DependancesRedaction> = {}) {
  const routeur = creerRouteurDeTest(reponses as never);
  const enregistres: { fournitureId: string; produit: string; offreId?: string; contenu: string }[] = [];
  const d: DependancesRedaction = {
    routeur: routeur.deps,
    extracteur: { extraire: async () => TEXTE_CV },
    fournitureDisponible: async () => 'f-1',
    enregistrer: async (r) => { enregistres.push(r); return 'r-1'; },
    lireCandidat: async () => FICHE,
    lireOffre: async () => OFFRE_EXTERNE,
    ...extra,
  };
  return { d, routeur, enregistres };
}

test('#15 : CV rédigé à partir du CV seul, identité ajoutée par le code, fourniture consommée', async () => {
  const { d, routeur, enregistres } = deps([CV_REDIGE]);
  const r = await redigerDocument({ candidatId: CANDIDAT, produit: 'cv_personnalise', cv: CV }, d);
  assert.equal(r.statut, 'livre');
  if (r.statut !== 'livre') return;
  assert.match(r.contenu, /^Awa TRAORÉ\n\+22670000000 · awa@exemple\.test/);
  assert.match(r.contenu, /EXPÉRIENCE PROFESSIONNELLE/);
  assert.deepEqual(r.manques, ['Chiffrer les budgets gérés']);
  assert.deepEqual(routeur.taches, ['redaction-cv']);
  assert.equal(routeur.journal[0].agent, '#15');
  assert.deepEqual(routeur.consentementsLus, [CANDIDAT], 'la clause IA du candidat est vérifiée');
  assert.equal(enregistres[0].fournitureId, 'f-1');
});

test('#15 : rien sans paiement, et le CV n\'est même pas lu', async () => {
  let lu = false;
  const { d, routeur } = deps([CV_REDIGE], {
    fournitureDisponible: async () => null,
    extracteur: { extraire: async () => { lu = true; return TEXTE_CV; } },
  });
  assert.deepEqual(await redigerDocument({ candidatId: CANDIDAT, produit: 'cv_personnalise', cv: CV }, d), { statut: 'non_paye' });
  assert.equal(lu, false);
  assert.deepEqual(routeur.taches, []);
});

test('#15 : employeur inventé, panne IA ou CV vide -> rien consommé', async () => {
  const invente = deps([{ ...CV_REDIGE, experiences: [{ ...CV_REDIGE.experiences[0], entreprise: 'Vinci' }] }]);
  assert.equal((await redigerDocument({ candidatId: CANDIDAT, produit: 'cv_personnalise', cv: CV }, invente.d)).statut, 'en_attente');
  assert.equal(invente.enregistres.length, 0);

  const panne = deps([new Error('panne')]);
  assert.equal((await redigerDocument({ candidatId: CANDIDAT, produit: 'lettre_motivation', cv: CV }, panne.d)).statut, 'en_attente');
  assert.equal(panne.enregistres.length, 0);

  const vide = deps([CV_REDIGE], { extracteur: { extraire: async () => '  ' } });
  assert.equal((await redigerDocument({ candidatId: CANDIDAT, produit: 'cv_personnalise', cv: CV }, vide.d)).statut, 'illisible');
});

test('#15 : lettre pour une offre externe, signée par le code ; refusée pour une offre de la plateforme', async () => {
  const { d, routeur, enregistres } = deps([LETTRE]);
  const r = await redigerDocument({ candidatId: CANDIDAT, produit: 'lettre_motivation', cv: CV, offreId: 'o-1' }, d);
  assert.equal(r.statut, 'livre');
  if (r.statut === 'livre') {
    assert.match(r.contenu, /^Objet : Candidature au poste de chef de projet/);
    assert.match(r.contenu, /Awa TRAORÉ$/);
  }
  assert.deepEqual(routeur.taches, ['redaction-lettre']);
  assert.equal(enregistres[0].offreId, 'o-1');

  const interne = deps([LETTRE], { lireOffre: async () => ({ ...OFFRE_EXTERNE, source: 'plateforme' }) });
  const refus = await redigerDocument({ candidatId: CANDIDAT, produit: 'mail_recruteur', cv: CV, offreId: 'o-2' }, interne.d);
  assert.equal(refus.statut, 'refuse');
  assert.deepEqual(interne.routeur.taches, []);
});

test('#15 : un nom absent du CV est repéré, accents et casse ignorés', () => {
  assert.equal(presentDansCv('COLAS', 'chef de projet chez colas'), true);
  assert.equal(presentDansCv('Institut 2iE', 'ingenieur, institut 2ie, 2014'), true);
  assert.equal(presentDansCv('Vinci', 'chef de projet chez colas'), false);
  assert.equal(presentDansCv(undefined, 'x'), true);
});

test('#15 (base) : une fourniture par document, le pack couvre les trois, jamais modifié, route du mail', async () => {
  const db = await creerBaseDeTest();
  try {
    const candidat = await insererCandidat(db, 1);
    const autre = await insererCandidat(db, 2);
    await db.query(`update candidats set consentement_non_remboursement = true where id in ($1, $2)`, [candidat, autre]);
    await db.query(`insert into agregateurs (code, nom, mode) values ('agg', 'Test', 'reel')`);
    const fournir = async (produit: string, ref: string) => {
      const tx = (await db.query<{ id: string }>(
        `insert into transactions (candidat_id, type, montant_du, statut, agregateur, reference_paiement, pays, produit)
         values ($1, fn_type_transaction($2), 1000, 'reussi', 'agg', $3, 'CI', $2) returning id`, [candidat, produit, ref])).rows[0].id;
      return (await db.query<{ id: string }>(
        `insert into fournitures_service (produit, candidat_id, transaction_id) values ($1, $2, $3) returning id`,
        [produit, candidat, tx])).rows[0].id;
    };
    const rediger = (fourniture: string, produit: string, qui = candidat) => db.query(
      `insert into redactions (candidat_id, fourniture_id, produit, contenu) values ($1, $2, $3, 'texte') returning id`,
      [qui, fourniture, produit]);

    const lettre = await fournir('lettre_motivation', 'R-1');
    await assert.rejects(() => rediger(lettre, 'cv_personnalise'), /concerne le produit lettre_motivation/);
    await assert.rejects(() => rediger(lettre, 'lettre_motivation', autre), /n'appartient pas à ce candidat/);
    const id = (await rediger(lettre, 'lettre_motivation')).rows[0] as { id: string };
    await assert.rejects(() => rediger(lettre, 'lettre_motivation'), /uq_redactions_fourniture_produit|duplicate/);
    await assert.rejects(() => db.query(`update redactions set contenu = 'x' where id = $1`, [id.id]), /ajout seul/);

    const pack = await fournir('pack_complet', 'R-2');
    for (const p of ['cv_personnalise', 'lettre_motivation', 'mail_recruteur']) await rediger(pack, p);
    await db.query(`delete from redactions where id = $1`, [id.id]);

    const route = await db.query<{ modele_principal: string }>(`select modele_principal from routes_ia where tache = 'redaction-mail'`);
    assert.equal(route.rows[0]?.modele_principal, 'deepseek-flash');
  } finally {
    await db.close();
  }
});
