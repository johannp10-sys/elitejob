-- ============================================================================
-- Elite Job — Grille tarifaire v2 (version officielle du 26/09/2026)
-- Source : EliteJob_Grille_Tarifaire_Officielle_2.pdf
-- ============================================================================
-- - Ajoute les produits candidats manquants (CV, lettre, mail, pack complet,
--   simulation d'entretien IA, conseils RH gratuits, diagnostic CV gratuit).
-- - Ajoute la révélation de profil hors quota (recruteurs).
-- - Remplace abonnement_bas / abonnement_haut par les 5 packs recruteurs
--   (bronze, argent, or, diamant, platinium) avec leur quota de révélations
--   de CV sur 30 jours glissants. Un abonnement par pays (un RCCM par pays).
-- - L'ancien « Pack RH » est abandonné : le type de transaction 'pack_rh'
--   devient 'simulation_entretien' (le produit gratuit ne génère pas de transaction).
-- Idempotent : rejouer la migration remet les mêmes montants.

-- ----------------------------------------------------------------------------
-- 1. Produits autorisés + quota des abonnements
-- ----------------------------------------------------------------------------

delete from grille_tarifaire where produit in ('abonnement_bas', 'abonnement_haut');

alter table grille_tarifaire drop constraint grille_tarifaire_produit_check;

alter table grille_tarifaire add constraint grille_tarifaire_produit_check check (
  produit in (
    'bronze', 'argent', 'or', 'diamant',
    'certif_entreprise', 'correction_cv',
    'cv_personnalise', 'lettre_motivation', 'mail_recruteur', 'pack_complet',
    'simulation_entretien', 'conseils_rh', 'diagnostic_cv',
    'revelation_profil',
    'abonnement_bronze', 'abonnement_argent', 'abonnement_or',
    'abonnement_diamant', 'abonnement_platinium'
  )
);

-- Quota de révélations de CV (levée d'anonymat) sur 30 jours glissants à partir du paiement.
-- Renseigné uniquement pour les abonnements ; platinium = illimité (quota_illimite, pas de quota chiffré).
alter table grille_tarifaire add column if not exists quota_cv_30j integer check (quota_cv_30j > 0);
alter table grille_tarifaire add column if not exists quota_illimite boolean not null default false;

alter table grille_tarifaire drop constraint if exists grille_tarifaire_quota_coherent;
alter table grille_tarifaire add constraint grille_tarifaire_quota_coherent check (
  (produit like 'abonnement\_%' and (
     (produit in ('abonnement_platinium') and quota_illimite and quota_cv_30j is null)
     or (produit not in ('abonnement_platinium') and not quota_illimite and quota_cv_30j is not null)
  ))
  or (produit not like 'abonnement\_%' and quota_cv_30j is null and not quota_illimite)
);

-- ----------------------------------------------------------------------------
-- 2. Transactions : 'pack_rh' abandonné -> 'simulation_entretien'
-- ----------------------------------------------------------------------------

alter table transactions drop constraint if exists transactions_type_check;
update transactions set type = 'simulation_entretien' where type = 'pack_rh';
alter table transactions add constraint transactions_type_check check (type in (
  'certification', 'abonnement', 'pack', 'revelation_profil', 'simulation_entretien', 'correction', 'analyse_multi_cv'
));

-- ----------------------------------------------------------------------------
-- 3. Cohérence de la grille (remplace fn_check_grille_coherence)
-- ----------------------------------------------------------------------------
-- Règles :
--   bronze < argent < or < diamant < certif_entreprise (par palier pays)
--   correction_cv, revelation_profil : même prix dans palier_1 et palier_2
--   conseils_rh, diagnostic_cv : gratuits (0)
--   pack_complet < cv_personnalise + lettre_motivation + mail_recruteur
--   abonnements : bronze < argent < or < diamant < platinium, quota croissant

create or replace function fn_check_grille_coherence()
returns trigger
language plpgsql as $$
declare
  v_palier_pays text := coalesce(new.palier_pays, old.palier_pays);
  v_prix   numeric[];
  v_quota  integer[];
  v_pack   numeric;
  v_somme  numeric;
  v_p1     numeric;
  v_p2     numeric;
  v_produit text;
  v_noms   text[] := array['bronze', 'argent', 'or', 'diamant', 'certif_entreprise'];
  v_abos   text[] := array['abonnement_bronze', 'abonnement_argent', 'abonnement_or', 'abonnement_diamant', 'abonnement_platinium'];
  i int;
  v_prec numeric;
  v_cour numeric;
begin
  -- Chaînes strictement croissantes : paliers candidat -> certif entreprise, puis abonnements.
  foreach v_produit in array array['paliers', 'abonnements'] loop
    v_prec := null;
    for i in 1 .. 5 loop
      select prix into v_cour from grille_tarifaire
       where palier_pays = v_palier_pays
         and produit = case v_produit when 'paliers' then v_noms[i] else v_abos[i] end;
      if v_cour is not null then
        if v_prec is not null and v_prec >= v_cour then
          raise exception 'Incohérence grille (%): % (%) doit être < % (%)', v_palier_pays,
            case v_produit when 'paliers' then v_noms[i - 1] else v_abos[i - 1] end, v_prec,
            case v_produit when 'paliers' then v_noms[i] else v_abos[i] end, v_cour;
        end if;
        v_prec := v_cour;
      end if;
    end loop;
  end loop;

  -- Quota des abonnements strictement croissant (platinium illimité exclu).
  v_quota := array(
    select quota_cv_30j from grille_tarifaire
     where palier_pays = v_palier_pays and produit in ('abonnement_bronze', 'abonnement_argent', 'abonnement_or', 'abonnement_diamant')
     order by array_position(v_abos, produit)
  );
  for i in 2 .. coalesce(array_length(v_quota, 1), 0) loop
    if v_quota[i - 1] >= v_quota[i] then
      raise exception 'Incohérence grille (%): le quota des abonnements doit croître (% puis %)', v_palier_pays, v_quota[i - 1], v_quota[i];
    end if;
  end loop;

  -- Produits au même prix dans les deux paliers pays.
  foreach v_produit in array array['correction_cv', 'revelation_profil', 'abonnement_platinium'] loop
    select prix into v_p1 from grille_tarifaire where palier_pays = 'palier_1' and produit = v_produit;
    select prix into v_p2 from grille_tarifaire where palier_pays = 'palier_2' and produit = v_produit;
    if v_p1 is not null and v_p2 is not null and v_p1 <> v_p2 then
      raise exception 'Incohérence grille : % doit avoir le même prix dans palier_1 (%) et palier_2 (%)', v_produit, v_p1, v_p2;
    end if;
  end loop;

  -- Produits gratuits.
  if exists (
    select 1 from grille_tarifaire where produit in ('conseils_rh', 'diagnostic_cv') and prix <> 0
  ) then
    raise exception 'Incohérence grille : conseils_rh et diagnostic_cv sont gratuits (prix 0)';
  end if;

  -- Un pack coûte toujours strictement moins cher que la somme de ses services.
  select prix into v_pack from grille_tarifaire where palier_pays = v_palier_pays and produit = 'pack_complet';
  select sum(prix), count(*) filter (where true) into v_somme, i from grille_tarifaire
   where palier_pays = v_palier_pays and produit in ('cv_personnalise', 'lettre_motivation', 'mail_recruteur');
  if v_pack is not null and i = 3 and v_pack >= v_somme then
    raise exception 'Incohérence grille (%): pack_complet (%) doit être < somme CV + lettre + mail (%)', v_palier_pays, v_pack, v_somme;
  end if;

  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Montants (les deux paliers pays) — services avant le pack, abonnements en ordre croissant
-- ----------------------------------------------------------------------------

insert into grille_tarifaire (produit, palier_pays, prix, quota_cv_30j, quota_illimite) values
  -- Services candidats (identiques dans les deux paliers)
  ('cv_personnalise',      'palier_1',  4900, null, false),
  ('lettre_motivation',    'palier_1',  3900, null, false),
  ('mail_recruteur',       'palier_1',  2900, null, false),
  ('pack_complet',         'palier_1',  9900, null, false),
  ('simulation_entretien', 'palier_1', 14900, null, false),
  ('conseils_rh',          'palier_1',     0, null, false),
  ('diagnostic_cv',        'palier_1',     0, null, false),
  ('cv_personnalise',      'palier_2',  4900, null, false),
  ('lettre_motivation',    'palier_2',  3900, null, false),
  ('mail_recruteur',       'palier_2',  2900, null, false),
  ('pack_complet',         'palier_2',  9900, null, false),
  ('simulation_entretien', 'palier_2', 14900, null, false),
  ('conseils_rh',          'palier_2',     0, null, false),
  ('diagnostic_cv',        'palier_2',     0, null, false),
  -- Révélation de profil hors quota (recruteurs)
  ('revelation_profil',    'palier_1',  5000, null, false),
  ('revelation_profil',    'palier_2',  5000, null, false),
  -- Abonnements recruteurs — palier 1 : CI + SN
  ('abonnement_bronze',    'palier_1', 199000,  50, false),
  ('abonnement_argent',    'palier_1', 299000, 100, false),
  ('abonnement_or',        'palier_1', 349000, 150, false),
  ('abonnement_diamant',   'palier_1', 449000, 250, false),
  ('abonnement_platinium', 'palier_1', 1900000, null, true),
  -- Abonnements recruteurs — palier 2 : ML + BF + NE
  ('abonnement_bronze',    'palier_2', 119000,  50, false),
  ('abonnement_argent',    'palier_2', 179000, 100, false),
  ('abonnement_or',        'palier_2', 209000, 150, false),
  ('abonnement_diamant',   'palier_2', 269000, 250, false),
  ('abonnement_platinium', 'palier_2', 1900000, null, true)
on conflict (produit, palier_pays) do update
  set prix = excluded.prix, quota_cv_30j = excluded.quota_cv_30j, quota_illimite = excluded.quota_illimite;

-- ============================================================================
-- 5. Analyse multi-CV (recruteurs) : prix par CV dégressif selon le volume
-- ============================================================================
-- Prix unique pour les deux paliers pays. L'administrateur modifie les tranches
-- et les prix à tout moment (UPDATE/INSERT/DELETE via Agent #21, clé service_role) ;
-- chaque changement est tracé dans historique_prix. Tarif appliqué à l'ensemble des CV
-- selon la tranche du volume total (ex. 30 CV x 1 200 F), à confirmer.

create table grille_analyse_multi_cv (
  id          uuid primary key default gen_random_uuid(),
  min_cv      integer not null check (min_cv >= 1),
  max_cv      integer not null,
  prix_par_cv numeric not null check (prix_par_cv >= 0),
  updated_at  timestamptz not null default now(),
  unique (min_cv),
  constraint chk_tranche_ordre check (max_cv >= min_cv)
);

create trigger trg_grille_analyse_multi_cv_updated_at
  before update on grille_analyse_multi_cv
  for each row execute function fn_set_updated_at();

alter table grille_analyse_multi_cv enable row level security;

-- Cohérence vérifiée à la fin de la transaction (deferred) : l'admin peut modifier
-- plusieurs tranches d'un coup. Tranches sans chevauchement ; prix par CV non croissant
-- quand le volume augmente.
create or replace function fn_check_grille_analyse_multi_cv()
returns trigger
language plpgsql as $$
begin
  if exists (
    select 1 from grille_analyse_multi_cv a, grille_analyse_multi_cv b
     where a.id < b.id and a.min_cv <= b.max_cv and b.min_cv <= a.max_cv
  ) then
    raise exception 'Incohérence grille analyse multi-CV : tranches qui se chevauchent';
  end if;
  if exists (
    select 1 from grille_analyse_multi_cv a, grille_analyse_multi_cv b
     where a.min_cv < b.min_cv and a.prix_par_cv < b.prix_par_cv
  ) then
    raise exception 'Incohérence grille analyse multi-CV : le prix par CV ne peut pas augmenter avec le volume';
  end if;
  return null;
end;
$$;

create constraint trigger trg_grille_analyse_multi_cv_coherence
  after insert or update or delete on grille_analyse_multi_cv
  deferrable initially deferred
  for each row execute function fn_check_grille_analyse_multi_cv();

insert into grille_analyse_multi_cv (min_cv, max_cv, prix_par_cv) values
  (  1,   5, 2000),
  (  6,  20, 1500),
  ( 21,  50, 1200),
  ( 51, 100, 1000),
  (101, 500,  800)
on conflict (min_cv) do update set max_cv = excluded.max_cv, prix_par_cv = excluded.prix_par_cv;

-- Prix d'une analyse : tranche du volume total. Refuse un volume hors grille.
create or replace function fn_prix_analyse_multi_cv(p_nb_cv integer)
returns numeric
language plpgsql stable as $$
declare v_prix numeric;
begin
  select prix_par_cv into v_prix from grille_analyse_multi_cv where p_nb_cv between min_cv and max_cv;
  if v_prix is null then
    raise exception 'Volume de CV hors grille : %', p_nb_cv;
  end if;
  return v_prix * p_nb_cv;
end;
$$;

-- ----------------------------------------------------------------------------
-- Historique de toute modification de prix (grille_tarifaire et analyse multi-CV).
-- L'administrateur est identifié par le réglage de session app.admin_id, posé par le
-- backend (Agent #21) avant la modification ; null si non renseigné.
-- ----------------------------------------------------------------------------

create table historique_prix (
  id           uuid primary key default gen_random_uuid(),
  table_source text not null,
  produit      text,
  palier_pays  text,
  tranche_min  integer,
  ancien_prix  numeric,
  nouveau_prix numeric,
  modifie_par  text,
  modifie_le   timestamptz not null default now()
);

alter table historique_prix enable row level security;

create or replace function fn_historique_prix()
returns trigger
language plpgsql as $$
declare
  v_admin text := nullif(current_setting('app.admin_id', true), '');
begin
  if tg_table_name = 'grille_tarifaire' then
    if tg_op = 'UPDATE' and new.prix is not distinct from old.prix then return null; end if;
    insert into historique_prix (table_source, produit, palier_pays, ancien_prix, nouveau_prix, modifie_par)
    values (tg_table_name, coalesce(new.produit, old.produit), coalesce(new.palier_pays, old.palier_pays),
            case when tg_op = 'INSERT' then null else old.prix end,
            case when tg_op = 'DELETE' then null else new.prix end, v_admin);
  else
    if tg_op = 'UPDATE' and new.prix_par_cv is not distinct from old.prix_par_cv then return null; end if;
    insert into historique_prix (table_source, produit, tranche_min, ancien_prix, nouveau_prix, modifie_par)
    values (tg_table_name, 'analyse_multi_cv', coalesce(new.min_cv, old.min_cv),
            case when tg_op = 'INSERT' then null else old.prix_par_cv end,
            case when tg_op = 'DELETE' then null else new.prix_par_cv end, v_admin);
  end if;
  return null;
end;
$$;

create trigger trg_grille_tarifaire_historique
  after insert or update or delete on grille_tarifaire
  for each row execute function fn_historique_prix();

create trigger trg_grille_analyse_multi_cv_historique
  after insert or update or delete on grille_analyse_multi_cv
  for each row execute function fn_historique_prix();

-- ----------------------------------------------------------------------------
-- Cohérence de la grille vérifiée à la fin de la transaction (et non ligne par ligne) :
-- l'administrateur peut modifier ensemble les deux paliers d'un même produit
-- (ex. revelation_profil, correction_cv) ou plusieurs niveaux d'une chaîne de prix.
-- Une grille incohérente reste refusée au commit.
-- ----------------------------------------------------------------------------

drop trigger if exists trg_grille_tarifaire_coherence on grille_tarifaire;

create constraint trigger trg_grille_tarifaire_coherence
  after insert or update on grille_tarifaire
  deferrable initially deferred
  for each row execute function fn_check_grille_coherence();

-- ----------------------------------------------------------------------------
-- Utilisateurs inclus dans un abonnement (droits d'accès). L'abonnement Platinium
-- inclut 2 utilisateurs et l'accès API ; null = non limité par la grille (non précisé pour les autres
-- abonnements). Valeur modifiable par l'administrateur, comme les prix.
-- Un abonnement ne peut pas avoir plus de comptes recruteurs actifs que de places incluses.
-- ----------------------------------------------------------------------------

alter table grille_tarifaire add column if not exists utilisateurs_inclus integer check (utilisateurs_inclus > 0);

alter table grille_tarifaire add column if not exists acces_api boolean not null default false;
alter table grille_tarifaire add column if not exists analyse_multi_cv_illimitee boolean not null default false;

-- Platinium : accès API, analyse multi-CV illimitée, 2 utilisateurs (prix unique dans les deux paliers).
update grille_tarifaire
   set utilisateurs_inclus = 2, acces_api = true, analyse_multi_cv_illimitee = true
 where produit = 'abonnement_platinium';

create or replace function fn_check_utilisateurs_abonnement()
returns trigger
language plpgsql as $$
declare
  v_max integer;
  v_nb  integer;
begin
  if new.abonnement_palier is null then
    return new;
  end if;
  select min(utilisateurs_inclus) into v_max from grille_tarifaire where produit = new.abonnement_palier;
  if v_max is null then
    return new;
  end if;
  select count(*) into v_nb from comptes_recruteurs
   where entreprise_id = new.entreprise_id and abonnement_palier = new.abonnement_palier and id <> new.id;
  if v_nb + 1 > v_max then
    raise exception 'Abonnement % : % utilisateur(s) maximum inclus (entreprise %)', new.abonnement_palier, v_max, new.entreprise_id;
  end if;
  return new;
end;
$$;

create trigger trg_comptes_recruteurs_utilisateurs
  before insert or update of abonnement_palier, entreprise_id on comptes_recruteurs
  for each row execute function fn_check_utilisateurs_abonnement();
