-- ============================================================================
-- Espaces candidat et recruteur (DT-040, 18/12/2026) — PROPOSITION DE SCHÉMA,
-- à relire par le fondateur avant `supabase db push`.
--
-- 1. Identité du recruteur sur son compte (email de connexion, nom, fonction).
-- 2. Inscription d'un recruteur : entreprise + compte + acceptation des CGU, ensemble ou rien.
-- 3. Connexion sans mot de passe : un code à 6 chiffres envoyé par email, dont la base
--    ne garde que l'empreinte (HMAC calculé par le serveur), 10 minutes, 5 essais,
--    5 codes par heure au plus.
-- 4. Données des tableaux de bord (candidat, recruteur), offres visibles par un candidat,
--    publication d'une offre par un recruteur d'une entreprise certifiée.
-- 7. Analyse multi-CV des recruteurs (tables en 3b) : création, commande, résultats (DT-041).
-- 8. Avis sur EliteJob (témoignages) : donnés par les candidats et les recruteurs connectés,
--    filtrés par l'Agent #7, publiés seulement après relecture par le super-administrateur (DT-042).
-- 9. Console de l'équipe de la plateforme (DT-043) : connexion par code email puis code à
--    6 chiffres d'une application d'authentification (double vérification), lectures de la
--    console (grille, équipe, IA, avis, CGU, journal). Les droits restent vérifiés ici.
-- Aucune liste de pays codée en dur : les pays viennent de la table `pays`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Identité du recruteur
-- ----------------------------------------------------------------------------

alter table comptes_recruteurs
  add column email     text,
  add column nom       text,
  add column prenoms   text,
  add column telephone text,
  add column fonction  text;

alter table comptes_recruteurs
  add constraint chk_recruteur_email check (
    email is null or (email = lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
  ),
  add constraint chk_recruteur_nom check (nom is null or length(btrim(nom)) between 1 and 100),
  add constraint chk_recruteur_prenoms check (prenoms is null or length(btrim(prenoms)) between 1 and 150),
  add constraint chk_recruteur_telephone check (telephone is null or telephone ~ '^\+[0-9]{8,15}$'),
  add constraint chk_recruteur_fonction check (fonction is null or length(btrim(fonction)) between 2 and 100);

create unique index uq_comptes_recruteurs_email on comptes_recruteurs (email) where email is not null;

-- ----------------------------------------------------------------------------
-- 2. Inscription d'un recruteur
-- ----------------------------------------------------------------------------
-- L'entreprise naît non certifiée : son pays tarifaire n'est figé qu'à la certification (#6).

create or replace function fn_creer_compte_recruteur(
  p_entreprise jsonb, p_recruteur jsonb, p_version_cgu uuid, p_adresse_ip inet, p_appareil text
)
returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_pays       text := nullif(upper(btrim(p_entreprise->>'pays')), '');
  v_nom_ent    text := nullif(btrim(p_entreprise->>'nom'), '');
  v_email      text := lower(btrim(p_recruteur->>'email'));
  v_vigueur    uuid;
  v_entreprise uuid;
  v_recruteur  uuid;
begin
  if v_pays is null or not exists (select 1 from pays where code = v_pays) then
    raise exception 'Pays de l''entreprise inconnu';
  end if;
  if v_nom_ent is null or length(v_nom_ent) > 200 then
    raise exception 'Nom de l''entreprise obligatoire (200 caractères au plus)';
  end if;
  v_vigueur := (fn_version_cgu_en_vigueur('recruteur', v_pays)).id;
  if p_version_cgu is null or v_vigueur is null or p_version_cgu <> v_vigueur then
    raise exception 'Le recruteur doit accepter la version des CGU en vigueur pour son pays';
  end if;
  if p_adresse_ip is null then
    raise exception 'Adresse IP obligatoire pour enregistrer l''acceptation des CGU';
  end if;
  if exists (select 1 from comptes_recruteurs where email = v_email) then
    raise exception 'Un compte recruteur existe déjà avec cette adresse email';
  end if;

  insert into entreprises (nom) values (v_nom_ent) returning id into v_entreprise;

  insert into comptes_recruteurs (entreprise_id, email, nom, prenoms, telephone, fonction)
  values (
    v_entreprise, v_email, btrim(p_recruteur->>'nom'), btrim(p_recruteur->>'prenoms'),
    nullif(btrim(p_recruteur->>'telephone'), ''), nullif(btrim(p_recruteur->>'fonction'), '')
  ) returning id into v_recruteur;

  insert into acceptations_cgu (compte_recruteur_id, version_id, adresse_ip, appareil)
  values (v_recruteur, p_version_cgu, p_adresse_ip, left(p_appareil, 300));

  return jsonb_build_object('recruteurId', v_recruteur, 'entrepriseId', v_entreprise);
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Connexion par code envoyé par email
-- ----------------------------------------------------------------------------

create table codes_connexion (
  id          uuid primary key default gen_random_uuid(),
  espace      text not null check (espace in ('candidat', 'recruteur', 'console')),
  compte_id   uuid not null,
  empreinte   text not null check (length(empreinte) between 32 and 128),
  expire_le   timestamptz not null,
  tentatives  smallint not null default 0 check (tentatives >= 0),
  consomme    boolean not null default false,
  created_at  timestamptz not null default now(),
  check (expire_le > created_at)
);

create index idx_codes_connexion_compte on codes_connexion (espace, compte_id, created_at desc);
alter table codes_connexion enable row level security;

create or replace function fn_compte_par_email(p_espace text, p_email text)
returns uuid
language sql stable
set search_path = public, pg_temp as $$
  select case p_espace
    when 'candidat'  then (select id from candidats where email = lower(btrim(p_email)))
    when 'recruteur' then (select id from comptes_recruteurs where email = lower(btrim(p_email)))
    -- Console (section 9) : seuls les comptes actifs de l'équipe de la plateforme.
    when 'console'   then (select id from utilisateurs_plateforme where email = lower(btrim(p_email)) and actif)
  end;
$$;

-- Renvoie le compte à qui envoyer le code, ou NULL (adresse inconnue, ou 5 codes déjà
-- demandés dans l'heure). L'API répond la même chose dans tous les cas : elle ne dit
-- jamais si une adresse a un compte.
create or replace function fn_demander_code_connexion(
  p_espace text, p_email text, p_empreinte text, p_duree_minutes integer default 10
)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_compte uuid := fn_compte_par_email(p_espace, p_email);
begin
  if p_espace not in ('candidat', 'recruteur', 'console') then
    raise exception 'Espace inconnu';
  end if;
  if p_duree_minutes is null or p_duree_minutes not between 1 and 30 then
    raise exception 'Durée de validité du code invalide';
  end if;
  if v_compte is null then
    return null;
  end if;
  perform 1 from codes_connexion where espace = p_espace and compte_id = v_compte for update;
  if (select count(*) from codes_connexion
       where espace = p_espace and compte_id = v_compte and created_at > now() - interval '1 hour') >= 5 then
    return null;
  end if;
  update codes_connexion set consomme = true
   where espace = p_espace and compte_id = v_compte and not consomme;
  insert into codes_connexion (espace, compte_id, empreinte, expire_le)
  values (p_espace, v_compte, p_empreinte, now() + make_interval(mins => p_duree_minutes));
  return v_compte;
end;
$$;

-- Renvoie le compte si l'empreinte est celle du dernier code valable, sinon NULL
-- (un essai de plus est compté ; au cinquième essai faux, le code ne vaut plus rien).
create or replace function fn_verifier_code_connexion(p_espace text, p_email text, p_empreinte text)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_compte uuid := fn_compte_par_email(p_espace, p_email);
  c codes_connexion%rowtype;
begin
  if v_compte is null then
    return null;
  end if;
  select * into c from codes_connexion
   where espace = p_espace and compte_id = v_compte and not consomme
     and expire_le > now() and tentatives < 5
   order by created_at desc limit 1
   for update;
  if not found then
    return null;
  end if;
  if c.empreinte = p_empreinte then
    update codes_connexion set consomme = true where id = c.id;
    return v_compte;
  end if;
  update codes_connexion
     set tentatives = tentatives + 1, consomme = (tentatives + 1 >= 5)
   where id = c.id;
  return null;
end;
$$;

-- Ménage : les codes de plus de 7 jours ne servent plus à rien.
create or replace function fn_purger_codes_connexion()
returns integer
language sql
set search_path = public, pg_temp as $$
  with supprimes as (
    delete from codes_connexion where created_at < now() - interval '7 days' returning 1
  )
  select count(*)::integer from supprimes;
$$;

-- ----------------------------------------------------------------------------
-- 3b. Analyse multi-CV des recruteurs (GRILLE_TARIFAIRE_A_VALIDER.md §5, DT-041)
-- ----------------------------------------------------------------------------
-- Une analyse = un lot de CV fournis par le recruteur : classement par rapport à un poste (offre
-- de la plateforme ou intitulé saisi) sur des critères, ou diagnostic de chaque CV. Prix lu dans
-- `grille_analyse_multi_cv` (dégressif, `fn_prix_analyse_multi_cv`) ; inclus quand un abonnement
-- en cours a `analyse_multi_cv_illimitee` (Platinium aujourd'hui). Les fichiers des CV sont
-- supprimés après lecture : la base ne garde que le nom du fichier, le score et l'avis.

create table analyses_multi_cv (
  id                 uuid primary key default gen_random_uuid(),
  entreprise_id      uuid not null references entreprises(id),
  recruteur_id       uuid not null references comptes_recruteurs(id),
  mode               text not null check (mode in ('classement', 'diagnostic')),
  offre_id           uuid references offres(id) on delete set null,
  poste              text check (poste is null or length(btrim(poste)) between 2 and 200),
  description_poste  text check (description_poste is null or length(description_poste) <= 8000),
  criteres           text[] not null default '{}',
  nb_cv              integer not null check (nb_cv between 1 and 500),
  montant            numeric not null check (montant >= 0),
  incluse_abonnement boolean not null default false,
  commande_id        uuid references commandes(id),
  statut             text not null default 'a_payer' check (statut in ('a_payer', 'prete', 'terminee')),
  created_at         timestamptz not null default now(),
  terminee_le        timestamptz,
  constraint chk_analyse_criteres check (cardinality(criteres) <= 8),
  constraint chk_analyse_poste check (mode = 'diagnostic' or offre_id is not null or poste is not null),
  constraint chk_analyse_incluse check (not incluse_abonnement or montant = 0)
);
create index idx_analyses_multi_cv_entreprise on analyses_multi_cv (entreprise_id, created_at desc);
create index idx_analyses_multi_cv_commande on analyses_multi_cv (commande_id) where commande_id is not null;
alter table analyses_multi_cv enable row level security;

create table resultats_analyse_multi_cv (
  analyse_id  uuid not null references analyses_multi_cv(id) on delete cascade,
  numero      integer not null check (numero between 1 and 500),
  nom_fichier text not null check (length(nom_fichier) between 1 and 200),
  statut      text not null check (statut in ('ok', 'illisible')),
  score       integer check (score between 0 and 100),
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  primary key (analyse_id, numero),
  constraint chk_resultat_score check ((statut = 'ok') = (score is not null))
);
alter table resultats_analyse_multi_cv enable row level security;

-- L'entreprise a-t-elle un abonnement en cours qui inclut les analyses multi-CV ?
create or replace function fn_analyse_multi_cv_illimitee(p_entreprise uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (
    select 1 from abonnements_recruteurs a
      join pays p on p.code = a.pays
      join grille_tarifaire g on g.produit = a.niveau and g.palier_pays = p.palier_pays
     where a.entreprise_id = p_entreprise and a.debut <= now() and a.fin > now()
       and g.analyse_multi_cv_illimitee
  );
$$;

-- ----------------------------------------------------------------------------
-- Tarifs affichés dans les espaces : lus dans la grille (jamais de prix dans le code), pour le
-- palier du pays du compte. Prix plein : la facture (#17) calcule ensuite le montant exact
-- (delta de palier, avoirs).

create or replace function fn_tarifs_espace(p_pays text, p_espace text)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'produit', g.produit, 'prix', g.prix, 'devise', p.devise, 'quota', g.quota_cv_30j,
           'quotaIllimite', g.quota_illimite
         ) order by g.prix), '[]'::jsonb)
    from pays p join grille_tarifaire g on g.palier_pays = p.palier_pays
   where p.code = p_pays
     and g.produit = any (case p_espace
           when 'candidat' then array['bronze', 'argent', 'or', 'diamant', 'correction_cv', 'cv_personnalise',
                                      'lettre_motivation', 'mail_recruteur', 'pack_complet', 'simulation_entretien']
           else array['certif_entreprise', 'revelation_profil', 'abonnement_bronze', 'abonnement_argent',
                      'abonnement_or', 'abonnement_diamant', 'abonnement_platinium'] end);
$$;

-- La commande appartient-elle à ce compte (candidat, ou entreprise du recruteur) ?
create or replace function fn_commande_du_compte(p_commande uuid, p_espace text, p_compte uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (
    select 1 from commandes c
     where c.id = p_commande
       and case p_espace
             when 'candidat' then c.candidat_id = p_compte
             else c.entreprise_id = (select entreprise_id from comptes_recruteurs where id = p_compte) end
  );
$$;

-- ----------------------------------------------------------------------------
-- 4a. Tableau de bord du candidat
-- ----------------------------------------------------------------------------
-- Commentaires des recruteurs : seulement ceux que le filtre de l'Agent #7 a jugés « ok »,
-- sans le recruteur (anonymat). Les compteurs viennent de fn_statistiques_candidat (#18).

create or replace function fn_espace_candidat(p_candidat uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'candidat', jsonb_build_object(
      'prenoms', c.prenoms, 'nom', c.nom, 'email', c.email,
      'emailVerifie', c.email_verifie, 'telephoneVerifie', c.telephone_verifie,
      'paysResidence', c.pays_residence_declare, 'paysTarif', c.tariff_country,
      'palierPaye', c.palier_paye, 'palierValide', c.palier_valide_actuel,
      'visibleRecruteur', c.visible_recruteur, 'seniorite', c.niveau_seniorite
    ),
    'niveaux', coalesce((
      select jsonb_agg(jsonb_build_object(
               'niveau', n.niveau, 'statut', n.statut, 'motif', n.motif_blocage, 'verifieLe', n.verifie_le
             ) order by n.niveau)
        from certifications_niveaux n where n.candidat_id = c.id
    ), '[]'::jsonb),
    'profil', (
      select jsonb_build_object(
               'secteurs', p.secteurs, 'typesContrat', p.types_contrat, 'paysCibles', p.pays_cibles,
               'competences', p.competences, 'score', p.score_profil
             )
        from profils_candidats p where p.candidat_id = c.id
    ),
    'commentaires', coalesce((
      select jsonb_agg(jsonb_build_object('texte', r.commentaire_texte, 'le', r.created_at) order by r.created_at desc)
        from (select commentaire_texte, created_at from reactions_profil
               where candidat_id = c.id and type = 'commentaire' and commentaire_filtre_statut = 'ok'
               order by created_at desc limit 20) r
    ), '[]'::jsonb),
    'commandes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'reference', x.reference_paiement, 'montant', x.montant_total, 'devise', x.devise,
               'statut', x.statut, 'le', x.created_at
             ) order by x.created_at desc)
        from (select id, reference_paiement, montant_total, devise, statut, created_at
                from commandes where candidat_id = c.id order by created_at desc limit 10) x
    ), '[]'::jsonb),
    'tarifs', fn_tarifs_espace(coalesce(c.tariff_country, c.pays_residence_declare), 'candidat'),
    -- Simulation d'entretien payée et pas encore commencée (Agent #26b).
    'simulationDisponible', exists (
      select 1 from fournitures_service f
       where f.candidat_id = c.id and f.produit = 'simulation_entretien'
         and not exists (select 1 from simulations_entretien s where s.fourniture_id = f.id)
    )
  )
  from candidats c where c.id = p_candidat;
$$;

-- Offres actives que le candidat peut consulter : pays visés (sinon pays de résidence),
-- secteurs du profil (s'il en a), date limite non dépassée. Sans IA.
-- Offre de la plateforme : ni entreprise ni lien (le candidat ne contacte jamais un recruteur le premier).
create or replace function fn_offres_pour_candidat(p_candidat uuid, p_limite integer default 20)
returns table (
  id uuid, titre text, secteur text, type_contrat text, pays text, localisation text,
  date_limite date, source text, entreprise text, lien text
)
language sql stable
set search_path = public, pg_temp as $$
  with c as (
    select ca.id, ca.pays_residence_declare,
           coalesce(p.pays_cibles, '{}') as pays_cibles,
           coalesce(p.secteurs_norm, '{}') as secteurs_norm
      from candidats ca left join profils_candidats p on p.candidat_id = ca.id
     where ca.id = p_candidat
  )
  select o.id, o.titre, o.secteur, o.type_contrat, o.pays, o.localisation,
         o.date_limite_soumission, o.source,
         case when o.source = 'agent_24' then o.nom_entreprise_externe end,
         case when o.source = 'agent_24' then o.lien_externe end
    from offres o, c
   where o.statut = 'active'
     and (o.date_limite_soumission is null or o.date_limite_soumission >= current_date)
     and o.pays = any (case when cardinality(c.pays_cibles) > 0 then c.pays_cibles
                            else array[c.pays_residence_declare] end)
     and (cardinality(c.secteurs_norm) = 0 or o.secteur_norm = any (c.secteurs_norm))
   order by o.date_publication desc
   limit least(greatest(coalesce(p_limite, 20), 1), 50);
$$;

-- ----------------------------------------------------------------------------
-- 4b. Tableau de bord du recruteur
-- ----------------------------------------------------------------------------
-- L'identité d'un candidat n'apparaît qu'après sa révélation (quota ou paiement).

create or replace function fn_espace_recruteur(p_recruteur uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'recruteur', jsonb_build_object('prenoms', r.prenoms, 'nom', r.nom, 'email', r.email, 'fonction', r.fonction),
    'entreprise', jsonb_build_object(
      'id', e.id, 'nom', e.nom, 'certifiee', e.certifiee, 'paysTarif', e.tariff_country, 'ifuStatut', e.ifu_statut
    ),
    'abonnements', coalesce((
      select jsonb_agg(jsonb_build_object(
               'niveau', a.niveau, 'pays', a.pays, 'fin', a.fin,
               'quotaIllimite', a.quota_illimite, 'quota', a.quota_cv,
               'utilises', (select count(*) from revelations_profil v where v.abonnement_id = a.id)
             ) order by a.fin)
        from abonnements_recruteurs a
       where a.entreprise_id = e.id and a.debut <= now() and a.fin > now()
    ), '[]'::jsonb),
    'offres', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', o.id, 'titre', o.titre, 'secteur', o.secteur, 'typeContrat', o.type_contrat,
               'pays', o.pays, 'statut', o.statut, 'dateLimite', o.date_limite_soumission
             ) order by o.date_publication desc)
        from (select * from offres where entreprise_id = e.id and source = 'plateforme' and statut <> 'purgee'
               order by date_publication desc limit 50) o
    ), '[]'::jsonb),
    'revelations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'reference', x.candidat_id, 'prenoms', x.prenoms, 'nom', x.nom, 'email', x.email,
               'telephone', x.telephone, 'palier', x.palier_valide_actuel, 'le', x.created_at
             ) order by x.created_at desc)
        from (select v.candidat_id, ca.prenoms, ca.nom, ca.email, ca.telephone, ca.palier_valide_actuel, v.created_at
                from revelations_profil v join candidats ca on ca.id = v.candidat_id
               where v.entreprise_id = e.id order by v.created_at desc limit 50) x
    ), '[]'::jsonb),
    'commandes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'reference', x.reference_paiement, 'montant', x.montant_total, 'devise', x.devise,
               'statut', x.statut, 'le', x.created_at
             ) order by x.created_at desc)
        from (select id, reference_paiement, montant_total, devise, statut, created_at
                from commandes where entreprise_id = e.id order by created_at desc limit 10) x
    ), '[]'::jsonb),
    'tarifs', fn_tarifs_espace(e.tariff_country, 'recruteur'),
    -- Analyse multi-CV : tranches dégressives de la grille, et analyses de l'entreprise.
    'analyseMultiCv', jsonb_build_object(
      'tranches', coalesce((
        select jsonb_agg(jsonb_build_object('min', g.min_cv, 'max', g.max_cv, 'prixParCv', g.prix_par_cv) order by g.min_cv)
          from grille_analyse_multi_cv g
      ), '[]'::jsonb),
      'illimitee', fn_analyse_multi_cv_illimitee(e.id),
      'analyses', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', x.id, 'mode', x.mode, 'poste', coalesce(x.titre_offre, x.poste), 'nbCv', x.nb_cv,
                 'montant', x.montant, 'incluse', x.incluse_abonnement, 'statut', x.statut,
                 'analyses', x.nb_resultats, 'le', x.created_at
               ) order by x.created_at desc)
          from (select a.*, o.titre as titre_offre,
                       (select count(*) from resultats_analyse_multi_cv r where r.analyse_id = a.id) as nb_resultats
                  from analyses_multi_cv a left join offres o on o.id = a.offre_id
                 where a.entreprise_id = e.id order by a.created_at desc limit 20) x
      ), '[]'::jsonb)
    )
  )
  from comptes_recruteurs r join entreprises e on e.id = r.entreprise_id
  where r.id = p_recruteur;
$$;

-- Entreprise du recruteur (pour les commandes, les révélations, les offres).
create or replace function fn_entreprise_du_recruteur(p_recruteur uuid)
returns uuid
language sql stable
set search_path = public, pg_temp as $$
  select entreprise_id from comptes_recruteurs where id = p_recruteur;
$$;

-- Vrai si l'offre appartient à l'entreprise du recruteur.
create or replace function fn_offre_du_recruteur(p_recruteur uuid, p_offre uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (
    select 1 from offres o join comptes_recruteurs r on r.entreprise_id = o.entreprise_id
     where r.id = p_recruteur and o.id = p_offre and o.source = 'plateforme'
  );
$$;

-- Vrai si le profil est visible des recruteurs (Or ou Diamant validé).
create or replace function fn_candidat_visible(p_candidat uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce((select visible_recruteur from candidats where id = p_candidat), false);
$$;

-- Publication d'une offre : entreprise certifiée, secteur et type de contrat du référentiel (#24).
create or replace function fn_publier_offre_recruteur(
  p_recruteur uuid, p_titre text, p_secteur text, p_type_contrat text, p_pays text,
  p_localisation text, p_description text, p_date_limite date
)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_entreprise uuid;
  v_id uuid;
begin
  select e.id into v_entreprise
    from comptes_recruteurs r join entreprises e on e.id = r.entreprise_id
   where r.id = p_recruteur and e.certifiee and e.ifu_statut = 'actif';
  if v_entreprise is null then
    raise exception 'Seule une entreprise certifiée peut publier une offre';
  end if;
  if length(btrim(coalesce(p_titre, ''))) not between 3 and 200 then
    raise exception 'Titre de l''offre : 3 à 200 caractères';
  end if;
  if length(btrim(coalesce(p_description, ''))) not between 20 and 8000 then
    raise exception 'Description de l''offre : 20 à 8 000 caractères';
  end if;
  if not exists (select 1 from referentiel_offres where type = 'secteur' and libelle = p_secteur and actif) then
    raise exception 'Secteur inconnu';
  end if;
  if not exists (select 1 from referentiel_offres where type = 'type_contrat' and libelle = p_type_contrat and actif) then
    raise exception 'Type de contrat inconnu';
  end if;
  if not exists (select 1 from pays where code = upper(p_pays)) then
    raise exception 'Pays inconnu';
  end if;
  if p_date_limite is not null and p_date_limite < current_date then
    raise exception 'La date limite est déjà passée';
  end if;

  insert into offres (source, entreprise_id, titre, secteur, type_contrat, pays, localisation, description, date_limite_soumission)
  values ('plateforme', v_entreprise, btrim(p_titre), p_secteur, p_type_contrat, upper(p_pays),
          nullif(btrim(coalesce(p_localisation, '')), ''), btrim(p_description), p_date_limite)
  returning id into v_id;
  return v_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Non-remboursement : clause des CGU acceptées à l'inscription (DT-017)
-- ----------------------------------------------------------------------------
-- Le garde avant paiement exigeait une case « non-remboursement » propre au paiement. Depuis
-- DT-017, la clause est dans les CGU : l'acceptation enregistrée à l'inscription suffit.
-- L'ancienne case reste lue (comptes antérieurs), rien n'est supprimé.

create or replace function fn_check_consentement_avant_paiement()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.candidat_id is not null then
    if not exists (select 1 from candidats where id = new.candidat_id and consentement_non_remboursement)
       and not exists (select 1 from acceptations_cgu where candidat_id = new.candidat_id) then
      raise exception 'Conditions générales non acceptées pour le candidat % : paiement refusé', new.candidat_id;
    end if;
  elsif new.entreprise_id is not null then
    if not exists (select 1 from entreprises where id = new.entreprise_id and consentement_non_remboursement)
       and not exists (
         select 1 from acceptations_cgu a join comptes_recruteurs r on r.id = a.compte_recruteur_id
          where r.entreprise_id = new.entreprise_id) then
      raise exception 'Conditions générales non acceptées pour l''entreprise % : paiement refusé', new.entreprise_id;
    end if;
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Analyse multi-CV : création, commande, résultats (DT-041)
-- ----------------------------------------------------------------------------

create or replace function fn_type_transaction(p_produit text)
returns text
language sql immutable
set search_path = public, pg_temp as $$
  select case
    when p_produit in ('bronze', 'argent', 'or', 'diamant', 'certif_entreprise') then 'certification'
    when p_produit like 'abonnement\_%' then 'abonnement'
    when p_produit = 'pack_complet' then 'pack'
    when p_produit in ('cv_personnalise', 'lettre_motivation', 'mail_recruteur') then 'redaction'
    when p_produit = 'correction_cv' then 'correction'
    when p_produit = 'simulation_entretien' then 'simulation_entretien'
    when p_produit = 'revelation_profil' then 'revelation_profil'
    when p_produit = 'analyse_multi_cv' then 'analyse_multi_cv'
  end
$$;

-- Création d'une analyse par un recruteur. Prix calculé par la base ; gratuite (« prête »
-- tout de suite) si l'abonnement en cours inclut les analyses multi-CV.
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

-- Commande : l'analyse multi-CV devient un produit des recruteurs (ligne avec "analyse_id").
create or replace function fn_creer_commande(
  p_candidat uuid, p_entreprise uuid, p_lignes jsonb, p_moyen text default null)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_pays text; v_palier_pays text; v_devise text; v_etat text; v_agregateur text;
  v_ref text; v_commande uuid; v_total numeric := 0;
  v_ligne jsonb; v_produit text; v_cible uuid; v_prix numeric; v_montant numeric;
  v_palier_paye text; v_prix_paye numeric; v_nb_paliers integer := 0; v_nb_abos integer := 0;
  v_vus text[] := '{}'; v_i integer := 0;
  v_calc jsonb := '[]'::jsonb;
  v_avoir_total numeric := 0; v_reste_avoir numeric; v_ligne_avoir numeric; v_a record; v_part numeric;
  v_usages jsonb := '[]'::jsonb; v_tx uuid;
  v_analyse uuid; v_nb integer;
  c_produits_candidat constant text[] := array['bronze', 'argent', 'or', 'diamant', 'correction_cv',
    'cv_personnalise', 'lettre_motivation', 'mail_recruteur', 'pack_complet', 'simulation_entretien'];
  c_produits_entreprise constant text[] := array['certif_entreprise', 'revelation_profil',
    'abonnement_bronze', 'abonnement_argent', 'abonnement_or', 'abonnement_diamant', 'abonnement_platinium',
    'analyse_multi_cv'];
begin
  if (p_candidat is null) = (p_entreprise is null) then
    raise exception 'Une commande concerne un candidat OU une entreprise';
  end if;
  if jsonb_typeof(p_lignes) is distinct from 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Le panier est vide';
  end if;
  if jsonb_array_length(p_lignes) > 20 then
    raise exception 'Le panier contient trop de lignes (20 au plus)';
  end if;

  -- Pays de facturation : tarif figé au profil (jamais l'IP ni le moyen de paiement).
  if p_candidat is not null then
    select coalesce(tariff_country, pays_residence_declare), palier_paye into v_pays, v_palier_paye
      from candidats where id = p_candidat;
    if not found then raise exception 'Candidat inconnu'; end if;
  else
    select tariff_country into v_pays from entreprises where id = p_entreprise;
    if not found then raise exception 'Entreprise inconnue'; end if;
  end if;
  if v_pays is null then
    raise exception 'Pays de facturation non déterminé : paiement impossible pour l''instant';
  end if;
  select palier_pays, devise, etat into v_palier_pays, v_devise, v_etat from pays where code = v_pays;
  if v_etat is distinct from 'ouvert' then
    raise exception 'Le pays % n''est pas ouvert à la vente', v_pays;
  end if;
  v_agregateur := fn_agregateur_actif_pour_pays(v_pays);
  if v_agregateur is null then
    raise exception 'Aucun agrégateur actif pour le pays %', v_pays;
  end if;

  -- Calcul de chaque ligne (rien n'est écrit tant que tout le panier n'est pas valide).
  for v_ligne in select * from jsonb_array_elements(p_lignes) loop
    v_produit := v_ligne ->> 'produit';
    v_cible := nullif(v_ligne ->> 'cible_candidat_id', '')::uuid;
    if p_candidat is not null and not (v_produit = any (c_produits_candidat)) then
      raise exception 'Produit % non proposé aux candidats', coalesce(v_produit, '(vide)');
    end if;
    if p_entreprise is not null and not (v_produit = any (c_produits_entreprise)) then
      raise exception 'Produit % non proposé aux recruteurs', coalesce(v_produit, '(vide)');
    end if;
    if v_produit <> 'revelation_profil' and v_produit = any (v_vus) then
      raise exception 'Le produit % figure deux fois dans le panier', v_produit;
    end if;
    v_vus := v_vus || v_produit;

    v_analyse := nullif(v_ligne ->> 'analyse_id', '')::uuid;
    v_nb := 1;
    if v_produit = 'analyse_multi_cv' then
      -- Prix dégressif de la grille multi-CV pour le nombre de CV de l'analyse (DT-041).
      select a.nb_cv into v_nb from analyses_multi_cv a
       where a.id = v_analyse and a.entreprise_id = p_entreprise and a.statut = 'a_payer'
         and not a.incluse_abonnement
       for update;
      if v_nb is null then
        raise exception 'Analyse multi-CV introuvable ou déjà réglée';
      end if;
      v_prix := fn_prix_analyse_multi_cv(v_nb);
    elsif v_analyse is not null then
      raise exception 'Seule une analyse multi-CV désigne une analyse';
    else
      select prix into v_prix from grille_tarifaire
       where produit = v_produit and palier_pays = v_palier_pays and devise = v_devise;
    end if;
    if v_prix is null then
      raise exception 'Prix de % non renseigné dans la grille (%, %)', v_produit, v_palier_pays, v_devise;
    end if;
    v_montant := v_prix;

    if fn_palier_rank(v_produit) is not null then
      v_nb_paliers := v_nb_paliers + 1;
      if v_nb_paliers > 1 then
        raise exception 'Un seul palier par commande';
      end if;
      if v_palier_paye is not null and fn_palier_rank(v_produit) <= fn_palier_rank(v_palier_paye) then
        raise exception 'Le palier % est déjà payé (palier actuel : %)', v_produit, v_palier_paye;
      end if;
      if v_palier_paye is not null then
        select prix into v_prix_paye from grille_tarifaire
         where produit = v_palier_paye and palier_pays = v_palier_pays and devise = v_devise;
        v_montant := v_prix - coalesce(v_prix_paye, 0);
      end if;
    end if;

    if v_produit like 'abonnement\_%' then
      v_nb_abos := v_nb_abos + 1;
      if v_nb_abos > 1 then
        raise exception 'Un seul abonnement par commande';
      end if;
    end if;

    if v_produit = 'revelation_profil' then
      if v_cible is null then
        raise exception 'Révélation : candidat à révéler manquant';
      end if;
      if not exists (select 1 from candidats where id = v_cible and visible_recruteur) then
        raise exception 'Ce profil n''est pas visible des recruteurs';
      end if;
      if exists (select 1 from revelations_profil where entreprise_id = p_entreprise and candidat_id = v_cible) then
        raise exception 'Ce profil est déjà révélé à cette entreprise';
      end if;
      if exists (select 1 from jsonb_array_elements(v_calc) x where (x ->> 'cible')::uuid = v_cible) then
        raise exception 'Le même profil figure deux fois dans le panier';
      end if;
    elsif v_cible is not null then
      raise exception 'Seule une révélation désigne un candidat';
    end if;

    if v_montant <= 0 then
      raise exception 'Le produit % est gratuit ou déjà réglé : aucun paiement', v_produit;
    end if;
    v_total := v_total + v_montant;
    v_calc := v_calc || jsonb_build_object('produit', v_produit, 'montant', v_montant, 'cible', v_cible,
                                           'analyse', v_analyse, 'quantite', v_nb);
  end loop;

  -- Avoirs du client (DT-021) : déduits d'office, le plus proche de l'échéance d'abord.
  -- Verrouillés : deux commandes simultanées ne peuvent pas consommer le même solde.
  for v_a in
    select a.id from avoirs a
     where a.candidat_id is not distinct from p_candidat and a.entreprise_id is not distinct from p_entreprise
       and a.devise = v_devise and a.expire_le > now()
       -- un avoir né d'un paiement simulé ne paie jamais un service réel (et inversement)
       and a.simulee = coalesce((select g.mode = 'demo' from agregateurs g where g.code = v_agregateur), false)
     order by a.expire_le, a.created_at
     for update
  loop
    exit when v_avoir_total >= v_total;
    v_part := least(fn_solde_avoir(v_a.id), v_total - v_avoir_total);
    if v_part > 0 then
      v_avoir_total := v_avoir_total + v_part;
      v_usages := v_usages || jsonb_build_object('avoir', v_a.id, 'montant', v_part);
    end if;
  end loop;

  v_ref := 'EJ-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  insert into commandes (candidat_id, entreprise_id, pays, devise, montant_total, montant_avoir, agregateur,
                         reference_paiement, moyen_paiement)
  values (p_candidat, p_entreprise, v_pays, v_devise, v_total - v_avoir_total, v_avoir_total, v_agregateur, v_ref,
          case when v_avoir_total = v_total then 'avoir' else lower(btrim(p_moyen)) end)
  returning id into v_commande;

  insert into avoirs_mouvements (avoir_id, nature, montant, commande_id)
  select (u ->> 'avoir')::uuid, 'utilisation', (u ->> 'montant')::numeric, v_commande
    from jsonb_array_elements(v_usages) u;

  -- Part de l'avoir répartie sur les lignes, dans l'ordre du panier.
  v_reste_avoir := v_avoir_total;

  for v_ligne in select * from jsonb_array_elements(v_calc) loop
    v_i := v_i + 1;
    v_produit := v_ligne ->> 'produit';
    v_ligne_avoir := least(v_reste_avoir, (v_ligne ->> 'montant')::numeric);
    v_reste_avoir := v_reste_avoir - v_ligne_avoir;
    insert into transactions (candidat_id, entreprise_id, type, montant_du, montant_avoir, statut, agregateur,
                              reference_paiement, pays, produit, commande_id, cible_candidat_id, palier_avant,
                              palier_apres, moyen_paiement, quantite)
    values (p_candidat, p_entreprise, fn_type_transaction(v_produit), (v_ligne ->> 'montant')::numeric, v_ligne_avoir,
            'en_attente',
            v_agregateur, v_ref || '-' || v_i, v_pays, v_produit, v_commande, (v_ligne ->> 'cible')::uuid,
            case when fn_palier_rank(v_produit) is not null then v_palier_paye end,
            case when fn_palier_rank(v_produit) is not null then v_produit end,
            case when v_avoir_total = v_total then 'avoir' else lower(btrim(p_moyen)) end,
            (v_ligne ->> 'quantite')::integer);
  end loop;

  -- L'analyse multi-CV payée par cette commande (une commande plus ancienne restée à payer est remplacée).
  update analyses_multi_cv a set commande_id = v_commande
    from jsonb_array_elements(v_calc) x
   where x ->> 'analyse' is not null and a.id = (x ->> 'analyse')::uuid;

  -- Entièrement réglée par avoir : rien à payer chez l'agrégateur, les services s'activent tout de suite.
  if v_avoir_total = v_total then
    perform set_config('app.source', 'plateforme', true);
    update commandes set statut = 'reussi', confirmee_le = now() where id = v_commande;
    update transactions set statut = 'reussi' where commande_id = v_commande;
    for v_tx in select id from transactions where commande_id = v_commande order by reference_paiement loop
      perform fn_activer_ligne(v_tx);
    end loop;
  end if;

  return v_commande;
end;
$$;


-- Paiement confirmé (ou réglé par avoir) : l'analyse devient prête.
create or replace function fn_analyse_multi_cv_payee()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.statut = 'reussi' and old.statut is distinct from 'reussi' then
    update analyses_multi_cv set statut = 'prete' where commande_id = new.id and statut = 'a_payer';
  end if;
  return new;
end;
$$;

create trigger trg_commandes_analyse_multi_cv
  after update of statut on commandes
  for each row execute function fn_analyse_multi_cv_payee();

-- Analyse d'un recruteur (son entreprise seulement), avec le poste de l'offre s'il y en a une.
create or replace function fn_lire_analyse_multi_cv(p_recruteur uuid, p_analyse uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', a.id, 'mode', a.mode, 'offreId', a.offre_id, 'poste', coalesce(o.titre, a.poste),
    'description', a.description_poste, 'criteres', to_jsonb(a.criteres), 'nbCv', a.nb_cv, 'montant', a.montant,
    'incluse', a.incluse_abonnement, 'statut', a.statut, 'commandeId', a.commande_id, 'le', a.created_at,
    'resultats', coalesce((
      select jsonb_agg(jsonb_build_object(
               'numero', r.numero, 'nom', r.nom_fichier, 'statut', r.statut, 'score', r.score, 'details', r.details
             ) order by r.score desc nulls last, r.numero)
        from resultats_analyse_multi_cv r where r.analyse_id = a.id
    ), '[]'::jsonb)
  )
  from analyses_multi_cv a
  join comptes_recruteurs c on c.id = p_recruteur and c.entreprise_id = a.entreprise_id
  left join offres o on o.id = a.offre_id
  where a.id = p_analyse;
$$;

-- Résultat d'un CV. Seulement pour une analyse prête (payée ou incluse) ; un CV déjà noté
-- n'est jamais réécrit. Au dernier CV, l'analyse est terminée. Renvoie le statut de l'analyse.
create or replace function fn_enregistrer_resultat_analyse_multi_cv(
  p_analyse uuid, p_numero integer, p_nom text, p_statut text, p_score integer, p_details jsonb)
returns text
language plpgsql
set search_path = public, pg_temp as $$
declare a analyses_multi_cv%rowtype; v_nb integer;
begin
  select * into a from analyses_multi_cv where id = p_analyse for update;
  if not found then
    raise exception 'Analyse multi-CV introuvable';
  end if;
  if a.statut = 'a_payer' then
    raise exception 'Analyse multi-CV non réglée';
  end if;
  if p_numero is null or p_numero not between 1 and a.nb_cv then
    raise exception 'Numéro de CV hors de l''analyse (1 à %)', a.nb_cv;
  end if;
  insert into resultats_analyse_multi_cv (analyse_id, numero, nom_fichier, statut, score, details)
  values (p_analyse, p_numero, left(coalesce(nullif(btrim(p_nom), ''), 'CV ' || p_numero), 200), p_statut,
          case when p_statut = 'ok' then p_score end, coalesce(p_details, '{}'::jsonb))
  on conflict (analyse_id, numero) do nothing;
  select count(*) into v_nb from resultats_analyse_multi_cv where analyse_id = p_analyse;
  if v_nb >= a.nb_cv and a.statut <> 'terminee' then
    update analyses_multi_cv set statut = 'terminee', terminee_le = now() where id = p_analyse;
    return 'terminee';
  end if;
  return a.statut;
end;
$$;

-- Lecture IA d'un CV du lot (Flash, escalade vers Pro en cas de doute), comme « analyse-cv ».
insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('analyse-multi-cv', 'moyen', false, 'deepseek-flash', 'deepseek-v4-pro', 1500, 90000)
on conflict (tache) do nothing;

-- ----------------------------------------------------------------------------
-- 8. Avis sur EliteJob (témoignages, DT-042)
-- ----------------------------------------------------------------------------
-- Un avis par compte (le dernier remplace le précédent et repasse en relecture). Le texte a été
-- passé au filtre de l'Agent #7 avant d'arriver ici : un avis « bloque » n'est jamais publié, un
-- avis « ok » ou « en_attente_validation » attend la décision du super-administrateur. L'avis
-- publié montre la note, le texte, le type de compte et le pays, jamais le nom ni l'entreprise.

create table avis_plateforme (
  id             uuid primary key default gen_random_uuid(),
  candidat_id    uuid references candidats(id) on delete cascade,
  recruteur_id   uuid references comptes_recruteurs(id) on delete cascade,
  note           smallint not null check (note between 1 and 5),
  texte          text not null check (char_length(texte) between 10 and 1000),
  statut_filtre  text not null check (statut_filtre in ('ok', 'bloque', 'en_attente_validation')),
  publie         boolean not null default false,
  publie_le      timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint chk_avis_auteur check ((candidat_id is null) <> (recruteur_id is null)),
  constraint chk_avis_publie check (not publie or statut_filtre <> 'bloque')
);
create unique index uq_avis_candidat on avis_plateforme (candidat_id) where candidat_id is not null;
create unique index uq_avis_recruteur on avis_plateforme (recruteur_id) where recruteur_id is not null;
create index idx_avis_publies on avis_plateforme (publie_le desc) where publie;
alter table avis_plateforme enable row level security;

create or replace function fn_donner_avis(
  p_espace text, p_compte uuid, p_note integer, p_texte text, p_statut_filtre text
) returns text
language plpgsql
set search_path = public, pg_temp as $$
begin
  if p_espace = 'candidat' then
    if not exists (select 1 from candidats where id = p_compte) then raise exception 'Compte inconnu'; end if;
    insert into avis_plateforme (candidat_id, note, texte, statut_filtre)
    values (p_compte, p_note, trim(p_texte), p_statut_filtre)
    on conflict (candidat_id) where candidat_id is not null do update
      set note = excluded.note, texte = excluded.texte, statut_filtre = excluded.statut_filtre,
          publie = false, publie_le = null, updated_at = now();
  elsif p_espace = 'recruteur' then
    if not exists (select 1 from comptes_recruteurs where id = p_compte) then raise exception 'Compte inconnu'; end if;
    insert into avis_plateforme (recruteur_id, note, texte, statut_filtre)
    values (p_compte, p_note, trim(p_texte), p_statut_filtre)
    on conflict (recruteur_id) where recruteur_id is not null do update
      set note = excluded.note, texte = excluded.texte, statut_filtre = excluded.statut_filtre,
          publie = false, publie_le = null, updated_at = now();
  else
    raise exception 'Espace inconnu';
  end if;
  return p_statut_filtre;
end;
$$;

-- Avis du compte (pour l'afficher dans son espace) et avis publiés (pour tous).
create or replace function fn_mon_avis(p_espace text, p_compte uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object('note', a.note, 'texte', a.texte, 'publie', a.publie,
                            'enRelecture', not a.publie and a.statut_filtre <> 'bloque',
                            'refuse', a.statut_filtre = 'bloque', 'le', a.updated_at)
    from avis_plateforme a
   where (p_espace = 'candidat' and a.candidat_id = p_compte)
      or (p_espace = 'recruteur' and a.recruteur_id = p_compte);
$$;

create or replace function fn_avis_publies(p_limite integer default 12)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'moyenne', (select round(avg(note)::numeric, 1) from avis_plateforme where publie),
    'nombre', (select count(*) from avis_plateforme where publie),
    'avis', coalesce((
      select jsonb_agg(jsonb_build_object('note', x.note, 'texte', x.texte, 'auteur', x.auteur, 'pays', x.pays,
                                          'le', x.publie_le) order by x.publie_le desc)
        from (select a.note, a.texte, a.publie_le,
                     case when a.candidat_id is not null then 'candidat' else 'recruteur' end as auteur,
                     coalesce(c.pays_residence_declare, e.tariff_country) as pays
                from avis_plateforme a
                left join candidats c on c.id = a.candidat_id
                left join comptes_recruteurs r on r.id = a.recruteur_id
                left join entreprises e on e.id = r.entreprise_id
               where a.publie
               order by a.publie_le desc
               limit greatest(1, least(coalesce(p_limite, 12), 50))) x
    ), '[]'::jsonb)
  );
$$;

-- Relecture par le super-administrateur (console à venir) : publier ou retirer un avis.
create or replace function fn_admin_publier_avis(p_acteur uuid, p_avis uuid, p_publier boolean)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_super_admin(p_acteur);
  if p_publier and exists (select 1 from avis_plateforme where id = p_avis and statut_filtre = 'bloque') then
    raise exception 'Avis bloqué par le filtre : il ne peut pas être publié';
  end if;
  update avis_plateforme
     set publie = p_publier, publie_le = case when p_publier then now() end
   where id = p_avis;
  if not found then raise exception 'Avis introuvable'; end if;
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, case when p_publier then 'publier_avis' else 'retirer_avis' end, jsonb_build_object('avis', p_avis));
end;
$$;


-- ----------------------------------------------------------------------------
-- 9. Console de l'équipe de la plateforme (DT-043)
-- ----------------------------------------------------------------------------
-- Double vérification : après le code envoyé par email (section 3, espace 'console'), un code
-- à 6 chiffres d'une application d'authentification (TOTP, RFC 6238). La clé de l'application
-- est chiffrée par le serveur (AES-GCM) avant d'arriver ici : la base ne la voit jamais en clair.
-- Un même code ne sert qu'une fois (dernier pas accepté gardé). L'acteur de chaque fonction
-- vient toujours de la session vérifiée par le serveur, jamais du navigateur.

alter table utilisateurs_plateforme add column totp_secret_chiffre text;
alter table utilisateurs_plateforme add column totp_active boolean not null default false;
alter table utilisateurs_plateforme add column totp_dernier_pas bigint;
alter table utilisateurs_plateforme add constraint chk_totp_secret
  check (not totp_active or totp_secret_chiffre is not null);

-- Profil du membre connecté (nom, droits) : la console n'affiche que ce qu'il peut ouvrir.
create or replace function fn_console_profil(p_acteur uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', u.id, 'nom', u.nom, 'email', u.email, 'superAdmin', u.super_admin,
    'droits', case when u.super_admin then (select coalesce(jsonb_agg(code order by code), '[]'::jsonb) from droits_plateforme)
                   else (select coalesce(jsonb_agg(droit_code order by droit_code), '[]'::jsonb)
                           from utilisateurs_droits where utilisateur_id = u.id) end
  )
    from utilisateurs_plateforme u
   where u.id = p_acteur and u.actif;
$$;

-- Clé chiffrée de l'application d'authentification (null tant qu'aucune n'est préparée).
create or replace function fn_console_totp_lire(p_acteur uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object('secretChiffre', totp_secret_chiffre, 'active', totp_active)
    from utilisateurs_plateforme where id = p_acteur and actif;
$$;

-- Première connexion : une nouvelle clé, gardée tant que l'application n'est pas confirmée.
create or replace function fn_console_totp_preparer(p_acteur uuid, p_secret_chiffre text)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if p_secret_chiffre is null or length(p_secret_chiffre) not between 40 and 400 then
    raise exception 'Clé chiffrée invalide';
  end if;
  update utilisateurs_plateforme
     set totp_secret_chiffre = p_secret_chiffre, totp_dernier_pas = null
   where id = p_acteur and actif and not totp_active;
  if not found then
    raise exception 'Application d''authentification déjà active';
  end if;
end;
$$;

-- Code accepté par le serveur pour le pas p_pas : refusé s'il a déjà servi (rejeu).
-- p_activer = première confirmation de l'application.
create or replace function fn_console_totp_accepter(p_acteur uuid, p_pas bigint, p_activer boolean)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare u utilisateurs_plateforme%rowtype;
begin
  select * into u from utilisateurs_plateforme where id = p_acteur and actif for update;
  if not found or u.totp_secret_chiffre is null then return false; end if;
  if u.totp_dernier_pas is not null and p_pas <= u.totp_dernier_pas then return false; end if;
  if not u.totp_active and not p_activer then return false; end if;
  update utilisateurs_plateforme
     set totp_dernier_pas = p_pas, totp_active = true
   where id = p_acteur;
  insert into journal_admin (acteur_id, action, cible_id)
  values (p_acteur, case when u.totp_active then 'connexion_console' else 'authentification_activee' end, p_acteur);
  return true;
end;
$$;

-- Téléphone perdu d'un membre : le super-administrateur efface sa clé ; le membre en prépare
-- une nouvelle à sa prochaine connexion (après le code email).
create or replace function fn_admin_reinitialiser_totp(p_acteur uuid, p_cible uuid)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_super_admin(p_acteur);
  if p_cible = p_acteur then
    raise exception 'Le super-administrateur ne réinitialise pas sa propre authentification depuis la console';
  end if;
  update utilisateurs_plateforme
     set totp_secret_chiffre = null, totp_active = false, totp_dernier_pas = null
   where id = p_cible;
  if not found then raise exception 'Utilisateur introuvable'; end if;
  insert into journal_admin (acteur_id, action, cible_id) values (p_acteur, 'authentification_reinitialisee', p_cible);
end;
$$;

-- Grille tarifaire et tranches de l'analyse multi-CV (lecture).
create or replace function fn_admin_lire_grille(p_acteur uuid)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_droit(p_acteur, 'prix.lire');
  return jsonb_build_object(
    'grille', coalesce((select jsonb_agg(jsonb_build_object(
                 'produit', produit, 'palierPays', palier_pays, 'prix', prix, 'devise', devise,
                 'quotaCv30j', quota_cv_30j, 'quotaIllimite', quota_illimite,
                 'utilisateursInclus', utilisateurs_inclus, 'modifieLe', updated_at)
               order by produit, palier_pays) from grille_tarifaire), '[]'::jsonb),
    'tranches', coalesce((select jsonb_agg(jsonb_build_object(
                 'minCv', min_cv, 'maxCv', max_cv, 'prixParCv', prix_par_cv, 'modifieLe', updated_at)
               order by min_cv) from grille_analyse_multi_cv), '[]'::jsonb)
  );
end;
$$;

-- Équipe (super-administrateur) : membres, droits, état de la double vérification.
create or replace function fn_admin_lister_equipe(p_acteur uuid)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_super_admin(p_acteur);
  return jsonb_build_object(
    'membres', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', u.id, 'nom', u.nom, 'email', u.email, 'superAdmin', u.super_admin, 'actif', u.actif,
                  'authentification', u.totp_active, 'creeLe', u.created_at,
                  'droits', (select coalesce(jsonb_agg(d.droit_code order by d.droit_code), '[]'::jsonb)
                               from utilisateurs_droits d where d.utilisateur_id = u.id))
                order by u.super_admin desc, u.nom) from utilisateurs_plateforme u), '[]'::jsonb),
    'droits', coalesce((select jsonb_agg(jsonb_build_object('code', code, 'description', description) order by code)
                          from droits_plateforme), '[]'::jsonb)
  );
end;
$$;

-- Routeur IA : routes par tâche et modèles (lecture).
create or replace function fn_admin_lister_ia(p_acteur uuid)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_droit(p_acteur, 'ia.journal.lire');
  return jsonb_build_object(
    'routes', coalesce((select jsonb_agg(jsonb_build_object(
                 'tache', tache, 'difficulte', difficulte, 'avecImage', avec_image,
                 'principal', modele_principal, 'escalade', modele_escalade, 'secours', modele_secours,
                 'maxJetons', max_jetons_sortie, 'delaiMs', delai_ms, 'active', active) order by tache)
               from routes_ia), '[]'::jsonb),
    'modeles', coalesce((select jsonb_agg(jsonb_build_object(
                 'code', code, 'fournisseur', fournisseur, 'litImages', lit_images,
                 'prixEntree', prix_entree_hors_pointe_usd, 'prixSortie', prix_sortie_hors_pointe_usd,
                 'actif', actif) order by code)
               from modeles_ia), '[]'::jsonb)
  );
end;
$$;

-- Avis à relire (super-administrateur) : sans nom ni entreprise, comme à la publication.
create or replace function fn_admin_lister_avis(p_acteur uuid, p_limite integer default 100)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_super_admin(p_acteur);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', x.id, 'note', x.note, 'texte', x.texte, 'filtre', x.statut_filtre, 'publie', x.publie,
             'auteur', x.auteur, 'pays', x.pays, 'le', x.updated_at)
           order by x.publie, x.updated_at desc)
      from (select a.*, case when a.candidat_id is not null then 'candidat' else 'recruteur' end as auteur,
                   coalesce(c.pays_residence_declare, e.tariff_country) as pays
              from avis_plateforme a
              left join candidats c on c.id = a.candidat_id
              left join comptes_recruteurs r on r.id = a.recruteur_id
              left join entreprises e on e.id = r.entreprise_id
             order by a.publie, a.updated_at desc
             limit greatest(1, least(coalesce(p_limite, 100), 500))) x
  ), '[]'::jsonb);
end;
$$;

-- Versions des CGU publiées (lecture).
create or replace function fn_admin_lister_versions_cgu(p_acteur uuid)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_droit(p_acteur, 'cgu.publier');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', v.id, 'public', v.public, 'pays', v.pays, 'version', v.version,
             'clauseIa', v.clause_analyse_ia, 'enVigueurLe', v.en_vigueur_le, 'empreinte', v.empreinte_texte,
             'publieePar', u.nom)
           order by v.en_vigueur_le desc)
      from versions_cgu v join utilisateurs_plateforme u on u.id = v.publiee_par
  ), '[]'::jsonb);
end;
$$;

-- Journal d'administration (qui a fait quoi, quand).
create or replace function fn_admin_lire_journal(p_acteur uuid, p_limite integer default 100)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_droit(p_acteur, 'historique.lire');
  return coalesce((
    select jsonb_agg(jsonb_build_object('le', x.created_at, 'acteur', x.acteur, 'action', x.action,
                                        'cible', x.cible, 'detail', x.detail) order by x.created_at desc)
      from (select j.created_at, a.nom as acteur, j.action, c.nom as cible, j.detail
              from journal_admin j
              join utilisateurs_plateforme a on a.id = j.acteur_id
              left join utilisateurs_plateforme c on c.id = j.cible_id
             order by j.created_at desc
             limit greatest(1, least(coalesce(p_limite, 100), 500))) x
  ), '[]'::jsonb);
end;
$$;
