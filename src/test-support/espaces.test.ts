import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat, insererProfil } from './base-de-test';

// Espaces candidat et recruteur (DT-040) : inscription d'un recruteur, connexion par code,
// tableaux de bord, offres d'un candidat, publication d'une offre.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

let db: PGlite;
let admin: string;
let versionRecruteur: string;

const E = 'e'.repeat(64);
const F = 'f'.repeat(64);

async function un<T>(sql: string, params: unknown[] = []): Promise<T> {
  const r = await db.query<{ v: T }>(sql, params);
  return r.rows[0].v;
}

async function erreur(sql: string, params: unknown[], attendu: RegExp): Promise<void> {
  await assert.rejects(db.query(sql, params), attendu);
}

async function inscrireRecruteur(email: string, extra: Record<string, unknown> = {}): Promise<{ recruteurId: string; entrepriseId: string }> {
  return un(
    `select fn_creer_compte_recruteur($1::jsonb, $2::jsonb, $3::uuid, '10.0.0.1'::inet, 'test') as v`,
    [
      JSON.stringify({ nom: 'Bâtir SA', pays: 'BF' }),
      JSON.stringify({ email, nom: 'Ouédraogo', prenoms: 'Awa', telephone: '+22670000000', fonction: 'DRH', ...extra }),
      versionRecruteur,
    ]
  );
}

before(async () => {
  db = await creerBaseDeTest();
  admin = (await db.query<{ id: string }>(`select fn_creer_super_admin('admin@t.local', 'Admin') as id`)).rows[0].id;
  versionRecruteur = await un(
    `select fn_admin_publier_version_cgu($1, 'recruteur', null, '1.0', $2, true, null::timestamptz) as v`,
    [admin, 'a'.repeat(64)]
  );
});

after(async () => {
  await db.close();
});

test('inscription recruteur : entreprise non certifiée, compte, CGU acceptées ; email unique', async () => {
  const { recruteurId, entrepriseId } = await inscrireRecruteur('RH@Batir.bf ');
  const r = await db.query<{ email: string; certifiee: boolean; tariff_country: string | null }>(
    `select r.email, e.certifiee, e.tariff_country from comptes_recruteurs r join entreprises e on e.id = r.entreprise_id where r.id = $1`,
    [recruteurId]
  );
  assert.deepEqual(r.rows[0], { email: 'rh@batir.bf', certifiee: false, tariff_country: 'BF' });
  assert.equal(await un(`select count(*)::int as v from acceptations_cgu where compte_recruteur_id = $1`, [recruteurId]), 1);
  assert.ok(entrepriseId);
  await erreur(
    `select fn_creer_compte_recruteur($1::jsonb, $2::jsonb, $3::uuid, '10.0.0.1'::inet, null)`,
    [JSON.stringify({ nom: 'Autre', pays: 'BF' }), JSON.stringify({ email: 'rh@batir.bf', nom: 'X', prenoms: 'Y' }), versionRecruteur],
    /existe déjà/
  );
  await erreur(
    `select fn_creer_compte_recruteur($1::jsonb, $2::jsonb, $3::uuid, '10.0.0.1'::inet, null)`,
    [JSON.stringify({ nom: 'Autre', pays: 'ZZ' }), JSON.stringify({ email: 'z@z.bf', nom: 'X', prenoms: 'Y' }), versionRecruteur],
    /Pays/
  );
});

test('connexion : code unique, 5 essais, adresse inconnue silencieuse, 5 codes par heure', async () => {
  const candidat = await insererCandidat(db, 900001);
  const email = 'candidat900001@test.local';
  assert.equal(await un(`select fn_demander_code_connexion('candidat', 'inconnu@x.bf', $1) as v`, [E]), null);
  assert.equal(await un(`select fn_demander_code_connexion('candidat', $1, $2) as v`, [email.toUpperCase(), E]), candidat);
  // Mauvaise empreinte : refusée ; la bonne passe une seule fois.
  assert.equal(await un(`select fn_verifier_code_connexion('candidat', $1, $2) as v`, [email, F]), null);
  assert.equal(await un(`select fn_verifier_code_connexion('candidat', $1, $2) as v`, [email, E]), candidat);
  assert.equal(await un(`select fn_verifier_code_connexion('candidat', $1, $2) as v`, [email, E]), null);
  // Un candidat ne se connecte pas dans l'espace recruteur.
  assert.equal(await un(`select fn_demander_code_connexion('recruteur', $1, $2) as v`, [email, E]), null);

  // Cinq essais faux : le code ne vaut plus rien.
  await un(`select fn_demander_code_connexion('candidat', $1, $2) as v`, [email, E]);
  for (let i = 0; i < 5; i += 1) {
    assert.equal(await un(`select fn_verifier_code_connexion('candidat', $1, $2) as v`, [email, F]), null);
  }
  assert.equal(await un(`select fn_verifier_code_connexion('candidat', $1, $2) as v`, [email, E]), null);

  // Un nouveau code remplace l'ancien ; au-delà de 5 codes dans l'heure, plus rien.
  for (let i = 0; i < 3; i += 1) await un(`select fn_demander_code_connexion('candidat', $1, $2) as v`, [email, E]);
  assert.equal(await un(`select fn_demander_code_connexion('candidat', $1, $2) as v`, [email, E]), null);
  assert.equal(await un(`select count(*)::int as v from codes_connexion where compte_id = $1 and not consomme`, [candidat]), 1);
});

test('code expiré : refusé', async () => {
  const candidat = await insererCandidat(db, 900002);
  await un(`select fn_demander_code_connexion('candidat', 'candidat900002@test.local', $1, 1) as v`, [E]);
  await db.query(
    `update codes_connexion set created_at = now() - interval '2 hours', expire_le = now() - interval '1 minute' where compte_id = $1`,
    [candidat]
  );
  assert.equal(await un(`select fn_verifier_code_connexion('candidat', 'candidat900002@test.local', $1) as v`, [E]), null);
});

test('tableau de bord candidat : niveaux, profil, seuls les commentaires « ok », sans recruteur', async () => {
  const candidat = await insererCandidat(db, 900003, { palierPaye: 'or', palierValide: 'or' });
  await insererProfil(db, candidat, { secteurs: ['BTP et génie civil'], paysCibles: ['CI'], competences: ['AutoCAD'] });
  // Palier validé recalculé par la base (DT-046) : Or exige les niveaux 1 à 3 validés.
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values
                    ($1, 1, 'valide'), ($1, 2, 'valide'), ($1, 3, 'valide'), ($1, 4, 'en_attente')`, [candidat]);
  const { recruteurId } = await inscrireRecruteur('rh2@batir.bf');
  await db.query(
    `insert into reactions_profil (candidat_id, recruteur_id, type, commentaire_texte, commentaire_filtre_statut) values
       ($1, $2, 'commentaire', 'Beau parcours', 'ok'),
       ($1, $2, 'commentaire', 'Appelez le 70 00 00 00', 'bloque'),
       ($1, $2, 'commentaire', 'À relire', 'en_attente_validation')`,
    [candidat, recruteurId]
  );
  const espace = await un<Json>(`select fn_espace_candidat($1) as v`, [candidat]);
  assert.equal(espace.candidat.palierValide, 'or');
  assert.equal(espace.candidat.visibleRecruteur, true);
  assert.deepEqual(espace.niveaux.map((n: { niveau: number; statut: string }) => [n.niveau, n.statut]), [[1, 'valide'], [2, 'valide'], [3, 'valide'], [4, 'en_attente']]);
  assert.deepEqual(espace.profil.competences, ['AutoCAD']);
  assert.deepEqual(espace.commentaires.map((c: { texte: string }) => c.texte), ['Beau parcours']);
  assert.ok(!JSON.stringify(espace.commentaires).includes(recruteurId));
});

test('offres du candidat : pays visés, secteurs, date limite ; offre de la plateforme sans entreprise ni lien', async () => {
  const candidat = await insererCandidat(db, 900004);
  await insererProfil(db, candidat, { secteurs: ['BTP et génie civil'], paysCibles: ['CI'] });
  const { entrepriseId } = await inscrireRecruteur('rh3@batir.bf');
  await db.query(
    `insert into offres (source, entreprise_id, nom_entreprise_externe, titre, secteur, type_contrat, pays, description, lien_externe, date_limite_soumission) values
       ('plateforme', $1, null, 'Chef de chantier', 'BTP et génie civil', 'CDI', 'CI', 'desc', null, null),
       ('agent_24', null, 'Mines SA', 'Conducteur de travaux', 'btp et genie civil', 'CDD', 'CI', 'desc', 'https://emploi.example/1', current_date + 5),
       ('agent_24', null, 'X', 'Hors pays', 'BTP et génie civil', 'CDI', 'SN', 'desc', 'https://e.example/2', null),
       ('agent_24', null, 'X', 'Autre secteur', 'Santé', 'CDI', 'CI', 'desc', 'https://e.example/3', null),
       ('agent_24', null, 'X', 'Expirée', 'BTP et génie civil', 'CDI', 'CI', 'desc', 'https://e.example/4', current_date - 1)`,
    [entrepriseId]
  );
  const r = await db.query<{ titre: string; entreprise: string | null; lien: string | null }>(
    `select titre, entreprise, lien from fn_offres_pour_candidat($1) order by titre`,
    [candidat]
  );
  assert.deepEqual(r.rows, [
    { titre: 'Chef de chantier', entreprise: null, lien: null },
    { titre: 'Conducteur de travaux', entreprise: 'Mines SA', lien: 'https://emploi.example/1' },
  ]);
});

test('recruteur : publication réservée aux entreprises certifiées, référentiel imposé ; tableau de bord', async () => {
  const { recruteurId, entrepriseId } = await inscrireRecruteur('rh4@batir.bf');
  const publier = `select fn_publier_offre_recruteur($1, $2, $3, $4, $5, $6, $7, $8::date) as v`;
  const champs = ['Ingénieur génie civil', 'BTP et génie civil', 'CDI', 'ci', 'Abidjan', 'Suivi des chantiers routiers en Côte d’Ivoire.', null];
  await erreur(publier, [recruteurId, ...champs], /certifiée/);
  await db.query(`update entreprises set certifiee = true where id = $1`, [entrepriseId]);
  await erreur(publier, [recruteurId, champs[0], 'Inventé', ...champs.slice(2)], /Secteur inconnu/);
  const offre = await un<string>(publier, [recruteurId, ...champs]);
  assert.equal(await un(`select fn_offre_du_recruteur($1, $2) as v`, [recruteurId, offre]), true);
  const autre = (await inscrireRecruteur('rh5@autre.bf')).recruteurId;
  assert.equal(await un(`select fn_offre_du_recruteur($1, $2) as v`, [autre, offre]), false);

  const espace = await un<Json>(`select fn_espace_recruteur($1) as v`, [recruteurId]);
  assert.equal(espace.entreprise.certifiee, true);
  assert.deepEqual(espace.offres.map((o: { titre: string; pays: string }) => [o.titre, o.pays]), [['Ingénieur génie civil', 'CI']]);
  assert.deepEqual(espace.revelations, []);
  assert.equal(await un(`select fn_entreprise_du_recruteur($1) as v`, [recruteurId]), entrepriseId);
});

test('visibilité : seul un profil Or ou Diamant validé est visible', async () => {
  const bronze = await insererCandidat(db, 900006, { palierPaye: 'bronze', palierValide: 'bronze' });
  const diamant = await insererCandidat(db, 900007, { palierPaye: 'diamant', palierValide: 'diamant' });
  assert.equal(await un(`select fn_candidat_visible($1) as v`, [bronze]), false);
  assert.equal(await un(`select fn_candidat_visible($1) as v`, [diamant]), true);
  assert.equal(await un(`select fn_candidat_visible($1) as v`, ['00000000-0000-4000-8000-000000000000']), false);
});

test('tarifs des espaces : lus dans la grille pour le palier du pays, produits propres à chaque espace', async () => {
  const candidat = await insererCandidat(db, 71);
  await db.query(`update candidats set pays_residence_declare = 'BF', tariff_country = null where id = $1`, [candidat]);
  const espace = await un<{ tarifs: { produit: string; prix: number }[] }>(`select fn_espace_candidat($1) as v`, [candidat]);
  const attendu = await db.query<{ produit: string; prix: string }>(
    `select g.produit, g.prix from grille_tarifaire g join pays p on p.palier_pays = g.palier_pays
      where p.code = 'BF' and g.produit = 'bronze'`
  );
  const bronze = espace.tarifs.find((t) => t.produit === 'bronze');
  if (attendu.rows.length > 0) assert.equal(Number(bronze?.prix), Number(attendu.rows[0].prix));
  assert.ok(espace.tarifs.every((t) => !t.produit.startsWith('abonnement_') && t.produit !== 'certif_entreprise'));

  const { recruteurId } = await inscrireRecruteur('tarifs@bati.bf');
  const rec = await un<{ tarifs: { produit: string }[] }>(`select fn_espace_recruteur($1) as v`, [recruteurId]);
  assert.ok(rec.tarifs.every((t) => !['bronze', 'argent', 'or', 'diamant'].includes(t.produit)));

  assert.equal(await un(`select fn_commande_du_compte(gen_random_uuid(), 'candidat', $1) as v`, [candidat]), false);
  assert.equal(await un(`select fn_commande_du_compte(gen_random_uuid(), 'recruteur', $1) as v`, [recruteurId]), false);
});

test('paiement : les CGU acceptées à l’inscription valent accord de non-remboursement (DT-017)', async () => {
  await db.query(`update agregateurs set actif = true where code = 'demo'`);
  await db.query(`insert into agregateurs_pays (agregateur, pays) values ('demo', 'CI') on conflict do nothing`);
  const versionCandidat = await un<string>(
    `select fn_admin_publier_version_cgu($1, 'candidat', null, '1.0', $2, true, null::timestamptz) as v`,
    [admin, 'b'.repeat(64)]
  );
  const sansCgu = await insererCandidat(db, 81);
  const avecCgu = await insererCandidat(db, 82);
  await db.query(`update candidats set pays_residence_declare = 'CI', consentement_non_remboursement = false where id in ($1, $2)`, [sansCgu, avecCgu]);
  await db.query(`insert into acceptations_cgu (candidat_id, version_id, adresse_ip) values ($1, $2, '10.0.0.2')`, [avecCgu, versionCandidat]);
  const panier = JSON.stringify([{ produit: 'cv_personnalise' }]);
  await erreur(`select fn_creer_commande($1, null, $2::jsonb, null)`, [sansCgu, panier], /Conditions générales non acceptées/);
  const commande = await un<string>(`select fn_creer_commande($1, null, $2::jsonb, null) as v`, [avecCgu, panier]);
  assert.equal(await un(`select fn_commande_du_compte($1, 'candidat', $2) as v`, [commande, avecCgu]), true);
  assert.equal(await un(`select fn_commande_du_compte($1, 'candidat', $2) as v`, [commande, sansCgu]), false);
});
