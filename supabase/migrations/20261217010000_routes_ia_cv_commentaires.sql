-- Quatre routes IA du 17/12/2026, texte seul. Aucune table ni colonne nouvelle : des lignes de
-- route, sans effet sur les données.
--  * « analyse-cv » (Agents #8, #8a, #8b, DT-025) : une seule lecture du CV sert l'extraction
--    structurée et le diagnostic gratuit (DT-016), sans donnée d'identité ; Flash puis Pro une
--    fois si la réponse est inexploitable (DT-022).
--  * « filtre-commentaire » (Agent #7, DT-026) : contrôle du commentaire d'un recruteur, son
--    texte seul, après le contrôle par le code ; Flash puis Pro une fois. Sans réponse sûre, le
--    commentaire part en relecture humaine, jamais livré.
--  * « analyse-rccm » et « analyse-ifu » (Agent #6, DT-027) : lecture des photos de l'extrait
--    RCCM et de l'attestation IFU d'une entreprise ; images, donc Flash seul (Pro ne lit pas les
--    images).
insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('analyse-cv',         'moyen', false, 'deepseek-flash', 'deepseek-v4-pro', 3000, 120000),
  ('filtre-commentaire', 'moyen', false, 'deepseek-flash', 'deepseek-v4-pro', 200,  30000),
  ('analyse-rccm',       'moyen', true,  'deepseek-flash', null,              800,  60000),
  ('analyse-ifu',        'moyen', true,  'deepseek-flash', null,              600,  60000)
on conflict (tache) do nothing;
