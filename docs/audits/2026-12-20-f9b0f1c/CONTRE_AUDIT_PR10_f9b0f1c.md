# Elite Job — contre-audit de la PR n° 10

20 décembre 2026 · [Version f9b0f1c](https://github.com/johannp10-sys/elitejob/pull/10) · base 47e3e1f3

**Avis proposé à Johann Patrick — suspendre la fusion.** Deux défauts affectent la fiabilité des données et du suivi des campagnes. Deux autres gênent la consultation des messages. Les quatre sont reproduits en local. La base en ligne contient déjà les migrations 40 et 41. Ne pas les rejouer.

## 1. Corrections demandées à Claude

### Priorité haute — le résultat du CV précédent peut remplacer le profil courant

Dans la migration 20261220060000, lignes 85 à 108, la fonction fn_enregistrer_analyse_cv écrit le profil et la séniorité sans condition de version. L’orchestrateur n° 23 contrôle le CV courant pour la comparaison des pièces, après cette écriture.

**Reproduction locale SQL** — Sur un candidat fictif, appeler fn_enregistrer_cv_certification pour A puis B dans deux transactions successives. Terminer l’analyse B puis A avec fn_enregistrer_analyse_cv, en indiquant le secteur B puis A, un score de 60 et deux listes de déclarations vides. Résultat observé après les deux écritures, fn_cv_certification_courant indique B, tandis que profils_candidats.secteurs vaut [A]. L’ordre d’arrivée des résultats a été imposé au niveau SQL. La fréquence de cette situation en ligne reste inconnue.

**Correction** — Identifier chaque dépôt par une version. Sérialiser le changement de version et la validation du résultat sur le même candidat. Vérifier cette version dans la transaction avant toute écriture du profil, du score, des déclarations, de la séniorité ou du statut. Retourner une issue explicite pour une analyse dépassée. Prévoir une migration supplémentaire et conserver la compatibilité avec le code actuellement déployé.

**Test de sortie** — Retarder A, terminer B et débloquer A. Vérifier que les données de B restent intactes et que les pièces sont comparées à B. Refaire avec deux dépôts sur le même chemin et un échec de B.

### Priorité haute — campagne annoncée envoyée après échec total

Dans src/agents/marketing/agent-25-activation/index.ts, lignes 150 à 180 et 202 à 220, le traitement clôture la campagne et incrémente le compteur des campagnes envoyées même en présence d’échecs individuels.

**Reproduction locale** — Un profil fictif à 30 points, une campagne interne validée, un seul destinataire. Injecter dans executerCampagne un envoyeur interne qui lève une erreur, puis appeler envoyerCampagnesValidees.

| Observation | Résultat |
|---|---|
| Bilan de la tâche | 1 campagne envoyée, 0 échec, 0 message envoyé |
| État en base | envoyee, 0 envoyé, 1 échec |
| Passage suivant de la tâche | 0 campagne reprise |
| Campagne distincte avec le canal interne opérationnel | 1 message envoyé |

Le test existant qui permet une sollicitation ultérieure reste valide. Une nouvelle campagne et la reprise de celle qui vient d’échouer sont deux parcours différents.

**Correction** — Distinguer campagne traitée, envoi réussi, partiel, échec et simulation. Remonter les erreurs par destinataire au bilan global. Reprendre uniquement les destinataires en échec avec une limite de tentatives et sans doubler les succès. Documenter le comportement au-delà de 500 cibles.

**Test de sortie** — Couvrir 0/1, 1/2 et 2/2 succès, une simulation, un second passage et un lot de 501 cibles. Vérifier l’accord entre bilan de la tâche, messages réellement inscrits et statut en base.

### Priorité moyenne — le premier clic referme le message

Dans web/espace-candidat.js, lignes 693 à 718, chargerMessages reconstruit toute la liste après la confirmation de lecture. Le texte redevient masqué. Un second clic sur le message lu le laisse ouvert.

**Correction et test** — Actualiser la ligne et le compteur sur place ou restaurer les identifiants ouverts. Vérifier après réponse serveur que le texte reste visible, que le bouton indique « Masquer », que le focus est conservé et que le compteur baisse une seule fois.

### Priorité moyenne — les anciens messages deviennent inaccessibles

Avec 51 messages non lus, le badge affiche 51 et la liste en présente 50. Aucun contrôle ne donne accès au dernier. La fonction fn_messages_candidat compte tous les non-lus mais limite le résultat. Le client lireMessagesCandidat demande 50 par défaut.

**Correction et test** — Ajouter « Charger les messages précédents » avec un curseur stable sur la date et l’identifiant, côté SQL, API et interface. Tester 51 et 201 messages, plusieurs dates identiques, l’arrivée d’un message entre deux pages et la lecture jusqu’à zéro sans doublons.

## 2. Contrôles exécutés

- Les 47 fichiers modifiés ont été rapprochés de leurs empreintes Git. Vérification des types et lint réussis. Suite locale Node avec tsx, 574 réussites, aucun échec ni test ignoré. Les essais indépendants ci-dessus complètent la suite.
- Les 41 migrations ont été exécutées dans PostgreSQL local via PGlite. Données fictives, réseau extérieur bloqué dans le banc de test des agents, réponses IA simulées. Pour isoler les cas suivants, le téléphone et le niveau 1 ont été validés dans la base de test.
- Interface candidat sous Chromium avec serveur de recette local. Même compte, 51 messages synthétiques, corps de 250 caractères sans espaces. À chaque taille, ouverture d’un nouveau message, attente de la réponse puis réouverture du premier message déjà lu.

| Écran | Non-lus avant / après | Lignes | Corps visibles après confirmation / réouverture |
|---|---|---|---|
| 320 × 720 | 51 / 50 | 50 | 0 / 1 |
| 390 × 844 | 50 / 49 | 50 | 0 / 1 |
| 768 × 1024 | 49 / 48 | 50 | 0 / 1 |
| 1440 × 900 | 48 / 47 | 50 | 0 / 1 |

Aucun débordement horizontal du document sur ces quatre tailles. Les espaces recruteur et superadmin n’ont pas fait l’objet d’une nouvelle recette visuelle complète dans cette contre-vérification.

| Point | Résultat vérifié |
|---|---|
| A1 | Téléphone non vérifié, CV en attente de pièce. Après validation de test, adresse e-mail fictive absente de la requête d’analyse. La suppression de toute donnée personnelle reste à contrôler. |
| A2 | CV illisible, niveaux 2 et 3 en attente. Le cas des résultats en ordre inversé reste à corriger. |
| A3 | Réponse IA incomplète, profil précédent conservé et nouvelle analyse en attente. L’atomicité seule ne protège pas contre une réponse tardive. |
| A4 | Score IA de 140 rejeté. Repli sur la formule à 91 dans le scénario local. |
| A5 | Recommandation interne délivrée une fois en deux passages. Échecs de campagne et affichage à corriger. |
| A6 | Les réponses de dépôt distinguent attente de pièce, CV analysé, illisible et attente d’analyse. |
| Agent 5 | Suite du dépôt réussie pour le déclenchement après niveau 3, le stockage et le cas de panne. Recherche web réelle non validée. |
| Agent 11 | Filtrage des offres et limite de trois tentatives couverts par la suite. Déduplication confirmée en local sur deux appels successifs. |
| Agent 25 | Une campagne interne validée fonctionne en local. L’échec total révèle le défaut de bilan décrit ci-dessus. |

## 3. Supabase hébergé — lecture seule

41 migrations enregistrées. Les migrations 20261220060000 et 20261220070000 n’ont pas de texte SQL archivé dans le registre. Les cinq tables attendues existent avec RLS active, cv_certification, messages_internes, sollicitations_issues, presences_employeurs et recommandations_offres.

Comparaison du catalogue pg_proc avec les migrations du dépôt pour les 17 noms concernés, soit 18 signatures en incluant l’ancienne clôture à trois arguments. Droit EXECUTE constaté sur 0/18 pour anon, 0/18 pour authenticated et 18/18 pour service_role.

Deux différences textuelles isolées, les fins de ligne de l’ancienne clôture et un commentaire sur la séniorité dans fn_enregistrer_analyse_cv. Après suppression des retours chariot et de cette ligne de commentaire, l’empreinte agrégée des noms et corps triés par nom en collation C, nombre d’arguments et corps est identique des deux côtés, f925eb7f2917c60e86df559a89538fbf. Cette comparaison porte sur les corps des fonctions. Elle ne certifie pas chaque instruction des deux fichiers ni toutes les politiques d’accès.

## 4. Conditions de validation

1. Ajouter les tests de régression ci-dessus, constater leur échec sur f9b0f1c puis leur réussite sur le correctif. Rejouer la suite existante.
2. Rejouer la migration corrective sur une copie déjà à 41 migrations. Vérifier la compatibilité avec main et contrôler à nouveau les droits.
3. Avant lancement, produire les journaux de deux passages planifiés des agents 11 et 25, une preuve de recherche de l’agent 5 et une recette de bout en bout avec DeepSeek et FedaPay en environnement de test. Aucun paiement ni appel réel à ces fournisseurs n’a été réalisé ici.

Aucune fusion, modification du code distant ou écriture de données sur Supabase pendant ce contrôle. Rapport déposé séparément sur la branche d’audit.
