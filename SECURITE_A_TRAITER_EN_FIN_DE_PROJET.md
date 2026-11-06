# Sécurité — constats à traiter lors de la revue complète de fin de projet

> Décision du fondateur (21/10/2026) : la revue de sécurité complète se fera à la fin du projet. Ce fichier conserve les constats déjà obtenus pour ne rien perdre. Sources : revue de l'agent `ecc:security-reviewer` (lecture seule, non vérifiée ligne à ligne par Claude Code) et contrôle de secrets (`ecc:opensource-sanitizer`, résultat : aucun secret en clair, historique propre).
> Principe retenu : la sécurité des accès se gère côté serveur AWS ; la base garde ses protections comme seconde barrière. Jamais de mot de passe, clé ou jeton en clair dans le code.

## Verdict de la revue (équipe, finance, durcissement)
Pas de mise en production des fonctions d'administration et d'argent en l'état : l'identité de l'acteur n'est pas authentifiée, et les droits se contournent par écriture directe avec la clé `service_role`. Aucun endpoint d'administration n'est exposé aujourd'hui.

## Critique
- **C1** `p_acteur` n'est authentifié nulle part. Exigences pour le serveur AWS / Agent #21 : vérifier le jeton et le niveau de double authentification côté serveur ; relier à `utilisateurs_plateforme.auth_user_id` (aujourd'hui nullable, sans clé étrangère, non lu) ; ne jamais accepter `acteurId` d'une requête ; retirer l'export `getSupabaseClient` de l'index de l'Agent #21 (ou le bloquer par ESLint). Variante à décider : fonctions `SECURITY DEFINER` avec `auth.uid()`.

## Élevé
- **E1** Écriture directe possible avec `service_role` sur `grille_*`, `utilisateurs_droits`, `journal_admin`, `transactions_evenements`, `ecarts_traitement` (sans droit ni journal). Faire échouer les triggers sans `app.admin_id` valide ; envisager de révoquer l'écriture directe.
- **E2** « Pas de paiement réussi, pas de service » repose sur un statut posé par le backend : une transaction peut être insérée en `reussi` avec un montant faux. Prévoir `fn_transaction_confirmer` (signature de l'agrégateur vérifiée par l'Agent #17), clé étrangère `produit` vers la grille, contrôle du montant contre la grille.
- **E3** Prix modifiables sans bornes : un prix à 0 est possible. Bornes min/max, variation maximale, alerte au fondateur (lié à la décision ouverte « seuil de confirmation »).
- **E4** `fn_admin_liste_paiements` : tout `finance.lire` exporte les noms de toute la clientèle. Droit séparé (`finance.lire_clients`), pays obligatoire, plafond de lignes, nombre de lignes journalisé.
- **E5** Services offerts : produit non restreint (paliers, abonnements), pas de plafond ni d'idempotence. Liste blanche, cohérence produit / type de bénéficiaire, alerte.

## Moyen
- **M1** Le super-administrateur : `email` et `auth_user_id` modifiables ; pas de procédure de reprise si le compte unique est perdu.
- **M2** `app.admin_id` / `app.source` : peu fiables avec supabase-js (un `set_config` ne survit pas à l'appel) ; `modifie_par` est du texte libre.
- **M3** Seule la consultation de la liste des paiements est journalisée ; refus non journalisés ; pas de chaîne de hachage.
- **M4** Un seul acteur peut clore un écart de rapprochement ; états écrasables.
- **M5** Pas de fonction d'import des relevés (acteur, journal) ; relevé erroné irréparable (contre-écriture à prévoir).
- **M6** Bloc de privilèges (anon / authenticated / service_role) jamais testé (rôles absents de PGlite) ; à vérifier sur la vraie base après `db push` (`information_schema.routine_privileges`).
- **M7** Les erreurs SQL brutes sont relayées par `equipe-plateforme.ts` ; les convertir en codes applicatifs.

## Faible
- `p_limite` null sans plafond (`fn_admin_lire_historique`) ; `NaN` accepté par `numeric` ; type TypeScript `HistoriquePrix` sans la colonne `champ` ; totaux par date de création vs date de paiement ; messages d'erreur distincts selon le droit ; `fn_creer_super_admin` sans authentification (créer et vérifier le compte juste après `db push`).

## Secrets (contrôle terminé : aucun secret en clair)
- `.env.example` contient l'adresse réelle du projet Supabase (publique, pas un secret) : la remplacer par un texte à compléter.
- Variables du code absentes de `.env.example` (ex. `DEEPSEEK_API_KEY`) : faire l'inventaire.
- `.gitignore` exclut `*.pdf` et `archive/` alors que ces fichiers sont suivis volontairement : l'indiquer en commentaire.
- À prévoir : détection de secrets avant commit (gitleaks), protection GitHub contre l'envoi de secrets, clés dans un coffre AWS avec rotation.

## Scénarios non testés
Privilèges avec les vrais rôles Supabase ; usurpation de `p_acteur` ; écritures directes ; transaction créée directement en `reussi` ; services offerts répétés ; prix à 0 ou NaN ; modification de l'email du super-administrateur ; concurrence ; tests TypeScript de `equipe-plateforme.ts`.
