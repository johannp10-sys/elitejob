-- ============================================================================
-- Elite Job — Lot 2 Finance, phase 4 : états financiers
-- ============================================================================
-- Ce que chaque service rapporte, par pays et par période : brut, frais, net attendu, versé, écart.
-- - Frais RÉELS quand le relevé de l'agrégateur est reçu, ESTIMÉS avec le barème en vigueur à la
--   date du paiement sinon, « barème non renseigné » si aucun barème n'existe (aucun chiffre inventé).
-- - Les montants ne se mélangent jamais entre devises.
-- - Les transactions simulées (agrégateur de démonstration) sont exclues des revenus réels et
--   consultables à part (paramètre p_simulees).
-- - Services offerts comptés à part (fn_admin_services_offerts, inchangée).

-- Données financières de chaque transaction (usage interne des fonctions d'administration).
create or replace function fn_transactions_financieres(p_debut timestamptz, p_fin timestamptz)
returns table (
  f_transaction_id uuid, f_date_paiement timestamptz, f_devise text, f_pays text, f_produit text,
  f_type_utilisateur text, f_client_id uuid, f_client_nom text, f_statut text, f_agregateur text,
  f_moyen_paiement text, f_simulee boolean, f_quantite integer, f_brut numeric, f_frais numeric,
  f_net numeric, f_source_frais text, f_reference text)
language sql stable as $$
  select t.id, d.date_p, t.devise, t.pays, t.produit,
         case when t.candidat_id is not null then 'candidat' else 'recruteur' end,
         coalesce(t.candidat_id, t.entreprise_id),
         coalesce(nullif(trim(coalesce(c.prenoms, '') || ' ' || coalesce(c.nom, '')), ''), e.nom),
         t.statut, t.agregateur, t.moyen_paiement, t.simulee, t.quantite, t.montant_du,
         case when t.statut <> 'reussi' then null
              when r.id is not null and r.statut = 'reussi' then r.frais
              when b.taux_pct is not null then round(t.montant_du * b.taux_pct / 100 + b.montant_fixe, 2)
         end,
         case when t.statut <> 'reussi' then null
              when r.id is not null and r.statut = 'reussi' then r.montant_net
              when b.taux_pct is not null then t.montant_du - round(t.montant_du * b.taux_pct / 100 + b.montant_fixe, 2)
         end,
         case when t.statut <> 'reussi' then null
              when r.id is not null and r.statut = 'reussi' then 'reel'
              when b.taux_pct is not null then 'estime'
              else 'bareme_non_renseigne'
         end,
         t.reference_paiement
    from transactions t
    left join candidats c on c.id = t.candidat_id
    left join entreprises e on e.id = t.entreprise_id
    left join releves_agregateur r on r.agregateur = t.agregateur and r.reference_paiement = t.reference_paiement
    left join lateral (
      select min(x.created_at) as date_reussi from transactions_evenements x
       where x.transaction_id = t.id and x.statut = 'reussi') ev on true
    cross join lateral (select coalesce(ev.date_reussi, t.created_at) as date_p) d
    left join lateral fn_bareme_frais(t.agregateur, t.moyen_paiement, t.devise, d.date_p) b on true
   where d.date_p >= p_debut and d.date_p < p_fin
$$;

-- ----------------------------------------------------------------------------
-- 1. État des paiements : devise x service x pays x type d'utilisateur x statut
-- ----------------------------------------------------------------------------

drop function if exists fn_admin_etat_paiements(uuid, timestamptz, timestamptz);
create or replace function fn_admin_etat_paiements(
  p_acteur uuid, p_debut timestamptz, p_fin timestamptz, p_simulees boolean default false)
returns table (devise text, produit text, pays text, type_utilisateur text, statut text, nb bigint, quantite bigint, montant numeric)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.lire');
  return query
    select f.f_devise, f.f_produit, f.f_pays, f.f_type_utilisateur, f.f_statut,
           count(*), sum(f.f_quantite)::bigint, coalesce(sum(f.f_brut), 0)
      from fn_transactions_financieres(p_debut, p_fin) f
     where f.f_simulee = coalesce(p_simulees, false)
     group by f.f_devise, f.f_produit, f.f_pays, f.f_type_utilisateur, f.f_statut
     order by 1, 2, 3, 4, 5;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Ce que chaque service rapporte : brut, frais, net attendu (réel ou estimé)
-- ----------------------------------------------------------------------------

create or replace function fn_admin_revenus_par_service(
  p_acteur uuid, p_debut timestamptz, p_fin timestamptz,
  p_pays text[] default null, p_services text[] default null,
  p_type_utilisateur text default null, p_simulees boolean default false)
returns table (devise text, produit text, pays text, nb bigint, quantite bigint, brut numeric, frais numeric,
               net_attendu numeric, nb_reel bigint, nb_estime bigint, nb_sans_bareme bigint)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.lire');
  return query
    select f.f_devise, f.f_produit, f.f_pays, count(*), sum(f.f_quantite)::bigint,
           sum(f.f_brut), coalesce(sum(f.f_frais), 0), coalesce(sum(f.f_net), 0),
           count(*) filter (where f.f_source_frais = 'reel'),
           count(*) filter (where f.f_source_frais = 'estime'),
           count(*) filter (where f.f_source_frais = 'bareme_non_renseigne')
      from fn_transactions_financieres(p_debut, p_fin) f
     where f.f_statut = 'reussi' and f.f_simulee = coalesce(p_simulees, false)
       and (p_pays is null or f.f_pays = any (p_pays))
       and (p_services is null or f.f_produit = any (p_services))
       and (p_type_utilisateur is null or f.f_type_utilisateur = p_type_utilisateur)
     group by f.f_devise, f.f_produit, f.f_pays
     order by 1, 2, 3;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Ce que l'agrégateur doit remettre, comparé à ce qu'il a versé
-- ----------------------------------------------------------------------------

create or replace function fn_admin_synthese_versements(
  p_acteur uuid, p_debut timestamptz, p_fin timestamptz, p_agregateur text default null)
returns table (agregateur text, devise text, brut numeric, frais numeric, net_attendu numeric,
               verse numeric, ecart numeric, nb_sans_bareme bigint)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.lire');
  return query
    with attendu as (
      select f.f_agregateur as ag, f.f_devise as dv, sum(f.f_brut) as brut, coalesce(sum(f.f_frais), 0) as frais,
             coalesce(sum(f.f_net), 0) as net,
             count(*) filter (where f.f_source_frais = 'bareme_non_renseigne') as sans_bareme
        from fn_transactions_financieres(p_debut, p_fin) f
       where f.f_statut = 'reussi' and not f.f_simulee and f.f_agregateur is not null
       group by f.f_agregateur, f.f_devise),
    verse as (
      select v.agregateur as ag, v.devise as dv, sum(v.montant) as montant
        from versements_agregateur v
       where v.date_versement >= p_debut and v.date_versement < p_fin
       group by v.agregateur, v.devise)
    select coalesce(a.ag, v.ag), coalesce(a.dv, v.dv), coalesce(a.brut, 0), coalesce(a.frais, 0), coalesce(a.net, 0),
           coalesce(v.montant, 0), coalesce(v.montant, 0) - coalesce(a.net, 0), coalesce(a.sans_bareme, 0)
      from attendu a full join verse v on v.ag = a.ag and v.dv = a.dv
     where p_agregateur is null or coalesce(a.ag, v.ag) = p_agregateur
     order by 1, 2;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Liste des paiements : service(s), pays (un ou plusieurs), période, statut, type de client
--    Seul le nom du client est exposé ; chaque consultation est journalisée.
-- ----------------------------------------------------------------------------

drop function if exists fn_admin_liste_paiements(uuid, text, timestamptz, timestamptz, text, text);
create or replace function fn_admin_liste_paiements(
  p_acteur uuid, p_debut timestamptz, p_fin timestamptz,
  p_pays text[] default null, p_services text[] default null,
  p_statut text default null, p_type_utilisateur text default null, p_simulees boolean default false)
returns table (date_paiement timestamptz, pays text, devise text, type_utilisateur text, client_id uuid,
               client_nom text, produit text, quantite integer, montant numeric, frais numeric, net numeric,
               source_frais text, statut text, moyen_paiement text, agregateur text, simulee boolean,
               reference_paiement text)
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.lire');
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'liste_paiements_consultee', jsonb_build_object(
          'debut', p_debut, 'fin', p_fin, 'pays', p_pays, 'services', p_services, 'statut', p_statut,
          'type_utilisateur', p_type_utilisateur, 'simulees', coalesce(p_simulees, false)));
  return query
    select f.f_date_paiement, f.f_pays, f.f_devise, f.f_type_utilisateur, f.f_client_id, f.f_client_nom,
           f.f_produit, f.f_quantite, f.f_brut, f.f_frais, f.f_net, f.f_source_frais, f.f_statut,
           f.f_moyen_paiement, f.f_agregateur, f.f_simulee, f.f_reference
      from fn_transactions_financieres(p_debut, p_fin) f
     where f.f_simulee = coalesce(p_simulees, false)
       and (p_pays is null or f.f_pays = any (p_pays))
       and (p_services is null or f.f_produit = any (p_services))
       and (p_statut is null or f.f_statut = p_statut)
       and (p_type_utilisateur is null or f.f_type_utilisateur = p_type_utilisateur)
     order by f.f_date_paiement, f.f_client_nom;
end;
$$;

-- search_path fixe sur les fonctions fn_*.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'fn\_%' and p.prokind = 'f'
  loop
    execute format('alter function %s set search_path = public, pg_temp', r.sig);
  end loop;
end;
$$;
