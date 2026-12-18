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
  espace      text not null check (espace in ('candidat', 'recruteur')),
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
  if p_espace not in ('candidat', 'recruteur') then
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
    'tarifs', fn_tarifs_espace(coalesce(c.tariff_country, c.pays_residence_declare), 'candidat')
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
    'tarifs', fn_tarifs_espace(e.tariff_country, 'recruteur')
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
