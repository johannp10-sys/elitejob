-- ============================================================================
-- Agent #19 Juridique & Conformité (DT-011, DT-035) — PROPOSITION DE SCHÉMA,
-- à relire par le fondateur avant `db push`.
--
-- Petite base juridique demandée par le fondateur (15/12/2026), dans un schéma
-- séparé `juridique`, NON exposé par l'API : on n'y accède que par les
-- fonctions fn_juridique_* ci-dessous, appelées par l'Agent #21 avec la clé
-- serveur (DT-005). Pays lus dans la table `pays` (aucune liste codée en dur).
--
-- 1. sources   : un texte officiel (loi, décret, délibération), versionné,
--                empreinte SHA-256, adresse ou fichier d'origine. Ajout seul.
-- 2. articles  : le texte découpé article par article, avec ses domaines
--                (consentement, transfert…) et une recherche plein texte en
--                français. Seuls les domaines peuvent être reclassés.
-- 3. regles    : règles de conformité tirées des articles ; seules celles
--                relues par un juriste servent ensuite (statut relue_juriste).
-- 4. modeles_documents : brouillons de CGU (candidats, recruteurs) et de
--                politique de confidentialité, par pays ; un texte ne change
--                plus après relecture ; une version publiée reste telle quelle.
-- 5. verifications : chaque question posée à #19 par un autre agent, avec la
--                réponse et les articles cités. Ajout seul.
-- Les recherches web (nouvelles versions des lois) viendront plus tard, avec
-- le choix d'une source de recherche (voir Q-011).
-- ============================================================================

create schema if not exists juridique;
revoke all on schema juridique from public;

-- Domaines possibles d'un article ou d'une règle (liste de notions juridiques,
-- pas une liste de pays).
create or replace function fn_juridique_domaine_valide(d text[])
returns boolean
language sql immutable
set search_path = public, pg_temp as $$
  select coalesce(d <@ array[
    'definitions', 'consentement', 'information_personnes', 'droits_personnes',
    'donnees_sensibles', 'transfert', 'conservation', 'securite', 'sous_traitance',
    'declaration_autorite', 'sanctions', 'autre'
  ]::text[], false)
$$;

-- ----------------------------------------------------------------------------
-- 1. Sources
-- ----------------------------------------------------------------------------

create table juridique.sources (
  id                uuid primary key default gen_random_uuid(),
  pays              text not null references public.pays(code),
  autorite          text not null check (length(trim(autorite)) between 2 and 200),
  titre             text not null check (length(trim(titre)) between 2 and 300),
  reference         text not null check (length(trim(reference)) between 2 and 120),
  version           integer not null check (version >= 1),
  date_publication  date,
  -- adresse https du texte officiel, ou nom du fichier fourni (« fichier:… »)
  origine           text not null check ((origine ~ '^https://[^\s]+$' or origine ~ '^fichier:[^\s]+$') and length(origine) <= 500),
  lue_le            timestamptz not null default now(),
  empreinte_sha256  text not null unique check (empreinte_sha256 ~ '^[0-9a-f]{64}$'),
  created_at        timestamptz not null default now(),
  constraint uq_sources_version unique (pays, reference, version)
);

alter table juridique.sources enable row level security;

create trigger trg_sources_immuable before update or delete on juridique.sources
  for each row execute function public.fn_immuable();
create trigger trg_sources_sans_vidage before truncate on juridique.sources
  for each statement execute function public.fn_immuable();

-- ----------------------------------------------------------------------------
-- 2. Articles
-- ----------------------------------------------------------------------------

create table juridique.articles (
  id         uuid primary key default gen_random_uuid(),
  source_id  uuid not null references juridique.sources(id),
  ordre      integer not null check (ordre >= 1),
  numero     text not null check (length(trim(numero)) between 1 and 40),
  texte      text not null check (length(texte) between 1 and 20000),
  domaines   text[] not null default '{}' check (public.fn_juridique_domaine_valide(domaines)),
  recherche  tsvector generated always as (
    to_tsvector('french', coalesce(public.fn_normaliser_texte(texte), ''))
  ) stored,
  created_at timestamptz not null default now(),
  constraint uq_articles_ordre unique (source_id, ordre)
);

create index idx_articles_recherche on juridique.articles using gin (recherche);
create index idx_articles_domaines on juridique.articles using gin (domaines);

alter table juridique.articles enable row level security;

-- Un article ne change plus, sauf ses domaines (reclassement) ; jamais supprimé.
create or replace function fn_juridique_article_garde()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Un article de loi ne se supprime pas';
  end if;
  if (new.source_id, new.ordre, new.numero, new.texte, new.created_at)
     is distinct from (old.source_id, old.ordre, old.numero, old.texte, old.created_at) then
    raise exception 'Le texte d''un article ne change plus : importer une nouvelle version de la source';
  end if;
  return new;
end;
$$;

create trigger trg_articles_garde before update or delete on juridique.articles
  for each row execute function fn_juridique_article_garde();
create trigger trg_articles_sans_vidage before truncate on juridique.articles
  for each statement execute function public.fn_immuable();

-- ----------------------------------------------------------------------------
-- 3. Règles de conformité
-- ----------------------------------------------------------------------------

create table juridique.regles (
  id          uuid primary key default gen_random_uuid(),
  pays        text not null references public.pays(code),
  domaine     text not null check (public.fn_juridique_domaine_valide(array[domaine])),
  enonce      text not null check (length(trim(enonce)) between 10 and 2000),
  articles    uuid[] not null check (cardinality(articles) between 1 and 20),
  statut      text not null default 'proposee' check (statut in ('proposee', 'relue_juriste', 'retiree')),
  relu_par    text check (relu_par is null or length(trim(relu_par)) between 2 and 120),
  relu_le     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint chk_regle_relue check (statut <> 'relue_juriste' or (relu_par is not null and relu_le is not null))
);

create index idx_regles_pays on juridique.regles (pays, domaine) where statut = 'relue_juriste';

alter table juridique.regles enable row level security;

-- Les articles cités existent et relèvent d'un texte du même pays ; une règle
-- relue ne change plus (on la retire et on en propose une autre) ; une règle
-- retirée reste retirée ; aucune suppression.
create or replace function fn_juridique_regle_garde()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Une règle ne se supprime pas : la retirer';
  end if;
  if exists (
    select 1 from unnest(new.articles) as c(id)
    where not exists (
      select 1 from juridique.articles a join juridique.sources s on s.id = a.source_id
      where a.id = c.id and s.pays = new.pays)
  ) then
    raise exception 'Article cité inconnu ou d''un autre pays';
  end if;
  if tg_op = 'UPDATE' then
    if old.statut = 'retiree' then
      raise exception 'Une règle retirée ne change plus';
    end if;
    if (new.pays, new.domaine, new.enonce, new.articles, new.created_at)
       is distinct from (old.pays, old.domaine, old.enonce, old.articles, old.created_at)
       and old.statut = 'relue_juriste' then
      raise exception 'Une règle relue ne change plus : la retirer et en proposer une autre';
    end if;
    if old.statut = 'relue_juriste' and new.statut = 'proposee' then
      raise exception 'Une règle relue ne redevient pas une proposition';
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create trigger trg_regles_garde before insert or update or delete on juridique.regles
  for each row execute function fn_juridique_regle_garde();

-- ----------------------------------------------------------------------------
-- 4. Modèles de documents (CGU, confidentialité)
-- ----------------------------------------------------------------------------

create table juridique.modeles_documents (
  id          uuid primary key default gen_random_uuid(),
  type        text not null check (type in ('cgu_candidat', 'cgu_recruteur', 'confidentialite')),
  pays        text not null references public.pays(code),
  version     integer not null check (version >= 1),
  texte       text not null check (length(texte) between 1 and 200000),
  articles    uuid[] not null default '{}',
  regles      uuid[] not null default '{}',
  modele_ia   text,
  statut      text not null default 'brouillon' check (statut in ('brouillon', 'relu', 'publie', 'retire')),
  relu_par    text check (relu_par is null or length(trim(relu_par)) between 2 and 120),
  relu_le     timestamptz,
  publie_le   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint uq_modeles_version unique (type, pays, version),
  constraint chk_modele_relu check (statut not in ('relu', 'publie') or (relu_par is not null and relu_le is not null)),
  constraint chk_modele_publie check ((statut = 'publie') = (publie_le is not null) or statut = 'retire')
);

create unique index uq_modeles_un_publie on juridique.modeles_documents (type, pays) where statut = 'publie';

alter table juridique.modeles_documents enable row level security;

-- Chemins permis : brouillon → relu → publié → retiré (ou brouillon/relu → retiré).
-- Le texte ne change qu'en brouillon ; seul un brouillon se supprime.
create or replace function fn_juridique_modele_garde()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    if old.statut <> 'brouillon' then
      raise exception 'Seul un brouillon se supprime';
    end if;
    return old;
  end if;
  if (new.type, new.pays, new.version, new.created_at) is distinct from (old.type, old.pays, old.version, old.created_at) then
    raise exception 'Type, pays et version d''un document sont figés';
  end if;
  if old.statut <> 'brouillon'
     and (new.texte, new.articles, new.regles, new.modele_ia) is distinct from (old.texte, old.articles, old.regles, old.modele_ia) then
    raise exception 'Le texte ne change plus après relecture : créer une nouvelle version';
  end if;
  if new.statut is distinct from old.statut and not (
       (old.statut = 'brouillon' and new.statut in ('relu', 'retire'))
    or (old.statut = 'relu' and new.statut in ('publie', 'retire'))
    or (old.statut = 'publie' and new.statut = 'retire')
  ) then
    raise exception 'Passage de % à % interdit', old.statut, new.statut;
  end if;
  if old.statut in ('relu', 'publie', 'retire')
     and (new.relu_par, new.relu_le) is distinct from (old.relu_par, old.relu_le) then
    raise exception 'La relecture enregistrée ne change plus';
  end if;
  if old.statut = 'retire' then
    raise exception 'Un document retiré ne change plus';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_modeles_garde before update or delete on juridique.modeles_documents
  for each row execute function fn_juridique_modele_garde();

-- ----------------------------------------------------------------------------
-- 5. Vérifications (questions des agents)
-- ----------------------------------------------------------------------------

create table juridique.verifications (
  id          uuid primary key default gen_random_uuid(),
  demandeur   text not null check (demandeur ~ '^#[0-9]{1,2}[a-z]?$'),
  pays        text not null references public.pays(code),
  question    text not null check (length(question) between 5 and 4000),
  statut      text not null check (statut in ('repondue', 'sans_reponse')),
  reponse     text check (reponse is null or length(reponse) <= 8000),
  articles    uuid[] not null default '{}',
  regles      uuid[] not null default '{}',
  modele_ia   text,
  created_at  timestamptz not null default now(),
  constraint chk_verification_reponse check ((statut = 'repondue') = (reponse is not null and cardinality(articles) >= 1))
);

create index idx_verifications_date on juridique.verifications (created_at desc);

alter table juridique.verifications enable row level security;

create trigger trg_verifications_immuable before update or delete on juridique.verifications
  for each row execute function public.fn_immuable();
create trigger trg_verifications_sans_vidage before truncate on juridique.verifications
  for each statement execute function public.fn_immuable();

-- ----------------------------------------------------------------------------
-- 6. Fonctions d'accès (seul chemin vers le schéma juridique)
-- ----------------------------------------------------------------------------

-- Importe un texte et ses articles d'un seul coup. Même empreinte déjà connue :
-- rien n'est ajouté, l'identifiant existant est rendu. Sinon : version suivante.
create or replace function fn_juridique_importer_source(p_source jsonb, p_articles jsonb)
returns table (source_id uuid, version integer, nouveau boolean)
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_id uuid;
  v_version integer;
begin
  select s.id, s.version into v_id, v_version
    from juridique.sources s where s.empreinte_sha256 = p_source->>'empreinte_sha256';
  if v_id is not null then
    return query select v_id, v_version, false;
    return;
  end if;
  if jsonb_typeof(p_articles) <> 'array' or jsonb_array_length(p_articles) = 0 then
    raise exception 'Aucun article à importer';
  end if;
  perform pg_advisory_xact_lock(hashtext('juridique:' || (p_source->>'pays') || ':' || (p_source->>'reference')));
  select coalesce(max(s.version), 0) + 1 into v_version
    from juridique.sources s where s.pays = p_source->>'pays' and s.reference = p_source->>'reference';
  insert into juridique.sources (pays, autorite, titre, reference, version, date_publication, origine, empreinte_sha256)
  values (p_source->>'pays', p_source->>'autorite', p_source->>'titre', p_source->>'reference', v_version,
          nullif(p_source->>'date_publication', '')::date, p_source->>'origine', p_source->>'empreinte_sha256')
  returning id into v_id;
  insert into juridique.articles (source_id, ordre, numero, texte, domaines)
  select v_id, (a->>'ordre')::integer, a->>'numero', a->>'texte',
         coalesce(array(select jsonb_array_elements_text(a->'domaines')), '{}')
    from jsonb_array_elements(p_articles) a;
  return query select v_id, v_version, true;
end;
$$;

-- Reclasse les domaines d'articles déjà importés ([{id, domaines}]).
create or replace function fn_juridique_classer_articles(p_classement jsonb)
returns integer
language sql
set search_path = public, pg_temp as $$
  with c as (
    select (x->>'id')::uuid as id, array(select jsonb_array_elements_text(x->'domaines')) as domaines
      from jsonb_array_elements(p_classement) x
  ), m as (
    update juridique.articles a set domaines = c.domaines from c where a.id = c.id returning 1
  )
  select count(*)::integer from m
$$;

-- Articles d'un pays, dans la dernière version de chaque texte, les plus
-- proches de la question (recherche plein texte « ou ») ou de l'un des domaines.
create or replace function fn_juridique_chercher_articles(
  p_pays text, p_requete text, p_domaines text[] default '{}', p_limite integer default 12
)
returns table (id uuid, reference text, titre text, autorite text, numero text, texte text, domaines text[], rang real)
language plpgsql stable
set search_path = public, pg_temp as $$
declare
  v_requete tsquery;
begin
  begin
    v_requete := nullif(replace(plainto_tsquery('french', coalesce(fn_normaliser_texte(p_requete), ''))::text, ' & ', ' | '), '')::tsquery;
  exception when others then
    v_requete := null;
  end;
  return query
  with dernieres as (
    select distinct on (s.pays, s.reference) s.*
      from juridique.sources s where s.pays = p_pays
     order by s.pays, s.reference, s.version desc
  )
  select a.id, d.reference, d.titre, d.autorite, a.numero, a.texte, a.domaines,
         (coalesce(ts_rank(a.recherche, v_requete), 0)
          + case when a.domaines && coalesce(p_domaines, '{}') then 0.1 else 0 end)::real as rang
    from juridique.articles a join dernieres d on d.id = a.source_id
   where (v_requete is not null and a.recherche @@ v_requete)
      or a.domaines && coalesce(p_domaines, '{}')
   order by rang desc, d.reference, a.ordre
   limit least(greatest(coalesce(p_limite, 12), 1), 40);
end;
$$;

-- Articles par identifiant (pour vérifier les citations d'une réponse).
create or replace function fn_juridique_articles(p_ids uuid[])
returns table (id uuid, pays text, reference text, numero text, texte text)
language sql stable
set search_path = public, pg_temp as $$
  select a.id, s.pays, s.reference, a.numero, a.texte
    from juridique.articles a join juridique.sources s on s.id = a.source_id
   where a.id = any(p_ids)
$$;

-- Règles relues par un juriste pour un pays (tous domaines si la liste est vide).
create or replace function fn_juridique_regles_relues(p_pays text, p_domaines text[] default '{}')
returns table (id uuid, domaine text, enonce text, articles uuid[], relu_par text, relu_le timestamptz)
language sql stable
set search_path = public, pg_temp as $$
  select r.id, r.domaine, r.enonce, r.articles, r.relu_par, r.relu_le
    from juridique.regles r
   where r.pays = p_pays and r.statut = 'relue_juriste'
     and (cardinality(coalesce(p_domaines, '{}')) = 0 or r.domaine = any(p_domaines))
   order by r.domaine, r.created_at
$$;

create or replace function fn_juridique_proposer_regle(p_pays text, p_domaine text, p_enonce text, p_articles uuid[])
returns uuid
language sql
set search_path = public, pg_temp as $$
  insert into juridique.regles (pays, domaine, enonce, articles)
  values (p_pays, p_domaine, p_enonce, p_articles) returning id
$$;

-- Relecture d'une règle : relue_juriste (nom du relecteur obligatoire) ou retirée.
create or replace function fn_juridique_relire_regle(p_id uuid, p_statut text, p_relu_par text)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if p_statut not in ('relue_juriste', 'retiree') then
    raise exception 'Statut de relecture inconnu : %', p_statut;
  end if;
  update juridique.regles
     set statut = p_statut,
         relu_par = case when p_statut = 'relue_juriste' then p_relu_par else relu_par end,
         relu_le  = case when p_statut = 'relue_juriste' then now() else relu_le end
   where id = p_id;
  if not found then
    raise exception 'Règle inconnue';
  end if;
end;
$$;

create or replace function fn_juridique_noter_verification(
  p_demandeur text, p_pays text, p_question text, p_statut text, p_reponse text,
  p_articles uuid[], p_regles uuid[], p_modele text
)
returns uuid
language sql
set search_path = public, pg_temp as $$
  insert into juridique.verifications (demandeur, pays, question, statut, reponse, articles, regles, modele_ia)
  values (p_demandeur, p_pays, p_question, p_statut, p_reponse, coalesce(p_articles, '{}'), coalesce(p_regles, '{}'), p_modele)
  returning id
$$;

-- Enregistre un brouillon de document à la version suivante.
create or replace function fn_juridique_enregistrer_brouillon(
  p_type text, p_pays text, p_texte text, p_articles uuid[], p_regles uuid[], p_modele text
)
returns table (id uuid, version integer)
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_version integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('juridique-doc:' || p_type || ':' || p_pays));
  select coalesce(max(m.version), 0) + 1 into v_version
    from juridique.modeles_documents m where m.type = p_type and m.pays = p_pays;
  insert into juridique.modeles_documents (type, pays, version, texte, articles, regles, modele_ia)
  values (p_type, p_pays, v_version, p_texte, coalesce(p_articles, '{}'), coalesce(p_regles, '{}'), p_modele)
  returning modeles_documents.id into v_id;
  return query select v_id, v_version;
end;
$$;

-- Fait avancer un document : relu (nom du relecteur), publie (remplace la
-- version publiée du même type et pays, qui passe à retiré), retire.
create or replace function fn_juridique_changer_statut_document(p_id uuid, p_statut text, p_relu_par text default null)
returns void
language plpgsql
set search_path = public, pg_temp as $$
declare
  v juridique.modeles_documents%rowtype;
begin
  select * into v from juridique.modeles_documents where id = p_id for update;
  if not found then
    raise exception 'Document inconnu';
  end if;
  if p_statut = 'relu' then
    update juridique.modeles_documents set statut = 'relu', relu_par = p_relu_par, relu_le = now() where id = p_id;
  elsif p_statut = 'publie' then
    update juridique.modeles_documents set statut = 'retire'
     where type = v.type and pays = v.pays and statut = 'publie' and id <> p_id;
    update juridique.modeles_documents set statut = 'publie', publie_le = now() where id = p_id;
  elsif p_statut = 'retire' then
    update juridique.modeles_documents set statut = 'retire' where id = p_id;
  else
    raise exception 'Statut inconnu : %', p_statut;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Droits : le schéma n'est lisible que par le serveur
-- ----------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema juridique from anon, authenticated';
    execute 'revoke all on all tables in schema juridique from anon, authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant usage on schema juridique to service_role';
    execute 'grant all on all tables in schema juridique to service_role';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 8. Routes IA de #19 (l'analyse juridique existe depuis l'étape 1)
-- ----------------------------------------------------------------------------

insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('classement-articles',  'simple',    false, 'deepseek-flash',  'deepseek-v4-pro', 1500, 90000),
  ('redaction-juridique',  'difficile', false, 'deepseek-v4-pro', null,              8000, 300000)
on conflict (tache) do nothing;

-- Articles d'un texte importé, dans l'ordre (pour leur classement par domaines).
create or replace function fn_juridique_articles_de_source(p_source uuid)
returns table (id uuid, ordre integer, numero text, texte text, domaines text[])
language sql stable
set search_path = public, pg_temp as $$
  select a.id, a.ordre, a.numero, a.texte, a.domaines
    from juridique.articles a where a.source_id = p_source order by a.ordre
$$;
