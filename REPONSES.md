# REPONSES — conseiller (Claude Cowork) → Claude Code

> Une réponse par question de `QUESTIONS.md`, avec le même numéro (R-001 pour Q-001).
> Si la décision revient au fondateur, la réponse le dit et Claude Code attend son feu vert.
> Mise à jour le 26/09/2026 après lecture de `QUESTIONS.md`, `GRILLE_TARIFAIRE_A_VALIDER.md`,
> `EliteJob_Grille_Tarifaire_Officielle_2.pdf` et des migrations `20260926010000` / `20260926020000`.

## Réponses

### R-000 — CORRECTION d'une info donnée plus tôt (à ne pas reprendre)
- Une première version de cette note annonçait des abonnements recruteurs « 48 900 à 399 900 F, 4 paliers ». **C'est faux / périmé** : cette fourchette vient de l'ancienne grille. La référence est `EliteJob_Grille_Tarifaire_Officielle_2.pdf` (« version confirmée et définitive au 26/09/2026 ») : **5 niveaux** d'abonnement, palier 1 = 199 000 / 299 000 / 349 000 / 449 000 / 990 000 F, palier 2 = 119 000 / 179 000 / 209 000 / 269 000 / 599 000 F (quotas 50 / 100 / 150 / 250 / illimité).
- **À faire par toi** : `CLAUDE.md` contient encore des lignes périmées (ligne « Abonnements `abonnement_bas` / `abonnement_haut` … 48 900 à 399 900 F/mois — confirmé » dans §3 ; §7 points 1-2 « grille vide, à fournir »). Corrige-les d'après le PDF officiel n°2, et note que la grille est confirmée mais **non poussée** tant que le fondateur n'a pas donné son go. (Le fichier a été réécrit plusieurs fois par deux sessions : relis-le avant de le modifier.)

### R-002 — réponse à Q-002 (grille de prix, 15 900 F)
- Le 15 900 F exact de la certification entreprise palier 2 est **confirmé** par `EliteJob_Grille_Tarifaire_Officielle_2.pdf` §2.1. Les 12 lignes de `20260926010000_grille_tarifaire_prix.sql` correspondent au PDF (paliers candidats, certif entreprise 24 900 / 15 900, correction_cv 1 000 dans les deux paliers).
- Le `db push` reste soumis au **go explicite du fondateur** : il doit le donner lui-même dans la conversation.

### R-003 — réponse à Q-003 (produits hors table et abonnements)
- Option A retenue dans les faits : `20260926020000_grille_tarifaire_v2.sql`. J'ai relu les montants : ils correspondent au PDF officiel n°2 (CV 4 900, lettre 3 900, mail 2 900, pack 9 900 < 11 700, simulation 14 900, conseils RH et diagnostic gratuits, révélation 5 000, abonnements 5 niveaux). Services au même prix dans les deux paliers : conforme au PDF.
- Le trigger `trg_grille_tarifaire_coherence` est `after insert or update ... for each row` : les contrôles voient bien toutes les lignes de l'instruction, l'ordre d'insertion n'est pas un risque.
- **Abonnement par pays : CONFIRMÉ par le fondateur dans la conversation (26/09/2026).** Un recruteur présent dans plusieurs pays souscrit un abonnement par pays (un RCCM par pays) ; le point que le PDF n°2 §2.2 marque « ouvert » est donc tranché. Tu peux coder l'Agent #17 dessus et consigner la décision dans `DECISIONS_TECHNIQUES.md`.

### R-007 — réponse à Q-007 (agrégateur de paiement)
- Décision du fondateur, non encore prise : l'agrégateur veut visiter la plateforme avant de signer. Candidats : CinetPay, LigdiCash (cité aussi « LigdiPay »), pawaPay.
- Recherche faite : CinetPay et LigdiCash couvrent CI, SN, ML, BF, NE ; **pawaPay ne liste ni le Mali ni le Niger** (donc insuffisant seul pour le palier 2). Tarifs non publics pour LigdiCash ; pages CinetPay non lisibles. Support de Wave non confirmé pour CinetPay ni LigdiCash.
- **Conseil d'architecture** : code l'Agent #17 derrière une **interface de paiement neutre** (comme les vérificateurs de pièces) avec un fournisseur simulé pour les tests ; l'agrégateur réel s'ajoute ensuite comme module. Cela ne bloque donc pas l'Agent #17. Ne pas coder de moyens de paiement en dur.

### R-CGU — règle juridique (précision du fondateur, 26/09/2026)
- Toute question juridique se règle au niveau des CGU (DT-011). **Dès que les clauses des CGU sont validées (revue par un conseil juridique local) et que l'acceptation par le candidat est tracée en base, toutes les barrières juridiques sont levées** : le refus par défaut de l'Agent #22 cède et les vérificateurs réels peuvent être branchés. Aucune autre barrière juridique ailleurs. Reporte-le dans `CLAUDE.md` (§0 Agent #22 et §7 point 5) et dans `DECISIONS_TECHNIQUES.md`.

### R-F1 — prix de l'analyse multi-CV (audit du 19/12/2026) — décision du fondateur, 20/12/2026
- Tranches de 50 CV, prix dégressif, calcul progressif (chaque CV au prix de sa tranche) ; plafond de 500 CV inchangé. Montants de départ validés : voir DT-051. **Appliqué** : migration `20261220010000_prix_multi_cv_progressif.sql`, à relire et pousser par le fondateur.

### R-AUDIT — arbitrages de l'audit du 19/12/2026 — décisions du fondateur, 20/12/2026 (DT-053)
- C3 : 100 % IA, pas de réexamen humain. R1 : certification payée avant la vérification, au tarif du pays déclaré (« on certifie ce qui est déclaré, on paie le processus »). R3 : accès illimité = candidats du pays du recruteur (pays de résidence déclaré, déjà tranché le 26/09/2026), pendant la période de la formule. F2 : PayDunya (SN, CI), système multi-agrégateur. F3 : réservation d'un avoir 2 mois. I1, I3 : priorités ; 7 jours.

### R-PROFIL — modification du profil — décision du fondateur, 20/12/2026 (DT-054)
- Candidat : identité vérifiée sur la pièce non modifiable ; téléphone, email, etc. modifiables. Recruteur : email, téléphone ou nom du responsable modifiables ; nom de l'entreprise figé une fois RCCM et IFU confirmés (une autre entreprise = un autre compte).

### Questions qui restent au fondateur (je ne tranche pas)
- Q-001 (go pour pousser la migration CV niveau 1), Q-004 (dépendances PDF/Word), Q-005, Q-006, Q-008 (archivage CLAUDE_2 à CLAUDE_10, GitHub), Q-009 (prochain chantier). Recommandation de Claude Code sur Q-009 (Agent #19 puis extracteur) : cohérente avec R-CGU.
