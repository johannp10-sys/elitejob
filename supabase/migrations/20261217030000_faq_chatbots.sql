-- Agents #13 (aide aux candidats) et #14 (aide aux recruteurs), DT-029, 17/12/2026.
-- PROPOSITION de schéma, à relire par le fondateur avant tout envoi.
--
-- Les assistants ne répondent qu'à partir des fiches d'aide VALIDÉES par le fondateur
-- (faq_entrees.statut = 'valide') : jamais d'engagement ni de prix inventé. Une fiche peut citer un
-- prix par un repère {{prix:<produit>}}, remplacé au moment de la réponse par le prix de la grille
-- (aucun montant écrit dans le texte). Les questions restées sans réponse sûre sont notées,
-- coordonnées masquées et sans identifiant de personne, pour compléter l'aide.

create table faq_entrees (
  id          uuid primary key default gen_random_uuid(),
  public      text not null check (public in ('candidat', 'recruteur', 'tous')),
  question    text not null check (length(question) between 5 and 300),
  reponse     text not null check (length(reponse) between 5 and 3000),
  mots_cles   text[] not null default '{}',
  statut      text not null default 'brouillon' check (statut in ('brouillon', 'valide', 'retiree')),
  valide_par  uuid references utilisateurs_plateforme(id),
  valide_le   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint chk_faq_validee check (statut <> 'valide' or (valide_par is not null and valide_le is not null))
);

create index idx_faq_entrees_publiees on faq_entrees (public) where statut = 'valide';

create trigger trg_faq_entrees_updated_at before update on faq_entrees
  for each row execute function fn_set_updated_at();

alter table faq_entrees enable row level security;

create table faq_questions_ouvertes (
  id          uuid primary key default gen_random_uuid(),
  public      text not null check (public in ('candidat', 'recruteur')),
  question    text not null check (length(question) between 1 and 600),
  created_at  timestamptz not null default now()
);

create index idx_faq_questions_ouvertes_date on faq_questions_ouvertes (created_at desc);

alter table faq_questions_ouvertes enable row level security;
