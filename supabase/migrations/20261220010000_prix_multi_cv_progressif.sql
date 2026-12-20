-- ============================================================================
-- Analyse multi-CV : prix progressif par tranches de 50 CV (décision du fondateur,
-- 20/12/2026, constat F1 de l'audit du 19/12/2026, DT-051).
--
-- Avant : le prix de la tranche du volume total s'appliquait à tous les CV du lot,
-- d'où des totaux qui baissaient en passant de 5 à 6, 20 à 21, 50 à 51 et 100 à 101 CV.
-- Après : chaque CV paie le prix de sa tranche (comme un impôt par tranches) ; le total
-- augmente donc toujours avec le nombre de CV, et le prix moyen par CV baisse.
--
-- Montants de départ validés par le fondateur ; ils restent modifiables à tout moment
-- depuis la console (fn_admin_modifier_tranche_analyse), avec historique.
-- Plafond inchangé : 500 CV par analyse.
-- Base sans données clients : aucune analyse réelle n'est concernée par le changement.
-- ============================================================================

-- Trace dans historique_prix : la modification vient de cette décision du fondateur.
-- Réglage de session (et non de transaction) : il vaut même si l'outil d'envoi n'ouvre pas de
-- transaction ; il est effacé à la fin de la migration.
select set_config('app.admin_id', 'decision-fondateur-2026-12-20', false);

-- 1. Cohérence de la grille : en plus des règles existantes (pas de chevauchement,
--    prix par CV non croissant), les tranches doivent se suivre sans trou à partir de 1 CV,
--    sinon le calcul progressif sauterait des CV.
create or replace function fn_check_grille_analyse_multi_cv()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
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
  if exists (
    select 1
      from (select min_cv, lag(max_cv) over (order by min_cv) as max_precedent,
                   row_number() over (order by min_cv) as rang
              from grille_analyse_multi_cv) t
     where (t.rang = 1 and t.min_cv <> 1)
        or (t.rang > 1 and t.min_cv <> t.max_precedent + 1)
  ) then
    raise exception 'Incohérence grille analyse multi-CV : les tranches doivent se suivre sans trou à partir de 1 CV';
  end if;
  return null;
end;
$$;

-- 2. Nouvelles tranches (vérifiées ensemble à la fin de la migration : contrôle différé).
--    Les tranches qui commencent au même nombre de CV sont modifiées en place (l'historique garde
--    l'ancien et le nouveau prix sur la même ligne) ; les autres sont retirées ou ajoutées.
delete from grille_analyse_multi_cv where min_cv not in (1, 51, 101, 151, 201, 251, 301, 351, 401, 451);

update grille_analyse_multi_cv g
   set max_cv = n.max_cv, prix_par_cv = n.prix_par_cv
  from (values (1, 50, 1200), (51, 100, 900), (101, 150, 800)) as n(min_cv, max_cv, prix_par_cv)
 where g.min_cv = n.min_cv;

insert into grille_analyse_multi_cv (min_cv, max_cv, prix_par_cv) values
  (  1,  50, 1200),
  ( 51, 100,  900),
  (101, 150,  800),
  (151, 200,  750),
  (201, 250,  700),
  (251, 300,  650),
  (301, 350,  600),
  (351, 400,  575),
  (401, 450,  550),
  (451, 500,  500)
on conflict (min_cv) do update set max_cv = excluded.max_cv, prix_par_cv = excluded.prix_par_cv;

-- 3. Prix d'une analyse : somme, tranche par tranche, des CV qui y tombent.
--    Refuse un volume inférieur à 1 ou non couvert par la grille (au-delà de 500 CV).
create or replace function fn_prix_analyse_multi_cv(p_nb_cv integer)
returns numeric
language plpgsql stable
set search_path = public, pg_temp as $$
declare
  v_total    numeric;
  v_couverts integer;
begin
  if p_nb_cv is null or p_nb_cv < 1 then
    raise exception 'Volume de CV hors grille : %', p_nb_cv;
  end if;
  select coalesce(sum((least(p_nb_cv, max_cv) - min_cv + 1) * prix_par_cv), 0),
         coalesce(sum(least(p_nb_cv, max_cv) - min_cv + 1), 0)
    into v_total, v_couverts
    from grille_analyse_multi_cv
   where min_cv <= p_nb_cv;
  if v_couverts <> p_nb_cv then
    raise exception 'Volume de CV hors grille : %', p_nb_cv;
  end if;
  -- Montant en francs CFA entiers, même si un prix par CV avec décimales est saisi.
  return round(v_total, 0);
end;
$$;

select set_config('app.admin_id', '', false);
