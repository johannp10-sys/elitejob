# Elite Job — Plan de relance (15/12/2026)

> Demande du fondateur (15/12/2026) : « faut relancer le projet elite job », puis « fais une mise à jour du plan
> et tu mets tout sur GitHub ». Ce document **ne code aucun agent et ne crée rien en base** : il fixe l'état réel,
> l'architecture IA proposée et l'ordre de travail. Le plan court reste `ARCHITECTURE.md` §7 (mis à jour en même
> temps) ; ce fichier en donne le détail. Décision correspondante : DT-022 (proposée).

## 1. État réel des agents (compté dans `src/agents`, 15/12/2026)

26 numéros d'agents (#1 à #26) ; `BACKEND_SPEC.md` en liste 29 identifiants avec #1a, #8a/#8b, #26a/#26b.

| État | Nombre | Agents |
|---|---|---|
| Codés et testés | 10 | #1 (avec #1a), #2, #3, #4, #23 (certification) · #9, #10, #11, #12 (matching) · #21 (accès base) |
| Codés en partie | 4 | #16 Notification · #17 Paiement (agrégateur réel à brancher) · #19 Juridique (consentement de non-remboursement seul) · #22 DeepSeek (codé, refuse tout appel tant que la clause IA des CGU n'est pas branchée) |
| Pas commencés | 10 | #5, #6, #13, #14, #15, #18, #20, #24, #25, #26 (26a/26b) |

Soit **14 des 26 numéros touchés, dont 4 inachevés**. Les bouchons listés dans `CLAUDE.md` §0 sont toujours actifs
(OCR, scoring IA, SMS, email, filtre des commentaires #7 qui laisse tout passer).

## 1 bis. Certification des candidats (N1 à N4) — cœur du produit

Le candidat paie un palier (Bronze N1, Argent N2, Or N3, Diamant N4) ; il n'est visible des recruteurs qu'à Or ou Diamant.

| Niveau | Agent | Ce qui est vérifié | État au 15/12/2026 |
|---|---|---|---|
| Étape 0 | #1 | téléphone (code SMS 5 chiffres, 120 s), lien email, unicité | codé ; envoi SMS par Orange et email par Brevo codé le 17/12/2026 (DT-023), simulé tant que les comptes ne sont pas réglés |
| N1 Bronze | #1 + #1a | pièce d'identité (CNI recto-verso ou passeport, MRZ contrôlée), comparée à l'identité de l'inscription, puis le CV | codé et branché ; lecture IA réelle par le routeur (17/12/2026) |
| N2 Argent | #2 | diplômes : authenticité, dates et établissement croisés avec le CV | codé ; lecture IA réelle par le routeur (17/12/2026) |
| N3 Or | #3 | attestations de travail : période, entreprise, lieu ; propose le pays du tarif | codé ; lecture IA réelle par le routeur (17/12/2026) |
| N4 Diamant | #4 | casier judiciaire : identité d'abord, puis vierge exigé (DT-013, DT-014) | codé ; lecture IA réelle par le routeur (17/12/2026) |
| Pipeline | #23 | enchaîne N1 à N4, plafonne au palier payé, gère la correction (gratuite ou 1 000 F) | codé et testé |

**Ce qui manque pour une certification réelle** : (1) l'enregistrement de l'acceptation des CGU à l'inscription (version,
date, IP), que #22 lit pour lever son verrou ; ~~(2) le routeur de #22 ; (3) brancher les vérificateurs réels déjà écrits à la place des bouchons~~ (faits le 16 et le 17/12/2026) ; (4) ~~l'extracteur
PDF/Word du CV et le stockage des images~~ (faits le 17/12/2026), ~~l'écran de capture de la pièce~~ (fait le 17/12/2026, DT-024) ; ~~(5) le fournisseur SMS et email~~ (codé le 17/12/2026, comptes à ouvrir) ; (6) le
paiement réel du palier (#17 + agrégateur). La certification des **recruteurs** (#6 : RCCM, IFU, signataire) n'est pas commencée.

## 2. Routeur de modèles IA (dans l'Agent #22)

### Principe
- Chaque agent demande une **tâche** à #22 (ex. « lire une CNI », « rédiger une CGU ») ; #22 choisit le modèle.
  Aucun agent ne connaît le fournisseur. La règle DT-012 (adresses et clés d'API seulement dans #22) s'étend à Kimi.
- **Table des routes en base**, modifiable depuis la console du super-administrateur (comme la grille tarifaire) :
  tâche → modèle principal, modèle de secours, budget, réglages. Historique de chaque changement.
- **Bascule** : si le modèle principal échoue (erreur, délai, réponse invalide), #22 réessaie une fois, puis passe
  au secours. Si tout échoue, la tâche reste **en attente** : rien n'est jamais validé par défaut.
- **Journal des coûts** : chaque appel enregistre la tâche, le modèle, les jetons, le coût estimé et l'agent appelant.
- **Verrou CGU conservé** (DT-011) : tant que la clause d'analyse IA n'est pas acceptée et tracée, #22 refuse.
- **Orchestration** : l'enchaînement des agents reste dans le code (#23 le fait déjà pour la certification),
  pas dans un outil externe.

### Modèles (vérifié sur les pages officielles le 15/12/2026, prix susceptibles de changer)

| Modèle | Usage | Remarque |
|---|---|---|
| `deepseek-flash` | **par défaut**, gros volume | seul des trois à lire les images ; 0,15 $ / 0,60 $ par million de jetons (entrée / sortie) hors pointe |
| `deepseek-v4-pro` | rédaction et raisonnement | pas de lecture d'images ; 0,66 $ / 1,98 $ hors pointe |
| `kimi-k3` / `kimi-k3.1-pro` | **secours** | sortie 4 à 8 fois plus chère que Pro (prix lus chez un intermédiaire, les prix officiels n'ont pas pu être lus) ; recharge directe par WeChat ou Alipay seulement, sinon intermédiaire par carte (carte prépayée non vérifiée) |

**Heures de pointe DeepSeek** : de 01 h à 04 h et de 06 h à 10 h UTC en semaine, **prix doublés**.
Les traitements de masse (#24 sourcing, analyses en lot) se planifient hors de ces heures.

**Orchestration maison (choix du fondateur, 16/12/2026)** : #23 et le routeur de #22 pilotent les sous-agents, tous
sur `deepseek-flash` (V4.1 Flash) sauf les tâches difficiles. Idées reprises de DeepSeek Harness : sous-tâches en
parallèle avec un plafond, profondeur limitée, délai par appel, réponse en JSON vérifiée contre un schéma. L'IA n'a ni
terminal ni accès aux fichiers. **DeepSeek Harness** (alpha, sous-agents avec terminal et accès aux fichiers) n'est
pas utilisé en production ; il pourra être testé plus tard sur #24 (OCI, sans pièces sensibles).

**Routage selon la difficulté (demande du fondateur, 16/12/2026)** : chaque route porte un niveau.
- *Simple* (extraction, tri, résumé, FAQ) : Flash.
- *Moyen* (lecture de pièces, analyse de CV, score) : Flash ; si la réponse est incomplète, invalide ou donnée comme
  peu sûre, **une escalade** vers Pro (texte seulement : Pro ne lit pas les images, un document image reste sur Flash
  et part en vérification humaine si le doute persiste).
- *Difficile* (rédaction payante, simulation d'entretien, juridique, fraude douteuse) : Pro directement.
Ordre de grandeur : une analyse de CV sur Flash (environ 3 000 jetons lus, 1 000 écrits) coûte environ 0,001 $,
soit moins de 1 F CFA.

**Version gratuite** : l'API officielle de DeepSeek n'a pas d'offre gratuite (crédit prépayé). Les modèles gratuits
d'intermédiaires sont d'anciennes versions, sans garantie de disponibilité ni sur l'usage des données : **jamais pour
les données des candidats ou des recruteurs**. Le routeur accepte n'importe quel modèle dans sa table : une version
gratuite pourra servir plus tard à des tâches sans données personnelles si le fondateur le souhaite.

### Routes proposées

| Tâches | Principal | Secours |
|---|---|---|
| Lecture de pièces et documents (#1, #1a, #2, #3, #4, #6) | deepseek-flash | kimi-k3 (si sa lecture d'images est confirmée) |
| Analyse de CV et diagnostic (#8, #8a, #8b), score (#10), tri des offres (#24), chatbots (#13, #14), rapports (#16), conseils gratuits (#26a), filtre des commentaires (#7) | deepseek-flash | deepseek-v4-pro |
| Rédaction payante (#15), simulation d'entretien (#26b), textes juridiques (#19), cas douteux de fraude (#7) | deepseek-v4-pro | kimi-k3.1-pro |
| Paiement (#17), statistiques (#18), supervision (#20) | aucune IA | — |
| Marketing (#25) | sous-traitable à l'agence IA du fondateur si elle fonctionne bien ; en dernier | — |

### Changements à faire dans #22
1. Table des routes et table du journal des coûts (migration à proposer, relue avant `db push`).
2. Un client par fournisseur : DeepSeek et Kimi utilisent le même format d'API, seules l'adresse et la clé changent.
3. Appels possibles hors candidat (recruteur, plateforme, #19).
4. CGU et politique de confidentialité : nommer chaque fournisseur d'IA et son pays (DeepSeek et Moonshot/Kimi : Chine).

## 3. Agent #19 Juridique & Conformité

### Ce qu'il doit faire (DT-011, `CLAUDE.md` §4)
- Rédiger les **CGU de chaque pays** d'après le texte réel des 5 lois (CI ARTCI, SN CDP, ML APDP, BF CIL, NE HAPDP),
  avec les sources tracées (document ou adresse, date de lecture).
- Rédiger la **clause d'analyse IA et de transfert** des données vers les fournisseurs d'IA.
- Gérer les **versions des CGU** (variante pays, notification par email via #16, préavis, acceptation tacite, DT-017).
- Précision du 15/12/2026 (fondateur : « les CGU sont validées à l'inscription ») : **l'acceptation se fait à
  l'inscription**, condition de création du compte (DT-017). Ce n'est donc **pas #19 qui débloque #22** : il suffit
  d'enregistrer cette acceptation à l'inscription (table `acceptations_cgu`, voir §6 étape 1) et que #22 la lise.
- Rédiger, **dans les CGU des recruteurs**, leurs engagements sur l'usage des données des candidats (fondateur, 15/12/2026 :
  « tout ça doit être dans les CGU » ; pas de contrat séparé, conforme à DT-017).
- Répondre aux autres agents : « ce traitement est-il couvert par les CGU acceptées ? », avec les articles cités.
- Déjà codé : le consentement de non-remboursement.

**Modèles** : deepseek-flash pour lire et découper les textes de loi ; deepseek-v4-pro pour rédiger et raisonner ;
kimi-k3.1-pro en secours. **Tout texte produit est un brouillon tant qu'un juriste local ne l'a pas relu**
(DT-011 ; la décision de garder cette relecture reste en attente dans `A_VOIR_PLUS_TARD.md`, recommandation : la garder).

### Base de données dédiée (demande du fondateur, 15/12/2026 : « il intervient beaucoup, il faut préparer une petite base »)

**Où** : dans le projet Supabase d'Elite Job (`gksmswmadsuxcznapwbh`), dans un **schéma séparé `juridique`**.
Mêmes règles que le reste : RLS activé sans policy, accès uniquement par l'Agent #21 (DT-005), pays lus dans la
table `pays` (aucune liste de pays codée en dur). **Rien n'est créé avant l'accord du fondateur** ; la migration
sera proposée, relue (`ecc:database-reviewer`) et testée sur PGlite d'abord.

| Table | Contenu | Points clés |
|---|---|---|
| `juridique.sources` | un texte officiel : pays, autorité, titre, référence (ex. loi n°2008-12), version, date de publication, adresse ou fichier d'origine, date de lecture, empreinte SHA-256 du texte | une nouvelle version d'une loi = une nouvelle ligne, l'ancienne est gardée |
| `juridique.articles` | chaque article découpé : source, numéro, texte, domaine (consentement, transfert, durée de conservation, données sensibles…) | colonne de recherche plein texte en français, générée |
| `juridique.regles` | règle de conformité tirée d'un ou plusieurs articles : pays, domaine, énoncé, articles cités, statut (`proposee`, `relue_juriste`, `retiree`), relu par, relu le | seules les règles `relue_juriste` servent en production |
| `juridique.modeles_documents` | CGU (candidats et recruteurs), politique de confidentialité : type, pays, version, texte, règles et articles cités, statut (`brouillon`, `relu`, `publie`, `retire`) | une version publiée ne se modifie plus ; on en crée une nouvelle |
| *(hors schéma `juridique`)* `acceptations_cgu` | qui a accepté quelle version des CGU à l'inscription : utilisateur, version, pays, horodatage UTC, IP | **créée avec l'inscription (étape 1)**, lue par #22 ; une ligne ne se supprime pas |
| `juridique.verifications` | chaque question posée à #19 par un agent : demandeur, question, réponse, règles et articles cités, modèle utilisé, date | historique consultable dans la console |
| `juridique.recherches` | cache des recherches : requête, pays, résultats, sources avec adresse et date de lecture, date d'expiration | évite de refaire la même recherche ; une recherche expirée est refaite |

**Comment #19 interroge sa base**
1. **Recherche plein texte en français** (PostgreSQL : texte sans accents + `to_tsvector('french', …)`, index GIN).
   Suffit au départ : 5 lois, quelques centaines d'articles.
2. Les articles trouvés sont donnés à deepseek-v4-pro, qui doit **citer ses articles** ; une réponse sans citation est rejetée.
3. **Recherche par le sens (vectorielle, `pgvector`)** : plus tard, seulement si la recherche plein texte ne suffit pas.
   DeepSeek ne propose pas de modèle d'« embeddings » à notre connaissance (à vérifier) ; il faudrait un petit modèle
   séparé, ce qui ajoute un fournisseur à déclarer dans les CGU.
4. **Recherches web** (nouvelle version d'une loi, décision d'une autorité) : faites par #19 seulement sur des sites
   officiels, enregistrées dans `recherches` avec l'adresse et la date ; jamais appliquées sans relecture.

## 4. Agrégateur de paiement

Comparatif complet : `docs/comparatif-agregateurs.md` (15/12/2026).
- **InTouch en tête** : agréé BCEAO au BF, ML, TG et GB (liste au 31/01/2026), agrément annoncé au SN et en CI par la presse.
- **PayDunya en second** : 6 pays, entité agréée en CI et au SN.
- **CinetPay à éviter pour l'instant** : cyberattaque de septembre 2025, versements bloqués des mois chez certains partenaires, litige en cours.
- Aucun des trois ne publie ses frais officiels : à demander. Message aux agrégateurs : **pas encore** (fondateur, 15/12).

## 5. Pages exigées par l'audit de l'agrégateur

Brouillons dans `site-audit/` (couleurs du `DESIGN_SYSTEM.md`) : `tarifs.html` (+ `tarifs.json`, montants indicatifs à
remplacer par une lecture de `grille_tarifaire`), `cgu.html`, `mentions-legales.html`. Champs `[À COMPLÉTER]` :
informations de la société (attendue au Burkina Faso). Restent à faire : Confidentialité, Non-remboursement et avoirs,
Contact. Ces textes seront repris par l'Agent #19 et relus par un juriste.

## 6. Ordre de travail

1. **Routeur IA dans #22** (routes, bascule, journal des coûts) **et enregistrement de l'acceptation des CGU à
   l'inscription** (table des versions des CGU + table `acceptations_cgu`, dans la même transaction que la création du
   compte, DT-017). #22 vérifie cette acceptation : c'est ce qui lève son verrou, sans attendre #19.
2. **Certification réelle des candidats** : ~~brancher les vérificateurs IA déjà écrits de #1 à #4 sur le routeur~~ (fait le 17/12/2026),
   ~~URL signées Storage, extracteur PDF/Word du CV, stockage des pièces~~ (faits le 17/12/2026), ~~écran de capture~~ (fait le 17/12/2026), ~~fournisseur SMS et email~~ (codé le 17/12/2026).
3. ~~**#8 Analyse de CV** (#8a extraction, #8b diagnostic gratuit)~~ (codé le 17/12/2026, DT-025 ; route IA à pousser).
4. ~~**#7 Anti-fraude** (indispensable avant tout commentaire de recruteur livré à un candidat)~~ (filtre des commentaires codé le 17/12/2026, DT-026 ; falsifications de documents et console de relecture à faire).
5. ✅ **#6 Certification des recruteurs** (codée le 17/12/2026, DT-027 ; IFU en ligne : décision Q-010), puis ✅ #15 rédaction payante (17/12/2026, DT-028), puis ✅ #13/#14 aide en ligne (17/12/2026, DT-029), puis ✅ #26 Pack RH (17/12/2026, DT-030), puis ✅ #18 statistiques (17/12/2026, DT-031), puis ✅ #20 supervision (17/12/2026, DT-032), puis ✅ #5 présence des employeurs (17/12/2026, DT-033), puis ✅ #24 recherche d'offres (17/12/2026, DT-034 ; sources : Q-012).
6. ✅ **#19 Juridique** avec sa base `juridique` (codé le 17/12/2026, DT-035 ; reste : importer les 5 lois, relecture par un juriste), **avant la mise en ligne** (calendrier du fondateur, DT-017) : CGU par
   pays d'après les 5 lois, versions et mises à jour (engagements des recruteurs inclus dans leurs CGU), veille
   juridique, réponses aux autres agents ; relecture par un juriste local.
7. ✅ **#25 Marketing** (relances internes avec accord, codé le 17/12/2026, DT-036 ; accord à l'inscription : Q-013) ; réseaux sociaux confiés à l'agence IA du fondateur.

En parallèle, dès que le fondateur le décide : envoi du lot 2 Finance dans Supabase, adaptateur de l'agrégateur choisi.
Chaque étape : plan, tests d'abord, relecture, accord du fondateur avant tout `db push`.

## Sources (lues le 15/12/2026)
- https://api-docs.deepseek.com/quick_start/pricing
- https://www.deepseek.com/en/harness/
- https://platform.kimi.ai/docs/pricing/chat
- https://platform.kimi.ai/docs/guide/account-and-payments
- https://openrouter.ai/moonshotai/kimi-k3/pricing

## 7. Étape 1 en détail : routeur IA + acceptation des CGU (validé le 16/12/2026)

### Base (une migration, relue par le fondateur et par la relecture SQL avant tout `db push`)
1. `versions_cgu` : public (candidat ou recruteur), pays (table `pays`, vide = commune), numéro de version, empreinte
   du texte, date d'effet, clause d'analyse IA (oui/non). Une version ne se modifie jamais.
2. `acceptations_cgu` : utilisateur, version acceptée, horodatage UTC, IP, appareil. Aucune ligne ne se modifie ni
   ne se supprime.
3. `fn_creer_compte_candidat` : crée le compte et l'acceptation dans la même transaction ; refus sans acceptation de
   la version en vigueur (DT-017). Même chose ensuite pour les recruteurs.
4. `routes_ia` (tâche, niveau de difficulté, modèle principal, modèle d'escalade, modèle de secours, plafond de
   jetons, délai) et son historique, modifiables depuis la console.
5. `journal_appels_ia` : tâche, modèle, agent appelant, jetons, coût estimé, durée, résultat (ok, escalade, secours,
   échec). Jamais le contenu des documents.
RLS activé sans policy, accès par #21 seulement (DT-005).

### Code
6. #21 : version en vigueur, création du compte, lecture de l'acceptation.
7. #22 : vérificateur de consentement branché sur `acceptations_cgu` ; sans ligne, refus comme aujourd'hui.
8. #22 routeur : `executerTacheIA` lit la route, appelle le modèle de départ, escalade une fois si la réponse est
   insuffisante, réessaie puis passe au secours en cas d'erreur ; si tout échoue, la tâche reste en attente.
9. Orchestration maison : sous-tâches en parallèle plafonnées, délai, JSON vérifié, profondeur limitée ; #23 s'en sert
   pour les niveaux 1 à 4.

### Tests d'abord (PGlite)
Pas de compte sans acceptation ; une acceptation ne se supprime pas ; #22 refuse sans acceptation et accepte avec ;
escalade et bascule ; tâche en attente si tout échoue ; plafond de parallélisme ; journal sans contenu de document.

### Hors de cette étape
Branchement réel de la certification (étape 2), texte définitif des CGU (#19), crédits Kimi.
