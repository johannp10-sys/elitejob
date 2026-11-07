-- ============================================================================
-- Elite Job — Lot 2 Finance, phase 2 : agrégateurs et barème de frais (DT-018)
-- ============================================================================
-- - Plusieurs agrégateurs possibles ; l'agrégateur actif d'un pays est un réglage du
--   super-administrateur (jamais en dur dans le code).
-- - Un agrégateur « demo » (simulé, sans argent réel) existe, INACTIF par défaut : seul le
--   super-administrateur peut l'activer.
-- - Barème de frais versionné par date : une ligne par changement, jamais modifiée ;
--   il démarre vide (aucun chiffre inventé).

insert into droits_plateforme (code, description) values
  ('agregateurs.lire',  'Consulter les agrégateurs, leurs pays et leur barème de frais'),
  ('agregateurs.gerer', 'Ajouter un agrégateur, l''activer ou le désactiver, l''associer à un pays'),
  ('frais.gerer',       'Saisir et modifier le barème de frais d''un agrégateur')
on conflict (code) do update set description = excluded.description;

create table agregateurs (
  code        text primary key check (code ~ '^[a-z0-9_]{2,30}$'),
  nom         text not null check (length(trim(nom)) > 0),
  mode        text not null check (mode in ('demo', 'reel')),
  actif       boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table agregateurs enable row level security;

create trigger trg_agregateurs_updated_at
  before update on agregateurs
  for each row execute function fn_set_updated_at();

insert into agregateurs (code, nom, mode, actif) values
  ('demo', 'Agrégateur de démonstration (simulé, sans argent réel)', 'demo', false)
on conflict (code) do nothing;

-- Pays couverts par chaque agrégateur ; plus la priorité est basse, plus il passe en premier.
create table agregateurs_pays (
  agregateur  text not null references agregateurs(code),
  pays        text not null references pays(code),
  priorite    integer not null default 1 check (priorite > 0),
  actif       boolean not null default true,
  created_at  timestamptz not null default now(),
  primary key (agregateur, pays)
);

alter table agregateurs_pays enable row level security;

create index idx_agregateurs_pays_pays on agregateurs_pays (pays);

-- Barème de frais : append-only, versionné par date de début de validité.
create table baremes_frais (
  id             uuid primary key default gen_random_uuid(),
  agregateur     text not null references agregateurs(code),
  moyen_paiement text not null default '*' check (moyen_paiement = lower(btrim(moyen_paiement)) and length(moyen_paiement) > 0),
  devise         text not null check (devise ~ '^[A-Z]{3}$'),
  taux_pct       numeric not null check (taux_pct >= 0 and taux_pct <= 100),
  montant_fixe   numeric not null default 0 check (montant_fixe >= 0),
  valide_depuis  timestamptz not null default now(),
  cree_par       uuid references utilisateurs_plateforme(id),
  created_at     timestamptz not null default now(),
  unique (agregateur, moyen_paiement, devise, valide_depuis)
);

alter table baremes_frais enable row level security;

create index idx_baremes_frais_recherche on baremes_frais (agregateur, devise, moyen_paiement, valide_depuis desc);
create index idx_baremes_frais_cree_par on baremes_frais (cree_par);

create trigger trg_immuable_baremes_frais before update or delete on baremes_frais
  for each row execute function fn_immuable();
create trigger trg_truncate_baremes_frais before truncate on baremes_frais
  for each statement execute function fn_immuable();

-- Un agrégateur ne se supprime pas (traçabilité des transactions passées).
create or replace function fn_agregateurs_garde()
returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Un agrégateur ne peut pas être supprimé : désactivez-le';
  end if;
  if new.code is distinct from old.code or new.mode is distinct from old.mode then
    raise exception 'Le code et le mode d''un agrégateur ne sont pas modifiables';
  end if;
  return new;
end;
$$;

create trigger trg_agregateurs_garde before update or delete on agregateurs
  for each row execute function fn_agregateurs_garde();

-- ----------------------------------------------------------------------------
-- Lecture : agrégateur actif d'un pays, barème en vigueur à une date
-- ----------------------------------------------------------------------------

create or replace function fn_agregateur_actif_pour_pays(p_pays text)
returns text
language sql stable as $$
  select ap.agregateur
    from agregateurs_pays ap join agregateurs a on a.code = ap.agregateur
   where ap.pays = p_pays and ap.actif and a.actif
   order by ap.priorite, ap.agregateur
   limit 1
$$;

-- Barème en vigueur : moyen exact en priorité, sinon le moyen générique '*'. Aucune ligne si non renseigné.
create or replace function fn_bareme_frais(p_agregateur text, p_moyen text, p_devise text, p_date timestamptz)
returns table (taux_pct numeric, montant_fixe numeric)
language sql stable as $$
  select b.taux_pct, b.montant_fixe
    from baremes_frais b
   where b.agregateur = p_agregateur and b.devise = p_devise and b.valide_depuis <= p_date
     and b.moyen_paiement in (lower(btrim(coalesce(p_moyen, '*'))), '*')
   order by (b.moyen_paiement = '*'), b.valide_depuis desc
   limit 1
$$;

-- Ouverture d'un pays : s'ajoute l'exigence d'un agrégateur actif qui le couvre.
create or replace function fn_pays_verifier_ouverture(p_code text)
returns text[]
language plpgsql stable as $$
declare
  v pays%rowtype;
  v_problemes text[] := '{}';
begin
  select * into v from pays where code = p_code;
  if not found then
    return array['pays inconnu'];
  end if;
  if v.palier_pays is null then
    v_problemes := array_append(v_problemes, 'aucun palier de prix défini'::text);
  elsif not exists (select 1 from grille_tarifaire g where g.palier_pays = v.palier_pays and g.devise = v.devise) then
    v_problemes := array_append(v_problemes, format('aucune grille de prix en %s pour le palier %s', v.devise, v.palier_pays));
  end if;
  if fn_agregateur_actif_pour_pays(p_code) is null then
    v_problemes := array_append(v_problemes, 'aucun agrégateur actif ne couvre ce pays'::text);
  end if;
  return v_problemes;
end;
$$;

-- ----------------------------------------------------------------------------
-- Fonctions d'administration (journalisées)
-- ----------------------------------------------------------------------------

create or replace function fn_admin_ajouter_agregateur(p_acteur uuid, p_code text, p_nom text, p_mode text)
returns void
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'agregateurs.gerer');
  if p_mode = 'demo' then
    perform fn_exiger_super_admin(p_acteur);
  end if;
  insert into agregateurs (code, nom, mode) values (lower(btrim(p_code)), btrim(p_nom), p_mode);
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'agregateur_ajoute', jsonb_build_object('code', lower(btrim(p_code)), 'mode', p_mode));
end;
$$;

-- Activer ou désactiver. Activer un agrégateur de démonstration est réservé au super-administrateur.
create or replace function fn_admin_changer_actif_agregateur(p_acteur uuid, p_code text, p_actif boolean)
returns void
language plpgsql as $$
declare v agregateurs%rowtype;
begin
  perform fn_exiger_droit(p_acteur, 'agregateurs.gerer');
  select * into v from agregateurs where code = p_code;
  if not found then
    raise exception 'Agrégateur inconnu : %', p_code;
  end if;
  if p_actif and v.mode = 'demo' then
    perform fn_exiger_super_admin(p_acteur);
  end if;
  update agregateurs set actif = p_actif where code = p_code;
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
  if not exists (select 1 from agregateurs where code = p_agregateur) then
    raise exception 'Agrégateur inconnu : %', p_agregateur;
  end if;
  if not exists (select 1 from pays where code = p_pays) then
    raise exception 'Pays inconnu : %', p_pays;
  end if;
  insert into agregateurs_pays (agregateur, pays, priorite, actif)
  values (p_agregateur, p_pays, coalesce(p_priorite, 1), coalesce(p_actif, true))
  on conflict (agregateur, pays) do update set priorite = excluded.priorite, actif = excluded.actif;
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'agregateur_pays_defini',
          jsonb_build_object('agregateur', p_agregateur, 'pays', p_pays, 'priorite', coalesce(p_priorite, 1), 'actif', coalesce(p_actif, true)));
end;
$$;

-- Nouvelle ligne du barème (jamais de modification : on ajoute une version datée).
create or replace function fn_admin_definir_bareme_frais(
  p_acteur uuid, p_agregateur text, p_moyen text, p_devise text, p_taux_pct numeric, p_montant_fixe numeric,
  p_valide_depuis timestamptz default now())
returns void
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'frais.gerer');
  if not exists (select 1 from agregateurs where code = p_agregateur) then
    raise exception 'Agrégateur inconnu : %', p_agregateur;
  end if;
  insert into baremes_frais (agregateur, moyen_paiement, devise, taux_pct, montant_fixe, valide_depuis, cree_par)
  values (p_agregateur, lower(btrim(coalesce(p_moyen, '*'))), upper(btrim(p_devise)), p_taux_pct,
          coalesce(p_montant_fixe, 0), coalesce(p_valide_depuis, now()), p_acteur);
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'bareme_frais_defini',
          jsonb_build_object('agregateur', p_agregateur, 'moyen', lower(btrim(coalesce(p_moyen, '*'))),
                             'devise', upper(btrim(p_devise)), 'taux_pct', p_taux_pct, 'montant_fixe', coalesce(p_montant_fixe, 0)));
end;
$$;

create or replace function fn_admin_lister_agregateurs(p_acteur uuid)
returns table (code text, nom text, mode text, actif boolean, pays text[], baremes bigint)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'agregateurs.lire');
  return query
    select a.code, a.nom, a.mode, a.actif,
           coalesce((select array_agg(ap.pays order by ap.pays) from agregateurs_pays ap where ap.agregateur = a.code and ap.actif), '{}'),
           (select count(*) from baremes_frais b where b.agregateur = a.code)
      from agregateurs a order by a.code;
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
