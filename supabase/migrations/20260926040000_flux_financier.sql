-- ============================================================================
-- Elite Job — Flux financier : état des paiements, rapprochement avec l'agrégateur,
-- règle « pas de paiement confirmé, pas de service fourni » (décisions du 21/10/2026).
-- ============================================================================
-- - Tous les paiements passent par un agrégateur : une référence de paiement unique relie
--   la plateforme et ses relevés.
-- - Transactions non supprimables ; champs financiers non modifiables ; le statut ne change
--   qu'une fois (en_attente -> reussi | echoue | expire) et chaque changement est conservé.
-- - Un service payant n'est fourni que contre une transaction `reussi` du bon produit.
--   Exception : service offert par le super-administrateur, motif obligatoire, compté à part.
-- - Rapprochement : écarts détectés, jamais corrigés en modifiant une transaction ; ils sont
--   traités (ouvert / expliqué / résolu) avec motif, par un détenteur de finance.rapprocher.
-- Non traité ici : choix de l'agrégateur, import automatique (API), frais à la charge de qui,
-- comptabilité interne (migration suivante).

insert into droits_plateforme (code, description) values
  ('finance.lire',       'Consulter l''état des paiements et les écarts de rapprochement'),
  ('finance.rapprocher', 'Importer les relevés de l''agrégateur et traiter les écarts')
on conflict (code) do update set description = excluded.description;

-- ----------------------------------------------------------------------------
-- 1. Transactions : référence, pays figé, produit exact, statuts
-- ----------------------------------------------------------------------------

alter table transactions drop constraint if exists transactions_type_check;
alter table transactions add constraint transactions_type_check check (type in (
  'certification', 'abonnement', 'pack', 'revelation_profil', 'simulation_entretien',
  'correction', 'analyse_multi_cv', 'redaction'
));

alter table transactions add column if not exists reference_paiement text;
alter table transactions add column if not exists agregateur text;
alter table transactions add column if not exists pays text check (pays in ('CI', 'SN', 'ML', 'BF', 'NE'));
alter table transactions add column if not exists produit text;

update transactions set statut = 'en_attente' where statut is null;
alter table transactions alter column statut set default 'en_attente';
alter table transactions alter column statut set not null;
alter table transactions add constraint transactions_statut_check
  check (statut in ('en_attente', 'reussi', 'echoue', 'expire'));

create unique index if not exists uq_transactions_reference on transactions (agregateur, reference_paiement)
  where reference_paiement is not null;

-- Historique des statuts : rien n'est écrasé.
create table transactions_evenements (
  id              uuid primary key default gen_random_uuid(),
  transaction_id  uuid not null references transactions(id),
  statut          text not null,
  source          text not null check (source in ('plateforme', 'agregateur', 'admin')),
  created_at      timestamptz not null default now()
);

alter table transactions_evenements enable row level security;

create or replace function fn_transactions_garde()
returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Une transaction ne peut pas être supprimée';
  end if;
  if new.montant_du is distinct from old.montant_du
     or new.type is distinct from old.type
     or new.candidat_id is distinct from old.candidat_id
     or new.entreprise_id is distinct from old.entreprise_id
     or new.pays is distinct from old.pays
     or new.produit is distinct from old.produit
     or new.agregateur is distinct from old.agregateur
     or (old.reference_paiement is not null and new.reference_paiement is distinct from old.reference_paiement) then
    raise exception 'Les champs financiers d''une transaction ne sont pas modifiables';
  end if;
  if new.statut is distinct from old.statut and old.statut <> 'en_attente' then
    raise exception 'Le statut % est définitif', old.statut;
  end if;
  return new;
end;
$$;

create trigger trg_transactions_garde
  before update or delete on transactions
  for each row execute function fn_transactions_garde();

create or replace function fn_transactions_evenement()
returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.statut is distinct from old.statut then
    insert into transactions_evenements (transaction_id, statut, source)
    values (new.id, new.statut, 'plateforme');
  end if;
  return null;
end;
$$;

create trigger trg_transactions_evenement
  after insert or update on transactions
  for each row execute function fn_transactions_evenement();

-- ----------------------------------------------------------------------------
-- 2. Relevés et versements de l'agrégateur (importés, jamais modifiés ici)
-- ----------------------------------------------------------------------------

create table releves_agregateur (
  id                  uuid primary key default gen_random_uuid(),
  agregateur          text not null,
  reference_paiement  text not null,
  date_paiement       timestamptz not null,
  montant_brut        numeric not null check (montant_brut >= 0),
  frais               numeric not null default 0 check (frais >= 0),
  montant_net         numeric not null check (montant_net >= 0),
  statut              text not null check (statut in ('en_attente', 'reussi', 'echoue', 'expire')),
  importe_le          timestamptz not null default now(),
  importe_par         uuid references utilisateurs_plateforme(id),
  unique (agregateur, reference_paiement)
);

create table versements_agregateur (
  id                    uuid primary key default gen_random_uuid(),
  agregateur            text not null,
  reference_versement   text not null,
  date_versement        timestamptz not null,
  periode_debut         timestamptz not null,
  periode_fin           timestamptz not null,
  montant               numeric not null check (montant >= 0),
  importe_le            timestamptz not null default now(),
  importe_par           uuid references utilisateurs_plateforme(id),
  unique (agregateur, reference_versement),
  check (periode_fin >= periode_debut)
);

alter table releves_agregateur    enable row level security;
alter table versements_agregateur enable row level security;

-- ----------------------------------------------------------------------------
-- 3. Fournitures de service : pas de paiement confirmé, pas de service
-- ----------------------------------------------------------------------------

create table fournitures_service (
  id              uuid primary key default gen_random_uuid(),
  produit         text not null,
  candidat_id     uuid references candidats(id),
  entreprise_id   uuid references entreprises(id),
  transaction_id  uuid references transactions(id),
  offert          boolean not null default false,
  motif           text,
  accorde_par     uuid references utilisateurs_plateforme(id),
  created_at      timestamptz not null default now(),
  constraint chk_fourniture_une_partie check ((candidat_id is not null) <> (entreprise_id is not null)),
  constraint chk_fourniture_payee_ou_offerte check (
    (not offert and transaction_id is not null)
    or (offert and transaction_id is null and accorde_par is not null and length(trim(coalesce(motif, ''))) >= 5)
  )
);

create index idx_fournitures_transaction on fournitures_service(transaction_id);

alter table fournitures_service enable row level security;

create or replace function fn_check_fourniture()
returns trigger
language plpgsql as $$
declare t transactions%rowtype;
begin
  if new.offert then
    return new;
  end if;
  select * into t from transactions where id = new.transaction_id;
  if t.statut is distinct from 'reussi' then
    raise exception 'Service refusé : la transaction n''est pas au statut reussi (%)', coalesce(t.statut, 'inconnue');
  end if;
  if t.produit is distinct from new.produit then
    raise exception 'Service refusé : la transaction concerne le produit %, pas %', t.produit, new.produit;
  end if;
  if t.candidat_id is distinct from new.candidat_id or t.entreprise_id is distinct from new.entreprise_id then
    raise exception 'Service refusé : la transaction appartient à un autre client';
  end if;
  return new;
end;
$$;

create trigger trg_fournitures_service_check
  before insert on fournitures_service
  for each row execute function fn_check_fourniture();

create or replace function fn_fourniture_immuable()
returns trigger
language plpgsql as $$
begin
  raise exception 'Une fourniture de service ne peut être ni modifiée ni supprimée';
end;
$$;

create trigger trg_fournitures_service_immuable
  before update or delete on fournitures_service
  for each row execute function fn_fourniture_immuable();

-- Service offert : super-administrateur uniquement, motif obligatoire, journalisé.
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
  insert into fournitures_service (produit, candidat_id, entreprise_id, offert, motif, accorde_par)
  values (p_produit, p_candidat, p_entreprise, true, p_motif, p_acteur)
  returning id into v_id;
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'service_offert', jsonb_build_object('produit', p_produit, 'motif', p_motif,
          'candidat_id', p_candidat, 'entreprise_id', p_entreprise));
  return v_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Rapprochement plateforme <-> agrégateur
-- ----------------------------------------------------------------------------

create table ecarts_traitement (
  agregateur          text not null,
  reference_paiement  text not null,
  type_ecart          text not null,
  etat                text not null check (etat in ('ouvert', 'explique', 'resolu')),
  motif               text,
  traite_par          uuid references utilisateurs_plateforme(id),
  traite_le           timestamptz not null default now(),
  primary key (agregateur, reference_paiement, type_ecart)
);

alter table ecarts_traitement enable row level security;

-- Écarts détectés (les références sans écart n'apparaissent pas).
-- Une transaction en attente sans relevé n'est pas un écart : le paiement n'a pas abouti.
create or replace view v_ecarts_rapprochement as
select coalesce(t.agregateur, r.agregateur) as agregateur,
       coalesce(t.reference_paiement, r.reference_paiement) as reference_paiement,
       case
         when r.id is null then 'absent_agregateur'
         when t.id is null then 'absent_plateforme'
         when t.montant_du <> r.montant_brut then 'montant_different'
         else 'statut_different'
       end as type_ecart,
       t.statut as statut_plateforme, r.statut as statut_agregateur,
       t.montant_du as montant_plateforme, r.montant_brut as montant_agregateur
  from transactions t
  full join releves_agregateur r
    on r.agregateur = t.agregateur and r.reference_paiement = t.reference_paiement
 where (t.id is null and r.id is not null)
    or (r.id is null and t.id is not null and t.statut = 'reussi')
    or (t.id is not null and r.id is not null and (t.montant_du <> r.montant_brut or t.statut <> r.statut));

-- Paiements réussis sans service fourni : le client a payé et n'a rien reçu.
create or replace view v_paiements_sans_service as
select t.id as transaction_id, t.produit, t.pays, t.montant_du, t.created_at
  from transactions t
 where t.statut = 'reussi'
   and not exists (select 1 from fournitures_service f where f.transaction_id = t.id);

-- Services fournis dont la transaction n'est plus valide chez l'agrégateur.
create or replace view v_services_sans_paiement_valide as
select f.id as fourniture_id, f.produit, f.transaction_id, r.statut as statut_agregateur
  from fournitures_service f
  join transactions t on t.id = f.transaction_id
  join releves_agregateur r on r.agregateur = t.agregateur and r.reference_paiement = t.reference_paiement
 where not f.offert and r.statut <> 'reussi';

create or replace function fn_admin_lister_ecarts(p_acteur uuid)
returns table (agregateur text, reference_paiement text, type_ecart text, etat text,
               statut_plateforme text, statut_agregateur text,
               montant_plateforme numeric, montant_agregateur numeric)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.lire');
  return query
    select e.agregateur, e.reference_paiement, e.type_ecart, coalesce(tr.etat, 'ouvert'),
           e.statut_plateforme, e.statut_agregateur, e.montant_plateforme, e.montant_agregateur
      from v_ecarts_rapprochement e
      left join ecarts_traitement tr
        on tr.agregateur = e.agregateur and tr.reference_paiement = e.reference_paiement
       and tr.type_ecart = e.type_ecart;
end;
$$;

create or replace function fn_admin_traiter_ecart(
  p_acteur uuid, p_agregateur text, p_reference text, p_type text, p_etat text, p_motif text)
returns void
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.rapprocher');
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

-- Contrôle d'un versement : attendu (net des paiements réussis de la période) vs reçu.
create or replace function fn_admin_controle_versement(p_acteur uuid, p_versement uuid)
returns table (attendu numeric, verse numeric, ecart numeric)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.lire');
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

-- ----------------------------------------------------------------------------
-- 5. État des paiements : service x pays x type d'utilisateur x statut
-- ----------------------------------------------------------------------------

create or replace function fn_admin_etat_paiements(p_acteur uuid, p_debut timestamptz, p_fin timestamptz)
returns table (produit text, pays text, type_utilisateur text, statut text, nb bigint, montant numeric)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.lire');
  return query
    select t.produit, t.pays,
           case when t.candidat_id is not null then 'candidat' else 'recruteur' end,
           t.statut, count(*), coalesce(sum(t.montant_du), 0)
      from transactions t
     where t.created_at >= p_debut and t.created_at < p_fin
     group by 1, 2, 3, 4
     order by 1, 2, 3, 4;
end;
$$;

-- Services offerts, comptés à part pour ne pas fausser les chiffres.
create or replace function fn_admin_services_offerts(p_acteur uuid, p_debut timestamptz, p_fin timestamptz)
returns table (produit text, nb bigint)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.lire');
  return query
    select f.produit, count(*) from fournitures_service f
     where f.offert and f.created_at >= p_debut and f.created_at < p_fin
     group by f.produit order by f.produit;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Liste des paiements d'un pays sur une période : qui a payé quoi, quand, combien.
-- Données personnelles limitées au nom (pas de contact, pas de pièce). Chaque consultation
-- est journalisée (qui, quels filtres). La date de paiement est celle du passage à `reussi`
-- (à défaut, la date de création de la transaction).
-- ----------------------------------------------------------------------------

create or replace function fn_admin_liste_paiements(
  p_acteur uuid, p_pays text, p_debut timestamptz, p_fin timestamptz,
  p_statut text default null, p_type_utilisateur text default null)
returns table (date_paiement timestamptz, pays text, type_utilisateur text, client_id uuid,
               client_nom text, produit text, montant numeric, statut text,
               reference_paiement text, agregateur text)
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.lire');
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'liste_paiements_consultee', jsonb_build_object(
          'pays', p_pays, 'debut', p_debut, 'fin', p_fin, 'statut', p_statut, 'type_utilisateur', p_type_utilisateur));
  return query
    select p.date_p, p.t_pays, p.type_u, p.client, p.nom, p.t_produit, p.t_montant, p.t_statut, p.t_ref, p.t_agg
      from (
        select coalesce(ev.date_reussi, t.created_at) as date_p,
               t.pays as t_pays,
               case when t.candidat_id is not null then 'candidat' else 'recruteur' end as type_u,
               coalesce(t.candidat_id, t.entreprise_id) as client,
               coalesce(nullif(trim(coalesce(c.prenoms, '') || ' ' || coalesce(c.nom, '')), ''), e.nom) as nom,
               t.produit as t_produit, t.montant_du as t_montant, t.statut as t_statut,
               t.reference_paiement as t_ref, t.agregateur as t_agg
          from transactions t
          left join candidats c on c.id = t.candidat_id
          left join entreprises e on e.id = t.entreprise_id
          left join lateral (
            select min(x.created_at) as date_reussi from transactions_evenements x
             where x.transaction_id = t.id and x.statut = 'reussi') ev on true
      ) p
     where (p_pays is null or p.t_pays = p_pays)
       and p.date_p >= p_debut and p.date_p < p_fin
       and (p_statut is null or p.t_statut = p_statut)
       and (p_type_utilisateur is null or p.type_u = p_type_utilisateur)
     order by p.date_p, p.nom;
end;
$$;
