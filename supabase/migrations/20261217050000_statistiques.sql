-- ============================================================================
-- Agent #18 Analytics (DT-031) — PROPOSITION DE SCHÉMA, à relire par le
-- fondateur avant `db push`.
--
-- 1. historique_ifu : chaque changement du statut IFU d'une entreprise est
--    noté par la base elle-même (trigger), en ajout seul.
-- 2. fn_statistiques_candidat : compteurs des réactions reçues par un candidat
--    (vues, likes, favoris, commentaires livrables), sans jamais l'identité
--    des recruteurs.
-- 3. fn_tableau_de_bord : chiffres agrégés de la plateforme pour la console
--    du fondateur (candidats par palier, entreprises, recettes, coût IA,
--    désactivations IFU) sur une période.
-- Aucune donnée personnelle ne sort de ces fonctions : seulement des nombres.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Historique des statuts IFU
-- ----------------------------------------------------------------------------

create table historique_ifu (
  id              uuid primary key default gen_random_uuid(),
  entreprise_id   uuid not null references entreprises(id) on delete cascade,
  ancien_statut   text check (ancien_statut in ('actif', 'desactive')),
  nouveau_statut  text not null check (nouveau_statut in ('actif', 'desactive')),
  change_le       timestamptz not null default now()
);

create index idx_historique_ifu_date on historique_ifu (change_le desc);
create index idx_historique_ifu_entreprise on historique_ifu (entreprise_id, change_le desc);

alter table historique_ifu enable row level security;

-- Ajout seul : aucune modification. La suppression reste possible pour que la
-- suppression d'une entreprise (purge) emporte son historique.
create trigger trg_historique_ifu_immuable before update on historique_ifu
  for each row execute function fn_immuable();

create or replace function fn_noter_changement_ifu()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.ifu_statut is distinct from old.ifu_statut then
    insert into historique_ifu (entreprise_id, ancien_statut, nouveau_statut)
    values (new.id, old.ifu_statut, new.ifu_statut);
  end if;
  return new;
end;
$$;

create trigger trg_entreprises_historique_ifu
  after update of ifu_statut on entreprises
  for each row execute function fn_noter_changement_ifu();

-- ----------------------------------------------------------------------------
-- 2. Statistiques d'un candidat
-- ----------------------------------------------------------------------------
-- Les commentaires comptés sont seulement ceux que le filtre (#7) a jugés
-- livrables ('ok'). Le nombre de recruteurs distincts est un simple compte.

create or replace function fn_statistiques_candidat(
  p_candidat uuid,
  p_depuis timestamptz default null
)
returns table (
  vues bigint,
  likes bigint,
  favoris bigint,
  commentaires bigint,
  recruteurs_distincts bigint
)
language sql stable
set search_path = public, pg_temp
as $$
  select
    count(*) filter (where type = 'vue'),
    count(*) filter (where type = 'like'),
    count(*) filter (where type = 'favori'),
    count(*) filter (where type = 'commentaire' and commentaire_filtre_statut = 'ok'),
    count(distinct recruteur_id)
  from reactions_profil
  where candidat_id = p_candidat
    and (p_depuis is null or created_at >= p_depuis);
$$;

-- ----------------------------------------------------------------------------
-- 3. Tableau de bord de la plateforme
-- ----------------------------------------------------------------------------
-- Période [p_debut, p_fin[ pour les flux (recettes, coût IA, IFU) ; les stocks
-- (candidats, entreprises) sont lus à l'instant de l'appel.

create or replace function fn_tableau_de_bord(p_debut timestamptz, p_fin timestamptz)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp
as $$
declare
  v_resultat jsonb;
begin
  if p_debut is null or p_fin is null or p_fin <= p_debut then
    raise exception 'Période invalide : la fin doit suivre le début';
  end if;

  select jsonb_build_object(
    'candidats', (
      select jsonb_build_object(
        'total', count(*),
        'visibles', count(*) filter (where visible_recruteur),
        'sans_palier', count(*) filter (where palier_valide_actuel is null),
        'bronze', count(*) filter (where palier_valide_actuel = 'bronze'),
        'argent', count(*) filter (where palier_valide_actuel = 'argent'),
        'or', count(*) filter (where palier_valide_actuel = 'or'),
        'diamant', count(*) filter (where palier_valide_actuel = 'diamant'),
        'nouveaux', count(*) filter (where created_at >= p_debut and created_at < p_fin)
      )
      from candidats
    ),
    'entreprises', (
      select jsonb_build_object(
        'total', count(*),
        'certifiees', count(*) filter (where certifiee),
        'ifu_desactive', count(*) filter (where ifu_statut = 'desactive')
      )
      from entreprises
    ),
    'recettes', (
      select jsonb_build_object(
        'transactions', count(*),
        'montant_total', coalesce(sum(montant_du), 0),
        'montant_avoirs', coalesce(sum(montant_avoir), 0),
        'par_type', coalesce((
          select jsonb_object_agg(type, montant)
          from (
            select type, sum(montant_du) as montant
            from transactions
            where statut = 'reussi' and created_at >= p_debut and created_at < p_fin
            group by type
          ) t
        ), '{}'::jsonb)
      )
      from transactions
      where statut = 'reussi' and created_at >= p_debut and created_at < p_fin
    ),
    'ia', (
      select jsonb_build_object(
        'appels', count(*),
        'echecs', count(*) filter (where resultat <> 'ok'),
        'cout_estime_usd', coalesce(sum(cout_estime_usd), 0),
        'par_tache', coalesce((
          select jsonb_object_agg(tache, cout)
          from (
            select tache, coalesce(sum(cout_estime_usd), 0) as cout
            from journal_appels_ia
            where appele_le >= p_debut and appele_le < p_fin
            group by tache
          ) t
        ), '{}'::jsonb)
      )
      from journal_appels_ia
      where appele_le >= p_debut and appele_le < p_fin
    ),
    'ifu', (
      select jsonb_build_object(
        'desactivations', count(*) filter (where nouveau_statut = 'desactive'),
        'reactivations', count(*) filter (where nouveau_statut = 'actif')
      )
      from historique_ifu
      where change_le >= p_debut and change_le < p_fin
    ),
    'reactions', (
      select jsonb_build_object(
        'vues', count(*) filter (where type = 'vue'),
        'likes', count(*) filter (where type = 'like'),
        'favoris', count(*) filter (where type = 'favori'),
        'commentaires', count(*) filter (where type = 'commentaire')
      )
      from reactions_profil
      where created_at >= p_debut and created_at < p_fin
    )
  ) into v_resultat;

  return v_resultat;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Santé des appels IA (Agent #20, DT-032)
-- ----------------------------------------------------------------------------
-- Par tâche, depuis p_depuis : nombre d'appels, échecs (erreur ou réponse
-- insuffisante), durée moyenne et coût estimé. Aucun contenu.

create or replace function fn_sante_ia(p_depuis timestamptz)
returns table (
  tache text,
  appels bigint,
  echecs bigint,
  duree_moyenne_ms numeric,
  cout_estime_usd numeric
)
language sql stable
set search_path = public, pg_temp
as $$
  select tache,
         count(*),
         count(*) filter (where resultat <> 'ok'),
         round(avg(duree_ms)),
         coalesce(sum(cout_estime_usd), 0)
  from journal_appels_ia
  where appele_le >= p_depuis
  group by tache
  order by tache;
$$;

-- ----------------------------------------------------------------------------
-- 5. Présence d'un employeur (Agent #5, DT-033)
-- ----------------------------------------------------------------------------
-- Une entreprise certifiée sur EliteJob porte-t-elle ce nom (comparaison sans
-- accents ni majuscules), dans ce pays si on le donne ? Rend un booléen, rien
-- d'autre sur l'entreprise.

create or replace function fn_entreprise_certifiee_nommee(p_nom text, p_pays text default null)
returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from entreprises
    where certifiee
      and fn_normaliser_texte(nom) = fn_normaliser_texte(p_nom)
      and (p_pays is null or tariff_country = p_pays)
  );
$$;

insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('presence-entreprise', 'simple', false, 'deepseek-flash', null, 500, 60000)
on conflict (tache) do nothing;
