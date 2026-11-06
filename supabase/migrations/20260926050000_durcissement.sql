-- ============================================================================
-- Elite Job — Durcissement (corrections de la relecture SQL du 21/10/2026)
-- ============================================================================
-- Vues protégées, accès réservé au backend (service_role), pays non codés en dur,
-- agrégateur et références cohérents, une fourniture par transaction, journaux
-- immuables, super-administrateur protégé, index manquants, traçabilité des quotas.
-- Non traité (décisions du fondateur) : passage d'un statut expiré/échoué à réussi
-- (confirmation tardive), montants des abonnements, devises et table des pays (lot 2).

-- ----------------------------------------------------------------------------
-- B1. Vues financières : droits de l'appelant (et non du propriétaire)
-- ----------------------------------------------------------------------------

alter view v_ecarts_rapprochement        set (security_invoker = true);
alter view v_paiements_sans_service      set (security_invoker = true);
alter view v_services_sans_paiement_valide set (security_invoker = true);

-- ----------------------------------------------------------------------------
-- B2. Pays : plus de liste codée en dur (vision : zone francophone puis Afrique)
-- ----------------------------------------------------------------------------

alter table transactions drop constraint if exists transactions_pays_check;
alter table transactions add constraint transactions_pays_check check (pays is null or pays ~ '^[A-Z]{2}$');

-- ----------------------------------------------------------------------------
-- I2 / I4. Agrégateur et référence cohérents ; « réussi » exige une preuve
-- ----------------------------------------------------------------------------

alter table transactions add constraint chk_transactions_reference_agregateur
  check (reference_paiement is null or agregateur is not null);
alter table transactions add constraint chk_transactions_agregateur_minuscules
  check (agregateur is null or agregateur = lower(btrim(agregateur)));
alter table transactions add constraint chk_transactions_reussi_prouve
  check (statut <> 'reussi' or (reference_paiement is not null and agregateur is not null));
alter table releves_agregateur add constraint chk_releves_agregateur_minuscules
  check (agregateur = lower(btrim(agregateur)));
alter table versements_agregateur add constraint chk_versements_agregateur_minuscules
  check (agregateur = lower(btrim(agregateur)));

-- Garde : liste blanche. Seuls le statut (une fois) et la pose unique de la référence,
-- de l'agrégateur et du moyen de paiement (null -> valeur) sont possibles.
create or replace function fn_transactions_garde()
returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Une transaction ne peut pas être supprimée';
  end if;
  if new.id is distinct from old.id
     or new.created_at is distinct from old.created_at
     or new.montant_du is distinct from old.montant_du
     or new.type is distinct from old.type
     or new.candidat_id is distinct from old.candidat_id
     or new.entreprise_id is distinct from old.entreprise_id
     or new.pays is distinct from old.pays
     or new.produit is distinct from old.produit
     or new.palier_avant is distinct from old.palier_avant
     or new.palier_apres is distinct from old.palier_apres
     or (old.reference_paiement is not null and new.reference_paiement is distinct from old.reference_paiement)
     or (old.agregateur is not null and new.agregateur is distinct from old.agregateur)
     or (old.moyen_paiement is not null and new.moyen_paiement is distinct from old.moyen_paiement) then
    raise exception 'Les champs financiers d''une transaction ne sont pas modifiables';
  end if;
  if new.statut is distinct from old.statut and old.statut <> 'en_attente' then
    raise exception 'Le statut % est définitif', old.statut;
  end if;
  return new;
end;
$$;

-- Source de l'événement de statut : réglage de session app.source (plateforme par défaut).
create or replace function fn_transactions_evenement()
returns trigger
language plpgsql as $$
declare v_source text := coalesce(nullif(current_setting('app.source', true), ''), 'plateforme');
begin
  if tg_op = 'INSERT' or new.statut is distinct from old.statut then
    insert into transactions_evenements (transaction_id, statut, source)
    values (new.id, new.statut, v_source);
  end if;
  return null;
end;
$$;

-- ----------------------------------------------------------------------------
-- I3. Une transaction ne finance qu'une seule fourniture de service
-- ----------------------------------------------------------------------------

create unique index uq_fourniture_par_transaction on fournitures_service (transaction_id)
  where transaction_id is not null;

-- ----------------------------------------------------------------------------
-- I5. Immuabilité : journaux, historiques, relevés ; TRUNCATE interdit
-- ----------------------------------------------------------------------------

create or replace function fn_immuable()
returns trigger
language plpgsql as $$
begin
  raise exception 'La table % est en ajout seul : modification, suppression et vidage interdits', tg_table_name;
end;
$$;

create trigger trg_immuable_journal_admin before update or delete on journal_admin
  for each row execute function fn_immuable();
create trigger trg_immuable_historique_prix before update or delete on historique_prix
  for each row execute function fn_immuable();
create trigger trg_immuable_evenements before update or delete on transactions_evenements
  for each row execute function fn_immuable();
create trigger trg_immuable_releves before update or delete on releves_agregateur
  for each row execute function fn_immuable();
create trigger trg_immuable_versements before update or delete on versements_agregateur
  for each row execute function fn_immuable();

create trigger trg_truncate_journal_admin before truncate on journal_admin
  for each statement execute function fn_immuable();
create trigger trg_truncate_historique_prix before truncate on historique_prix
  for each statement execute function fn_immuable();
create trigger trg_truncate_evenements before truncate on transactions_evenements
  for each statement execute function fn_immuable();
create trigger trg_truncate_releves before truncate on releves_agregateur
  for each statement execute function fn_immuable();
create trigger trg_truncate_versements before truncate on versements_agregateur
  for each statement execute function fn_immuable();
create trigger trg_truncate_transactions before truncate on transactions
  for each statement execute function fn_immuable();
create trigger trg_truncate_fournitures before truncate on fournitures_service
  for each statement execute function fn_immuable();

-- Super-administrateur : jamais supprimé, jamais rétrogradé ni désactivé, même par UPDATE direct.
create or replace function fn_proteger_super_admin()
returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.super_admin then
      raise exception 'Le super-administrateur ne peut pas être supprimé';
    end if;
    return old;
  end if;
  if old.super_admin and (not new.super_admin or not new.actif) then
    raise exception 'Le super-administrateur ne peut être ni rétrogradé ni désactivé';
  end if;
  return new;
end;
$$;

create trigger trg_proteger_super_admin before update or delete on utilisateurs_plateforme
  for each row execute function fn_proteger_super_admin();
create trigger trg_truncate_utilisateurs_plateforme before truncate on utilisateurs_plateforme
  for each statement execute function fn_immuable();

alter table utilisateurs_plateforme add constraint chk_utilisateurs_email_normalise
  check (email = lower(btrim(email)));

-- ----------------------------------------------------------------------------
-- I8. Grille : produit et palier non modifiables ; options réservées aux abonnements ;
--     quotas et nombre d'utilisateurs tracés dans l'historique
-- ----------------------------------------------------------------------------

create or replace function fn_grille_figee()
returns trigger
language plpgsql as $$
begin
  if new.produit is distinct from old.produit or new.palier_pays is distinct from old.palier_pays then
    raise exception 'Le produit et le palier d''une ligne de grille ne sont pas modifiables (supprimer et recréer)';
  end if;
  return new;
end;
$$;

create trigger trg_grille_tarifaire_figee before update on grille_tarifaire
  for each row execute function fn_grille_figee();

alter table grille_tarifaire add constraint chk_grille_options_abonnement check (
  produit like 'abonnement\_%'
  or (not acces_api and not analyse_multi_cv_illimitee and utilisateurs_inclus is null)
);

alter table historique_prix add column if not exists champ text not null default 'prix';

create or replace function fn_historique_prix()
returns trigger
language plpgsql as $$
declare
  v_admin text := nullif(current_setting('app.admin_id', true), '');
begin
  if tg_table_name = 'grille_tarifaire' then
    if tg_op <> 'UPDATE' or new.prix is distinct from old.prix then
      insert into historique_prix (table_source, produit, palier_pays, ancien_prix, nouveau_prix, modifie_par, champ)
      values (tg_table_name, coalesce(new.produit, old.produit), coalesce(new.palier_pays, old.palier_pays),
              case when tg_op = 'INSERT' then null else old.prix end,
              case when tg_op = 'DELETE' then null else new.prix end, v_admin, 'prix');
    end if;
    if tg_op = 'UPDATE' then
      if new.quota_cv_30j is distinct from old.quota_cv_30j then
        insert into historique_prix (table_source, produit, palier_pays, ancien_prix, nouveau_prix, modifie_par, champ)
        values (tg_table_name, new.produit, new.palier_pays, old.quota_cv_30j, new.quota_cv_30j, v_admin, 'quota_cv_30j');
      end if;
      if new.utilisateurs_inclus is distinct from old.utilisateurs_inclus then
        insert into historique_prix (table_source, produit, palier_pays, ancien_prix, nouveau_prix, modifie_par, champ)
        values (tg_table_name, new.produit, new.palier_pays, old.utilisateurs_inclus, new.utilisateurs_inclus, v_admin, 'utilisateurs_inclus');
      end if;
      if new.quota_illimite is distinct from old.quota_illimite then
        insert into historique_prix (table_source, produit, palier_pays, ancien_prix, nouveau_prix, modifie_par, champ)
        values (tg_table_name, new.produit, new.palier_pays, old.quota_illimite::int, new.quota_illimite::int, v_admin, 'quota_illimite');
      end if;
      if new.acces_api is distinct from old.acces_api then
        insert into historique_prix (table_source, produit, palier_pays, ancien_prix, nouveau_prix, modifie_par, champ)
        values (tg_table_name, new.produit, new.palier_pays, old.acces_api::int, new.acces_api::int, v_admin, 'acces_api');
      end if;
      if new.analyse_multi_cv_illimitee is distinct from old.analyse_multi_cv_illimitee then
        insert into historique_prix (table_source, produit, palier_pays, ancien_prix, nouveau_prix, modifie_par, champ)
        values (tg_table_name, new.produit, new.palier_pays, old.analyse_multi_cv_illimitee::int, new.analyse_multi_cv_illimitee::int, v_admin, 'analyse_multi_cv_illimitee');
      end if;
    end if;
  else
    if tg_op = 'UPDATE' and new.prix_par_cv is not distinct from old.prix_par_cv then
      return null;
    end if;
    insert into historique_prix (table_source, produit, tranche_min, ancien_prix, nouveau_prix, modifie_par, champ)
    values (tg_table_name, 'analyse_multi_cv', coalesce(new.min_cv, old.min_cv),
            case when tg_op = 'INSERT' then null else old.prix_par_cv end,
            case when tg_op = 'DELETE' then null else new.prix_par_cv end, v_admin, 'prix_par_cv');
  end if;
  return null;
end;
$$;

-- Limite d'utilisateurs : verrou sur l'entreprise pour deux créations simultanées.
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
  perform 1 from entreprises where id = new.entreprise_id for no key update;
  select count(*) into v_nb from comptes_recruteurs
   where entreprise_id = new.entreprise_id and abonnement_palier = new.abonnement_palier and id <> new.id;
  if v_nb + 1 > v_max then
    raise exception 'Abonnement % : % utilisateur(s) maximum inclus (entreprise %)', new.abonnement_palier, v_max, new.entreprise_id;
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- I9 / M6. Fonctions d'administration : contrôles de saisie
-- ----------------------------------------------------------------------------

create or replace function fn_admin_traiter_ecart(
  p_acteur uuid, p_agregateur text, p_reference text, p_type text, p_etat text, p_motif text)
returns void
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.rapprocher');
  if not exists (select 1 from v_ecarts_rapprochement e
                  where e.agregateur = p_agregateur and e.reference_paiement = p_reference and e.type_ecart = p_type) then
    raise exception 'Écart inconnu : % / % / %', p_agregateur, p_reference, p_type;
  end if;
  if p_etat <> 'ouvert' and length(trim(coalesce(p_motif, ''))) < 5 then
    raise exception 'Un motif est obligatoire pour clore ou expliquer un écart';
  end if;
  insert into ecarts_traitement (agregateur, reference_paiement, type_ecart, etat, motif, traite_par)
  values (p_agregateur, p_reference, p_type, p_etat, p_motif, p_acteur)
  on conflict (agregateur, reference_paiement, type_ecart)
  do update set etat = excluded.etat, motif = excluded.motif, traite_par = excluded.traite_par, traite_le = now();
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'ecart_traite', jsonb_build_object('agregateur', p_agregateur, 'reference', p_reference,
          'type', p_type, 'etat', p_etat, 'motif', p_motif));
end;
$$;

create or replace function fn_admin_offrir_service(
  p_acteur uuid, p_produit text, p_candidat uuid, p_entreprise uuid, p_motif text)
returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  perform fn_exiger_super_admin(p_acteur);
  if length(trim(coalesce(p_motif, ''))) < 5 then
    raise exception 'Un motif est obligatoire pour offrir un service';
  end if;
  if not exists (select 1 from grille_tarifaire where produit = p_produit) then
    raise exception 'Produit % absent de la grille tarifaire', p_produit;
  end if;
  insert into fournitures_service (produit, candidat_id, entreprise_id, offert, motif, accorde_par)
  values (p_produit, p_candidat, p_entreprise, true, p_motif, p_acteur)
  returning id into v_id;
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'service_offert', jsonb_build_object('produit', p_produit, 'motif', p_motif,
          'candidat_id', p_candidat, 'entreprise_id', p_entreprise));
  return v_id;
end;
$$;

create or replace function fn_admin_controle_versement(p_acteur uuid, p_versement uuid)
returns table (attendu numeric, verse numeric, ecart numeric)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.lire');
  if not exists (select 1 from versements_agregateur where id = p_versement) then
    raise exception 'Versement inconnu';
  end if;
  return query
    select coalesce(sum(r.montant_net), 0), v.montant, v.montant - coalesce(sum(r.montant_net), 0)
      from versements_agregateur v
      left join releves_agregateur r
        on r.agregateur = v.agregateur and r.statut = 'reussi'
       and r.date_paiement >= v.periode_debut and r.date_paiement <= v.periode_fin
     where v.id = p_versement
     group by v.id, v.montant;
end;
$$;

create or replace function fn_admin_creer_utilisateur(p_acteur uuid, p_email text, p_nom text, p_droits text[])
returns uuid
language plpgsql as $$
declare
  v_id uuid;
  v_droit text;
begin
  perform fn_exiger_super_admin(p_acteur);
  insert into utilisateurs_plateforme (email, nom, cree_par) values (lower(btrim(p_email)), p_nom, p_acteur)
    returning id into v_id;
  for v_droit in select distinct unnest(coalesce(p_droits, '{}')) loop
    insert into utilisateurs_droits (utilisateur_id, droit_code, accorde_par) values (v_id, v_droit, p_acteur);
  end loop;
  insert into journal_admin (acteur_id, action, cible_id, detail)
    values (p_acteur, 'utilisateur_cree', v_id, jsonb_build_object('email', lower(btrim(p_email)), 'droits', coalesce(p_droits, '{}')));
  return v_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- I6. Index manquants (clés étrangères et filtres des états)
-- ----------------------------------------------------------------------------

create index if not exists idx_transactions_evenements_tx on transactions_evenements (transaction_id, statut, created_at);
create index if not exists idx_transactions_pays_date on transactions (pays, created_at) include (statut, produit);
create index if not exists idx_transactions_statut_date on transactions (statut, created_at);
create index if not exists idx_releves_date_reussi on releves_agregateur (agregateur, date_paiement) where statut = 'reussi';
create index if not exists idx_releves_importe_par on releves_agregateur (importe_par);
create index if not exists idx_versements_importe_par on versements_agregateur (importe_par);
create index if not exists idx_fournitures_candidat on fournitures_service (candidat_id);
create index if not exists idx_fournitures_entreprise on fournitures_service (entreprise_id);
create index if not exists idx_fournitures_accorde_par on fournitures_service (accorde_par);
create index if not exists idx_journal_admin_acteur on journal_admin (acteur_id);
create index if not exists idx_journal_admin_cible on journal_admin (cible_id);
create index if not exists idx_journal_admin_date on journal_admin (created_at desc);
create index if not exists idx_utilisateurs_cree_par on utilisateurs_plateforme (cree_par);
create index if not exists idx_utilisateurs_droits_accorde_par on utilisateurs_droits (accorde_par);
create index if not exists idx_utilisateurs_droits_code on utilisateurs_droits (droit_code);
create index if not exists idx_ecarts_traite_par on ecarts_traitement (traite_par);
create index if not exists idx_historique_prix_date on historique_prix (modifie_le desc);

-- ----------------------------------------------------------------------------
-- I1. Accès réservé au backend : service_role seul (rôles Supabase, absents en test)
--     + search_path fixe sur les fonctions fn_*
-- ----------------------------------------------------------------------------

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

  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon, authenticated';
    execute 'revoke all on all sequences in schema public from anon, authenticated';
    execute 'revoke all on all functions in schema public from public, anon, authenticated';
    execute 'alter default privileges in schema public revoke all on tables from anon, authenticated';
    execute 'alter default privileges in schema public revoke all on sequences from anon, authenticated';
    execute 'alter default privileges in schema public revoke all on functions from public, anon, authenticated';
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on all tables in schema public to service_role';
    execute 'grant all on all sequences in schema public to service_role';
    execute 'grant all on all functions in schema public to service_role';
    execute 'alter default privileges in schema public grant all on tables to service_role';
    execute 'alter default privileges in schema public grant all on sequences to service_role';
    execute 'alter default privileges in schema public grant all on functions to service_role';
  end if;
end;
$$;
