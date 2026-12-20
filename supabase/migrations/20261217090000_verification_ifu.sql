-- ============================================================================
-- Agent #6 — Vérification de l'IFU en ligne, par pays (décision du fondateur,
-- 17/12/2026 : la vérification du numéro IFU existe en ligne dans l'espace
-- francophone). PROPOSITION DE SCHÉMA, à relire par le fondateur avant
-- `db push`.
--
-- 1. services_officiels : les sites officiels de chaque pays. Le type
--    « verification_ifu » est la page publique qui vérifie un numéro fiscal
--    (formulaire) ; « fiscal » et « registre » sont les autres sites de
--    l'administration, sur lesquels un lien de vérification imprimé sur une
--    attestation est accepté. Les sites sont ajoutés à la main ou trouvés
--    par l'orchestrateur (recherche web, domaines gouvernementaux du pays).
-- 2. Route IA « verification-ifu » : lecture de la page de résultat (texte
--    public de l'administration, aucune donnée de candidat).
-- ============================================================================

create table services_officiels (
  id                uuid primary key default gen_random_uuid(),
  pays              text not null references pays(code),
  type              text not null check (type in ('verification_ifu', 'fiscal', 'registre')),
  domaine           text not null check (domaine ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' and length(domaine) <= 120),
  url_verification  text check (url_verification is null or (url_verification ~ '^https://[^\s]+$' and length(url_verification) <= 500)),
  decouverte        text not null default 'manuelle' check (decouverte in ('manuelle', 'automatique')),
  actif             boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (pays, type, domaine),
  constraint chk_service_verification_url check (type <> 'verification_ifu' or url_verification is not null)
);

create index idx_services_officiels_pays on services_officiels (pays, type) where actif;

alter table services_officiels enable row level security;

create trigger trg_services_officiels_updated_at before update on services_officiels
  for each row execute function fn_set_updated_at();

-- Sites connus au 17/12/2026 (Burkina : lien fourni par le fondateur). Mali et
-- Niger : l'orchestrateur cherche lui-même la page de vérification.
insert into services_officiels (pays, type, domaine, url_verification) values
  ('BF', 'verification_ifu', 'dgi.bf', 'https://dgi.bf/verification/verification-ifu'),
  ('BF', 'fiscal', 'esintax.bf', null),
  ('BF', 'registre', 'me.bf', null),
  ('CI', 'verification_ifu', 'e-impots.gouv.ci', 'https://www.e-impots.gouv.ci/index/verifier-ncc'),
  ('CI', 'fiscal', 'dgi.gouv.ci', null),
  ('SN', 'verification_ifu', 'e-ninea.ansd.sn', 'https://e-ninea.ansd.sn/'),
  ('SN', 'fiscal', 'impotsetdomaines.gouv.sn', null),
  ('ML', 'fiscal', 'dgi.gov.ml', null)
on conflict do nothing;

insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('verification-ifu', 'simple', false, 'deepseek-flash', 'deepseek-v4-pro', 400, 60000)
on conflict (tache) do nothing;
