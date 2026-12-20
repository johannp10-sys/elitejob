import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparerCvAvecIdentite, creerLecteurCvIA, extracteurTexteNonConfigure, ExtracteurCvNonConfigureError, type LectureCv, type ReferenceCv } from './cv';
import { creerRouteurDeTest } from '../../transversal/agent-22-deepseek/routeur-de-test';
import { TacheIAEnAttenteError } from '../../transversal/agent-22-deepseek';

const REF: ReferenceCv = {
  nom: 'Ouedraogo',
  prenoms: 'Safiatou Aminata',
  nomEpoux: null,
  dateNaissance: new Date('1990-04-12T00:00:00Z'),
  email: 'safiatou@test.local',
  telephone: '+22670000000',
  numeroWhatsapp: '+22671111111',
};

const cv = (s: Partial<LectureCv> = {}): LectureCv => ({
  lisible: true,
  nomComplet: 'Safiatou OUEDRAOGO',
  email: 'Safiatou@Test.local',
  telephones: ['70 00 00 00'],
  fautes: [],
  ...s,
});

const champs = (l: LectureCv, r: ReferenceCv = REF) => comparerCvAvecIdentite(l, r).map((e) => e.champ);

test('CV cohérent : casse, accents, ordre des mots, un seul prénom acceptés', () => {
  assert.deepEqual(champs(cv()), []);
  assert.deepEqual(champs(cv({ nomComplet: 'OUÉDRAOGO Safiatou Aminata' })), []);
  assert.deepEqual(champs(cv({ nomComplet: 'Ouedraogo Aminata Safiatou' })), []);
});

test('nom : une lettre de différence, un prénom inconnu ou un premier prénom absent = incohérence', () => {
  assert.deepEqual(champs(cv({ nomComplet: 'Safiatou Ouedrago' })), ['nom']);
  assert.deepEqual(champs(cv({ nomComplet: 'Safiatou Fatimata Ouedraogo' })), ['nom']);
  assert.deepEqual(champs(cv({ nomComplet: 'Aminata Ouedraogo' })), ['nom']);
  assert.deepEqual(champs(cv({ nomComplet: undefined })), ['nom']);
});

test('nom d\'une femme mariée : la forme ne compte pas, seuls les noms comptent', () => {
  const mme: ReferenceCv = { ...REF, nomEpoux: 'Kabore' };
  assert.deepEqual(champs(cv({ nomComplet: 'Safiatou Ouedraogo épouse Kabore' }), mme), []);
  assert.deepEqual(champs(cv({ nomComplet: 'Mme Kaboré née Safiatou Ouedraogo' }), mme), []);
  assert.deepEqual(champs(cv({ nomComplet: 'Safiatou Kabore' }), mme), [], 'nom de l\'époux seul');
  assert.deepEqual(champs(cv({ nomComplet: 'Safiatou Ouedraogo épouse Kabre' }), mme), ['nom']);
});

test('date de naissance : vérifiée seulement si le CV la mentionne', () => {
  assert.deepEqual(champs(cv({ dateNaissance: undefined })), []);
  assert.deepEqual(champs(cv({ dateNaissance: new Date('1990-04-12T00:00:00Z') })), []);
  assert.deepEqual(champs(cv({ dateNaissance: new Date('1990-04-13T00:00:00Z') })), ['date_naissance']);
});

test('contact : email et téléphone doivent correspondre ; aucun contact = insuffisant', () => {
  assert.deepEqual(champs(cv({ email: undefined })), [], 'un téléphone suffit');
  assert.deepEqual(champs(cv({ telephones: [] })), [], 'un email suffit');
  assert.deepEqual(champs(cv({ email: undefined, telephones: [] })), ['contact']);
  assert.deepEqual(champs(cv({ email: 'autre@test.local' })), ['contact']);
  assert.deepEqual(champs(cv({ telephones: ['70 00 00 01'] })), ['contact']);
  assert.deepEqual(champs(cv({ telephones: ['+226 71 11 11 11'] })), [], 'WhatsApp accepté, avec indicatif');
  assert.deepEqual(champs(cv({ telephones: ['0022670000000'] })), [], 'préfixe 00');
  assert.deepEqual(champs(cv({ telephones: ['123'] })), ['contact'], 'trop court pour correspondre');
});

test('tous les écarts sont regroupés (un seul rapport)', () => {
  assert.deepEqual(
    champs(cv({ nomComplet: 'Autre Personne', email: 'x@y.z', dateNaissance: new Date('1980-01-01T00:00:00Z') })),
    ['nom', 'date_naissance', 'contact']
  );
});

// --- Lecteur IA -----------------------------------------------------------------
function depsIA(reponse: unknown) {
  return creerRouteurDeTest([reponse]);
}
const extracteur = (t: string) => ({ extraire: async () => t });

test('lecteur CV : texte extrait → DeepSeek (texte) → lecture normalisée', async () => {
  const { deps, appels } = depsIA({
    lisible: true, nomComplet: ' Safiatou Ouedraogo ', email: 'a@b.c', telephones: ['70000000', 5], dateNaissance: '1990-04-12',
    fautes: ['Accord du participe passé'],
  });
  const l = await creerLecteurCvIA('c', extracteur('Mon CV'), deps).lire({ type: 'cv', url: 'u' });
  assert.equal(l.nomComplet, 'Safiatou Ouedraogo');
  assert.deepEqual(l.telephones, ['70000000']);
  assert.equal(l.dateNaissance?.toISOString().slice(0, 10), '1990-04-12');
  assert.deepEqual(l.fautes, ['Accord du participe passé']);
  assert.equal(appels.length, 1);
});

test('lecteur CV : passe par la tâche « analyse-cv-niveau1 » du routeur, journal sans contenu', async () => {
  const { deps, taches, journal, consentementsLus } = depsIA({ lisible: true, telephones: [], fautes: [] });
  await creerLecteurCvIA('cand-9', extracteur('Mon CV secret'), deps).lire({ type: 'cv', url: 'u' });
  assert.deepEqual(taches, ['analyse-cv-niveau1']);
  assert.deepEqual(consentementsLus, ['cand-9']);
  assert.deepEqual(journal.map((j) => [j.tache, j.agent]), [['analyse-cv-niveau1', '#1']]);
  assert.ok(!JSON.stringify(journal).includes('secret'));
});

test('lecteur CV : réponse sans « lisible » → tâche en attente (jamais un CV validé par défaut)', async () => {
  const { deps } = depsIA({ nomComplet: 'X' });
  await assert.rejects(
    () => creerLecteurCvIA('c', extracteur('Mon CV'), deps).lire({ type: 'cv', url: 'u' }),
    TacheIAEnAttenteError
  );
});

test('lecteur CV : texte vide → illisible sans appel IA ; extracteur absent → erreur explicite', async () => {
  const { deps, appels } = depsIA({});
  const l = await creerLecteurCvIA('c', extracteur('   '), deps).lire({ type: 'cv', url: 'u' });
  assert.equal(l.lisible, false);
  assert.equal(appels.length, 0);
  await assert.rejects(
    () => creerLecteurCvIA('c', extracteurTexteNonConfigure, deps).lire({ type: 'cv', url: 'u' }),
    ExtracteurCvNonConfigureError
  );
});
