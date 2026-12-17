-- Analyse de CV (Agents #8, #8a, #8b, 17/12/2026) : une seule lecture IA du CV sert
-- l'extraction structurée (#8a : secteurs, compétences, expériences, diplômes) et le
-- diagnostic gratuit (#8b : professionnalisme, présentation, fautes ; DT-016). Texte seul,
-- Flash puis Pro une fois si la réponse est inexploitable (DT-022).
-- Aucune table ni colonne nouvelle : une ligne de route, sans effet sur les données.
insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('analyse-cv', 'moyen', false, 'deepseek-flash', 'deepseek-v4-pro', 3000, 120000)
on conflict (tache) do nothing;
