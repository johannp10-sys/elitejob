# Elite Job · Contrôle des agents et suivi d’exécution

**20 décembre 2026 · Responsable du développement — Claude · Contrôle — ChatGPT**

**Décision proposée à Johann Patrick** — Corriger la gestion des versions du CV et l’ordre des vérifications avant d’utiliser les résultats pour certifier ou classer de vrais candidats. Les agents ont été exécutés en local. L’efficacité des modèles et le fonctionnement des services hébergés restent à établir.

## 1. Plan et état des travaux

| Étape | État | Preuve ou prochaine action |
|---|---|---|
| 1. Identifier la version contrôlée | Vérifié | [Branche principale au commit 47e3e1f3](https://github.com/johannp10-sys/elitejob/commit/47e3e1f32da615787e574a4f46b721ba354bf524), fusion n° 7. 39 migrations rejouées en mémoire. |
| 2. Vérifier les accès en ligne | Bloqué | L’accès AWS demande une authentification. Le projet Elite Job n’apparaît pas dans l’accès Supabase disponible. Aucune clé DeepSeek dans cet environnement. Aucun constat sur la configuration réelle du serveur. |
| 3. Exécuter la suite et examiner ses limites | Vérifié | 527 tests réussis, 0 échec, 0 ignoré. Les traces de la suite seule ne montrent aucune exécution de fonction nommée dans les dossiers n° 23 et n° 19 consentements. Les deux ont donc été exécutés séparément. |
| 4. Contrôler les parcours et les pannes | Réalisé et vérifié en local | 36 scénarios métier enregistrés, deux exécutions concordantes. 29 routes IA testées séparément. Six écarts reproduits. |
| 5. Décrire les corrections et les contrôles à refaire | Livré | Consignes ci-dessous et archive de reproduction. Aucun changement apporté au dépôt ou aux services hébergés. |
| 6. Rejouer après corrections et valider en ligne | Restant | Claude corrige. Contrôler le prochain commit, puis les journaux de recette et les résultats obtenus avec des comptes fictifs. |

**Lecture du bilan.** Une tâche IA configurée, un agent exécuté et un service livré au client correspondent à trois preuves différentes. Aucun taux global de disponibilité ne peut être déduit des 527 tests.

## 2. Six corrections à transmettre à Claude

Les priorités proposées tiennent compte du risque pour le candidat et du risque d’erreur côté recruteur. Les références A1 à A6 sont celles du script de vérification joint.

### A1 · Priorité immédiate — Le CV part avant la validation de la pièce

- **Cas reproduit.** Le candidat test avait accepté la clause IA. Téléphone non vérifié, puis téléphone marqué vérifié avec une pièce illisible. Dans les deux cas, le niveau 1 reste en attente et le n° 8a prépare néanmoins l’appel IA sur le CV. Le texte intercepté contient le courriel fictif du CV. Aucune transmission externe. Sans consentement, la demande est bien bloquée.
- **Cause.** Dans le parcours de certification, le [niveau 1](https://github.com/johannp10-sys/elitejob/blob/47e3e1f32da615787e574a4f46b721ba354bf524/src/agents/certification/agent-1-identite/niveau1.ts#L17) impose l’ordre de lecture. Après ce contrôle, [le n° 23 relance séparément le CV](https://github.com/johannp10-sys/elitejob/blob/47e3e1f32da615787e574a4f46b721ba354bf524/src/agents/certification/agent-23-orchestrateur/index.ts#L155) dès que le fichier est présent.
- **Correction et recette.** Appliquer la règle à toutes les lectures IA du CV dans un dossier de certification tant que la pièce n’est pas conforme. Conserver un parcours indépendant pour le diagnostic gratuit demandé isolément. Tester qu’aucun appel CV ne part dans les deux cas, puis qu’une pièce conforme débloque la lecture. Retirer les coordonnées du texte envoyé à l’extraction de compétences quand elles sont inutiles.
- **Preuves** — `telephoneNonVerifie`, `pieceNonConcluante`, `refusCGU`.

### A2 · Priorité immédiate — Deux niveaux validés avec l’ancien CV

- **Cas reproduit.** Le CV A déclare un diplôme et un emploi. Un CV B différent est présenté avec les justificatifs de A. L’IA simulée déclare B illisible. Les niveaux 2 et 3 sont tout de même enregistrés comme validés. La dernière déclaration reste celle de A. Le palier global reste bloqué tant que le niveau 1 manque.
- **Cause.** [Le n° 23](https://github.com/johannp10-sys/elitejob/blob/47e3e1f32da615787e574a4f46b721ba354bf524/src/agents/certification/agent-23-orchestrateur/index.ts#L165) relit les dernières déclarations disponibles sans les comparer au chemin du CV déposé. La base mémorise déjà cette information.
- **Correction et recette.** Associer chaque contrôle à la version du CV concernée. Si un nouveau CV est joint et que sa lecture échoue, garder ses pièces en attente, sans sanction et sans valider contre A. Reprendre dès que B est exploitable. Maintenir le cas d’une pièce déposée seule pour le CV courant.
- **Preuve** — `remplacementIllisible`.

### A3 · Priorité immédiate — Un profil Or disparaît des recommandations

- **Cas reproduit.** Sur la même offre, un profil Or avec Excel et Comptabilité est recommandé. La réponse fictive `{"lisible":true,"confiance":0.1}` remplace ses secteurs et compétences par des listes vides. Le score du profil passe de **69 à 30**. Le palier Or reste acquis, mais le préfiltre SQL écarte le profil. La recommandation passe de **1 à 0**.
- **Cause.** [La règle de lecture du n° 8a](https://github.com/johannp10-sys/elitejob/blob/47e3e1f32da615787e574a4f46b721ba354bf524/src/agents/analyse-cv/agent-8a-extraction/index.ts#L150) vérifie uniquement la présence d’un booléen de lisibilité. Le [n° 8 écrit ensuite le profil](https://github.com/johannp10-sys/elitejob/blob/47e3e1f32da615787e574a4f46b721ba354bf524/src/agents/analyse-cv/agent-8-analyse-cv/index.ts#L87).
- **Correction et recette.** Vérifier la structure complète, distinguer les champs absents des listes explicitement vides et refuser une confiance insuffisante si elle est fournie. En cas d’échec, essayer le modèle supérieur si prévu, puis garder le dernier profil valide. Synchroniser les écritures du profil, de la séniorité et des déclarations. Tester sans perte de données, y compris si une écriture échoue.
- **Preuves** — `recommandationApresN1Simule`, `profilOrIncomplet`, `recommandationApresIncomplet`.

### A4 · Priorité haute — Un score invalide donne la note maximale

- **Cas reproduit.** Avec le classement IA activé pour le test, un score fictif de 140 devient **100/100** dans la recommandation après un seul appel. Sur un lot multi-CV, 140 laisse bien le dossier en attente.
- **Correction et recette.** Dans le [scoreur du n° 10](https://github.com/johannp10-sys/elitejob/blob/47e3e1f32da615787e574a4f46b721ba354bf524/src/agents/matching/agent-10-matching/scoreur-deepseek.ts#L16), contrôler les bornes avant acceptation. Tester −1, 0, 100, 101, 140, valeur absente et texte. En cas de réponse invalide, demander une seconde lecture si la route le prévoit, puis revenir à la formule avec motif.
- **Preuves** — `recommandationScoreAberrant`, `lotScoreAberrant`, `scoreSansCle`.

### A5 · Priorité haute — Une simulation augmente les compteurs d’envoi

- **Cas reproduit.** Une campagne interne fictive du n° 25, validée dans la base locale, enregistre 1 envoi, 0 échec et une sollicitation. Le [canal interne du n° 16](https://github.com/johannp10-sys/elitejob/blob/47e3e1f32da615787e574a4f46b721ba354bf524/src/agents/communication/agent-16-notification/messagerie.ts) écrit seulement dans la console. Le n° 11, appelé deux fois pour la même offre, répète la notification simulée. Une sollicitation enregistrée peut écarter la personne des relances pendant 14 jours.
- **Correction et recette.** Distinguer les envois simulés, échoués et déposés dans la boîte du destinataire. Tant que le canal est indisponible, ne pas compter un envoi ni bloquer la prochaine relance utile. Dédupliquer les recommandations par candidat et offre. Tester la consultation du message depuis le compte candidat.
- **Preuves** — `campagne`, `offreInterne`. Aucun SMS, e-mail ou message réel envoyé.

### A6 · Priorité haute — Impossible de savoir si le CV seul a été analysé

- **Cas reproduit.** Hors correction ouverte, le dépôt du CV seul renvoie HTTP 200, une liste de niveaux vide et le même palier dans deux situations distinctes, avec lecture réussie et avec IA absente. [L’écran de dépôt](https://github.com/johannp10-sys/elitejob/blob/47e3e1f32da615787e574a4f46b721ba354bf524/web/depot-pieces.js#L361) confirme la réception sans renseigner l’issue de l’analyse.
- **Correction et recette.** Faire remonter le statut du CV du n° 23 à l’API puis à l’écran. Distinguer reçu, analysé, illisible et en attente. Afficher l’action attendue et le statut d’une éventuelle reprise. Tester avec et sans clé, puis avec un CV illisible.
- **Preuves** — `sansCleCV`, `relecture`, `refusCGU`. Réponses HTTP observées en local, affichage examiné dans le code.

## 3. Contrôle par famille d’agents

| Agents | Résultat observé | Ce qui reste à démontrer |
|---|---|---|
| 1, 1a, 2, 3, 4 et 23 · Certification | Dépôt PDF via les gestionnaires HTTP. Niveaux et paliers lus en SQL. Le n° 4 attend le niveau 1 puis vérifie l’identité avant le contenu. A1 et A2 reproduits. | Lecture réelle des images et SMS. Le test positif aval utilise un niveau 1 déclaré valide en base de test. |
| 5 et 6 · Entreprises | Société locale certifiée reconnue. Sans source externe, autre société non vérifiée. Refus du fournisseur lors de la lecture du RCCM, dossier en attente. | Vérification officielle de l’IFU, couverture par pays, preuve du déclenchement du n° 5 après le n° 3. |
| 7 · Commentaires | Courriel de test bloqué localement sans appel IA. En cas de panne, un commentaire ordinaire attend la validation. | Pertinence du filtrage auprès du fournisseur. |
| 8, 8a, 8b et 9 · CV | Extraction du texte PDF contrôlée par marqueur. Profil, score, déclarations enregistrés. A3 reproduit. Diagnostic testé dans la suite. | Qualité sur des profils annotés et des documents variés. |
| 8 · Analyse multi-CV | Trois fichiers distincts. Un double envoi écarté, une panne et une note invalide gardées en attente. Après reprise, trois résultats, aucun fichier restant en mémoire. Courriel fictif masqué avant le modèle. | Suppression effective dans le stockage hébergé, purge planifiée, délais et coût réels. |
| 10, 11 et 12 · Recommandations | Formule par défaut, 91 sur ce cas. Avec IA simulée, 83. Sans clé, retour à 91 avec motif. Or payé sans niveau 1 insuffisant pour apparaître. A3, A4 et A5. | Comparer les classements à des jugements humains. Vérifier le déclenchement automatique du n° 11. |
| 13 et 14 · Assistance | Base issue des migrations sans fiche validée. Deux demandes sans réponse, deux questions enregistrées, aucun appel IA. | Publier ou vérifier les fiches en recette et contrôler les réponses pour chaque public. |
| 15, 26a, 26b · Rédaction et préparation d’entretien | Rédaction et simulation refusées sans achat. Conseil fictif rendu avec accord. Sans accord, aucun appel. | Qualité des documents, contenu des conseils et livraison après achat en recette. |
| 16 et 25 · Communication et activation | A5 reproduit sur le canal interne. | Dépôt réel dans la boîte, accusés d’envoi et traitement des erreurs chez les fournisseurs. |
| 17 · Paiement | Commande multi-CV, confirmation SQL fictive, service débloqué. | Agrégateur à choisir. Aucun flux d’argent réel. |
| 18, 20, 21 et 22 · Supervision, base et IA | Le tableau de bord lit les 127 événements du journal du test. Contrôle des routes et des pannes ci-dessous. | Coûts, charges et journaux hébergés. |
| 19 · Consentements et juridique | Accord de non-remboursement passé de faux à vrai. Sans texte juridique importé en base locale, aucune réponse inventée. | Présence des textes, alimentation et déclenchement réels. |
| 24 · Collecte | Sur un flux RSS synthétique, une offre insérée. Au passage suivant, doublon reconnu sans second appel IA. Deux sources initiales à vérifier dans les migrations. | Déclenchement du planificateur, sites autorisés et nouvelles offres publiées sur le serveur. |

Les fonctions des n° 5, 11 et 25 ont été appelées directement dans ce contrôle. La recherche dans le code applicatif examiné n’a pas identifié d’appel automatique à ces trois fonctions. Un déclencheur externe reste possible. Le n° 24 dispose d’un script de lancement. Sa planification effective reste à observer.

## 4. Routage, mesures et limites

- Les 29 routes de la base locale sont actives. 23 utilisent Flash en premier, 6 utilisent Pro. Une réponse volontairement peu sûre entraîne 11 passages à Pro et 18 mises en attente avec la règle générique. Les règles propres à chaque métier peuvent changer ce comportement, comme dans A3 et A4.
- Une réponse HTTP 401 simulée laisse les 29 tâches indisponibles. Aucune route locale n’a de modèle de secours configuré. Sur `analyse-cv`, une erreur 503 provoque trois tentatives puis une mise en attente. Le changement de modèle sur réponse insuffisante est distinct de la reprise sur panne.
- Le tableau local compte 127 événements du routeur pour 126 requêtes HTTP interceptées. Trois tentatives HTTP peuvent appartenir à un seul événement. Une clé absente peut créer un événement sans requête. Les défauts ont été injectés volontairement. Ces compteurs ne mesurent ni la facture DeepSeek ni la fiabilité en production.
- La suite du dépôt comprend également un essai de 500 CV avec un moteur fictif, 49 doubles envois écartés et 23 pannes simulées. Ce résultat ne donne aucune mesure de débit avec le fournisseur.
- Les tests ont utilisé les modules TypeScript et le SQL du dépôt, PGlite en mémoire, un adaptateur de requêtes et des fichiers synthétiques. Les accès au stockage et au réseau ont été remplacés localement. L’entreprise de test est préconfigurée comme certifiée. Le téléphone, le niveau 1 et le paiement sont préparés explicitement pour isoler les étapes aval. Aucune utilisation de données réelles de candidat.

## 5. Condition de clôture

1. Claude ajoute des tests de non-régression A1 à A6 et corrige les six écarts. Vérifier le résultat sur le commit livré, en conservant les 527 tests existants.
2. Sur une recette reliée au fournisseur, faire traiter des profils fictifs annotés, vérifier la décision attendue pour chacun, les délais et les coûts. Rapprocher chaque opération de son enregistrement, du résultat affiché et des traces du fournisseur. Exclure les contenus personnels et les secrets des journaux transmis.
3. Contrôler une session planifiée de collecte, une recommandation effectivement reçue, une campagne comptée après livraison et une purge du stockage. Distinguer les tests avec l’agrégateur choisi lorsqu’il sera disponible.
4. Actualiser chaque ligne du suivi sur présentation des résultats. Tant que ces vérifications manquent, le statut demeure **contrôlé en local, validation en ligne ouverte**.
