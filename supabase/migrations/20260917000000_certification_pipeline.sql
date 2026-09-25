-- ============================================================================
-- Elite Job — Pipeline de certification (Temps 1 : Agent #23 + Agent #1)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Table verifications_contact (Agent #1, Étape 0)
-- Stocke le code SMS (5 chiffres, 120s) et le token de lien email. Nécessaire
-- côté base : la mémoire d'un process Lambda ne survit pas entre invocations
-- (DT-003), l'état doit donc être partagé via Supabase.
-- ----------------------------------------------------------------------------

create table verifications_contact (
  id           uuid primary key default gen_random_uuid(),
  candidat_id  uuid not null references candidats(id) on delete cascade,
  canal        text not null check (canal in ('telephone', 'email')),
  valeur       text not null,  -- code SMS à 5 chiffres, ou token de lien email
  expire_le    timestamptz not null,
  consomme     boolean not null default false,
  tentatives   smallint not null default 0,
  created_at   timestamptz not null default now()
);

create index idx_verifications_contact_candidat on verifications_contact(candidat_id, canal);
create index idx_verifications_contact_valeur on verifications_contact(canal, valeur);

alter table verifications_contact enable row level security;

-- ----------------------------------------------------------------------------
-- certifications_niveaux : ajout de suspendu_jusqu_a (suspension 72h, Agent #23).
-- Comportement automatique à l'expiration volontairement non défini pour
-- l'instant : décision remise à la construction d'Agent #7 (Anti-Fraude), à
-- qui cette règle appartient logiquement. On stocke seulement la date.
-- ----------------------------------------------------------------------------

alter table certifications_niveaux add column suspendu_jusqu_a timestamptz;
