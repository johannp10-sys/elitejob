-- ============================================================================
-- Corrections de l'audit du 19/12/2026, lot 3 « Analyse multi-CV » (DT-048) — PROPOSITION
-- DE SCHÉMA, à relire par le fondateur avant `supabase db push`.
--
-- M1. Une analyse payante n'est créée que si l'entreprise peut être facturée (pays de
--     facturation, pays ouvert, agrégateur actif) : plus d'analyse « à payer » sans commande.
-- M2, M3. Chaque fichier est rattaché à un numéro stable dès sa préparation ; une position est
--     réservée avant l'appel IA (deux envois du même numéro ne lisent qu'un CV) ; l'état de
--     l'analyse (faits, manquants) est lu sur les lignes réellement enregistrées.
-- M4. Une seule commande en attente par analyse ; toute commande qui a visé une analyse reste
--     rattachée : une confirmation tardive livre l'analyse ou ouvre une anomalie visible.
-- I3. Suppression des CV externes tracée (date, échecs), purge des fichiers lus, échoués ou
--     abandonnés après le délai de conservation.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- M1. Facturation possible avant la création d'une analyse payante
-- ----------------------------------------------------------------------------

create or replace function fn_exiger_facturable_entreprise(p_entreprise uuid)
returns void
language plpgsql stable
set search_path = public, pg_temp as $$
declare v_pays text; v_etat text;
begin
  select tariff_country into v_pays from entreprises where id = p_entreprise;
  if v_pays is null then
    raise exception 'Pays de facturation non déterminé : paiement impossible pour l''instant';
  end if;
  select etat into v_etat from pays where code = v_pays;
  if v_etat is distinct from 'ouvert' then
    raise exception 'Le pays % n''est pas ouvert à la vente', v_pays;
  end if;
  if fn_agregateur_actif_pour_pays(v_pays) is null then
    raise exception 'Aucun agrégateur actif pour le pays %', v_pays;
  end if;
end;
$$;

create or replace function fn_creer_analyse_multi_cv(
  p_recruteur uuid, p_mode text, p_offre uuid, p_poste text, p_description text, p_criteres text[], p_nb_cv integer)
returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_entreprise uuid; v_illimitee boolean; v_montant numeric; v_id uuid; v_criteres text[]; v_statut text;
begin
  select entreprise_id into v_entreprise from comptes_recruteurs where id = p_recruteur;
  if v_entreprise is null then
    raise exception 'Recruteur inconnu';
  end if;
  if p_mode is null or p_mode not in ('classement', 'diagnostic') then
    raise exception 'Mode d''analyse inconnu';
  end if;
  if p_nb_cv is null or p_nb_cv not between 1 and 500 then
    raise exception 'Nombre de CV : 1 à 500';
  end if;
  if p_offre is not null and not exists (select 1 from offres where id = p_offre and entreprise_id = v_entreprise) then
    raise exception 'Offre introuvable';
  end if;
  if p_mode = 'classement' and p_offre is null and length(btrim(coalesce(p_poste, ''))) < 2 then
    raise exception 'Poste visé obligatoire pour un classement';
  end if;
  v_criteres := array(
    select left(btrim(c), 100) from unnest(coalesce(p_criteres, '{}'::text[])) c where btrim(c) <> '' limit 8);
  v_illimitee := fn_analyse_multi_cv_illimitee(v_entreprise);
  -- M1 : rien n'est créé si la commande ne pourra pas l'être (même message que la commande).
  if not v_illimitee then
    perform fn_exiger_facturable_entreprise(v_entreprise);
  end if;
  v_montant := case when v_illimitee then 0 else fn_prix_analyse_multi_cv(p_nb_cv) end;
  v_statut := case when v_illimitee then 'prete' else 'a_payer' end;

  insert into analyses_multi_cv (entreprise_id, recruteur_id, mode, offre_id, poste, description_poste, criteres,
                                 nb_cv, montant, incluse_abonnement, statut)
  values (v_entreprise, p_recruteur, p_mode, p_offre,
          case when p_offre is null then nullif(left(btrim(coalesce(p_poste, '')), 200), '') end,
          case when p_offre is null then nullif(left(btrim(coalesce(p_description, '')), 8000), '') end,
          v_criteres, p_nb_cv, v_montant, v_illimitee, v_statut)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'montant', v_montant, 'incluse', v_illimitee, 'statut', v_statut);
end;
$$;

-- ----------------------------------------------------------------------------
-- M4. Commandes d'une analyse : une seule en attente, toutes gardées
-- ----------------------------------------------------------------------------

create table commandes_analyses_multi_cv (
  commande_id  uuid not null references commandes(id),
  analyse_id   uuid not null references analyses_multi_cv(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (commande_id, analyse_id)
);

alter table commandes_analyses_multi_cv enable row level security;
create index idx_commandes_analyses_analyse on commandes_analyses_multi_cv (analyse_id);

insert into commandes_analyses_multi_cv (commande_id, analyse_id)
select commande_id, id from analyses_multi_cv where commande_id is not null
on conflict do nothing;

create or replace function fn_controler_commande_analyse()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.commande_id is null or new.commande_id is not distinct from old.commande_id then
    return new;
  end if;
  -- Une commande payée prend toujours la main (confirmation, même tardive) ; une nouvelle commande
  -- en attente n'en remplace jamais une autre encore en attente.
  if old.commande_id is not null
     and not exists (select 1 from commandes c where c.id = new.commande_id and c.statut = 'reussi')
     and exists (select 1 from commandes c where c.id = old.commande_id and c.statut = 'en_attente') then
    raise exception 'Analyse multi-CV déjà commandée : payez la commande en cours';
  end if;
  insert into commandes_analyses_multi_cv (commande_id, analyse_id) values (new.commande_id, new.id)
  on conflict do nothing;
  return new;
end;
$$;

create trigger trg_controle_commande_analyse before update of commande_id on analyses_multi_cv
  for each row execute function fn_controler_commande_analyse();

-- Commande en attente d'une analyse (pour la régler sans en créer une seconde).
create or replace function fn_commande_active_analyse(p_analyse uuid)
returns uuid
language sql stable
set search_path = public, pg_temp as $$
  select c.id from commandes_analyses_multi_cv l join commandes c on c.id = l.commande_id
   where l.analyse_id = p_analyse and c.statut = 'en_attente'
   order by c.created_at desc limit 1;
$$;

alter table anomalies_paiement drop constraint anomalies_paiement_nature_check;
alter table anomalies_paiement add constraint anomalies_paiement_nature_check check (nature in
  ('palier_deja_depasse', 'delta_perime', 'revelation_deja_faite', 'profil_non_visible', 'quota_introuvable',
   'analyse_deja_reglee'));

-- Paiement confirmé : toute analyse visée par cette commande devient prête ; déjà réglée par une
-- autre commande, le paiement est pris et signalé (rapprochement par l'administrateur).
create or replace function fn_analyse_multi_cv_payee()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare l record; v_tx uuid;
begin
  if new.statut = 'reussi' and old.statut is distinct from 'reussi' then
    for l in select a.id, a.statut from commandes_analyses_multi_cv x join analyses_multi_cv a on a.id = x.analyse_id
              where x.commande_id = new.id for update of a loop
      if l.statut = 'a_payer' then
        update analyses_multi_cv set statut = 'prete', commande_id = new.id where id = l.id;
      else
        select id into v_tx from transactions where commande_id = new.id and produit = 'analyse_multi_cv' limit 1;
        insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
        values (new.id, v_tx, 'analyse_deja_reglee', jsonb_build_object('analyse', l.id, 'statut_analyse', l.statut));
      end if;
    end loop;
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- M2, M3, I3. Fichiers d'une analyse : numéro stable, réservation, suppression tracée
-- ----------------------------------------------------------------------------

create table fichiers_analyse_multi_cv (
  analyse_id          uuid not null references analyses_multi_cv(id) on delete cascade,
  chemin              text not null,
  numero              integer not null check (numero between 1 and 500),
  nom_fichier         text,
  prepare_le          timestamptz not null default now(),
  reserve_le          timestamptz,
  supprime_le         timestamptz,
  echecs_suppression  integer not null default 0,
  primary key (analyse_id, chemin)
);

alter table fichiers_analyse_multi_cv enable row level security;
create index idx_fichiers_analyse_numero on fichiers_analyse_multi_cv (analyse_id, numero);
create index idx_fichiers_analyse_purge on fichiers_analyse_multi_cv (prepare_le) where supprime_le is null;
create index idx_fichiers_analyse_chemin on fichiers_analyse_multi_cv (chemin) where supprime_le is null;

-- Fichier préparé pour un numéro : refusé si ce numéro est déjà lu.
create or replace function fn_preparer_fichier_analyse(p_analyse uuid, p_numero integer, p_chemin text, p_nom text)
returns void
language plpgsql
set search_path = public, pg_temp as $$
declare a analyses_multi_cv%rowtype;
begin
  select * into a from analyses_multi_cv where id = p_analyse;
  if not found then raise exception 'Analyse multi-CV introuvable'; end if;
  if a.statut = 'a_payer' then raise exception 'Analyse multi-CV non réglée'; end if;
  if p_numero is null or p_numero not between 1 and a.nb_cv then
    raise exception 'Numéro de CV hors de l''analyse (1 à %)', a.nb_cv;
  end if;
  if exists (select 1 from resultats_analyse_multi_cv where analyse_id = p_analyse and numero = p_numero) then
    raise exception 'CV n°% déjà analysé', p_numero;
  end if;
  insert into fichiers_analyse_multi_cv (analyse_id, chemin, numero, nom_fichier)
  values (p_analyse, p_chemin, p_numero, left(nullif(btrim(coalesce(p_nom, '')), ''), 200));
end;
$$;

-- Réserve une position avant l'appel IA. Faux si le fichier n'a pas été préparé pour ce numéro,
-- si le numéro est déjà lu, ou si une lecture de ce numéro est déjà en cours (moins de p_duree_s).
create or replace function fn_reserver_position_analyse(p_analyse uuid, p_numero integer, p_chemin text, p_duree_s integer)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform 1 from analyses_multi_cv where id = p_analyse for update;
  if not exists (select 1 from fichiers_analyse_multi_cv
                  where analyse_id = p_analyse and chemin = p_chemin and numero = p_numero and supprime_le is null) then
    return false;
  end if;
  if exists (select 1 from resultats_analyse_multi_cv where analyse_id = p_analyse and numero = p_numero) then
    return false;
  end if;
  if exists (select 1 from fichiers_analyse_multi_cv
              where analyse_id = p_analyse and numero = p_numero
                and reserve_le > now() - make_interval(secs => greatest(coalesce(p_duree_s, 300), 1))) then
    return false;
  end if;
  update fichiers_analyse_multi_cv set reserve_le = now() where analyse_id = p_analyse and chemin = p_chemin;
  return true;
end;
$$;

create or replace function fn_liberer_position_analyse(p_analyse uuid, p_chemin text)
returns void
language sql
set search_path = public, pg_temp as $$
  update fichiers_analyse_multi_cv set reserve_le = null where analyse_id = p_analyse and chemin = p_chemin;
$$;

-- État lu sur les lignes enregistrées : nombre de CV lus et numéros manquants (avec le nom du
-- dernier fichier préparé pour ce numéro, pour le rattacher au bon fichier à la reprise).
create or replace function fn_etat_analyse_multi_cv(p_analyse uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'statut', a.statut,
    'faits', (select count(*) from resultats_analyse_multi_cv r where r.analyse_id = a.id),
    'manquants', coalesce((
      select jsonb_agg(jsonb_build_object('numero', n, 'nom', (
               select f.nom_fichier from fichiers_analyse_multi_cv f
                where f.analyse_id = a.id and f.numero = n order by f.prepare_le desc limit 1)) order by n)
        from generate_series(1, a.nb_cv) n
       where not exists (select 1 from resultats_analyse_multi_cv r where r.analyse_id = a.id and r.numero = n)
    ), '[]'::jsonb))
  from analyses_multi_cv a where a.id = p_analyse;
$$;

alter function fn_lire_analyse_multi_cv(uuid, uuid) rename to fn_lire_analyse_multi_cv_base;

create or replace function fn_lire_analyse_multi_cv(p_recruteur uuid, p_analyse uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select b || jsonb_build_object('manquants', fn_etat_analyse_multi_cv(p_analyse) -> 'manquants',
                                 'commandeActive', fn_commande_active_analyse(p_analyse))
    from fn_lire_analyse_multi_cv_base(p_recruteur, p_analyse) b
   where b is not null;
$$;

-- Suppression tracée (I3) : réussie (date) ou échouée (compteur, reprise par la purge).
create or replace function fn_marquer_fichier_analyse_supprime(p_chemin text, p_reussi boolean)
returns void
language sql
set search_path = public, pg_temp as $$
  update fichiers_analyse_multi_cv
     set supprime_le = case when p_reussi then now() else supprime_le end,
         echecs_suppression = echecs_suppression + case when p_reussi then 0 else 1 end
   where chemin = p_chemin and supprime_le is null;
$$;

-- Fichiers à purger : analyse terminée, ou fichier préparé depuis plus que la durée de
-- conservation (lu, illisible, échoué ou jamais envoyé). Jamais un fichier en cours de lecture.
create or replace function fn_fichiers_analyse_a_purger(p_conservation interval, p_limite integer default 500)
returns setof text
language sql stable
set search_path = public, pg_temp as $$
  select f.chemin
    from fichiers_analyse_multi_cv f join analyses_multi_cv a on a.id = f.analyse_id
   where f.supprime_le is null
     and (
       -- Numéro déjà lu : le fichier ne sert plus (la lecture est finie).
       exists (select 1 from resultats_analyse_multi_cv r where r.analyse_id = f.analyse_id and r.numero = f.numero)
       -- Sinon : analyse terminée ou délai de conservation dépassé, et aucune lecture en cours.
       or ((f.reserve_le is null or f.reserve_le < now() - interval '15 minutes')
           and (a.statut = 'terminee' or f.prepare_le < now() - p_conservation))
     )
   order by f.prepare_le
   limit least(greatest(coalesce(p_limite, 500), 1), 5000);
$$;
