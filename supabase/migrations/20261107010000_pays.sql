-- ============================================================================
-- Elite Job — Lot 2 Finance, phase 1 : pays gérés par l'administrateur
-- ============================================================================
-- Plus aucune liste de pays codée en dur : la table `pays` remplace les CHECK de
-- candidats, entreprises, offres, profils_candidats, transactions et la fonction
-- fn_palier_pays. Le super-administrateur ajoute, modifie, ouvre et ferme un pays ;
-- un pays ne s'ouvre à la vente que s'il est prêt. Un pays ne se supprime pas.
-- Décisions du fondateur : 06/11/2026 (plan du lot 2).

insert into droits_plateforme (code, description) values
  ('pays.lire',  'Consulter les pays de la plateforme et leur état'),
  ('pays.gerer', 'Ajouter, modifier, ouvrir et fermer un pays')
on conflict (code) do update set description = excluded.description;

-- La grille de prix porte sa devise (XOF aujourd'hui). Un pays ne s'ouvre que si une grille
-- existe pour son palier dans sa devise.
alter table grille_tarifaire add column if not exists devise text not null default 'XOF'
  check (devise ~ '^[A-Z]{3}$');

create table pays (
  code           text primary key check (code ~ '^[A-Z]{2}$'),
  nom            text not null check (length(trim(nom)) > 0),
  devise         text not null check (devise ~ '^[A-Z]{3}$'),
  palier_pays    text check (palier_pays in ('palier_1', 'palier_2')),
  indicatif_tel  text check (indicatif_tel ~ '^\+[0-9]{1,4}$'),
  etat           text not null default 'en_preparation' check (etat in ('en_preparation', 'ouvert', 'ferme')),
  ouvert_le      timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

alter table pays enable row level security;

create trigger trg_pays_updated_at
  before update on pays
  for each row execute function fn_set_updated_at();

-- Les 5 pays déjà utilisés par la plateforme (XOF), ouverts.
insert into pays (code, nom, devise, palier_pays, indicatif_tel, etat, ouvert_le) values
  ('CI', 'Côte d''Ivoire', 'XOF', 'palier_1', '+225', 'ouvert', now()),
  ('SN', 'Sénégal',        'XOF', 'palier_1', '+221', 'ouvert', now()),
  ('ML', 'Mali',           'XOF', 'palier_2', '+223', 'ouvert', now()),
  ('BF', 'Burkina Faso',   'XOF', 'palier_2', '+226', 'ouvert', now()),
  ('NE', 'Niger',          'XOF', 'palier_2', '+227', 'ouvert', now())
on conflict (code) do nothing;

-- Un pays ne se supprime pas et son code ne change jamais.
create or replace function fn_pays_garde()
returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Un pays ne peut pas être supprimé : fermez-le';
  end if;
  if new.code is distinct from old.code then
    raise exception 'Le code d''un pays n''est pas modifiable';
  end if;
  return new;
end;
$$;

create trigger trg_pays_garde before update or delete on pays
  for each row execute function fn_pays_garde();
create trigger trg_pays_truncate before truncate on pays
  for each statement execute function fn_immuable();

-- ----------------------------------------------------------------------------
-- Remplacement des listes codées en dur
-- ----------------------------------------------------------------------------

alter table candidats drop constraint if exists candidats_pays_residence_declare_check;
alter table candidats drop constraint if exists candidats_tariff_country_check;
alter table entreprises drop constraint if exists entreprises_tariff_country_check;
alter table offres drop constraint if exists offres_pays_check;
alter table transactions drop constraint if exists transactions_pays_check;
alter table profils_candidats drop constraint if exists profils_candidats_pays_cibles_check;

alter table candidats add constraint fk_candidats_pays_residence
  foreign key (pays_residence_declare) references pays(code);
alter table candidats add constraint fk_candidats_tariff_country
  foreign key (tariff_country) references pays(code);
alter table entreprises add constraint fk_entreprises_tariff_country
  foreign key (tariff_country) references pays(code);
alter table offres add constraint fk_offres_pays
  foreign key (pays) references pays(code);
alter table transactions add constraint fk_transactions_pays
  foreign key (pays) references pays(code);

-- pays_cibles est un tableau : contrôle par trigger (une clé étrangère ne s'applique pas).
create or replace function fn_check_pays_cibles()
returns trigger
language plpgsql as $$
begin
  if exists (select 1 from unnest(new.pays_cibles) c where not exists (select 1 from pays p where p.code = c)) then
    raise exception 'pays_cibles contient un pays inconnu';
  end if;
  return new;
end;
$$;

create trigger trg_profils_pays_cibles
  before insert or update of pays_cibles on profils_candidats
  for each row execute function fn_check_pays_cibles();

-- Palier d'un pays : lu dans la table (plus de liste en dur).
create or replace function fn_palier_pays(country text)
returns text
language sql stable as $$
  select palier_pays from pays where code = country
$$;

-- ----------------------------------------------------------------------------
-- Vérification avant ouverture : renvoie la liste des problèmes (vide = prêt)
-- ----------------------------------------------------------------------------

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
  return v_problemes;
end;
$$;

-- ----------------------------------------------------------------------------
-- Fonctions d'administration (droit pays.gerer ; journalisées)
-- ----------------------------------------------------------------------------

create or replace function fn_admin_ajouter_pays(
  p_acteur uuid, p_code text, p_nom text, p_devise text, p_palier text, p_indicatif text)
returns void
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'pays.gerer');
  insert into pays (code, nom, devise, palier_pays, indicatif_tel)
  values (upper(btrim(p_code)), btrim(p_nom), upper(btrim(p_devise)), p_palier, p_indicatif);
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'pays_ajoute', jsonb_build_object('code', upper(btrim(p_code)), 'devise', upper(btrim(p_devise)), 'palier', p_palier));
end;
$$;

create or replace function fn_admin_modifier_pays(
  p_acteur uuid, p_code text, p_nom text, p_devise text, p_palier text, p_indicatif text)
returns void
language plpgsql as $$
declare v pays%rowtype;
begin
  perform fn_exiger_droit(p_acteur, 'pays.gerer');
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

create or replace function fn_admin_lister_pays(p_acteur uuid)
returns table (code text, nom text, devise text, palier_pays text, indicatif_tel text, etat text, problemes text[])
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'pays.lire');
  return query
    select p.code, p.nom, p.devise, p.palier_pays, p.indicatif_tel, p.etat, fn_pays_verifier_ouverture(p.code)
      from pays p order by p.code;
end;
$$;

-- Index des clés étrangères ajoutées.
create index if not exists idx_candidats_pays_residence on candidats (pays_residence_declare);
create index if not exists idx_candidats_tariff_country on candidats (tariff_country);
create index if not exists idx_entreprises_tariff_country on entreprises (tariff_country);
create index if not exists idx_offres_pays on offres (pays);
create index if not exists idx_transactions_pays on transactions (pays);

-- search_path fixe sur les fonctions fn_* (leçon de la relecture SQL).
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
