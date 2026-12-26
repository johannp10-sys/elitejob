# À faire avant la mise en production

> Demandes de Patrick du 25/12/2026, notées à côté du plan. Rien ne passe en production tant qu'une ligne reste ouverte. Suivi visible par Patrick : feuille « Elite Job – à faire avant la mise en production » ; les deux sont mises à jour ensemble.

## Liste

**Connexion**

- [ ] 1. Accès du super-administrateur par `elitejob.online/admin` — Claude
- [ ] 2. Empreinte biométrique (la 2FA est déjà codée) — Claude
- [ ] 3. Codes de secours à usage unique — Claude
- [ ] 4. Limite des tentatives de connexion en échec — Claude
- [ ] 5. « Rester connecté 30 jours » et liste des appareils — Claude
- [ ] 6. Récupération du compte si l'email est perdu — Claude
- [ ] 7. Code et lien de confirmation du candidat : plus en clair — Claude

**Sécurité**

- [ ] 8. Protéger l'IA contre les ordres cachés dans un document — Claude
- [ ] 9. Détecter le texte invisible dans un CV — Claude
- [ ] 10. Limites par adresse IP et sur l'IA gratuite — Claude
- [ ] 11. Suppression des pièces après 2 ans — Claude
- [ ] 12. Test : impossible d'ouvrir le dossier d'un autre — Claude
- [ ] 13. Audit de sécurité complet, puis corrections — Claude

**Journal**

- [ ] 14. Journal d'activité et Agent #28 — Claude
- [ ] 15. Adresse IP vérifiée, changements notés — Claude
- [ ] 16. Filigrane et code QR sur les profils — Claude

**Bonus**

- [ ] 17. Bonus de certification pour un candidat — Claude
- [ ] 18. Affichage 0 FCFA avec le montant réel barré — Claude
- [ ] 19. Bonus pour un recruteur : certification et abonnement — Claude
- [ ] 20. Type du bonus : cadeau ou évaluation — Claude
- [ ] 21. Préproduction et base de démonstration en ligne — Claude
- [ ] 22. Les deux parcours joués de bout en bout à 0 FCFA — Claude

**Visiteurs**

- [ ] 23. Assistant de discussion pour les visiteurs — Claude
- [ ] 24. Fiches d'aide à valider — Patrick

**Décisions**

- [ ] 25. Migrations 45, 46 et 47 : accord d'envoi — Patrick (45 et 46 corrigées le 25/12/2026, DT-064 : à relire, puis accord d'envoi)
- [ ] 26. Liste des métiers et diplômes à relire — Patrick
- [ ] 27. Recours humain sur un rejet définitif — Patrick
- [ ] 28. Devis Verifdiploma et Smile ID — Patrick

**Ouverture**

- [ ] 29. Comptes Meta (WhatsApp), Brevo et PayDunya — Patrick
- [ ] 30. CGU à valider, puis publiées — Patrick
- [ ] 31. Supabase : passer à l'offre payante — Patrick
- [ ] 32. Activer sa 2FA et son empreinte sur `/admin` — Patrick
- [ ] 33. Relier `elitejob.online` à la nouvelle plateforme — Claude

**Contre-audit ChatGPT Astra (25/12/2026)**

- [x] 34. Bloquant : double paiement de la certification d'entreprise — Claude (corrigé et testé, DT-064 ; en service seulement après l'envoi des migrations 45 et 46)
- [x] 35. Bloquant : entreprise certifiée sans preuve de l'IFU — Claude (corrigé et testé, DT-064 puis DT-067 ; en service seulement après l'envoi des migrations 45 et 46)
- [x] 36. Identité du recruteur validée après un changement de nom — Claude (corrigé et testé, DT-064 ; en service seulement après l'envoi des migrations 45 et 46)
- [x] 37. Diplômes abandonnés ou en cours comptés comme obtenus — Claude (corrigé et testé, DT-064 puis DT-067 ; en service seulement après l'envoi des migrations 45 et 46)

**Certification des entreprises (25/12/2026, DT-065)**

- [ ] 38. Essayer depuis le serveur les sites officiels des cinq pays, dont la recherche par numéro RCCM de l'OHADA et les impôts (Niger), l'annuaire IDU (Côte d'Ivoire) et le fichier national RCCM (Burkina Faso) — Claude
- [ ] 39. Migration 48 (`20261225040000`, DT-066) : relecture et accord d'envoi, avec les 45, 46 et 47 — Patrick

# Détail des règles

## Contre-audit ChatGPT Astra : constats rejoués (corrections en attente de l'accord de Patrick)

Source : `docs/audits/2026-12-25-05596de4/` sur la branche `codex/controle-agents-2026-12-20` (commit `6fe0fab`), version auditée `05596de4`. Rejoué le 25/12/2026 sur `6ead703`, dans une copie séparée.

| N° | Rejeu | Correction prévue |
|---|---|---|
| 34 | Confirmé, dans les deux ordres : 2 paiements, 49 800 F, 0 anomalie, 0 avoir. Le palier candidat, lui, donne bien un avoir. Le rapport d'exécution DT-062 (limite 2) était faux pour la certification d'entreprise | `fn_confirmer_paiement` : décision sérialisée par entreprise ; second encaissement = une anomalie et un avoir ; ouverture refusée si une autre commande de certification a déjà une page ouverte. Vérifier aussi abonnement et révélation |
| 35 | Confirmé : « trouvé » sans nom ni activité donne « actif ». Le numéro doit déjà figurer sur la page ; nom différent et activité fausse sont bien refusés | Numéro et dénomination lus et concordants exigés, tous deux présents sur la page ; activité inconnue = en attente, sauf site connu pour ne jamais l'afficher (réglage par service officiel) |
| 36 | Confirmé en base : nom changé, puis réponse tardive de l'ancien nom, identité vérifiée | La décision porte la version du nom et du dépôt examinés ; dépassée = nouvelle lecture |
| 37 | Confirmé, 5 cas faux sur 7. Aucune fonction de l'application ne s'en sert encore | Statut par diplôme : obtenu, en cours, prévu, interrompu, incertain ; seul « obtenu » compte |


## Connexion des comptes et accès du super-administrateur (lot 1)

> Exigence de Patrick du 25/12/2026 : le super-administrateur se connecte par une adresse comme `elitejob.online/admin`.

1. **Adresse `/admin`** : elle ouvre la console existante (`web/console.html`) ; l'ancienne adresse `/console.html` n'est plus servie. Aucun lien vers elle dans les pages publiques, page non indexée. L'adresse n'est pas une protection : elle se devine.
2. **Protection de `/admin`** : code par email puis application d'authentification, 5 essais, session de 2 heures (déjà codés) ; à ajouter : limite par adresse IP, alerte email à chaque connexion et à chaque série d'échecs, codes de secours à usage unique en cas de perte du téléphone. Application d'authentification activée dès la mise en ligne, avant toute annonce de l'adresse.
   - **Empreinte biométrique** (exigence de Patrick du 25/12/2026 : « authentification 2FA ou empreinte biométrique ») : clé d'accès WebAuthn, empreinte ou visage vérifiés par l'appareil. L'empreinte ne quitte jamais l'appareil ; la base ne garde que la clé publique (une table, migration à soumettre). Elle remplace les deux codes ; l'email et l'application d'authentification restent le second chemin. Vérification de l'utilisateur exigée, défi à usage unique, domaine contrôlé.
   - Au moins deux appareils enregistrés pour le super-administrateur ; ajout ou retrait d'un appareil seulement après une double vérification, avec alerte email. La double vérification est obligatoire pour toute l'équipe : aucun accès à la console sans elle.
3. **Équipe** : même adresse, chacun ne voit que ce que ses droits permettent ; seul le super-administrateur gère l'équipe et les prix.
4. **Candidats et recruteurs** : pas de mot de passe (code par email). « Rester connecté 30 jours sur cet appareil », décoché par défaut ; liste des appareils et déconnexion à distance (sessions suivies en base). Jamais pour la console.
5. **Nouveau code demandé** pour changer d'email ou de téléphone et pour révéler un candidat, même sur un appareil mémorisé.
6. **Email perdu** : code sur le WhatsApp déjà confirmé ; sinon pièce d'identité contrôlée par l'équipe. Ancien email prévenu, action notée au journal.
7. **Code non reçu par email** : second envoi possible par WhatsApp, une fois le compte Meta ouvert.

**Limite des tentatives de connexion en échec** (exigence de Patrick du 25/12/2026)

Déjà codé : 5 essais par code, 5 codes par heure et par compte, 5 essais sur le code de l'application (console, migration 45). Manquent : un total par jour, le comptage par adresse IP, un message clair, et une protection contre le blocage d'un compte par un tiers.

| Situation | Candidat et recruteur | Console |
|---|---|---|
| 5 échecs sur un compte depuis la même adresse IP | Attente de 15 minutes, puis 1 heure, puis 24 heures en cas de récidive | Attente de 1 heure, puis 24 heures |
| Échecs sur un compte en 24 heures, toutes adresses | 20 : aucun nouvel appareil accepté pendant 24 heures | 10 : codes refusés pendant 24 heures ; empreinte et code de secours restent possibles |
| 30 échecs en 1 heure depuis une même adresse IP, tous comptes | Adresse bloquée 1 heure | Adresse bloquée 24 heures |

- Un appareil mémorisé n'est jamais bloqué par les échecs d'un autre : un tiers ne peut pas fermer le compte d'un client. La limite de 5 codes par heure est comptée par compte et par adresse IP, avec un plafond de 20 codes par jour et par compte.
- Seuls les échecs comptent par adresse IP : sur mobile et en cybercafé, beaucoup de clients partagent la même.
- L'essai est compté avant la vérification : des essais simultanés ne passent pas à côté.
- Message : nombre d'essais restants, puis durée d'attente ; il ne dit jamais si l'adresse email a un compte.
- Titulaire prévenu par email au premier blocage du jour ; blocage noté au journal (#28) ; série sur la console : alerte immédiate au super-administrateur.
- Déblocage depuis la console, avec motif noté. Seuils réglables en console par le super-administrateur, jamais désactivables.

**Secrets jamais en clair, toujours vérifiés par le serveur** (exigence de Patrick du 25/12/2026)

La règle vaut pour tout ce qui ouvre un accès : codes, liens, clés, jetons de session, codes de secours, et un mot de passe s'il y en avait un jour.

| Élément | État au 25/12/2026 |
|---|---|
| Codes de connexion (candidat, recruteur, console) | Conforme : empreinte HMAC en base, vérifiée par le serveur |
| Code du téléphone et nouvel email du recruteur | Conforme : empreinte seule |
| Clé de l'application d'authentification | Conforme : chiffrée (AES-256-GCM) |
| Sessions | Conforme : jeton signé, contrôlé à chaque appel |
| **Code du téléphone et du WhatsApp du candidat** | **Défaut : en clair dans `verifications_contact.valeur`** |
| **Lien de confirmation de l'email du candidat** | **Défaut : jeton en clair dans la même colonne** |
| **Compteur d'essais du code du candidat** (`incrementerTentativesVerification`) | **Défaut : lecture puis écriture séparées ; des essais simultanés peuvent dépasser 5** |
| Envois simulés (développement) | À corriger : le code est écrit dans les logs ; interdit hors tests, même si `NODE_ENV` est mal réglé |

**Deuxième correctif du lot 1** (après la protection contre les documents piégés) : empreinte HMAC à la place du code et du lien, essai compté par une seule fonction de la base avant la vérification, comparaison à temps constant, code de 6 chiffres au lieu de 5. Migration à soumettre ; la table est vide, aucune reprise de données.

- Le navigateur ne vérifie jamais un secret ; il contrôle seulement la forme (6 chiffres) et envoie au serveur.
- HTTPS obligatoire, HSTS ; aucun code ni jeton dans une adresse enregistrée par les logs.
- Codes de secours : empreinte seule, montrés une fois.
- Si un mot de passe était ajouté un jour : Argon2id avec un sel par compte, jamais lisible ni renvoyé, même par l'équipe.

Contrôle : après chaque parcours, un test cherche dans toute la base et dans les logs les codes et liens envoyés, et ne doit en trouver aucun ; 200 essais simultanés, 5 examinés au plus.

Contrôle : `/admin` ouvre la console et `/console.html` répond « introuvable » ; un candidat, un recruteur ou un visiteur n'y obtient rien ; chaque seuil du tableau est atteint puis dépassé, y compris par 200 essais simultanés ; le client sur son appareil mémorisé entre pendant qu'un tiers est bloqué ; un appareil déconnecté à distance perd l'accès aussitôt ; un code de secours ne sert qu'une fois. Empreinte : appareil inconnu, défi rejoué, autre domaine et appareil retiré sont refusés ; aucune donnée biométrique en base ; essai réel sur un téléphone Android et un ordinateur.

## Bonus de certification offert par l'administrateur (lot 3)

> Règle de Patrick du 25/12/2026 : l'administrateur recherche un candidat sur son tableau de bord et lui offre un bonus pour un type de certification. Le bonus apparaît sur le tableau de bord du candidat, qui reçoit aussi un email. Un candidat certifié Bronze qui souhaite passer Argent peut utiliser ce bonus. (Remplace la première version, où l'administrateur lançait lui-même la vérification.)

Aujourd'hui : la base sait enregistrer un service offert (`fn_admin_offrir_service` : super-administrateur seul, motif obligatoire, journalisé), mais sans écran, sans bonus en attente et sans ouvrir le niveau. On part de cette fonction.

1. **Administrateur** : recherche du candidat (nom, email, téléphone), fiche avec niveau payé et niveau validé, bouton « Offrir un bonus », type de certification (Bronze, Argent, Or, Diamant), motif obligatoire, date de fin (12 mois proposés).
2. **Candidat, tableau de bord** : carte « Certification Argent », montant réel barré puis **0 FCFA** (règle de Patrick du 25/12/2026), mention « Bonus offert », date de fin, bouton « Utiliser mon bonus ». Montant barré = ce que ce candidat paierait sans le bonus, lu dans la grille au moment de l'affichage : prix entier sans certification, différence s'il a déjà un niveau. Même affichage sur la page de paiement et dans l'email. Lecteur d'écran : « 0 FCFA au lieu de… ». **Prix affiché** (règle de Patrick du 25/12/2026) : le montant réel barré, puis « 0 FCFA ». Le montant réel est ce que ce candidat aurait payé : prix du niveau moins le niveau déjà payé, lu dans la grille de son pays au moment de l'affichage. Même affichage dans l'email, la liste des niveaux et le récapitulatif avant utilisation. Un lecteur d'écran annonce « au lieu de … ».
3. **Candidat, email** : envoyé à l'attribution, avec le lien vers son espace ; rappel avant la fin de validité. Le bonus reste visible si l'email échoue.
4. **Utilisation** : décidée par le candidat seul. Elle ouvre le niveau à 0 F, puis il dépose ses pièces ; contrôles et refus identiques à ceux d'un candidat payant.
5. **Page de paiement** : si le candidat s'apprête à payer un niveau pour lequel il a un bonus, le bonus lui est proposé d'abord.
6. **Règles du bonus** : personnel, un seul usage, pour le niveau indiqué ; ni argent, ni avoir, ni remboursement. Refusé si le candidat a déjà ce niveau ou un niveau supérieur. L'administrateur peut le retirer tant qu'il n'est pas utilisé.
7. **Hypothèses retenues** : pour un candidat sans certification, un bonus Argent couvre aussi le Bronze, comme l'achat d'Argent ; une fois utilisé, le niveau compte comme payé et le candidat règle la différence pour monter encore.
8. **Droit** `certification.offrir` : super-administrateur, puis les membres qu'il désigne, avec un plafond mensuel par membre.
9. **Comptabilité** : 0 F encaissé, valeur égale au montant barré le jour de l'utilisation, à part dans « services offerts » ; suivi des bonus donnés, utilisés, expirés.
10. **Trace** au journal (#28) : attribution, email, utilisation, retrait. Jamais visible du recruteur.

Migration à soumettre. Contrôle : candidat Bronze avec bonus Argent, passage à Argent sans paiement ; second usage refusé, même par 20 clics simultanés ; bonus d'un autre candidat, expiré ou retiré refusé ; mauvaise pièce toujours refusée ; membre sans le droit refusé ; recettes inchangées ; affichage aux 4 largeurs.

## Bonus pour des investisseurs, des amis ou d'autres invités

> Précision de Patrick du 25/12/2026 : le bonus est nécessaire pour faire évaluer la plateforme par des investisseurs qui veulent vérifier le parcours candidat ou recruteur, ou pour l'offrir à des amis.

1. **Deux façons d'évaluer** : essai libre sur la base de démonstration séparée (décision du 10/12/2026, `supabase/demo/`), avec des données inventées et des pièces fictives fournies ; parcours réel avec un bonus sur la plateforme ouverte.
2. **Côté recruteur** : même bonus pour la certification d'entreprise et pour un abonnement (niveau et durée choisis par l'administrateur, quota de révélations compris), affiché à 0 FCFA avec le montant réel barré, et annoncé par email. Contrôles identiques : la certification exige toujours un vrai IFU, donc un investisseur sans entreprise immatriculée fait ce parcours sur la base de démonstration.
   - **Parcours candidat à vérifier** : inscription, bonus, dépôt des pièces, certification, profil visible, offres recommandées.
   - **Parcours recruteur à vérifier** : inscription, bonus, certification d'entreprise, recherche à filtres, profils anonymes, révélation, offre publiée.
   - Contrôle : les deux parcours joués de bout en bout à 0 FCFA avant toute invitation, sur ordinateur et sur téléphone.
3. **Type choisi à l'attribution** : « Cadeau » (ami, partenaire : vrai compte, visible et compté comme les autres, bonus à part des recettes) ou « Évaluation » (investisseur, testeur). **Comptes d'évaluation marqués** : exclus de la CVthèque réelle, des recommandations et de tous les chiffres d'activité ; date de fin, puis suppression des pièces.
4. **Chiffres montrés à un investisseur** : bonus et essais toujours séparés des clients payants et des recettes ; export daté depuis la console.
5. **Étiquette « Démonstration »** visible sur chaque page de la base de démonstration.
6. **Condition** : une préproduction en ligne. À avancer juste après le lot 3 si Patrick l'accepte (l'ordre du plan ne bouge qu'avec son accord).
