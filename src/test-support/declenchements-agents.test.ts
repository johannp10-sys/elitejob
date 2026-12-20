import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { creerBaseDeTest, insererCandidat, insererOffre } from './base-de-test';
import { clientRpcPglite } from './client-pglite';
import { remplacerClientSupabasePourTests } from '../agents/transversal/agent-21-supabase/client';
import { campagnesAEnvoyer, cloturerCampagneActivation, lirePresenceEmployeur, offresARecommander } from '../agents/transversal/agent-21-supabase';
import { verifierExperience } from '../agents/certification/agent-3-experience';
import { traiterUploadDocuments, type DependancesOrchestrateur } from '../agents/certification/agent-23-orchestrateur';
import { verifierEtNoterPresenceEmployeur } from '../agents/verification/agent-5-presence-entreprise';
import { recommanderOffresNouvelles } from '../agents/matching/agent-11-recommandation-offres';
import { envoyerCampagnesValidees } from '../agents/marketing/agent-25-activation';
import type { DocumentSoumis } from '../agents/certification/types';

// Contrôle des agents du 20/12/2026, point hors périmètre : « aucun déclenchement automatique
// trouvé pour #5, #11 et #25 ». Ces tests montrent chaque déclenchement :
// #5  appelé par #23 après un niveau 3 validé, résultat gardé, jamais d'effet sur le niveau 3 ;
// #11 chaque offre active recommandée une fois par la tâche planifiée, 3 essais au total au plus ;
// #25 les campagnes validées envoyées par la tâche planifiée, jamais un brouillon.
// Aucun service réel : recherche web, IA et envois sont simulés.

let db: PGlite;
let index = 9800;

before(async () => {
  db = await creerBaseDeTest();
  remplacerClientSupabasePourTests(clientRpcPglite(db) as unknown as Parameters<typeof remplacerClientSupabasePourTests>[0]);
});
after(async () => { await db.close(); });

async function candidatNiveau1Valide(): Promise<string> {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query(`insert into certifications_niveaux (candidat_id, niveau, statut) values ($1, 1, 'valide')`, [id]);
  return id;
}

const attestation = (id: string): DocumentSoumis => ({
  type: 'attestation_travail', url: `https://signed.test/${id}/attestation_travail/1.jpeg`, chemin: `${id}/attestation_travail/1.jpeg`,
});

function depsN3(donnees: Record<string, unknown>, presence: DependancesOrchestrateur['presenceEmployeur']): DependancesOrchestrateur {
  return {
    verificateurAttestation: () => ({ verifier: async () => ({ valide: true, donnees }) }),
    // Données du CV fournies par l'appelant : pas de lecture du CV dans ces tests.
    presenceEmployeur: presence,
  };
}

const sansCv = { declarations: undefined };

// ---------------------------------------------------------------------------
// #5
// ---------------------------------------------------------------------------

test('#3 : l’employeur lu sur l’attestation est rendu avec un niveau 3 validé', async () => {
  const r = await verifierExperience({ type: 'attestation_travail', url: 'https://x.test/a.jpg' }, {}, {
    verifier: async () => ({ valide: true, donnees: { nomEntreprise: '  Demo Audit ', paysEmployeur: 'BF' } }),
  });
  assert.equal(r.statut, 'valide');
  assert.deepEqual(r.employeurAttestation, { nom: 'Demo Audit', pays: 'BF' });
});

test('#5 : appelé par #23 après un niveau 3 validé, avec l’employeur et l’attestation', async () => {
  const id = await candidatNiveau1Valide();
  const appels: unknown[] = [];
  const r = await traiterUploadDocuments(
    { candidatId: id, documentAttestationTravail: attestation(id), donneesCvPourExperience: sansCv },
    depsN3({ nomEntreprise: 'Demo Audit', paysEmployeur: 'CI' }, async (...a) => { appels.push(a); })
  );
  assert.equal(r.resultats.find((x) => x.niveau === 3)?.statut, 'valide');
  assert.deepEqual(appels, [[id, `${id}/attestation_travail/1.jpeg`, { nom: 'Demo Audit', pays: 'CI' }]]);
});

test('#5 : chemin réel de #23 (déclarations du CV lues) : appelé avec l’employeur de l’attestation', async () => {
  const id = await candidatNiveau1Valide();
  const appels: unknown[] = [];
  const r = await traiterUploadDocuments(
    {
      candidatId: id, documentAttestationTravail: attestation(id),
      donneesCvPourExperience: {
        declarations: { cvLu: true, experiences: [{ poste: 'Comptable', entreprise: 'Demo Audit', debut: '2018-01', fin: '2022-12', enCours: false }] },
      },
    },
    depsN3({ nomEntreprise: 'Demo Audit', dateDebut: new Date('2018-01-01T00:00:00Z'), dateFin: new Date('2022-12-31T00:00:00Z') },
      async (...a) => { appels.push(a); })
  );
  assert.equal(r.resultats.find((x) => x.niveau === 3)?.statut, 'valide');
  assert.deepEqual(appels, [[id, `${id}/attestation_travail/1.jpeg`, { nom: 'Demo Audit', pays: null }]]);
});

test('#5 : entreprise au nom du candidat → aucune recherche web ; nom vide → rien d’enregistré', async () => {
  index += 1;
  const id = await insererCandidat(db, index);
  await db.query("update candidats set nom = 'Koné', prenoms = 'Moussa' where id = $1", [id]);
  let recherches = 0;
  const recherche = { rechercher: async () => { recherches++; return []; } };
  const p = await verifierEtNoterPresenceEmployeur(id, 'a', { nom: 'Ets KONE Moussa', pays: 'CI' },
    { estCertifiee: async () => false, recherche });
  assert.deepEqual(p, { statut: 'non_verifiee', raison: 'nom_personnel' });
  assert.equal(recherches, 0, 'le nom du candidat ne part pas en recherche web');
  assert.equal((await lirePresenceEmployeur(id))?.raison, 'nom_personnel');

  const certifiee = await verifierEtNoterPresenceEmployeur(id, 'b', { nom: 'Ets Koné Moussa', pays: 'CI' },
    { estCertifiee: async () => true, recherche });
  assert.deepEqual(certifiee, { statut: 'certifiee_elitejob' }, 'la base reste consultée');

  const vide = await verifierEtNoterPresenceEmployeur(id, 'c', { nom: ' ', pays: 'CI' }, { estCertifiee: async () => false, recherche });
  assert.deepEqual(vide, { statut: 'non_verifiee', raison: 'nom_absent' });
  const n = (await db.query<{ n: number }>('select count(*)::int as n from presences_employeurs where candidat_id = $1', [id])).rows[0].n;
  assert.equal(n, 2, 'nom vide : rien d’enregistré');
});

test('#5 : pas appelé si le niveau 3 n’est pas validé ; une panne de #5 ne change pas le niveau 3', async () => {
  const id = await candidatNiveau1Valide();
  let appels = 0;
  const suspendu = await traiterUploadDocuments(
    { candidatId: id, documentAttestationTravail: attestation(id), donneesCvPourExperience: sansCv },
    {
      verificateurAttestation: () => ({ verifier: async () => ({ valide: false, motif: 'Attestation non authentique' }) }),
      presenceEmployeur: async () => { appels++; },
    }
  );
  assert.equal(suspendu.resultats.find((x) => x.niveau === 3)?.statut, 'suspendu');
  assert.equal(appels, 0, 'niveau 3 suspendu : #5 non appelé');

  const id2 = await candidatNiveau1Valide();
  const r = await traiterUploadDocuments(
    { candidatId: id2, documentAttestationTravail: attestation(id2), donneesCvPourExperience: sansCv },
    depsN3({ nomEntreprise: 'Demo Audit' }, async () => { throw new Error('recherche en panne'); })
  );
  assert.equal(r.resultats.find((x) => x.niveau === 3)?.statut, 'valide');
  const statut = (await db.query<{ statut: string }>(
    'select statut from certifications_niveaux where candidat_id = $1 and niveau = 3', [id2])).rows[0].statut;
  assert.equal(statut, 'valide', 'niveau 3 enregistré validé malgré la panne');
});

test('#5 : le résultat est gardé en base, une nouvelle vérification de la même attestation le remplace', async () => {
  const id = await candidatNiveau1Valide();
  const chemin = `${id}/attestation_travail/1.jpeg`;
  const p1 = await verifierEtNoterPresenceEmployeur(id, chemin, { nom: 'Demo Audit', pays: 'CI' },
    { estCertifiee: async () => false, recherche: null });
  assert.deepEqual(p1, { statut: 'non_verifiee', raison: 'aucune_source' });
  let lu = await lirePresenceEmployeur(id);
  assert.equal(lu?.statut, 'non_verifiee');
  assert.equal(lu?.raison, 'aucune_source');

  await verifierEtNoterPresenceEmployeur(id, chemin, { nom: 'Demo Audit', pays: 'CI' },
    { estCertifiee: async () => true, recherche: null });
  lu = await lirePresenceEmployeur(id);
  assert.equal(lu?.statut, 'certifiee_elitejob');
  assert.equal(lu?.raison, null);
  assert.equal(lu?.employeur, 'Demo Audit');
  const n = (await db.query<{ n: number }>('select count(*)::int as n from presences_employeurs where candidat_id = $1', [id])).rows[0].n;
  assert.equal(n, 1, 'une ligne par attestation');
  await assert.rejects(
    () => db.query(`insert into presences_employeurs (candidat_id, employeur, statut) values ($1, 'X', 'non_verifiee')`, [id]),
    /chk_presence_raison/
  );
});

test('#5 : aucun réseau social ni donnée du candidat dans la recherche ; sources limitées aux résultats', async () => {
  const id = await candidatNiveau1Valide();
  const requetes: string[] = [];
  const p = await verifierEtNoterPresenceEmployeur(id, null, { nom: 'Demo Audit', pays: 'SN' }, {
    estCertifiee: async () => false,
    recherche: {
      rechercher: async (q, options) => {
        requetes.push(q);
        assert.ok(options?.domainesExclus?.includes('facebook.com'), 'réseaux sociaux exclus');
        return [{ titre: 'Demo Audit Dakar', url: 'https://demo-audit.example/', extrait: 'Cabinet d’audit à Dakar' }];
      },
    },
    routeur: (await import('../agents/transversal/agent-22-deepseek/routeur-de-test')).creerRouteurDeTest([
      { existe: true, confiance: 0.9, sources: ['https://demo-audit.example/', 'https://invente.example/'] },
    ]).deps,
  });
  assert.deepEqual(p, { statut: 'trouvee', sources: ['https://demo-audit.example/'] });
  assert.deepEqual(requetes, ['"Demo Audit" Sénégal']);
  assert.deepEqual((await lirePresenceEmployeur(id))?.sources, ['https://demo-audit.example/']);
});

// ---------------------------------------------------------------------------
// #11
// ---------------------------------------------------------------------------

test('#11 : chaque offre active recommandée une fois ; offre expirée ou retirée jamais reprise', async () => {
  await db.query(`delete from offres`);
  const a = await insererOffre(db, { secteur: 'Finance', typeContrat: 'CDI', pays: 'CI', titre: 'A' });
  const b = await insererOffre(db, { secteur: 'Finance', typeContrat: 'CDI', pays: 'CI', titre: 'B', dateLimiteSql: 'current_date + 3' });
  await insererOffre(db, { secteur: 'Finance', typeContrat: 'CDI', pays: 'CI', titre: 'Passée', dateLimiteSql: 'current_date - 1' });
  await insererOffre(db, { secteur: 'Finance', typeContrat: 'CDI', pays: 'CI', titre: 'Expirée', statut: 'expiree' });

  assert.deepEqual((await offresARecommander()).sort(), [a, b].sort());
  const recommandees: string[] = [];
  const bilan = await recommanderOffresNouvelles({ recommander: async (id) => { recommandees.push(id); return ['c1', 'c2']; } });
  assert.deepEqual(bilan, { offres: 2, reussies: 2, echecs: 0, messagesDeposes: 4 });
  assert.deepEqual(recommandees.sort(), [a, b].sort());

  const second = await recommanderOffresNouvelles({ recommander: async () => { throw new Error('ne doit pas être appelé'); } });
  assert.equal(second.offres, 0, 'déjà traitées : jamais recommandées deux fois');
  const deposes = (await db.query<{ deposes: number }>('select deposes from recommandations_offres where offre_id = $1', [a])).rows[0].deposes;
  assert.equal(deposes, 2);
});

test('#11 : une offre en échec est reprise, 3 essais au total au plus', async () => {
  await db.query(`delete from offres`);
  const a = await insererOffre(db, { secteur: 'Finance', typeContrat: 'CDI', pays: 'CI' });
  for (let i = 0; i < 3; i++) {
    const b = await recommanderOffresNouvelles({ recommander: async () => { throw new Error('IA en panne'); } });
    assert.deepEqual(b, { offres: 1, reussies: 0, echecs: 1, messagesDeposes: 0 }, `passage ${i + 1}`);
  }
  assert.deepEqual(await offresARecommander(), [], 'abandonnée après 3 échecs');
  const ligne = (await db.query<{ tentatives: number; traitee_le: string | null }>(
    'select tentatives, traitee_le from recommandations_offres where offre_id = $1', [a])).rows[0];
  assert.equal(ligne.tentatives, 3);
  assert.equal(ligne.traitee_le, null);
});

test('#11 : une offre en échec puis réussie est notée traitée ; une note perdue n’arrête pas le lot', async () => {
  await db.query(`delete from offres`);
  const a = await insererOffre(db, { secteur: 'Finance', typeContrat: 'CDI', pays: 'CI', titre: 'A' });
  const b = await insererOffre(db, { secteur: 'Finance', typeContrat: 'CDI', pays: 'CI', titre: 'B' });
  await recommanderOffresNouvelles({ recommander: async (id) => { if (id === a) throw new Error('panne'); return []; } });
  assert.deepEqual(await offresARecommander(), [a], 'B traitée, A reprise');
  const reprise = await recommanderOffresNouvelles({ recommander: async () => ['c1'] });
  assert.deepEqual(reprise, { offres: 1, reussies: 1, echecs: 0, messagesDeposes: 1 });
  const ligne = (await db.query<{ tentatives: number; deposes: number; traitee: boolean }>(
    'select tentatives, deposes, traitee_le is not null as traitee from recommandations_offres where offre_id = $1', [a])).rows[0];
  assert.deepEqual(ligne, { tentatives: 2, deposes: 1, traitee: true });
  void b;

  await db.query(`delete from offres`);
  const c = await insererOffre(db, { secteur: 'Finance', typeContrat: 'CDI', pays: 'CI', titre: 'C' });
  const d = await insererOffre(db, { secteur: 'Finance', typeContrat: 'CDI', pays: 'CI', titre: 'D' });
  const vues: string[] = [];
  const bilan = await recommanderOffresNouvelles({
    recommander: async (id) => { vues.push(id); return []; },
    noter: async (id) => { if (id === c) throw new Error('base indisponible'); },
  });
  assert.deepEqual(vues.sort(), [c, d].sort(), 'la note perdue de C n’empêche pas D');
  assert.equal(bilan.reussies, 2);
});

test('#11 : une offre publiée par un recruteur est reprise par la tâche planifiée', async () => {
  await db.query(`delete from offres`);
  const ent = (await db.query<{ id: string }>(
    `insert into entreprises (nom) values ('Demo BTP') returning id`)).rows[0]?.id;
  if (!ent) return assert.fail('entreprise de test non créée');
  const offre = (await db.query<{ id: string }>(
    `insert into offres (source, entreprise_id, titre, secteur, type_contrat, pays, description)
     values ('plateforme', $1, 'Chef de chantier', 'BTP', 'CDI', 'CI', 'desc') returning id`, [ent])).rows[0].id;
  assert.deepEqual(await offresARecommander(), [offre]);
});

// ---------------------------------------------------------------------------
// #25
// ---------------------------------------------------------------------------

test('#25 : seules les campagnes validées sont envoyées par la tâche planifiée ; un échec n’arrête pas les autres', async () => {
  const admin = (await db.query<{ id: string }>(
    `insert into utilisateurs_plateforme (email, nom) values ('admin-declenchement@example.test', 'Admin') returning id`)).rows[0].id;
  const camp = async () => (await db.query<{ id: string }>(
    `insert into campagnes_activation (segment, canal, sujet, message)
     values ('sans_palier', 'email', 'Bonjour', 'Découvrez la certification Elite Job.') returning id`)).rows[0].id;
  const brouillon = await camp();
  const v1 = await camp();
  const v2 = await camp();
  await db.query(`select fn_valider_campagne($1, $2)`, [v1, admin]);
  await db.query(`select fn_valider_campagne($1, $2)`, [v2, admin]);

  const aEnvoyer = await campagnesAEnvoyer();
  assert.deepEqual(aEnvoyer, [v1, v2], 'les plus anciennes validées d’abord, jamais le brouillon');
  assert.ok(!aEnvoyer.includes(brouillon));

  const executees: string[] = [];
  const bilan = await envoyerCampagnesValidees({
    executer: async (id) => {
      executees.push(id);
      if (id === v1) throw new Error('fournisseur en panne');
      return { campagneId: id, cibles: 3, envoyes: 2, ignores: 0, echecs: 0, simulations: 1, resultat: 'partielle' as const, terminee: true, aReprendre: 0 };
    },
  });
  assert.deepEqual(executees, [v1, v2]);
  assert.deepEqual(bilan, {
    campagnes: 2, traitees: 1, terminees: 1, reussies: 0, partielles: 1, enEchec: 0, simulees: 0, sansCible: 0,
    erreurs: 1, messagesEnvoyes: 2, messagesEnEchec: 0, simulations: 1,
  });
});

test('#25 : envoi de bout en bout par la tâche planifiée (envoyeur interne simulé), campagne close ensuite', async () => {
  process.env.ELITEJOB_SECRET_JETONS = 's'.repeat(40);
  process.env.ELITEJOB_URL_PUBLIQUE = 'https://elitejob.example';
  try {
    await db.query(`update campagnes_activation set statut = 'annulee' where statut = 'validee'`);
    const admin = (await db.query<{ id: string }>(
      `insert into utilisateurs_plateforme (email, nom) values ('admin-bout-en-bout@example.test', 'Admin') returning id`)).rows[0].id;
    const c = (await db.query<{ id: string }>(
      `insert into campagnes_activation (segment, canal, sujet, message)
       values ('sans_palier', 'interne', 'Bonjour', 'Découvrez la certification Elite Job.') returning id`)).rows[0].id;
    await db.query(`select fn_valider_campagne($1, $2)`, [c, admin]);
    index += 1;
    const cible = await insererCandidat(db, index);
    const envois: { candidat: string; message: string }[] = [];
    const issues: string[] = [];
    const { executerCampagne } = await import('../agents/marketing/agent-25-activation');
    const bilan = await envoyerCampagnesValidees({
      executer: (id) => executerCampagne(id, {
        cibles: async () => [{ candidatId: cible, email: 'x@example.test', telephone: '+22500000000' }],
        noter: async () => true,
        noterIssue: async (_c, _id, issue) => { issues.push(issue); },
        interne: { envoyer: async (candidat, _sujet, message) => { envois.push({ candidat, message }); return 'depose'; } },
        cloturer: cloturerCampagneActivation,
      }),
    });
    assert.equal(bilan.terminees, 1);
    assert.equal(bilan.reussies, 1);
    assert.equal(bilan.messagesEnvoyes, 1);
    assert.equal(envois.length, 1);
    assert.equal(envois[0].candidat, cible);
    assert.match(envois[0].message, /Découvrez la certification Elite Job\.[\s\S]*desabonnement/);
    assert.deepEqual(issues, ['livree']);
    const statut = (await db.query<{ statut: string; envoyes: number }>('select statut, envoyes from campagnes_activation where id = $1', [c])).rows[0];
    assert.deepEqual(statut, { statut: 'envoyee', envoyes: 1 });
    assert.deepEqual(await campagnesAEnvoyer(), [], 'une campagne envoyée ne repart jamais');
  } finally {
    delete process.env.ELITEJOB_SECRET_JETONS;
    delete process.env.ELITEJOB_URL_PUBLIQUE;
  }
});
