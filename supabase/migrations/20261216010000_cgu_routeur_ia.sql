-- ============================================================================
-- Étape 1 du plan de relance (PLAN_RELANCE.md §7) — DT-017 et DT-022
--   A. Versions des CGU et acceptations enregistrées à l'inscription
--      (preuve : version, horodatage UTC, adresse IP, appareil).
--   B. Création d'un compte candidat liée à l'acceptation des CGU en vigueur.
--   C. Autorisation d'analyse IA lue dans l'acceptation (lève le verrou de #22
--      seulement si la version acceptée contient la clause d'analyse IA).
--   D. Routeur IA : modèles, routes par tâche (difficulté, escalade, secours),
--      historique des changements, journal des appels SANS contenu.
-- Aucun texte de CGU n'est stocké ici : seulement son empreinte SHA-256, pour
-- prouver quel texte exact a été accepté. Aucun prix codé en dur dans le code :
-- les prix des modèles sont dans modeles_ia (modifiables, en dollars US, tels
-- que publiés par DeepSeek le 16/12/2026).
-- ============================================================================

insert into droits_plateforme (code, description) values
  ('cgu.publier',        'Publier une nouvelle version des CGU (candidats ou recruteurs, commune ou par pays)'),
  ('ia.routes.modifier', 'Modifier les modèles IA et les routes du routeur IA (Agent #22)'),
  ('ia.journal.lire',    'Consulter le journal des appels IA (coûts, durées, résultats)')
on conflict (code) do update set description = excluded.description;

-- ----------------------------------------------------------------------------
-- A. Versions des CGU (ajout seul)
-- ----------------------------------------------------------------------------

create table versions_cgu (
  id                 uuid primary key default gen_random_uuid(),
  public             text not null check (public in ('candidat', 'recruteur')),
  pays               text references pays(code),          -- null = version commune à tous les pays
  version            text not null check (btrim(version) <> '' and length(version) <= 40),
  empreinte_texte    text not null,
  clause_analyse_ia  boolean not null,
  en_vigueur_le      timestamptz not null default now(),
  publiee_par        uuid not null references utilisateurs_plateforme(id),
  created_at         timestamptz not null default now(),
  constraint chk_versions_cgu_empreinte check (empreinte_texte ~ '^[0-9a-f]{64}$')
);

create unique index uq_versions_cgu on versions_cgu (public, coalesce(pays, '*'), version);
create index idx_versions_cgu_vigueur on versions_cgu (public, pays, en_vigueur_le desc);
create index idx_versions_cgu_publiee_par on versions_cgu (publiee_par);

create trigger trg_immuable_versions_cgu before update or delete on versions_cgu
  for each row execute function fn_immuable();
create trigger trg_truncate_versions_cgu before truncate on versions_cgu
  for each statement execute function fn_immuable();

create or replace function fn_admin_publier_version_cgu(
  p_acteur uuid, p_public text, p_pays text, p_version text,
  p_empreinte text, p_clause_ia boolean, p_en_vigueur_le timestamptz
)
returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  perform fn_exiger_droit(p_acteur, 'cgu.publier');
  insert into versions_cgu (public, pays, version, empreinte_texte, clause_analyse_ia, en_vigueur_le, publiee_par)
  values (p_public, nullif(upper(btrim(p_pays)), ''), btrim(p_version), lower(btrim(p_empreinte)),
          coalesce(p_clause_ia, false), coalesce(p_en_vigueur_le, now()), p_acteur)
  returning id into v_id;
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'cgu_version_publiee',
          jsonb_build_object('version_id', v_id, 'public', p_public, 'pays', p_pays,
                             'version', btrim(p_version), 'clause_analyse_ia', coalesce(p_clause_ia, false)));
  return v_id;
end;
$$;

-- Version en vigueur : la plus récente déjà entrée en vigueur pour ce pays,
-- sinon la plus récente commune. Jamais une version future.
create or replace function fn_version_cgu_en_vigueur(p_public text, p_pays text)
returns versions_cgu
language sql stable as $$
  select v.*
    from versions_cgu v
   where v.public = p_public
     and v.en_vigueur_le <= now()
     and (v.pays is null or v.pays = upper(p_pays))
   order by (v.pays is not null) desc, v.en_vigueur_le desc, v.created_at desc
   limit 1;
$$;

-- ----------------------------------------------------------------------------
-- A bis. Acceptations des CGU (ajout seul)
-- ----------------------------------------------------------------------------

create table acceptations_cgu (
  id                   uuid primary key default gen_random_uuid(),
  candidat_id          uuid references candidats(id) on delete restrict,
  compte_recruteur_id  uuid references comptes_recruteurs(id) on delete restrict,
  version_id           uuid not null references versions_cgu(id),
  acceptee_le          timestamptz not null default now(),
  adresse_ip           inet not null,
  appareil             text check (appareil is null or length(appareil) <= 300),
  constraint chk_acceptations_cgu_une_partie check (num_nonnulls(candidat_id, compte_recruteur_id) = 1)
);

create index idx_acceptations_cgu_candidat on acceptations_cgu (candidat_id, acceptee_le desc) where candidat_id is not null;
create index idx_acceptations_cgu_recruteur on acceptations_cgu (compte_recruteur_id, acceptee_le desc) where compte_recruteur_id is not null;
create index idx_acceptations_cgu_version on acceptations_cgu (version_id);

-- L'horodatage vient du serveur (UTC), jamais de l'appelant ; la version doit
-- être destinée au bon public.
create or replace function fn_acceptations_cgu_avant_insertion()
returns trigger
language plpgsql as $$
declare
  v_public  text;
  v_vigueur timestamptz;
begin
  select public, en_vigueur_le into v_public, v_vigueur from versions_cgu where id = new.version_id;
  if v_public is null then
    raise exception 'Version des CGU inconnue';
  end if;
  if v_vigueur > now() then
    raise exception 'Cette version des CGU n''est pas encore en vigueur';
  end if;
  if (new.candidat_id is not null and v_public <> 'candidat')
     or (new.compte_recruteur_id is not null and v_public <> 'recruteur') then
    raise exception 'Cette version des CGU ne concerne pas ce type de compte';
  end if;
  new.acceptee_le := now();
  return new;
end;
$$;

create trigger trg_acceptations_cgu_avant_insertion before insert on acceptations_cgu
  for each row execute function fn_acceptations_cgu_avant_insertion();
create trigger trg_immuable_acceptations_cgu before update or delete on acceptations_cgu
  for each row execute function fn_immuable();
create trigger trg_truncate_acceptations_cgu before truncate on acceptations_cgu
  for each statement execute function fn_immuable();

-- ----------------------------------------------------------------------------
-- B. Création d'un compte candidat : candidat + acceptation, ensemble ou rien
-- ----------------------------------------------------------------------------

create or replace function fn_creer_compte_candidat(
  p_identite jsonb, p_version_cgu uuid, p_adresse_ip inet, p_appareil text
)
returns uuid
language plpgsql as $$
declare
  v_pays    text := nullif(upper(btrim(p_identite->>'pays_residence_declare')), '');
  v_vigueur uuid;
  v_id      uuid;
begin
  v_vigueur := (fn_version_cgu_en_vigueur('candidat', v_pays)).id;
  if p_version_cgu is null or v_vigueur is null or p_version_cgu <> v_vigueur then
    raise exception 'Le candidat doit accepter la version des CGU en vigueur pour son pays';
  end if;
  if p_adresse_ip is null then
    raise exception 'Adresse IP obligatoire pour enregistrer l''acceptation des CGU';
  end if;

  insert into candidats (
    telephone, email, numero_whatsapp, pays_residence_declare,
    civilite, nom, prenoms, date_naissance, lieu_naissance, nationalite,
    statut_matrimonial, nom_complet, nom_epoux
  ) values (
    p_identite->>'telephone', lower(btrim(p_identite->>'email')), p_identite->>'numero_whatsapp', v_pays,
    p_identite->>'civilite', p_identite->>'nom', p_identite->>'prenoms',
    (p_identite->>'date_naissance')::date, p_identite->>'lieu_naissance', upper(p_identite->>'nationalite'),
    p_identite->>'statut_matrimonial', p_identite->>'nom_complet', p_identite->>'nom_epoux'
  ) returning id into v_id;

  insert into acceptations_cgu (candidat_id, version_id, adresse_ip, appareil)
  values (v_id, p_version_cgu, p_adresse_ip, left(p_appareil, 300));

  return v_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- C. Autorisation d'analyse IA : dernière version acceptée par le candidat
-- ----------------------------------------------------------------------------

create or replace function fn_analyse_ia_autorisee(p_candidat uuid)
returns boolean
language sql stable as $$
  select coalesce((
    select v.clause_analyse_ia
      from acceptations_cgu a
      join versions_cgu v on v.id = a.version_id
     where a.candidat_id = p_candidat
     order by a.acceptee_le desc, a.id desc
     limit 1
  ), false);
$$;

-- ----------------------------------------------------------------------------
-- D. Routeur IA
-- ----------------------------------------------------------------------------

create table modeles_ia (
  code                           text primary key check (code ~ '^[a-z0-9._-]+$'),
  fournisseur                    text not null,
  lit_images                     boolean not null,
  prix_entree_hors_pointe_usd    numeric(10,4) not null check (prix_entree_hors_pointe_usd >= 0),  -- par million de jetons
  prix_sortie_hors_pointe_usd    numeric(10,4) not null check (prix_sortie_hors_pointe_usd >= 0),
  actif                          boolean not null default true,
  updated_at                     timestamptz not null default now()
);

insert into modeles_ia (code, fournisseur, lit_images, prix_entree_hors_pointe_usd, prix_sortie_hors_pointe_usd) values
  ('deepseek-flash',  'deepseek', true,  0.15, 0.60),
  ('deepseek-v4-pro', 'deepseek', false, 0.66, 1.98)
on conflict (code) do nothing;

create trigger trg_modeles_ia_updated_at before update on modeles_ia
  for each row execute function fn_set_updated_at();

create or replace function fn_interdire_suppression_ia()
returns trigger
language plpgsql as $$
begin
  raise exception 'Les lignes de % ne se suppriment pas : les désactiver', tg_table_name;
end;
$$;

create trigger trg_modeles_ia_pas_de_suppression before delete on modeles_ia
  for each row execute function fn_interdire_suppression_ia();
create trigger trg_truncate_modeles_ia before truncate on modeles_ia
  for each statement execute function fn_interdire_suppression_ia();

create table routes_ia (
  tache              text primary key check (tache ~ '^[a-z0-9._-]+$'),
  difficulte         text not null check (difficulte in ('simple', 'moyen', 'difficile')),
  avec_image         boolean not null default false,
  modele_principal   text not null references modeles_ia(code),
  modele_escalade    text references modeles_ia(code),
  modele_secours     text references modeles_ia(code),
  max_jetons_sortie  integer not null check (max_jetons_sortie > 0 and max_jetons_sortie <= 32000),
  delai_ms           integer not null check (delai_ms between 1000 and 600000),
  active             boolean not null default true,
  updated_at         timestamptz not null default now(),
  constraint chk_routes_ia_escalade_distincte check (modele_escalade is null or modele_escalade <> modele_principal),
  constraint chk_routes_ia_secours_distinct check (modele_secours is null or modele_secours <> modele_principal)
);

create index idx_routes_ia_principal on routes_ia (modele_principal);
create index idx_routes_ia_escalade on routes_ia (modele_escalade);
create index idx_routes_ia_secours on routes_ia (modele_secours);

-- Une tâche qui envoie une image ne peut passer que par des modèles qui lisent les images.
create or replace function fn_routes_ia_garde()
returns trigger
language plpgsql as $$
begin
  if new.avec_image and exists (
    select 1 from modeles_ia m
     where m.code in (new.modele_principal, new.modele_escalade, new.modele_secours)
       and not m.lit_images
  ) then
    raise exception 'La tâche % envoie des images : tous ses modèles doivent lire les images', new.tache;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_routes_ia_garde before insert or update on routes_ia
  for each row execute function fn_routes_ia_garde();
create trigger trg_routes_ia_pas_de_suppression before delete on routes_ia
  for each row execute function fn_interdire_suppression_ia();
create trigger trg_truncate_routes_ia before truncate on routes_ia
  for each statement execute function fn_interdire_suppression_ia();

create table historique_routes_ia (
  id           uuid primary key default gen_random_uuid(),
  tache        text not null references routes_ia(tache),
  ancien       jsonb not null,
  nouveau      jsonb not null,
  modifie_par  uuid references utilisateurs_plateforme(id),
  modifie_le   timestamptz not null default now()
);

create index idx_historique_routes_ia_tache on historique_routes_ia (tache, modifie_le desc);
create index idx_historique_routes_ia_par on historique_routes_ia (modifie_par);

create trigger trg_immuable_historique_routes_ia before update or delete on historique_routes_ia
  for each row execute function fn_immuable();
create trigger trg_truncate_historique_routes_ia before truncate on historique_routes_ia
  for each statement execute function fn_immuable();

create or replace function fn_routes_ia_historiser()
returns trigger
language plpgsql as $$
begin
  if (to_jsonb(old) - 'updated_at') = (to_jsonb(new) - 'updated_at') then
    return null;  -- rien n'a changé : pas de ligne d'historique
  end if;
  insert into historique_routes_ia (tache, ancien, nouveau, modifie_par)
  values (new.tache, to_jsonb(old) - 'updated_at', to_jsonb(new) - 'updated_at',
          nullif(current_setting('app.admin_id', true), '')::uuid);
  return null;
end;
$$;

create trigger trg_routes_ia_historiser after update on routes_ia
  for each row execute function fn_routes_ia_historiser();

-- Routes de départ (PLAN_RELANCE.md §2 et §7) : Flash par défaut, Pro pour les
-- tâches difficiles, escalade vers Pro une seule fois pour les tâches de texte
-- de difficulté moyenne. Les images restent sur Flash (Pro ne lit pas d'image).
-- Aucun modèle de secours chez un autre fournisseur pour l'instant (Kimi non vérifié).
insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('analyse-cni',                 'moyen',     true,  'deepseek-flash',  null,              800,  60000),
  ('analyse-piece-identite',      'moyen',     true,  'deepseek-flash',  null,              800,  60000),
  ('analyse-diplome',             'moyen',     true,  'deepseek-flash',  null,              800,  60000),
  ('analyse-attestation-travail', 'moyen',     true,  'deepseek-flash',  null,              800,  60000),
  ('casier-identite',             'moyen',     true,  'deepseek-flash',  null,              800,  60000),
  ('casier-contenu',              'moyen',     true,  'deepseek-flash',  null,              800,  60000),
  ('analyse-cv-niveau1',          'moyen',     false, 'deepseek-flash',  'deepseek-v4-pro', 1500, 90000),
  ('score-compatibilite',         'moyen',     false, 'deepseek-flash',  'deepseek-v4-pro', 600,  60000),
  ('reponse-faq',                 'simple',    false, 'deepseek-flash',  null,              500,  30000),
  ('redaction-cv',                'difficile', false, 'deepseek-v4-pro', null,              4000, 180000),
  ('redaction-lettre',            'difficile', false, 'deepseek-v4-pro', null,              2500, 180000),
  ('simulation-entretien',        'difficile', false, 'deepseek-v4-pro', null,              3000, 180000),
  ('analyse-juridique',           'difficile', false, 'deepseek-v4-pro', null,              4000, 300000),
  ('fraude-cas-douteux',          'difficile', false, 'deepseek-v4-pro', null,              1500, 180000)
on conflict (tache) do nothing;

create or replace function fn_admin_modifier_route_ia(
  p_acteur uuid, p_tache text, p_difficulte text, p_principal text, p_escalade text, p_secours text,
  p_max_jetons integer, p_delai_ms integer, p_active boolean
)
returns void
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'ia.routes.modifier');
  if not exists (select 1 from routes_ia where tache = p_tache) then
    raise exception 'Tâche IA inconnue : %', p_tache;
  end if;
  perform set_config('app.admin_id', p_acteur::text, true);
  update routes_ia
     set difficulte = p_difficulte, modele_principal = p_principal,
         modele_escalade = nullif(p_escalade, ''), modele_secours = nullif(p_secours, ''),
         max_jetons_sortie = p_max_jetons, delai_ms = p_delai_ms, active = coalesce(p_active, true)
   where tache = p_tache;
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'route_ia_modifiee',
          jsonb_build_object('tache', p_tache, 'difficulte', p_difficulte, 'principal', p_principal,
                             'escalade', p_escalade, 'secours', p_secours, 'active', coalesce(p_active, true)));
end;
$$;

create or replace function fn_admin_modifier_modele_ia(
  p_acteur uuid, p_code text, p_prix_entree numeric, p_prix_sortie numeric, p_actif boolean
)
returns void
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'ia.routes.modifier');
  update modeles_ia
     set prix_entree_hors_pointe_usd = p_prix_entree, prix_sortie_hors_pointe_usd = p_prix_sortie,
         actif = coalesce(p_actif, true)
   where code = p_code;
  if not found then
    raise exception 'Modèle IA inconnu : %', p_code;
  end if;
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, 'modele_ia_modifie',
          jsonb_build_object('code', p_code, 'prix_entree', p_prix_entree, 'prix_sortie', p_prix_sortie,
                             'actif', coalesce(p_actif, true)));
end;
$$;

-- Route lue par le routeur : seulement les modèles actifs.
create or replace function fn_lire_route_ia(p_tache text)
returns table (
  tache text, difficulte text, avec_image boolean, active boolean,
  max_jetons_sortie integer, delai_ms integer,
  modele_principal text, principal_lit_images boolean,
  modele_escalade text, escalade_lit_images boolean,
  modele_secours text, secours_lit_images boolean
)
language sql stable as $$
  select r.tache, r.difficulte, r.avec_image, r.active, r.max_jetons_sortie, r.delai_ms,
         case when mp.actif then mp.code end, mp.lit_images,
         case when me.actif then me.code end, me.lit_images,
         case when ms.actif then ms.code end, ms.lit_images
    from routes_ia r
    join modeles_ia mp on mp.code = r.modele_principal
    left join modeles_ia me on me.code = r.modele_escalade
    left join modeles_ia ms on ms.code = r.modele_secours
   where r.tache = p_tache;
$$;

-- Journal des appels IA : jamais de contenu, de prompt, de réponse ni
-- d'identifiant de candidat (minimisation). Coût estimé calculé ici.
create table journal_appels_ia (
  id                uuid primary key default gen_random_uuid(),
  tache             text not null references routes_ia(tache),
  agent             text not null check (length(agent) <= 40),
  modele            text not null references modeles_ia(code),
  role              text not null check (role in ('principal', 'escalade', 'secours')),
  resultat          text not null check (resultat in ('ok', 'insuffisant', 'erreur')),
  jetons_entree     integer not null default 0 check (jetons_entree >= 0),
  jetons_sortie     integer not null default 0 check (jetons_sortie >= 0),
  duree_ms          integer not null check (duree_ms >= 0),
  cout_estime_usd   numeric(14,8),
  appele_le         timestamptz not null default now()
);

create index idx_journal_appels_ia_date on journal_appels_ia (appele_le desc);
create index idx_journal_appels_ia_tache on journal_appels_ia (tache, appele_le desc);
create index idx_journal_appels_ia_modele on journal_appels_ia (modele);

-- DeepSeek double le prix en semaine de 01 h à 04 h et de 06 h à 10 h UTC.
create or replace function fn_journal_appels_ia_cout()
returns trigger
language plpgsql as $$
declare
  v_in  numeric;
  v_out numeric;
  v_h   integer := extract(hour from new.appele_le at time zone 'UTC');
  v_j   integer := extract(isodow from new.appele_le at time zone 'UTC');
  v_mult numeric := 1;
begin
  select prix_entree_hors_pointe_usd, prix_sortie_hors_pointe_usd into v_in, v_out
    from modeles_ia where code = new.modele;
  if v_j <= 5 and ((v_h >= 1 and v_h < 4) or (v_h >= 6 and v_h < 10)) then
    v_mult := 2;
  end if;
  new.cout_estime_usd := (new.jetons_entree * v_in + new.jetons_sortie * v_out) / 1000000 * v_mult;
  return new;
end;
$$;

create trigger trg_journal_appels_ia_cout before insert on journal_appels_ia
  for each row execute function fn_journal_appels_ia_cout();
create trigger trg_immuable_journal_appels_ia before update or delete on journal_appels_ia
  for each row execute function fn_immuable();
create trigger trg_truncate_journal_appels_ia before truncate on journal_appels_ia
  for each statement execute function fn_immuable();

create or replace function fn_enregistrer_appel_ia(
  p_tache text, p_agent text, p_modele text, p_role text, p_resultat text,
  p_jetons_entree integer, p_jetons_sortie integer, p_duree_ms integer
)
returns void
language sql as $$
  insert into journal_appels_ia (tache, agent, modele, role, resultat, jetons_entree, jetons_sortie, duree_ms)
  values (p_tache, p_agent, p_modele, p_role, p_resultat,
          coalesce(p_jetons_entree, 0), coalesce(p_jetons_sortie, 0), coalesce(p_duree_ms, 0));
$$;

create or replace function fn_admin_journal_appels_ia(p_acteur uuid, p_depuis timestamptz)
returns table (tache text, modele text, appels bigint, escalades bigint, erreurs bigint, cout_estime_usd numeric)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'ia.journal.lire');
  return query
    select j.tache, j.modele, count(*), count(*) filter (where j.role = 'escalade'),
           count(*) filter (where j.resultat = 'erreur'), coalesce(sum(j.cout_estime_usd), 0)
      from journal_appels_ia j
     where j.appele_le >= coalesce(p_depuis, now() - interval '30 days')
     group by j.tache, j.modele
     order by 6 desc;
end;
$$;

-- ----------------------------------------------------------------------------
-- RLS, search_path fixe et accès réservé au backend (comme 20261211010000)
-- ----------------------------------------------------------------------------

alter table versions_cgu         enable row level security;
alter table acceptations_cgu     enable row level security;
alter table modeles_ia           enable row level security;
alter table routes_ia            enable row level security;
alter table historique_routes_ia enable row level security;
alter table journal_appels_ia    enable row level security;

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.proname in ('fn_admin_publier_version_cgu', 'fn_version_cgu_en_vigueur',
                         'fn_acceptations_cgu_avant_insertion', 'fn_creer_compte_candidat',
                         'fn_analyse_ia_autorisee', 'fn_interdire_suppression_ia', 'fn_routes_ia_garde',
                         'fn_routes_ia_historiser', 'fn_admin_modifier_route_ia', 'fn_admin_modifier_modele_ia',
                         'fn_lire_route_ia', 'fn_journal_appels_ia_cout', 'fn_enregistrer_appel_ia',
                         'fn_admin_journal_appels_ia')
  loop
    execute format('alter function %s set search_path = public, pg_temp', r.sig);
    execute format('revoke execute on function %s from public', r.sig);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on versions_cgu, acceptations_cgu, modeles_ia, routes_ia, historique_routes_ia, journal_appels_ia from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on versions_cgu, acceptations_cgu, modeles_ia, routes_ia, historique_routes_ia, journal_appels_ia to service_role';
    execute 'grant execute on all functions in schema public to service_role';
  end if;
end;
$$;
