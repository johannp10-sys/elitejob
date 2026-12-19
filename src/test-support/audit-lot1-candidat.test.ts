import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat, insererOffre, insererProfil } from './base-de-test';

// Audit du 19/12/2026, lot 1 « Candidat » (migration 20261219010000, DT-046).
// V1 : avec les mêmes droits et les mêmes pièces, le palier validé et la visibilité sont les
// mêmes quel que soit l'ordre du paiement et de la validation, avec une seule fourniture.
// C1 : le code de connexion confirme l'email, jamais le téléphone. C2 : déclarations du CV
// par version lue. E1 : texte des CGU publié avec sa version, contrôlé par son empreinte.

let db: PGlite;
let fondateur: string;
let index = 9100;

before(async () => {
  db = await creerBaseDeTest();
  fondateur = (await db.query<{ id: string }>(`select fn_creer_super_admin('f@example.test', 'Fondateur') as id`)).rows[0].id;
  await db.query(`insert into agregateurs (code, nom, mode, actif) values ('agg', 'Test', 'reel', true)`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('agg', 'CI')`);
});
after(async () => { await db.close(); });

async function candidat(): Promise<string> {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query(`update candidats set consentement_non_remboursement = true, pays_residence_declare = 'CI' where id = $1`, [id]);
  return id;
}

async function valider(c: string, niveau: number, statut = 'valide'): Promise<void> {
  await db.query(
    `insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, $2, $3)
     on conflict (candidat_id, niveau) do update set statut = excluded.statut`, [c, niveau, statut]);
}

async function commanderEtConfirmer(c: string, produit: string, fois = 1): Promise<void> {
  const id = (await db.query<{ id: string }>(`select fn_creer_commande($1, null, $2::jsonb, 'wave') as id`,
    [c, JSON.stringify([{ produit }])])).rows[0].id;
  const cmd = (await db.query<{ reference_paiement: string; montant_total: string; devise: string }>(
    `select reference_paiement, montant_total, devise from commandes where id = $1`, [id])).rows[0];
  for (let i = 0; i < fois; i++) {
    await db.query(`select fn_confirmer_paiement('agg', $1, 'reussi', $2, $3, 'wave')`,
      [cmd.reference_paiement, Number(cmd.montant_total), cmd.devise]);
  }
}

async function etat(c: string) {
  return (await db.query<{ palier_paye: string | null; palier_valide_actuel: string | null; visible_recruteur: boolean; fournitures: string }>(
    `select c.palier_paye, c.palier_valide_actuel, c.visible_recruteur,
            (select count(*) from fournitures_service f where f.candidat_id = c.id) as fournitures
       from candidats c where c.id = $1`, [c])).rows[0];
}

test('V1 : pièces validées puis Or payé (deux confirmations) = Or validé, visible, une seule fourniture', async () => {
  const c = await candidat();
  for (const n of [1, 2, 3]) await valider(c, n);
  assert.equal((await etat(c)).palier_valide_actuel, null, 'rien de certifié sans palier payé');
  await commanderEtConfirmer(c, 'or', 2);
  const e = await etat(c);
  assert.equal(e.palier_paye, 'or');
  assert.equal(e.palier_valide_actuel, 'or');
  assert.equal(e.visible_recruteur, true);
  assert.equal(Number(e.fournitures), 1, 'notification répétée : une seule fourniture');
});

test('V1 : Or payé avant la dernière pièce = même résultat dans l\'ordre inverse', async () => {
  const c = await candidat();
  await commanderEtConfirmer(c, 'or');
  await valider(c, 1);
  await valider(c, 2);
  assert.equal((await etat(c)).palier_valide_actuel, 'argent', 'plafond : plus haut niveau validé sans trou');
  await valider(c, 3);
  const e = await etat(c);
  assert.equal(e.palier_valide_actuel, 'or');
  assert.equal(e.visible_recruteur, true);
  assert.equal(Number(e.fournitures), 1);
});

test('V1 : plafond payé, trou et suspension respectés', async () => {
  const c = await candidat();
  await commanderEtConfirmer(c, 'argent');
  for (const n of [1, 2, 3, 4]) await valider(c, n);
  assert.equal((await etat(c)).palier_valide_actuel, 'argent', 'plafonné au palier payé');
  const d = await candidat();
  await commanderEtConfirmer(d, 'diamant');
  await valider(d, 1);
  await valider(d, 3);
  assert.equal((await etat(d)).palier_valide_actuel, 'bronze', 'le niveau 2 manque : la chaîne s\'arrête');
  await valider(d, 2);
  assert.equal((await etat(d)).palier_valide_actuel, 'or');
  await valider(d, 2, 'suspendu');
  const e = await etat(d);
  assert.equal(e.palier_valide_actuel, 'bronze', 'suspension : rétrogradation immédiate');
  assert.equal(e.visible_recruteur, false);
});

test('V2 : profil Or éligible remonté par une offre compatible, exclu par une offre incompatible ou une suspension', async () => {
  const c = await candidat();
  await commanderEtConfirmer(c, 'or');
  for (const n of [1, 2, 3]) await valider(c, n);
  await insererProfil(db, c, { secteurs: ['Finance'], competences: ['Comptabilité'], scoreProfil: 70 });
  const compatible = await insererOffre(db, { secteur: 'Finance', typeContrat: 'CDI', pays: 'CI' });
  const autre = await insererOffre(db, { secteur: 'BTP', typeContrat: 'CDI', pays: 'CI' });
  const trouves = async (offre: string) => (await db.query<{ candidat_id: string }>(
    `select candidat_id from prefiltrer_candidats_pour_offre($1, true, 50)`, [offre])).rows.map((r) => r.candidat_id);
  assert.ok((await trouves(compatible)).includes(c));
  assert.ok(!(await trouves(autre)).includes(c));
  await valider(c, 3, 'suspendu');
  assert.ok(!(await trouves(compatible)).includes(c), 'niveau suspendu : plus visible');
});

test('C1 : le code de connexion confirme l\'email du candidat, jamais son téléphone', async () => {
  const BONNE = 'b'.repeat(64);
  const FAUSSE = 'f'.repeat(64);
  const c = await candidat();
  const adresse = (await db.query<{ email: string }>(`select email from candidats where id = $1`, [c])).rows[0].email;
  await db.query(`select fn_demander_code_connexion('candidat', $1, '${BONNE}', 10)`, [adresse]);
  assert.equal((await db.query<{ v: string | null }>(
    `select fn_verifier_code_connexion('candidat', $1, '${FAUSSE}') as v`, [adresse])).rows[0].v, null);
  let r = (await db.query<{ email_verifie: boolean; telephone_verifie: boolean }>(
    `select email_verifie, telephone_verifie from candidats where id = $1`, [c])).rows[0];
  assert.equal(r.email_verifie, false, 'un code faux ne prouve rien');
  assert.equal((await db.query<{ v: string }>(
    `select fn_verifier_code_connexion('candidat', $1, '${BONNE}') as v`, [adresse])).rows[0].v, c);
  r = (await db.query<{ email_verifie: boolean; telephone_verifie: boolean }>(
    `select email_verifie, telephone_verifie from candidats where id = $1`, [c])).rows[0];
  assert.equal(r.email_verifie, true);
  assert.equal(r.telephone_verifie, false, 'l\'email seul ne valide jamais le téléphone');
});

test('C2 : déclarations rattachées à la version du CV, la plus récente fait foi', async () => {
  const c = await candidat();
  assert.equal((await db.query<{ d: unknown }>(`select fn_dernieres_declarations_cv($1) as d`, [c])).rows[0].d, null,
    'aucun CV lu : déclarations indéterminées');
  await db.query(`select fn_enregistrer_declarations_cv($1, $2, $3::jsonb, '[]'::jsonb)`,
    [c, `${c}/cv/ancien.pdf`, JSON.stringify([{ etablissement: 'Ancienne école', annee: 2010 }])]);
  await new Promise((r) => setTimeout(r, 5));
  await db.query(`select fn_enregistrer_declarations_cv($1, $2, $3::jsonb, $4::jsonb)`,
    [c, `${c}/cv/nouveau.pdf`, JSON.stringify([{ etablissement: 'ESC Abidjan', annee: 2015 }]),
     JSON.stringify([{ entreprise: 'Sahel BTP', debut: '2016-01', fin: '2020-06', enCours: false }])]);
  const d = (await db.query<{ d: { cheminCv: string; diplomes: { etablissement: string }[]; experiences: unknown[] } }>(
    `select fn_dernieres_declarations_cv($1) as d`, [c])).rows[0].d;
  assert.equal(d.cheminCv, `${c}/cv/nouveau.pdf`);
  assert.equal(d.diplomes[0].etablissement, 'ESC Abidjan');
  assert.equal(d.experiences.length, 1);
  await assert.rejects(() => db.query(`select fn_enregistrer_declarations_cv($1, '', '[]'::jsonb, '[]'::jsonb)`, [c]));
});

test('E1 : version des CGU publiée avec son texte, empreinte contrôlée, texte jamais modifié', async () => {
  const texte = 'CONDITIONS FICTIVES DE RECETTE — aucune valeur juridique.';
  const id = (await db.query<{ id: string }>(
    `select fn_admin_publier_cgu_avec_texte($1, 'candidat', 'CI', 'recette-1', $2, true, now() - interval '1 minute') as id`,
    [fondateur, texte])).rows[0].id;
  const empreinte = createHash('sha256').update(texte, 'utf8').digest('hex');
  assert.equal((await db.query<{ e: string }>(`select empreinte_texte as e from versions_cgu where id = $1`, [id])).rows[0].e, empreinte);
  const lu = (await db.query<{ t: { texte: string; version: string; pays: string } }>(`select fn_texte_cgu($1) as t`, [id])).rows[0].t;
  assert.equal(lu.texte, texte);
  const enVigueur = (await db.query<{ t: { id: string } }>(`select fn_texte_cgu_en_vigueur('candidat', 'CI') as t`)).rows[0].t;
  assert.equal(enVigueur.id, id);
  assert.equal((await db.query<{ t: unknown }>(`select fn_texte_cgu_en_vigueur('recruteur', 'NE') as t`)).rows[0].t, null,
    'aucune version : rien n\'est servi');
  await assert.rejects(() => db.query(`update textes_cgu set texte = 'autre' where version_id = $1`, [id]));
  const autreVersion = (await db.query<{ id: string }>(
    `select fn_admin_publier_version_cgu($1, 'recruteur', 'CI', 'r-1', $2, false, now()) as id`, [fondateur, 'a'.repeat(64)])).rows[0].id;
  await assert.rejects(() => db.query(`insert into textes_cgu (version_id, texte) values ($1, 'texte différent')`, [autreVersion]),
    /différent de la version/);
  const liste = (await db.query<{ l: { id: string; textePublie: boolean }[] }>(`select fn_admin_lister_versions_cgu($1) as l`, [fondateur])).rows[0].l;
  assert.equal(liste.find((v) => v.id === id)?.textePublie, true);
  assert.equal(liste.find((v) => v.id === autreVersion)?.textePublie, false);
});
