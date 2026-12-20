-- Agent #15 — Rédaction payante (DT-028, 17/12/2026). PROPOSITION de schéma, à relire par le
-- fondateur avant tout envoi.
--
-- Une ligne par document livré (CV personnalisé, lettre de motivation, mail au recruteur).
-- Le droit vient d'une fourniture de service payée ou offerte (fournitures_service, créée à la
-- confirmation du paiement par fn_activer_ligne) : le produit lui-même, ou le pack complet qui
-- donne droit aux trois documents, chacun une fois. Une fourniture ne sert donc qu'une fois par
-- document : pas de rédaction gratuite à volonté.
--
-- Le texte livré est conservé pour que le candidat le retrouve ; la ligne peut être supprimée
-- (purge des données du candidat, CGU : 2 ans au plus) mais jamais modifiée.
--
-- Ajoute aussi la route IA « redaction-mail » (les routes « redaction-cv » et « redaction-lettre »
-- existent depuis 20261216010000).

create table redactions (
  id             uuid primary key default gen_random_uuid(),
  candidat_id    uuid not null references candidats(id),
  fourniture_id  uuid not null references fournitures_service(id),
  produit        text not null check (produit in ('cv_personnalise', 'lettre_motivation', 'mail_recruteur')),
  -- Les offres sont supprimées après leur date limite (purge DT-007) : le lien est alors effacé.
  offre_id       uuid references offres(id) on delete set null,
  contenu        text not null check (length(contenu) between 1 and 40000),
  created_at     timestamptz not null default now(),
  constraint uq_redactions_fourniture_produit unique (fourniture_id, produit)
);

create index idx_redactions_candidat on redactions (candidat_id, created_at desc);

alter table redactions enable row level security;

create or replace function fn_check_redaction()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare f fournitures_service%rowtype;
begin
  select * into f from fournitures_service where id = new.fourniture_id;
  if f.candidat_id is distinct from new.candidat_id then
    raise exception 'Rédaction refusée : la fourniture n''appartient pas à ce candidat';
  end if;
  if f.produit is distinct from new.produit and f.produit is distinct from 'pack_complet' then
    raise exception 'Rédaction refusée : la fourniture concerne le produit %, pas %', f.produit, new.produit;
  end if;
  return new;
end;
$$;

create trigger trg_check_redaction before insert on redactions
  for each row execute function fn_check_redaction();

-- Aucune modification, sauf l'effacement du lien vers une offre supprimée par la purge (DT-007).
create or replace function fn_redaction_sans_modification()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.offre_id is null and old.offre_id is not null
     and new.id = old.id and new.candidat_id = old.candidat_id and new.fourniture_id = old.fourniture_id
     and new.produit = old.produit and new.contenu = old.contenu and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'La table redactions est en ajout seul : modification interdite';
end;
$$;

create trigger trg_redactions_sans_modification before update on redactions
  for each row execute function fn_redaction_sans_modification();

insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('redaction-mail', 'moyen', false, 'deepseek-flash', 'deepseek-v4-pro', 800, 60000)
on conflict (tache) do nothing;
