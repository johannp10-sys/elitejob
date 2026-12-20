import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerBaseDeTest, insererCandidat } from '../../../test-support/base-de-test';
import { debutDePeriode, miseEnFormeTableau, statistiquesCandidat, tableauDeBord } from '.';

test('#18 (base) : compteurs du candidat, commentaires livrables seulement, aucune identité', async () => {
  const db = await creerBaseDeTest();
  try {
    const candidat = await insererCandidat(db, 1);
    const autre = await insererCandidat(db, 2);
    const e = (await db.query<{ id: string }>(`insert into entreprises (nom) values ('BTP SA') returning id`)).rows[0].id;
    const recruteur = async () =>
      (await db.query<{ id: string }>(`insert into comptes_recruteurs (entreprise_id) values ($1) returning id`, [e])).rows[0].id;
    const r1 = await recruteur();
    const r2 = await recruteur();
    const reagir = (c: string, r: string, type: string, statut: string | null = null, le = 'now()') =>
      db.query(
        `insert into reactions_profil (candidat_id, recruteur_id, type, commentaire_texte, commentaire_filtre_statut, created_at)
         values ($1, $2, $3, $4, $5, ${le})`,
        [c, r, type, type === 'commentaire' ? 'Bon profil' : null, statut]
      );
    await reagir(candidat, r1, 'vue');
    await reagir(candidat, r2, 'vue');
    await reagir(candidat, r1, 'like');
    await reagir(candidat, r2, 'favori');
    await reagir(candidat, r1, 'commentaire', 'ok');
    await reagir(candidat, r1, 'commentaire', 'bloque');
    await reagir(candidat, r2, 'commentaire', 'en_attente_validation');
    await reagir(candidat, r2, 'vue', null, `now() - interval '60 days'`);
    await reagir(autre, r1, 'vue');

    const tout = (await db.query<Record<string, string>>(`select * from fn_statistiques_candidat($1)`, [candidat])).rows[0];
    assert.deepEqual(
      Object.fromEntries(Object.entries(tout).map(([k, v]) => [k, Number(v)])),
      { vues: 3, likes: 1, favoris: 1, commentaires: 1, recruteurs_distincts: 2 }
    );
    const recents = (await db.query<{ vues: string }>(
      `select vues from fn_statistiques_candidat($1, now() - interval '30 days')`, [candidat])).rows[0];
    assert.equal(Number(recents.vues), 2);

    // L'agent passe la période en date de début.
    const lues: (Date | null)[] = [];
    const stats = await statistiquesCandidat(candidat, 'semaine', {
      maintenant: () => new Date('2026-12-17T12:00:00Z'),
      lireCandidat: async (_id, depuis) => {
        lues.push(depuis);
        return { vues: 2, likes: 1, favoris: 1, commentaires: 1, recruteursDistincts: 2 };
      },
    });
    assert.equal(lues[0]?.toISOString(), '2026-12-10T12:00:00.000Z');
    assert.equal(stats.periode, 'semaine');
    assert.equal(stats.vues, 2);
    assert.equal(debutDePeriode('tout', new Date()), null);
  } finally {
    await db.close();
  }
});

test('#18 (base) : historique IFU tenu par la base, en ajout seul', async () => {
  const db = await creerBaseDeTest();
  try {
    const e = (await db.query<{ id: string }>(`insert into entreprises (nom) values ('Mines SA') returning id`)).rows[0].id;
    await db.query(`update entreprises set nom = 'Mines SARL' where id = $1`, [e]);
    await db.query(`update entreprises set ifu_statut = 'desactive' where id = $1`, [e]);
    await db.query(`update entreprises set ifu_statut = 'desactive' where id = $1`, [e]);
    await db.query(`update entreprises set ifu_statut = 'actif' where id = $1`, [e]);
    const h = await db.query<{ ancien_statut: string; nouveau_statut: string }>(
      `select ancien_statut, nouveau_statut from historique_ifu where entreprise_id = $1 order by change_le, nouveau_statut desc`, [e]);
    assert.deepEqual(h.rows.map((r) => `${r.ancien_statut}>${r.nouveau_statut}`).sort(), ['actif>desactive', 'desactive>actif']);
    await assert.rejects(() => db.query(`update historique_ifu set nouveau_statut = 'actif'`), /ajout seul/);
    // La suppression de l'entreprise emporte son historique.
    await db.query(`delete from entreprises where id = $1`, [e]);
    assert.equal((await db.query(`select 1 from historique_ifu`)).rows.length, 0);
  } finally {
    await db.close();
  }
});

test('#18 (base) : tableau de bord agrégé sur la période', async () => {
  const db = await creerBaseDeTest();
  try {
    const c1 = await insererCandidat(db, 1);
    await insererCandidat(db, 2);
    await db.query(`update candidats set consentement_non_remboursement = true where id = $1`, [c1]);
    // Palier validé recalculé par la base (DT-046) : niveaux 1 à 3 validés, Or payé.
    await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut)
                    values ($1, 1, 'valide'), ($1, 2, 'valide'), ($1, 3, 'valide')`, [c1]);
    await db.query(`update candidats set palier_paye = 'or' where id = $1`, [c1]);
    await db.query(`insert into agregateurs (code, nom, mode) values ('agg', 'Test', 'reel')`);
    const payer = (produit: string, montant: number, ref: string, statut = 'reussi') =>
      db.query(
        `insert into transactions (candidat_id, type, montant_du, statut, agregateur, reference_paiement, pays, produit)
         values ($1, fn_type_transaction($2), $3, $4, 'agg', $5, 'CI', $2)`,
        [c1, produit, montant, statut, ref]
      );
    await payer('cv_personnalise', 4900, 'R-1');
    await payer('simulation_entretien', 14900, 'R-2');
    await payer('cv_personnalise', 4900, 'R-3', 'en_attente');
    await db.query(
      `insert into journal_appels_ia (tache, agent, modele, role, resultat, jetons_entree, jetons_sortie, duree_ms)
       values ('analyse-cv-niveau1', '#1', 'deepseek-flash', 'principal', 'ok', 1000, 500, 900),
              ('analyse-cv-niveau1', '#1', 'deepseek-flash', 'principal', 'erreur', 0, 0, 100)`
    );
    const e = (await db.query<{ id: string }>(`insert into entreprises (nom, certifiee) values ('X', true) returning id`)).rows[0].id;
    await db.query(`update entreprises set ifu_statut = 'desactive' where id = $1`, [e]);

    const brut = (await db.query<{ t: Record<string, unknown> }>(
      `select fn_tableau_de_bord(now() - interval '1 day', now() + interval '1 day') as t`)).rows[0].t;
    const debut = new Date('2026-12-16T00:00:00Z');
    const fin = new Date('2026-12-18T00:00:00Z');
    const t = miseEnFormeTableau(brut, debut, fin);
    assert.equal(t.candidats.total, 2);
    assert.equal(t.candidats.visibles, 1);
    assert.equal(t.candidats.tauxVisibles, 0.5);
    assert.equal(t.candidats.parPalier.or, 1);
    assert.equal(t.candidats.parPalier.sansPalier, 1);
    assert.equal(t.recettes.transactions, 2);
    assert.equal(t.recettes.montantTotal, 19800);
    assert.equal(Object.values(t.recettes.parType).reduce((a, b) => a + b, 0), 19800);
    assert.equal(t.ia.appels, 2);
    assert.equal(t.ia.tauxEchec, 0.5);
    assert.ok(t.ia.coutEstimeUsd > 0);
    assert.equal(t.entreprises.certifiees, 1);
    assert.equal(t.entreprises.ifuDesactive, 1);
    assert.equal(t.ifu.desactivations, 1);

    // Une période passée ne compte pas les flux d'aujourd'hui.
    const vieux = (await db.query<{ t: Record<string, unknown> }>(
      `select fn_tableau_de_bord(now() - interval '60 days', now() - interval '30 days') as t`)).rows[0].t;
    const v = miseEnFormeTableau(vieux, debut, fin);
    assert.equal(v.recettes.montantTotal, 0);
    assert.equal(v.ia.appels, 0);
    assert.equal(v.candidats.total, 2);

    await assert.rejects(() => db.query(`select fn_tableau_de_bord(now(), now() - interval '1 day')`), /Période invalide/);
    await assert.rejects(() => tableauDeBord({ debut: fin, fin: debut }, { lireTableau: async () => ({}) }), /Période invalide/);
    const vide = await tableauDeBord('jour', { lireTableau: async () => ({}), maintenant: () => fin });
    assert.equal(vide.debut, '2026-12-17T00:00:00.000Z');
    assert.equal(vide.candidats.total, 0);
  } finally {
    await db.close();
  }
});
