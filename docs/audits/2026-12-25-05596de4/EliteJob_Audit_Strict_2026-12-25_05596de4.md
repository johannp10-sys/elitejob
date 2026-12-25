# Elite Job — Audit indépendant du 25 décembre 2026

**Avis à Johann Patrick et à Claude — suspendre la fusion du code et l’ouverture commerciale.** Une double facturation simulée et deux décisions de vérification erronées sont reproductibles. Le rapprochement des diplômes présente aussi des erreurs avant son raccordement à la recherche.

## Périmètre vérifié

| Version GitHub | État contrôlé |
|---|---|
| [main](https://github.com/johannp10-sys/elitejob/commit/47e3e1f32da615787e574a4f46b721ba354bf524) | Dernière fusion n° 7. La PR n° 10 reste ouverte. |
| [PR n° 10, f00d8c56](https://github.com/johannp10-sys/elitejob/commit/f00d8c56f96b4b99237a0764c06da0dcde98b993) | 18 commits et 85 fichiers de différence avec main. Les 616 tests ont réussi après récupération des données de démo manquantes dans la copie locale et reprise du test CGU. |
| [Branche de corrections, 05596de4](https://github.com/johannp10-sys/elitejob/commit/05596de40659a12995542020f8119d2a4600ac24) | 31 commits supplémentaires, 49 au total et 154 fichiers de différence avec main. C’est la version de référence du présent rapport. |
| Tests de cette branche | 673 cas réussis en cumul. Le lancement groupé a compté 664 réussites et un fichier interrompu sans détail exploitable. Les 9 tests de paiement.test.ts ont réussi lors de la reprise isolée. La cause de cette interruption reste indéterminée. |
| Contrôles statiques | TypeScript et ESLint réussis sur les sources de l’application. Les scripts de contrôle ajoutés localement sont séparés du produit. |

Fichiers applicatifs, migrations et données de test récupérés via GitHub aux versions indiquées, avec vérification des empreintes Git des fichiers téléchargés. Node 24, dépendances installées à partir du verrou npm. PostgreSQL local via PGlite et navigateur Chromium. Les scénarios complémentaires utilisent des données synthétiques. Ces contrôles portent sur le dépôt. Ils ne valident pas l’état de Supabase hébergé, les clés de production ni les prestataires en ligne.

## 1. Bloquant — paiement de deux commandes pour la même certification

**Reproduit sur la branche du 25.** Un recruteur fictif ouvre deux commandes distinctes de certification pour la même entreprise avant de régler la première. Les deux routes de paiement répondent HTTP 200. Les deux jetons sont distincts. Les deux notifications du simulateur PayDunya sont traitées par la véritable logique applicative.

| Mesure locale | Observation |
|---|---|
| Première commande | reussi, 24 900 XOF |
| Seconde commande | reussi, 24 900 XOF |
| Total enregistré pour le même service | 49 800 XOF |
| Anomalies de paiement | 0 |
| Avoirs émis | 0 |

Aucun argent réel n’a circulé. Le test C7 couvre deux pages d’une **même** commande. Le test de certification de la ligne 242 couvre une page ouverte **après** un règlement. Aucun des deux ne couvre deux commandes déjà ouvertes.

**Correction demandée.** Dans la migration 45, fn_refus_paiement_commande vérifie l’état avant ouverture. fn_confirmer_paiement compare les jetons dans la même commande. Lors de la confirmation, sérialiser la décision par entreprise et par droit à certification. Rendre explicite la période de certification afin de préserver une future recertification payante. Enregistrer le second encaissement, une seule anomalie et un seul avoir du montant réellement encaissé selon la règle du projet. Une notification répétée ne doit jamais ajouter un second avoir.

**Test à ajouter** dans src/test-support/corrections-audit-2026-12-25.test.ts avec ses fonctions existantes. Le scénario ci-dessous conserve l’hypothèse de deux pages déjà émises. Si le second départ est désormais interdit, conserver aussi un test qui prépare deux pages historiques.

```ts
test('Deux commandes de certification déjà ouvertes pour la même entreprise', async () => {
  const e = await recruteur('audit25@test.local');
  const ouvrir = async () => {
    const commandeId = await commanderEntreprise(e.entrepriseId, { produit: 'certif_entreprise' });
    const r = await appel('recruteur', e.recruteurId, 'payer', { commandeId });
    assert.equal(r.statut, 200);
    return jetonDe(r.corps.urlPaiement);
  };
  const a = await ouvrir();
  const b = await ouvrir();
  assert.notEqual(a, b);
  await encaisser(a);
  await encaisser(b);
  await encaisser(b);
  const avoirs = await db.query<{montant: string}>(
    'select montant from avoirs where entreprise_id=$1', [e.entrepriseId]);
  assert.deepEqual(avoirs.rows.map(x => Number(x.montant)), [24900]);
});
```

Essai observé avec une notification par commande. La troisième notification du test proposé contrôle en plus la répétition. Inverser l’ordre, puis vérifier la simultanéité sur PostgreSQL avec deux connexions indépendantes.

## 2. Bloquant — la réponse fiscale « inconnue » devient « actif »

**Reproduit.** Dans src/agents/verification/agent-6-certif-recruteur/ifu-en-ligne.ts, lignes 155 à 165, toute valeur différente de false finit par être interprétée comme active si les contrôles précédents passent. Le contrat du prompt verification-ifu prévoit pourtant une valeur null quand la page ne dit rien.

Avec la structure fictive Bits Genius et une fiche simulée affichant le numéro attendu et « Autre Société », la chaîne certifierStructure a produit les résultats suivants.

| Réponse IA simulée | Décision observée |
|---|---|
| trouve vrai, autres champs absents | certifiee, actif |
| trouve vrai, numéro correct, dénomination et activité nulles | certifiee, actif |
| activité explicitement fausse | a_corriger, desactive |
| activité vraie et autre dénomination explicitement retournée | a_corriger |

**Correction demandée.** Valider le schéma de réponse, la correspondance du numéro et de la dénomination, puis exiger une preuve positive avant de déclarer un statut fiscal actif. Une donnée manquante ou une réponse incertaine doit laisser le dossier en attente. Séparer contrôle documentaire, immatriculation au registre et activité fiscale vérifiée. Examiner également la règle de la ligne 121 sur le registre. Une immatriculation au RCCM ne prouve pas à elle seule l’activité fiscale. La branche sans_service reste une décision métier distincte à expliciter dans l’interface.

**Test de sortie.** Dans certif-recruteur.test.ts, reprendre le faux formulaire SERVICES_BF et la fiche « 00012345X Autre Société ». Simuler successivement les quatre lignes ci-dessus. Aucune des deux premières ne doit donner une certification automatique. Refaire avec une fiche complète et concordante qui doit passer.

## 3. Priorité haute — résultat d’identité appliqué après changement de nom

**Reproduit au niveau SQL en ordonnant les événements.** La route src/api/espaces.ts lit le nom et les prénoms avant l’analyse. La fonction verifierEtEnregistrerPieceResponsable attend la lecture, puis transmet uniquement l’identifiant et un booléen. Dans la migration 43, fn_enregistrer_identite_recruteur ne compare pas les données examinées aux données actuelles.

Sur le compte fictif « Test », la modification du nom en « Nouveau » laisse identite_verifiee à faux. La réponse positive tardive correspondant au premier nom passe ensuite « Nouveau » à vrai sans nouvelle lecture. La fréquence réelle est inconnue. L’essai isole l’ordre des écritures en base, sans appel à une IA réelle.

**Correction demandée.** Conserver la version de l’identité et du dépôt examinés. N’appliquer la décision qu’en cas de concordance atomique. Un résultat dépassé doit demander une nouvelle lecture. Tester également un retour tardif négatif après une validation plus récente, et la succession A → B → A.

## 4. Priorité haute avant T2 — diplômes non obtenus reconnus comme acquis

La migration 46 contient fn_texte_diplome et fn_diplome_reconnu. La fonction trouve des intitulés, mais certains contextes changent le sens.

| Texte soumis localement | Résultat actuel | Résultat attendu pour le diplôme obtenu |
|---|---|---|
| Master 2 abandonné | master_2 | Aucun master acquis |
| Master 2 interrompu en 2024 | master_2 | À clarifier |
| Titulaire du BTS, préparation du Master 2 | master_2 | BTS |
| Licence en informatique, Master 2 prévu en 2028 | master_2 | Licence |
| Licence obtenue en 2024 - Master en cours | Aucun | Licence |
| Licence obtenue en 2024 ; Master 2 en cours | Licence | Licence |
| Master 2 non obtenu | Aucun | Aucun |

**Correction demandée.** Séparer les formations, rattacher le statut à chaque diplôme et distinguer obtenu, en cours, prévu, interrompu et incertain. Conserver les segments d’origine. Tester les variantes de ponctuation, les dates futures et les équivalents anglais. Ne pas utiliser le rang seul comme preuve d’obtention. Ce défaut est établi dans la fonction de référence, sans preuve d’un classement erroné en production.

## 5. Condition d’ouverture — téléphone et dépendances externes

L’appel local de envoyeurCodeTelephoneParDefaut avec NODE_ENV=production échoue explicitement avec « Envoi du code par WhatsApp non configuré (Meta) ». Le fichier fournisseurs/index.ts lève cette erreur sans instancier de client Meta. La vérification du responsable exige son téléphone. Le parcours neuf ne peut donc pas être validé avec le fournisseur par défaut de cette version.

Claude doit raccorder l’adaptateur Meta, vérifier l’envoi et la réception sur des comptes pilotes et distinguer une panne fournisseur d’un mauvais code. Pour DeepSeek, le client désactive la réflexion et attend une clé serveur. Pour PayDunya, la recette locale utilise des réponses fictives. Exiger avant ouverture des preuves en environnement de test pour les deux, et des preuves d’exécution planifiée pour les agents 11 et 25. Le plan d’ouverture reconnaît aussi que plusieurs traitements IA de documents restent à renforcer. Ne pas transmettre de données de candidats réels pendant ces essais.

## 6. Contrôles positifs et limites

| Contrôle | Résultat constaté |
|---|---|
| CV | Une analyse tardive est écartée, y compris après un nouveau dépôt au même chemin. |
| Campagnes | Résultats distincts en cas d’échec, de succès partiel ou de simulation. Reprise du destinataire en échec et passage de 500 à 501 cibles testés. |
| Messagerie | En navigateur, le message reste ouvert, le bouton garde le focus après lecture, le compteur baisse et la page suivante affiche le 51e message. La suite vérifie aussi 201 messages de même date. |
| Console | Les tests de limite à cinq essais et de remise à zéro lors d’une nouvelle connexion passent. |
| Profils | Les tests du refus de révélation pour les entreprises non certifiées passent, de même que l’unicité de l’IFU par pays. Cette protection dépend de la fiabilité de la certification elle-même. |
| T1 | 146 métiers, 119 compétences, 28 intitulés de diplômes, 25 langues et 21 certificats comptés en base locale. Le filtre accountant renvoie 4 métiers. |

**Interface.** 16 chargements sur la version 05596de4, avec comptes de recette. Candidat, recruteur non certifié, recruteur Or et console superadmin aux largeurs 320, 390, 768 et 1 440 pixels. Aucun dépassement horizontal du document ni erreur de page ou de ressource HTTP relevée sur le dernier passage. Les essais interactifs ont ciblé la messagerie et la recherche des métiers. La création réelle des comptes, l’ensemble des boutons, l’accessibilité complète, les caméras physiques et les prestataires restent hors de cette validation.

**Base.** Rejeu des migrations 1 à 41 puis introduction de comptes fictifs et de deux CV. Application des migrations 42 à 47. Les deux CV reçoivent les versions 1 et 2. Sur le schéma public local à 47 migrations, les 78 tables ordinaires ont la sécurité par ligne activée. Sur 258 fonctions dont le nom commence par fn, les rôles locaux anon et authenticated ont chacun 0 droit d’exécution, service_role en a 258. Ces mesures ne constituent pas un audit exhaustif des autorisations de l’API. La simultanéité sur des connexions PostgreSQL distinctes reste à contrôler.

**Écart de déploiement.** Le dépôt annonce 44 migrations en ligne au 22 décembre et indique que les migrations du 25 sont en attente. Ces mentions proviennent de CLAUDE.md. Aucun changement ni lecture de la base hébergée pendant cet audit GitHub. Comparer le registre distant aux fichiers avant toute application, en tenant compte des trois numéros renommés le 22. La migration 45 installe les protections de paiement et d’accès. Les migrations 46 et 47 créent et alimentent les listes. Une collision entre IFU déjà certifiés peut arrêter la création de l’index unique. Faire un état préalable et préparer la restauration sur copie.

**Portée du produit.** Les listes T1 existent. Le plan d’ouverture classe encore la CVthèque structurée, la recherche à filtres, les évolutions des offres et du matching, le journal d’activité et la préproduction dans les travaux à mener. Aucune estimation en pourcentage ne se déduit du nombre de tests.

## 7. Ordre de reprise proposé à Claude

1. Reproduire le double règlement sur commandes différentes et bloquer la double consommation du même droit. Produire le rapprochement comptable après correction.
2. Corriger la décision fiscale et la conservation d’une identité devenue obsolète. Tester les réponses partielles et les modifications de profil pendant le traitement.
3. Ajouter les cas de diplômes à la suite T1 avant d’utiliser les rangs en recherche et en matching.
4. Brancher WhatsApp, vérifier les parcours réels avec comptes pilotes et les paiements en mode test. Contrôler les migrations sur une copie de la base et vérifier la compatibilité du code à chaque étape.
5. Fournir un lancement complet reproductible en intégration continue sur le commit soumis, les tests supplémentaires, et une démonstration des parcours corrigés. La branche du 25 contient déjà la PR n° 10. Comparer directement le candidat final avec main et éviter de déployer une version intermédiaire par inadvertance.

**Décision de contrôle.** Fusion fonctionnelle et ouverture déconseillées en l’état. Seule la documentation d’audit est publiée. Aucun changement sur main, sur la branche de Claude ou sur la base hébergée.
