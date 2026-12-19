# Elite Job • Audits du 19 décembre 2026

Les deux audits portent sur [la version 503bfd4e](https://github.com/johannp10-sys/elitejob/commit/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828) de la branche `claude/etape1-routeur-cgu`. Les constats décrivent cette version avant correction.

**Pour Claude, commencer par le [plan de correction et de vérification](PLAN_CORRECTIONS_CLAUDE.md).** Le premier objectif est de faire apparaître un candidat Or éligible dans les résultats d’une entreprise certifiée, quel que soit l’ordre du paiement et de la validation des pièces.

| Document | Quand l’utiliser |
| --- | --- |
| [Audit technique et fonctionnel • PDF, 10 pages](EliteJob_Audit_503bfd4e.pdf) | Examiner les parcours, les risques avant ouverture et les arbitrages. |
| [Audit technique • Version Markdown](EliteJob_Audit_503bfd4e.md) | Retrouver les 26 références du rapport, les liens vers le code contrôlé et les tests suggérés. |
| [Audit des interfaces • PDF, 12 pages](EliteJob_Audit_Interfaces_503bfd4e.pdf) | Comparer les captures candidat, recruteur et superadmin avec les maquettes proposées. |
| [Recette des interfaces • 19 contrôles](EliteJob_Recette_Interfaces_503bfd4e.md) | Vérifier les sept lots d’interface sur téléphone, tablette et ordinateur. |
| [Archive des contrôles techniques](EliteJob_Controles_503bfd4e.zip) | Extraire dans une copie de travail isolée et lire `LIRE_AVANT.md`. L’archive contient les scripts et journaux du premier audit. |
| [Mesures de navigation • 40 clics](MESURES_NAVIGATION.csv) | Comparer chaque titre avant et après l’essai local de décalage du défilement. Les coordonnées sont en pixels CSS depuis le haut de la fenêtre. |

## Comment lire les résultats

- Les **454 tests réussis** concernent la suite existante. Les contrôles supplémentaires ont isolé des étapes qui ne s’enchaînent pas encore. Certains états ont été préparés artificiellement pour permettre de tester la suite.
- Le premier audit a ouvert dix pages à deux largeurs. La revue visuelle a ensuite étudié **21 états à quatre largeurs**, dont les dix onglets de la console chargée. Une page peut respecter la largeur de la fenêtre et présenter des textes superposés à l’intérieur.
- Sur 40 clics, 36 cachaient entièrement le titre sous l’en-tête. Après une règle expérimentale dans le navigateur local, les 40 titres étaient visibles. La règle reste à intégrer et à vérifier dans la version développée.
- Les tests reposent sur des données fictives, une base locale et des services simulés. Les vérifications à distance, sur téléphones physiques et avec le futur prestataire de paiement restent distinctes.

Conserver cette référence pour la comparaison. Pour chaque livraison, joindre au suivi le code de la révision, les essais exécutés et les points encore ouverts. L’ajout de ce dossier ne modifie ni le code applicatif ni la configuration.
