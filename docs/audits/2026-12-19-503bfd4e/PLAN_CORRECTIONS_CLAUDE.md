# Elite Job • Plan de correction proposé à Claude

**Version de départ** — [503bfd4e](https://github.com/johannp10-sys/elitejob/commit/503bfd4e8c5a49d4a3b77b93ed421b1e3c91d828) · 19 décembre 2026 · [Dossier des audits](README.md)

**Première démonstration attendue** — Partir de deux comptes neufs en recette. Une entreprise fait vérifier ses pièces, publie une offre et retrouve le profil anonyme d’un candidat éligible. Le recruteur révèle ce profil, se reconnecte et retrouve ses coordonnées sans deuxième débit. Documenter chaque étape qui exige encore une intervention manuelle.

Les références C1 à E3 renvoient aux rubriques du [rapport technique et aux lignes de code](EliteJob_Audit_503bfd4e.md). Les numéros 01 à 07 renvoient à la [fiche de recette des interfaces](EliteJob_Recette_Interfaces_503bfd4e.md). Ces deux listes couvrent des niveaux différents du même parcours.

## 1. Premier lot • Inscription, justificatifs et visibilité

| Réf. | Correction proposée | Preuve attendue |
| --- | --- | --- |
| E1 | Rendre les CGU applicables accessibles par pays, rôle et version. Prévoir en recette une version clairement fictive. Afficher une explication si aucune version n’est disponible. | Les deux formulaires restent bloqués avec un motif compréhensible si la version manque. Quand elle est publiée, le lien s’ouvre et la bonne version est enregistrée après acceptation. |
| C1 | Relier la confirmation SMS déjà présente au parcours candidat et afficher son état. Distinguer l’adresse électronique et le téléphone. | Un code expiré est refusé. Une confirmation valide fait passer le niveau 1 à la lecture des pièces. |
| C2 | Rattacher les études et expériences déclarées à la version du CV examinée. Les transmettre à l’orchestrateur même si la pièce arrive plus tard. | Rejouer un dossier conforme, un dossier contradictoire et un dossier incomplet. Une déclaration absente reste indéterminée. |
| V1 | Utiliser la même règle de recalcul à la validation des pièces et à la confirmation du paiement. Respecter l’ordre des niveaux, le plafond payé et les suspensions. | Avec les mêmes données éligibles, les deux ordres donnent Or validé et un profil visible. Une confirmation de paiement répétée produit une seule fourniture. |
| V2 | Relier l’analyse qui crée le profil au dossier candidat. Maintenir le diagnostic gratuit sans enregistrement. | Sans insertion manuelle, une offre compatible remonte le profil. Une offre incompatible ou un niveau suspendu reste exclu selon les règles du projet. |

**Conseil d’exécution** — Commencer par deux tests de parcours avec les mêmes données fictives. Dans le premier, valider les pièces avant le règlement. Dans le second, confirmer le règlement avant la dernière pièce. Comparer le niveau payé, le niveau validé, la visibilité et le résultat de recherche. Réutiliser le même test après reconnexion.

## 2. Deuxième lot • Entreprise et accès aux profils

- [ ] **R1** — Rendre explicites le dépôt RCCM et IFU, le contrôle du registre, le pays de facturation, le règlement et l’autorisation de publier. Si une étape reste manuelle, afficher son responsable et son état. Tester une entreprise neuve, le refus de publier avant validation et la publication après validation.
- [ ] **R2** — Renvoyer le total indépendamment de la page affichée. Ajouter pagination, recherche et accès direct aux profils déjà acquis. Vérifier 50, 51, 101 et 150 profils. À 101 révélations sur 150, contrôler que les 101 restent consultables et que 49 droits restent disponibles. Rouvrir le premier sans nouvelle consommation.
- [ ] **V3** — Identifier le moteur de classement réellement utilisé, expliquer les deux scores et tracer les replis. Comparer les résultats sur les mêmes profils fictifs annotés avant de changer le modèle.
- [ ] **R3 et S3** — Distinguer recherche par offre, consultation du vivier et révélation de coordonnées. Préserver la référence de l’offre au passage par la connexion. Si la mise en relation reste à l’initiative de l’employeur, adapter le libellé du bouton public.

## 3. Troisième lot • Analyse multi-CV et gestion des interruptions

| Réf. | Intervention | Cas à rejouer |
| --- | --- | --- |
| M1 | Créer analyse et commande ensemble ou conserver un brouillon récupérable. | Pays tarifaire manquant, puis régularisé. Le nouvel essai produit une seule commande payable. |
| M2, M3 | Attribuer un numéro stable à chaque CV. Lire sur le serveur les positions manquantes. Réserver la position avant l’appel IA et compter les résultats effectivement enregistrés. | Interrompre les CV 1 et 7 d’un lot de 12. Reprendre ces deux positions, envoyer deux fois la même position et obtenir 12 résultats distincts sans traitement en double. |
| M4 | Maintenir une commande active par analyse et traiter explicitement les confirmations tardives. | Simuler le retour d’une ancienne commande après remplacement. Vérifier livraison unique ou dossier de rapprochement visible. Le cas initial a été observé en SQL. |
| I2 | Propager l’annulation lorsque possible. Conserver la capacité occupée tant que le travail se poursuit et ignorer les écritures tardives déjà traitées. | Avec une concurrence fixée à un, une expiration suivie d’une reprise ne produit aucune seconde livraison. |
| I3 | Réduire les données envoyées pour les CV externes, encadrer leur utilisation et tracer la suppression, y compris en échec ou abandon. | Tester avec des fichiers fictifs identifiables. Vérifier les suppressions, les échecs signalés et la reprise de la purge avant emploi de CV réels. |

Après le lot de 12, simuler 500 fichiers avec un moteur fictif. Relever les positions manquantes, les doublons, le nombre d’appels, les délais et les coûts simulés. Ne déduire aucune capacité de production de ce seul essai.

## 4. Quatrième lot • Services payés et récupération

- [ ] **S1** — Pour chaque produit achetable, afficher l’état du traitement et un accès persistant au résultat. Tant que la restitution manque, rendre le produit indisponible dans l’interface et à la commande. Pour un pack, retrouver les trois documents depuis une nouvelle session.
- [ ] **S2** — Renvoyer la simulation d’entretien du candidat en cours depuis le serveur. Fermer l’onglet après la première réponse, puis reprendre sur un second appareil sans rachat.
- [ ] **S4** — Séparer les commentaires privés à relire des avis publics. Affecter un responsable et tracer la décision. Conserver le brouillon en cas d’échec de l’envoi.
- [ ] **F2** — Enregistrer la référence nécessaire à la vérification du paiement chez le prestataire testé. Simuler notification perdue, répétée et tardive. Vérifier une seule livraison. Le constat initial porte sur l’essai PayDunya indiqué en DT-044. Le même contrôle s’appliquera au prestataire finalement retenu.
- [ ] **F3** — Distinguer réservation et consommation d’un avoir. Tester panier abandonné, reprise, expiration et paiement tardif. L’avoir de 500 F CFA doit avoir une seule destination vérifiable.

## 5. Avant le pilote • Administration et exploitation

- [ ] **E2** — Conserver les vérifications serveur et la double authentification déjà présentes dans la version auditée. En fin de développement, vérifier les rôles, l’état actif, l’authentification et la configuration sur l’environnement de recette. Comparer les migrations et le stockage au dépôt.
- [ ] **E3** — Identifier les pays réellement prêts. Vérifier la publication des FAQ et des textes approuvés, les sources d’offres autorisées, la vérification périodique des entreprises, les notifications et désabonnements, les statistiques, les alertes et la restauration.
- [ ] **I1** — Décrire ce qui est priorisé quand le seuil IA est atteint. Tester aussi l’indisponibilité de la supervision. Si un plafond strict est retenu, réserver les coûts estimés avant les appels et rapprocher les consommations réelles.

## Corrections d’interface à mener en parallèle

| Ordre | Périmètre | Critère de réception |
| --- | --- | --- |
| 01 à 03 | Console, forfait recruteur et messages d’erreur | Indicateurs distincts, libellés français, quota lisible, texte préservé après erreur 503, premier champ invalide signalé. |
| 04 et 05 | Navigation, reprise de tâche et accueils | Les 40 titres restent visibles après clic. Au retour de connexion, le service demandé s’ouvre. L’état du compte détermine l’action principale. |
| 06 et 07 | Comparaison, réglages, contrastes et clavier | Sur mobile, chaque résultat multi-CV garde son contexte. La modification d’un tarif ou d’un modèle est explicite. Vérifier les contrastes, le focus et les dix onglets. |

S’appuyer sur les [captures et maquettes](EliteJob_Audit_Interfaces_503bfd4e.pdf) et les [mesures des 40 clics](MESURES_NAVIGATION.csv). La règle expérimentale est un point de départ. Tester aussi un changement de taille de fenêtre et un retour depuis une connexion.

## Arbitrages à soumettre au fondateur

Les recommandations ci-dessous laissent ouvertes les décisions commerciales et les règles de gestion. Poursuivre les lots indépendants pendant leur examen.

| Sujet | Proposition à examiner |
| --- | --- |
| C3 • Niveau Diamant | Prévoir un réexamen en cas de lecture erronée avant tout rejet irréversible. Faire confirmer la règle applicable par pays. |
| R3, S3 • Promesse au recruteur et au candidat | Faire préciser la portée de l’accès illimité, de l’API et du signalement d’intérêt pour une offre. Conserver l’anonymat prévu avant révélation. |
| F1 • Tarification multi-CV | Comparer la remise sur tout le lot et un prix progressif. La grille locale passe de 100 000 à 80 800 F CFA entre 100 et 101 CV. Présenter les seuils de 5, 20, 50 et 100 CV et l’impact sur la marge avant toute modification. |
| R1, F2, F3 • Paiement | Confirmer le moment de facturation de la certification entreprise, le prestataire et la durée de réservation des avoirs. |
| I1, I3 • Coût et conservation | Décider du plafond IA, des exceptions et des délais de conservation et de purge des CV externes. |

## Compte rendu attendu pour chaque lot

| Lot | Réalisé et commit | Vérifié et preuve | Bloqué et motif | Restant |
| --- | --- | --- | --- | --- |
| 1 · Candidat | À renseigner | — | — | — |
| 2 · Recruteur | À renseigner | — | — | — |
| 3 · Multi-CV | À renseigner | — | — | — |
| 4 · Livraison et paiement | À renseigner | — | — | — |
| 5 · Pilotage et exploitation | À renseigner | — | — | — |
| Interfaces · 01 à 07 | À renseigner | — | — | — |

Pour chaque correction, indiquer la référence du constat, le test qui reproduit le problème, son résultat après correction, les contrôles de régression et les limites de la preuve. Joindre des captures anonymisées pour les écrans modifiés. Séparer les résultats locaux des résultats de recette et signaler les interventions manuelles.

Le guide de l’[archive technique](EliteJob_Controles_503bfd4e.zip) explique comment rejouer les contrôles. Un script terminé sans erreur peut avoir reproduit l’anomalie attendue. Le critère métier et les preuves associées déterminent la validation.
