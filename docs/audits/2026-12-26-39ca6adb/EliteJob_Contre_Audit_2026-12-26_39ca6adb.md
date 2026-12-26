# Elite Job — Contre-audit du 26 décembre 2026

**Avis défavorable à la fusion en l’état.** Sur les cinq corrections ciblées, deux sont validées dans les scénarios locaux et trois restent partielles. Le point bloquant concerne la certification automatique d’une entreprise sur la base d’informations issues de deux fiches différentes.

## Périmètre et versions

Révision testée [39ca6adb](https://github.com/johannp10-sys/elitejob/tree/39ca6adbfa4e33d33bb8c32ee9f5ae82729fff8b) sur `claude/corrections-audit-2026-12-25`. Les PR 11, 12 et 13 ont rejoint cette branche. Au contrôle, `main` reste à `47e3e1f3`. [Comparaison avec l’audit du 25 décembre](https://github.com/johannp10-sys/elitejob/compare/05596de40659a12995542020f8119d2a4600ac24...39ca6adbfa4e33d33bb8c32ee9f5ae82729fff8b) — 50 commits, 45 fichiers modifiés, empreintes Git des fichiers récupérés vérifiées.

Recette locale sur données fictives. Aucun accès à la base de production dans ce contrôle. Les réponses IA, fiscales et de paiement sont simulées. Les résultats mesurent le comportement de l’application devant ces réponses. Ils ne permettent pas de conclure sur la fréquence des erreurs en ligne.

## 1. Certification recruteur · #35 · bloquant

Règle DT-066 retenue pour le contrôle. Le numéro et la dénomination doivent identifier la même entreprise sur la source officielle. La mention « inactif » seule est recevable. Une radiation, une dissolution ou une cessation explicite empêche la certification.

Avec une fiche cohérente, les cas actif et inactif sont acceptés. Une radiation identifiée donne `a_corriger`. Si l’IA omet la radiation, ou si le nom ou la preuve manque, le dossier reste en attente.

**Quatre certifications indues reproduites** avec une extraction IA simulée qui affirme avoir trouvé « 00012345X / Bits Genius » malgré une page contradictoire. La fonction `certifierStructure` renvoie dans chaque cas `certifiee` par `administration_fiscale`.

| Contenu de la page | Problème |
|---|---|
| 00012345X pour Autre Société et 99999999Z pour Bits Genius dans deux lignes | Deux entreprises confondues |
| Même séparation dans deux sections éloignées | La page entière sert de preuve |
| 00012345XYZ pour Bits Genius | Numéro accepté par préfixe |
| 00012345X pour Bits Genius Distribution | Dénomination acceptée par sous-chaîne |

**À corriger en premier.** Dans [ifu-en-ligne.ts](https://github.com/johannp10-sys/elitejob/blob/39ca6adbfa4e33d33bb8c32ee9f5ae82729fff8b/src/agents/verification/agent-6-certif-recruteur/ifu-en-ligne.ts#L103-L282), revoir `figureSur` (103–106), `autourDuNumero` (218–223) et le contrôle global du nom (271–282). Isoler la ligne ou la fiche de résultat, comparer le numéro complet avec limites alphanumériques et le nom complet après normalisation des seules variantes admises. Si le rattachement à une fiche unique reste incertain, garder `en_attente`. Conserver les cas positifs et les exclusions DT-066.

### Tests pour Claude

À placer après la définition de `verifierBf` dans `certif-recruteur.test.ts`. Exécutés sur une copie locale du fichier, ces trois tests échouent tous avec la valeur réelle `actif`. Ajouter aussi un test de bout en bout pour les deux sections éloignées et contrôler l’absence de certification persistée.

```ts
for (const page of [
  '<table><tr><td>00012345X</td><td>Autre Société</td><td>Actif</td></tr><tr><td>99999999Z</td><td>Bits Genius</td><td>Actif</td></tr></table>',
  '<p>00012345XYZ Bits Genius Actif</p>',
  '<p>00012345X Bits Genius Distribution Actif</p>',
]) test('preuve ambiguë ' + page, async () => {
  assert.notEqual((await verifierBf(FICHE, page)).statut, 'actif')
})
```

## 2. Diplômes · #37 · priorité haute

Les cinq cas précédents sont corrigés. Master 2 abandonné ou interrompu donne une valeur nulle. Un BTS suivi d’une préparation de Master reste un BTS. Une licence suivie d’un Master prévu ou en cours reste une licence.

Deux nouveaux cas échouent dans la fonction SQL de normalisation locale.

| Texte | Résultat | Attendu |
|---|---|---|
| BTS obtenu, candidature au Master 2 | master_2 | bts |
| Projet de Master 2 | master_2 | NULL |

Dans `supabase/migrations/20261225020000_referentiels.sql`, lignes 226–278, le statut par défaut « obtenu » couvre aussi ces intentions. Traiter candidature et projet dans le segment du diplôme concerné. Préserver les diplômes antérieurs acquis et les libellés simples. Ajouter les deux cas en tests SQL. Si la migration est déjà appliquée sur une base partagée, produire une migration corrective distincte. L’impact sur des classements réels reste à mesurer.

## 3. Conseils d’entretien · #26a · priorité moyenne

Dans `src/agents/pack-rh/agent-26a-conseils/index.ts`, lignes 32–70, 91 et 99, les listes vides, espaces, « ... » et « N/A » répété passent bien en attente. « Préparez un exemple de clôture comptable. » est accepté.

Avec le métier Comptable, sans profil et avec une question valide « Comment établissez-vous un bilan ? », chacun des conseils uniques « Aucune information disponible », « Réponse à venir », « Conseil numéro un » et « Sans objet » obtient encore `ok`. Vérifier indépendamment qu’il reste un conseil exploitable. Tester les quatre formulations et conserver le conseil court valide. En cas d’échec après les tentatives prévues, garder le dossier en attente. Le test local à une tentative ne valide pas l’escalade réelle.

## 4. Deux corrections confirmées localement

- **Paiement #34.** Trois demandes pour la même certification en attente donnent un seul jeton et une seule prestation. Pour trois pages distinctes encaissées tardivement, notifications reçues dans l’ordre 2, 3, 3, 1, 1, 2, on obtient une prestation, deux anomalies de double paiement et deux avoirs de 24 900 XOF, soit 49 800 XOF. Aucun avoir supplémentaire sur répétition. Prestataire PayDunya simulé, aucun remboursement bancaire vérifié.
- **Identité #36.** Après Test → Autre → Test, le retour obsolète de version 1 est refusé et l’identité reste non vérifiée. La version courante 4 est acceptée. Conserver ce test de retour à la valeur initiale.

## 5. Contrôles transversaux

| Contrôle | Observation |
|---|---|
| TypeScript et lint | `npm run typecheck` et `npm run lint` terminés avec code 0 |
| Suite automatisée | 745 réussites et un échec au niveau du fichier analytics. Le premier des trois tests de ce fichier était déjà réussi. Relance isolée réussie 3/3, soit 747 tests distincts réussis en cumul. Cause de l’interruption inconnue. Une exécution intégrale verte reste à fournir. |
| Migrations | 48 appliquées sur PGlite, données fictives insérées après la 41e. Les deux anciens CV A et B ont reçu les versions 1 et 2. |
| Droits locaux | RLS activée sur 78/78 tables ordinaires publiques. Sur 274 fonctions publiques fn_*, droit EXECUTE pour 0 avec anon, 0 avec authenticated et 274 avec service_role. Ce comptage ne valide pas chaque politique. |
| Retour arrière | Base jetable séparée, retour de 48 à 44 via les scripts 48 puis 45–47. Aucun écart sur 1 121 éléments comparés (fonctions fn_*, colonnes et types, index, URL officielles). Réapplication 45–48 réussie. Restauration des données métier non démontrée. |
| Interfaces | 16 chargements Chromium locaux, candidat, recruteur non vérifié, recruteur Or, superadmin, chacun en 320, 390, 768 et 1 440 px. Aucun débordement horizontal du document, erreur HTTP ou exception de page observé. Lecture, compteur et accès au 51e message contrôlés avec horodatage identique. 146 métiers, 4 résultats au filtre comptable. Couverture partielle des boutons. |

Commande de la suite initiale

```sh
NODE_ENV=test node --import tsx --test --test-concurrency=4 "src/**/*.test.ts" "web/**/*.test.mjs"
```

## 6. Conditions de validation pour Claude

1. Livrer les correctifs #35, #37 et #26a avec les tests avant et après, le SHA et les résultats. Conserver les contrôles #34 et #36.
2. Relancer la suite complète sur le même SHA. Si analytics échoue de nouveau, conserver la sortie du processus et isoler la cause.
3. Avant déploiement, comparer les versions et contenus des migrations réellement présentes sur Supabase. Les 45 et 46 ont changé depuis le précédent audit. Coordonner la signature à trois paramètres de `fn_enregistrer_identite_recruteur` et la prise en charge du marqueur `{numero}` de la 48 avec la version serveur.
4. Fournir une recette de préproduction avec traces anonymisées pour le registre officiel, DeepSeek, le prestataire de paiement retenu, Brevo et WhatsApp. Vérifier séparément l’accès superadmin côté serveur et le second facteur avant ouverture. Ces intégrations n’ont pas été validées en ligne ici.

**Décision proposée** — garder la branche en revue jusqu’à correction des écarts et présentation des preuves. Ce rapport ne modifie ni le code applicatif ni la base.
