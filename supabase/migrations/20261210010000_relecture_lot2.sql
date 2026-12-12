-- ============================================================================
-- Elite Job — Lot 2 Finance : corrections de la relecture SQL (10/12/2026)
-- ============================================================================
-- Relecture des migrations 20261107010000 à 20261208010000 (non poussées). Corrections :
-- 1. Anonymat : une révélation payée n'est accordée à la confirmation que si le profil est
--    toujours visible des recruteurs (il a pu être rétrogradé depuis la commande).
-- 2. Un paiement confirmé par l'agrégateur ne peut pas être refusé (l'argent est pris). Quand
--    l'activation n'a plus de sens, elle est consignée dans `anomalies_paiement`, visible dans la
--    console : palier déjà dépassé (deux commandes de palier confirmées), révélation déjà faite,
--    profil devenu invisible, quota d'abonnement disparu de la grille. Le traitement (avoir,
--    geste commercial) est une décision du fondateur, hors de cette migration.
-- 3. Droits : aucune fonction exécutable par public, anon ou authenticated, y compris les
--    fonctions créées plus tard (privilège par défaut global, pas seulement par schéma).
-- 4. Agrégateur de démonstration : seul le super-administrateur l'associe à un pays.
--    Un paiement qui ne rend pas le service (palier déjà atteint, révélation impossible) ne crée
--    pas de fourniture : il apparaît aussi comme « paiement sans service ».
-- 5. Frais réels répartis sur les lignes d'une commande : la somme égale le relevé.
-- 6. Révélation du quota idempotente même en cas d'appels simultanés.
-- 7. Codes pays et agrégateur normalisés dans les fonctions d'administration ; index manquants.
-- 8. Un gestionnaire ne peut pas faire passer un pays sur l'agrégateur de démonstration en
--    désactivant ou en reléguant l'agrégateur réel (super-administrateur seul).
-- ============================================================================

create table anomalies_paiement (
  id              uuid primary key default gen_random_uuid(),
  commande_id     uuid references commandes(id),
  transaction_id  uuid not null references transactions(id),
  nature          text not null check (nature in
                    ('palier_deja_depasse', 'delta_perime', 'revelation_deja_faite', 'profil_non_visible', 'quota_introuvable')),
  detail          jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);

alter table anomalies_paiement enable row level security;
create index idx_anomalies_paiement_date on anomalies_paiement (created_at);
create index idx_anomalies_paiement_commande on anomalies_paiement (commande_id);
create index idx_anomalies_paiement_transaction on anomalies_paiement (transaction_id);

create trigger trg_immuable_anomalies_paiement before update or delete on anomalies_paiement
  for each row execute function fn_immuable();
create trigger trg_truncate_anomalies_paiement before truncate on anomalies_paiement
  for each statement execute function fn_immuable();

-- ----------------------------------------------------------------------------
-- Activation à la confirmation (anonymat, palier, quota)
-- ----------------------------------------------------------------------------

create or replace function fn_activer_ligne(p_transaction uuid)
returns void
language plpgsql as $$
declare
  t transactions%rowtype;
  v_palier_pays text; v_quota integer; v_illimite boolean; v_palier_actuel text;
  v_livre boolean := true;  -- faux si ce paiement ne rend pas le service : pas de fourniture
begin
  select * into t from transactions where id = p_transaction;

  if fn_palier_rank(t.produit) is not null then
    -- Le delta a été calculé à la commande depuis palier_avant. Si le palier payé a changé
    -- entre-temps (autre commande confirmée avant), le paiement est pris mais signalé.
    select palier_paye into v_palier_actuel from candidats where id = t.candidat_id for update;
    if v_palier_actuel is distinct from t.palier_avant then
      -- Palier déjà atteint ou dépassé : rien n'est rendu. Sinon la montée est appliquée mais
      -- le delta payé a été calculé sur un palier périmé (trop-perçu).
      if v_palier_actuel is not null and fn_palier_rank(v_palier_actuel) >= fn_palier_rank(t.produit) then
        v_livre := false;
      end if;
      insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
      values (t.commande_id, t.id, case when v_livre then 'delta_perime' else 'palier_deja_depasse' end,
              jsonb_build_object('palier_commande', t.produit, 'palier_avant_commande', t.palier_avant,
                                 'palier_a_la_confirmation', v_palier_actuel));
    end if;
    -- Palier payé : on ne redescend jamais (le plus haut palier payé fait foi).
    update candidats set palier_paye = t.produit
     where id = t.candidat_id
       and (palier_paye is null or fn_palier_rank(palier_paye) < fn_palier_rank(t.produit));
  elsif t.produit like 'abonnement\_%' then
    select p.palier_pays into v_palier_pays from pays p where p.code = t.pays;
    select g.quota_cv_30j, g.quota_illimite into v_quota, v_illimite
      from grille_tarifaire g where g.produit = t.produit and g.palier_pays = v_palier_pays and g.devise = t.devise;
    if not found then
      -- Ligne de grille disparue depuis la commande (palier du pays modifié) : on reprend le
      -- quota du même abonnement dans un autre palier, et on le signale. Sans aucun quota connu,
      -- l'abonnement n'est pas créé : l'anomalie attend la décision de l'administrateur.
      select g.quota_cv_30j, g.quota_illimite into v_quota, v_illimite
        from grille_tarifaire g where g.produit = t.produit and g.devise = t.devise order by g.palier_pays limit 1;
      insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
      values (t.commande_id, t.id, 'quota_introuvable',
              jsonb_build_object('produit', t.produit, 'palier_pays', v_palier_pays, 'devise', t.devise,
                                 'quota_repris', v_quota, 'illimite_repris', v_illimite));
      if v_quota is null and not coalesce(v_illimite, false) then
        v_livre := false;
      end if;
    end if;
    if v_livre then
      insert into abonnements_recruteurs (entreprise_id, pays, niveau, transaction_id, debut, fin, quota_cv, quota_illimite)
      values (t.entreprise_id, t.pays, t.produit, t.id, now(), now() + interval '30 days',
              case when coalesce(v_illimite, false) then null else v_quota end, coalesce(v_illimite, false));
    end if;
  elsif t.produit = 'revelation_profil' then
    -- Anonymat : la visibilité est revérifiée à la confirmation (le profil a pu être rétrogradé).
    if not exists (select 1 from candidats where id = t.cible_candidat_id and visible_recruteur) then
      v_livre := false;
      insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
      values (t.commande_id, t.id, 'profil_non_visible', jsonb_build_object('candidat_id', t.cible_candidat_id));
    else
      insert into revelations_profil (entreprise_id, candidat_id, transaction_id)
      values (t.entreprise_id, t.cible_candidat_id, t.id)
      on conflict (entreprise_id, candidat_id) do nothing;
      if not found then
        v_livre := false;
        insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
        values (t.commande_id, t.id, 'revelation_deja_faite', jsonb_build_object('candidat_id', t.cible_candidat_id));
      end if;
    end if;
  end if;

  -- Fourniture : seulement si ce paiement a réellement rendu le service ; sinon le paiement
  -- apparaît aussi dans les contrôles « paiement sans service » en plus de l'anomalie.
  if v_livre then
    insert into fournitures_service (produit, candidat_id, entreprise_id, transaction_id)
    values (t.produit, t.candidat_id, t.entreprise_id, t.id);
  end if;
end;
$$;

create or replace function fn_reveler_profil_quota(p_entreprise uuid, p_candidat uuid)
returns uuid
language plpgsql as $$
declare v_id uuid; a abonnements_recruteurs%rowtype;
begin
  select id into v_id from revelations_profil where entreprise_id = p_entreprise and candidat_id = p_candidat;
  if v_id is not null then
    return v_id;
  end if;
  if not exists (select 1 from candidats where id = p_candidat and visible_recruteur) then
    raise exception 'Ce profil n''est pas visible des recruteurs';
  end if;
  for a in
    select * from abonnements_recruteurs
     where entreprise_id = p_entreprise and debut <= now() and fin > now()
     order by quota_illimite, fin
     for update
  loop
    if a.quota_illimite
       or (select count(*) from revelations_profil r where r.abonnement_id = a.id) < a.quota_cv then
      insert into revelations_profil (entreprise_id, candidat_id, abonnement_id)
      values (p_entreprise, p_candidat, a.id)
      on conflict (entreprise_id, candidat_id) do nothing
      returning id into v_id;
      if v_id is null then  -- appel simultané : la révélation existe déjà
        select id into v_id from revelations_profil where entreprise_id = p_entreprise and candidat_id = p_candidat;
      end if;
      return v_id;
    end if;
  end loop;
  raise exception 'Quota épuisé ou aucun abonnement actif : la révélation est payante';
end;
$$;

-- ----------------------------------------------------------------------------
-- États financiers : reste des arrondis sur la dernière ligne ; filtre indexable
-- ----------------------------------------------------------------------------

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
         coalesce(nullif(trim(coalesce(cd.prenoms, '') || ' ' || coalesce(cd.nom, '')), ''), e.nom),
         t.statut, t.agregateur, t.moyen_paiement, t.simulee, t.quantite, t.montant_du,
         case when t.statut <> 'reussi' then null
              when r.id is not null and r.statut = 'reussi' then fr.frais_ligne
              when b.taux_pct is not null then round(t.montant_du * b.taux_pct / 100 + b.montant_fixe * fr.part, 2)
         end,
         case when t.statut <> 'reussi' then null
              when r.id is not null and r.statut = 'reussi' then t.montant_du - fr.frais_ligne
              when b.taux_pct is not null then t.montant_du - round(t.montant_du * b.taux_pct / 100 + b.montant_fixe * fr.part, 2)
         end,
         case when t.statut <> 'reussi' then null
              when r.id is not null and r.statut = 'reussi' then 'reel'
              when b.taux_pct is not null then 'estime'
              else 'bareme_non_renseigne'
         end,
         coalesce(co.reference_paiement, t.reference_paiement)
    from transactions t
    left join commandes co on co.id = t.commande_id
    left join candidats cd on cd.id = t.candidat_id
    left join entreprises e on e.id = t.entreprise_id
    left join releves_agregateur r
      on r.agregateur = t.agregateur and r.reference_paiement = coalesce(co.reference_paiement, t.reference_paiement)
    left join lateral (
      select min(x.created_at) as date_reussi from transactions_evenements x
       where x.transaction_id = t.id and x.statut = 'reussi') ev on true
    cross join lateral (select coalesce(ev.date_reussi, t.created_at) as date_p) d
    cross join lateral (
      select case when co.id is null then 1::numeric else t.montant_du / co.montant_total end as part,
             case when co.id is null then r.frais
                  -- la dernière ligne reçoit le reste des arrondis : la somme égale le relevé
                  when t.reference_paiement = (select max(t2.reference_paiement) from transactions t2 where t2.commande_id = co.id)
                    then r.frais - (select coalesce(sum(round(r.frais * t2.montant_du / co.montant_total, 2)), 0)
                                      from transactions t2 where t2.commande_id = co.id and t2.id <> t.id)
                  else round(r.frais * t.montant_du / co.montant_total, 2) end as frais_ligne
    ) fr
    left join lateral fn_bareme_frais(t.agregateur, t.moyen_paiement, t.devise, d.date_p) b on true
   where t.created_at < p_fin  -- payé après sa création : permet l'index sur created_at
     and d.date_p >= p_debut and d.date_p < p_fin
$$;

-- ----------------------------------------------------------------------------
-- Administration : agrégateur de démonstration, codes pays normalisés
-- ----------------------------------------------------------------------------

-- Après un changement d'agrégateur : si l'un des pays touchés passe (ou reste) sur un agrégateur
-- de démonstration, seul le super-administrateur peut l'avoir voulu. Appelée APRÈS la
-- modification : une exception annule tout.
create or replace function fn_exiger_super_admin_si_demo(p_acteur uuid, p_pays text[])
returns void
language plpgsql stable as $$
begin
  if exists (select 1 from unnest(p_pays) x(pays)
               join agregateurs a on a.code = fn_agregateur_actif_pour_pays(x.pays)
              where a.mode = 'demo') then
    perform fn_exiger_super_admin(p_acteur);
  end if;
end;
$$;

create or replace function fn_admin_changer_actif_agregateur(p_acteur uuid, p_code text, p_actif boolean)
returns void
language plpgsql as $$
declare v agregateurs%rowtype;
begin
  perform fn_exiger_droit(p_acteur, 'agregateurs.gerer');
  p_code := lower(btrim(p_code));
  select * into v from agregateurs where code = p_code;
  if not found then
    raise exception 'Agrégateur inconnu : %', p_code;
  end if;
  if p_actif and v.mode = 'demo' then
    perform fn_exiger_super_admin(p_acteur);
  end if;
  update agregateurs set actif = p_actif where code = p_code;
  perform fn_exiger_super_admin_si_demo(p_acteur,
    array(select ap.pays from agregateurs_pays ap where ap.agregateur = p_code));
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, case when p_actif then 'agregateur_active' else 'agregateur_desactive' end,
          jsonb_build_object('code', p_code, 'mode', v.mode));
end;
$$;

create or replace function fn_admin_associer_agregateur_pays(
  p_acteur uuid, p_agregateur text, p_pays text, p_priorite integer, p_actif boolean)
returns void
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'agregateurs.gerer');
  p_agregateur := lower(btrim(p_agregateur));
  p_pays := upper(btrim(p_pays));
  -- L'agrégateur de démonstration n'encaisse rien : seul le super-administrateur l'associe à un pays.
  if exists (select 1 from agregateurs where code = p_agregateur and mode = 'demo') then
    perform fn_exiger_super_admin(p_acteur);
  end if;
  if not exists (select 1 from agregateurs where code = p_agregateur) then
    raise exception 'Agrégateur inconnu : %', p_agregateur;
  end if;
  if not exists (select 1 from pays where code = p_pays) then
    raise exception 'Pays inconnu : %', p_pays;
  end if;
  insert into agregateurs_pays (agregateur, pays, priorite, actif)
  values (p_agregateur, p_pays, coalesce(p_priorite, 1), coalesce(p_actif, true))
  on conflict (agregateur, pays) do update set priorite = excluded.priorite, actif = excluded.actif;
  perform fn_exiger_super_admin_si_demo(p_acteur, array[p_pays]);
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'agregateur_pays_defini',
          jsonb_build_object('agregateur', p_agregateur, 'pays', p_pays, 'priorite', coalesce(p_priorite, 1), 'actif', coalesce(p_actif, true)));
end;
$$;

create or replace function fn_admin_modifier_pays(
  p_acteur uuid, p_code text, p_nom text, p_devise text, p_palier text, p_indicatif text)
returns void
language plpgsql as $$
declare v pays%rowtype;
begin
  perform fn_exiger_droit(p_acteur, 'pays.gerer');
  p_code := upper(btrim(p_code));
  p_palier := lower(btrim(p_palier));
  if p_devise is null or btrim(p_devise) = '' then
    raise exception 'Devise obligatoire pour %', p_code;
  end if;
  select * into v from pays where code = p_code;
  if not found then
    raise exception 'Pays inconnu : %', p_code;
  end if;
  if upper(btrim(p_devise)) <> v.devise and exists (select 1 from transactions where pays = p_code) then
    raise exception 'La devise de % ne peut plus changer : des transactions existent', p_code;
  end if;
  if p_palier is distinct from v.palier_pays and v.etat = 'ouvert' then
    raise exception 'Le palier de % ne se modifie pas tant que le pays est ouvert', p_code;
  end if;
  update pays set nom = btrim(p_nom), devise = upper(btrim(p_devise)), palier_pays = p_palier, indicatif_tel = p_indicatif
   where code = p_code;
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'pays_modifie', jsonb_build_object('code', p_code, 'devise', upper(btrim(p_devise)), 'palier', p_palier));
end;
$$;

create or replace function fn_admin_changer_etat_pays(p_acteur uuid, p_code text, p_etat text)
returns void
language plpgsql as $$
declare
  v pays%rowtype;
  v_problemes text[];
begin
  perform fn_exiger_droit(p_acteur, 'pays.gerer');
  p_code := upper(btrim(p_code));
  select * into v from pays where code = p_code;
  if not found then
    raise exception 'Pays inconnu : %', p_code;
  end if;
  if p_etat not in ('en_preparation', 'ouvert', 'ferme') then
    raise exception 'État inconnu : %', p_etat;
  end if;
  if p_etat = 'en_preparation' and v.etat <> 'en_preparation' then
    raise exception 'Un pays déjà ouvert ou fermé ne revient pas en préparation';
  end if;
  if p_etat = 'ouvert' then
    v_problemes := fn_pays_verifier_ouverture(p_code);
    if coalesce(array_length(v_problemes, 1), 0) > 0 then
      raise exception 'Le pays % n''est pas prêt : %', p_code, array_to_string(v_problemes, ' ; ');
    end if;
  end if;
  update pays
     set etat = p_etat,
         ouvert_le = case when p_etat = 'ouvert' and ouvert_le is null then now() else ouvert_le end
   where code = p_code;
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'pays_etat_change', jsonb_build_object('code', p_code, 'de', v.etat, 'vers', p_etat));
end;
$$;

-- ----------------------------------------------------------------------------
-- Console : anomalies comptées et listées (droit console.lire)
-- ----------------------------------------------------------------------------

create or replace function fn_admin_tableau_de_bord(p_acteur uuid, p_debut timestamptz, p_fin timestamptz)
returns table (indicateur text, devise text, nombre bigint, montant numeric)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'console.lire');
  return query
    select 'inscriptions_candidats'::text, null::text, count(*), null::numeric
      from candidats where created_at >= p_debut and created_at < p_fin
    union all
    select 'inscriptions_recruteurs', null, count(*), null
      from entreprises where created_at >= p_debut and created_at < p_fin
    union all
    select case when c.simulee then 'paiements_simules_reussis' else 'paiements_reussis' end, c.devise,
           count(*), sum(c.montant_total)
      from commandes c
     where c.statut = 'reussi' and c.confirmee_le >= p_debut and c.confirmee_le < p_fin
     group by c.simulee, c.devise
    union all
    select case when c.simulee then 'paiements_simules_en_attente' else 'paiements_en_attente' end, c.devise,
           count(*), sum(c.montant_total)
      from commandes c where c.statut = 'en_attente'
     group by c.simulee, c.devise
    union all
    select 'abonnements_actifs', null, count(*), null
      from abonnements_recruteurs a where a.debut <= now() and a.fin > now()
    union all
    select 'abonnements_expirant_7j', null, count(*), null
      from abonnements_recruteurs a where a.fin > now() and a.fin <= now() + interval '7 days'
    union all
    select case when t.simulee then 'anomalies_paiement_simulees' else 'anomalies_paiement' end, null, count(*), null
      from anomalies_paiement x join transactions t on t.id = x.transaction_id
     where x.created_at >= p_debut and x.created_at < p_fin
     group by t.simulee;
end;
$$;

create or replace function fn_admin_anomalies_paiement(p_acteur uuid, p_limite integer default 100)
returns table (horodatage timestamptz, nature text, reference text, client_type text, client_id uuid,
               produit text, montant numeric, devise text, simulee boolean, detail jsonb)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'console.lire');
  return query
    select x.created_at, x.nature, coalesce(co.reference_paiement, t.reference_paiement),
           case when t.candidat_id is not null then 'candidat' else 'recruteur' end,
           coalesce(t.candidat_id, t.entreprise_id), t.produit, t.montant_du, t.devise, t.simulee, x.detail
      from anomalies_paiement x
      join transactions t on t.id = x.transaction_id
      left join commandes co on co.id = x.commande_id
     order by x.created_at desc
     limit least(greatest(coalesce(p_limite, 100), 1), 500);
end;
$$;

-- ----------------------------------------------------------------------------
-- Index manquants (clés étrangères et dates lues par la console)
-- ----------------------------------------------------------------------------

create index if not exists idx_candidats_created_at on candidats (created_at);
create index if not exists idx_entreprises_created_at on entreprises (created_at);
create index if not exists idx_abonnements_recruteurs_created_at on abonnements_recruteurs (created_at);
create index if not exists idx_abonnements_recruteurs_pays on abonnements_recruteurs (pays);
create index if not exists idx_commandes_pays on commandes (pays);
create index if not exists idx_transactions_created_at on transactions (created_at);
create index if not exists idx_transactions_cible_candidat on transactions (cible_candidat_id) where cible_candidat_id is not null;

-- ----------------------------------------------------------------------------
-- search_path fixe et accès réservé au backend (service_role seul)
-- ----------------------------------------------------------------------------
-- La révocation par schéma de la migration 20260926050000 ne retire pas le droit EXECUTE
-- accordé à PUBLIC par défaut : on le retire sur les fonctions existantes ET, de façon
-- globale, sur les fonctions créées plus tard. Rôles Supabase absents en test : ignorés.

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

  execute 'revoke execute on all functions in schema public from public';
  -- Global (sans IN SCHEMA) : vaut pour les fonctions créées plus tard par le rôle qui exécute
  -- les migrations, puis par postgres et supabase_admin quand ils existent (dashboard).
  execute 'alter default privileges revoke execute on functions from public';
  begin
    execute 'alter default privileges for role postgres revoke execute on functions from public';
  exception when undefined_object or insufficient_privilege then null;  -- rôle absent ou non autorisé
  end;
  begin
    execute 'alter default privileges for role supabase_admin revoke execute on functions from public';
  exception when undefined_object or insufficient_privilege then null;
  end;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon, authenticated';
    execute 'revoke all on all functions in schema public from anon, authenticated';
    execute 'alter default privileges in schema public revoke all on functions from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on all tables in schema public to service_role';
    execute 'grant execute on all functions in schema public to service_role';
    execute 'alter default privileges in schema public grant execute on functions to service_role';
  end if;
end;
$$;
