import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerBaseDeTest } from '../../../test-support/base-de-test';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import { verifierPresenceEntreprise, type ResultatRecherche } from '.';

const RESULTATS: ResultatRecherche[] = [
  { titre: 'Sogea Satom Burkina Faso', url: 'https://www.sogea-satom.com/burkina', extrait: 'Travaux publics à Ouagadougou' },
  { titre: 'Annuaire', url: 'http://annuaire.test/sogea', extrait: 'Lien non sécurisé' },
];

test('#5 (base) : entreprise certifiée sur EliteJob reconnue sans recherche ni IA', async () => {
  const db = await creerBaseDeTest();
  try {
    await db.query(`insert into entreprises (nom, certifiee, tariff_country) values ('Sogéa Satom', true, 'BF')`);
    await db.query(`insert into entreprises (nom, certifiee) values ('Colas', false)`);
    const estCertifiee = async (nom: string, pays: string | null) =>
      (await db.query<{ ok: boolean }>(`select fn_entreprise_certifiee_nommee($1, $2) as ok`, [nom, pays])).rows[0].ok;
    const routeur = creerRouteurDeTest([]);
    const r = await verifierPresenceEntreprise('SOGEA SATOM', 'BF', { estCertifiee, routeur: routeur.deps });
    assert.deepEqual(r, { statut: 'certifiee_elitejob' });
    assert.equal(routeur.appels.length, 0);
    assert.equal(await estCertifiee('Sogea Satom', 'CI'), false);
    assert.equal(await estCertifiee('Colas', null), false);
    const route = await db.query(`select modele_principal from routes_ia where tache = 'presence-entreprise'`);
    assert.equal(route.rows.length, 1);
  } finally {
    await db.close();
  }
});

test('#5 : sans source de recherche, rien n\'est conclu', async () => {
  const r = await verifierPresenceEntreprise('Sogea Satom', 'BF', { estCertifiee: async () => false, recherche: null });
  assert.deepEqual(r, { statut: 'non_verifiee', raison: 'aucune_source' });
  assert.deepEqual(await verifierPresenceEntreprise(' ', 'BF', { estCertifiee: async () => false, recherche: null }),
    { statut: 'non_verifiee', raison: 'nom_absent' });
});

test('#5 : recherche puis jugement IA, sources limitées aux résultats, aucune donnée du candidat', async () => {
  const requetes: string[] = [];
  const recherche = { rechercher: async (q: string) => { requetes.push(q); return RESULTATS; } };
  const routeur = creerRouteurDeTest([
    { existe: true, sources: ['https://www.sogea-satom.com/burkina', 'https://invente.test'], confiance: 0.9 },
  ]);
  const r = await verifierPresenceEntreprise('Sogea Satom', 'BF', { estCertifiee: async () => false, recherche, routeur: routeur.deps });
  assert.deepEqual(r, { statut: 'trouvee', sources: ['https://www.sogea-satom.com/burkina'] });
  assert.deepEqual(requetes, ['"Sogea Satom" Burkina Faso']);
  assert.deepEqual(routeur.consentementsLus, []);
  const envoye = JSON.stringify(routeur.appels[0].messages);
  assert.ok(!envoye.includes('http://annuaire.test'));

  const faux = creerRouteurDeTest([{ existe: true, sources: ['https://invente.test'], confiance: 0.9 }]);
  assert.deepEqual(
    await verifierPresenceEntreprise('Sogea Satom', 'BF', { estCertifiee: async () => false, recherche, routeur: faux.deps }),
    { statut: 'introuvable' }
  );
});

test('#5 : recherche vide, en panne, ou IA peu sûre', async () => {
  const vide = { rechercher: async () => [] };
  assert.deepEqual(await verifierPresenceEntreprise('X SARL', 'ML', { estCertifiee: async () => false, recherche: vide }),
    { statut: 'introuvable' });
  const panne = { rechercher: async (): Promise<ResultatRecherche[]> => { throw new Error('quota'); } };
  assert.deepEqual(await verifierPresenceEntreprise('X SARL', 'ML', { estCertifiee: async () => false, recherche: panne }),
    { statut: 'non_verifiee', raison: 'recherche_indisponible' });
  const doute = creerRouteurDeTest([{ existe: true, sources: [RESULTATS[0].url], confiance: 0.3 }]);
  const r = await verifierPresenceEntreprise('X SARL', 'ML', {
    estCertifiee: async () => false,
    recherche: { rechercher: async () => RESULTATS },
    routeur: doute.deps,
  });
  assert.deepEqual(r, { statut: 'non_verifiee', raison: 'ia_en_attente' });
});
