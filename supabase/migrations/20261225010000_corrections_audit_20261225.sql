-- Corrections de l'audit du 25/12/2026 (DT-062). Plan : docs/plans/2026-12-25-corrections-audit.
-- À RELIRE PAR LE FONDATEUR AVANT TOUT ENVOI EN BASE. Rien n'est supprimé, aucun prix ni pays modifié.
--   Lot 1 : un service déjà payé ne se repaie pas ; une seule page de paiement par commande, et
--           par service quand deux commandes sont ouvertes (point 34, DT-064).
--   Lot 2 : console, 5 essais au plus pour le code de l'application d'authentification.
--   Lot 3 : seule une entreprise certifiée révèle un candidat.
--   Lot 4 : un même numéro IFU ne sert pas à plusieurs comptes.
--   Point 36 (DT-064) : identité du responsable et demandes de certification versionnées.

-- ----------------------------------------------------------------------------
-- Lot 1. Paiement
-- ----------------------------------------------------------------------------

-- Page en cours d'ouverture : deux clics simultanés n'en créent qu'une.
alter table commandes add column ouverture_reservee_le timestamptz;
-- Page réglée chez l'agrégateur : une seconde page réglée est un double paiement.
alter table ouvertures_paiement add column regle_le timestamptz;

alter table anomalies_paiement drop constraint anomalies_paiement_nature_check;
alter table anomalies_paiement add constraint anomalies_paiement_nature_check check (nature in
  ('palier_deja_depasse', 'delta_perime', 'revelation_deja_faite', 'profil_non_visible', 'quota_introuvable',
   'analyse_deja_reglee', 'avoir_deja_utilise', 'double_paiement', 'entreprise_non_certifiee'));
alter table avoirs drop constraint avoirs_origine_check;
alter table avoirs add constraint avoirs_origine_check check (origine in
  ('palier_deja_depasse', 'delta_perime', 'revelation_deja_faite', 'profil_non_visible', 'quota_introuvable',
   'geste_commercial', 'double_paiement', 'entreprise_non_certifiee', 'analyse_deja_reglee', 'avoir_deja_utilise'));

-- Entreprise certifiée et IFU non désactivé : la condition déjà exigée pour publier une offre.
-- Une ONG certifiée sur ses papiers la remplit aussi (son statut IFU reste « actif » par défaut).
create or replace function fn_entreprise_certifiee_active(p_entreprise uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select coalesce((select certifiee and ifu_statut = 'actif' from entreprises where id = p_entreprise), false);
$$;

-- Point 34 : ouvertures, confirmations et commandes d'un même client passent l'une après l'autre.
-- Toujours pris avant le verrou d'une commande (même ordre partout : pas d'interblocage).
create or replace function fn_verrouiller_client(p_candidat uuid, p_entreprise uuid)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform 1 from candidats where id = p_candidat for no key update;
  perform 1 from entreprises where id = p_entreprise for no key update;
end;
$$;

-- Heure réelle de la commande, prise une fois le client verrouillé : une commande qui attendait la fin
-- d'un paiement est bien datée d'après lui.
alter table commandes alter column created_at set default clock_timestamp();

-- Certification ou abonnement déjà livré par un AUTRE paiement depuis cette commande : les deux
-- commandes étaient ouvertes ensemble, la seconde serait un double paiement. Une commande passée
-- après la livraison est un renouvellement normal (une recertification payante resterait possible).
create or replace function fn_service_livre_depuis_commande(p_transaction uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (
    select 1
      from transactions t
      join commandes c on c.id = t.commande_id
      join transactions o on o.entreprise_id = t.entreprise_id and o.produit = t.produit
                         and o.pays = t.pays and o.simulee = t.simulee and o.id <> t.id
      join fournitures_service f on f.transaction_id = o.id
     where t.id = p_transaction
       and (t.produit = 'certif_entreprise' or t.produit like 'abonnement\_%')
       and f.created_at > c.created_at);
$$;

-- Autres commandes en attente du même client pour exactement les mêmes services. Les rédactions et
-- simulations peuvent s'acheter plusieurs fois : elles n'y entrent jamais.
create or replace function fn_commandes_concurrentes(p_commande uuid)
returns setof uuid
language sql stable
set search_path = public, pg_temp as $$
  with services as (
    select t.commande_id, array_agg(t.produit || ':' || coalesce(t.cible_candidat_id::text, '') order by t.produit, t.cible_candidat_id) as liste,
           bool_and(fn_palier_rank(t.produit) is not null
                    or t.produit in ('certif_entreprise', 'revelation_profil')
                    or t.produit like 'abonnement\_%') as uniques
      from transactions t
      join commandes c on c.id = p_commande
      join commandes x on x.id = t.commande_id
     where x.id = c.id
        or (x.statut = 'en_attente' and x.candidat_id is not distinct from c.candidat_id
            and x.entreprise_id is not distinct from c.entreprise_id)
     group by t.commande_id)
  select a.commande_id
    from services a join services c on c.commande_id = p_commande
   where a.commande_id <> p_commande and c.uniques and a.liste = c.liste;
$$;

-- Raison de refuser le paiement d'une commande, ou null si elle est payable. Une commande créée
-- avant un autre paiement peut viser un service obtenu depuis : elle ne doit plus se payer.
create or replace function fn_refus_paiement_commande(p_commande uuid)
returns text
language plpgsql stable
set search_path = public, pg_temp as $$
declare c commandes%rowtype; t transactions%rowtype; v_palier text;
begin
  select * into c from commandes where id = p_commande;
  if not found then return 'Commande inconnue'; end if;
  if c.statut <> 'en_attente' then return 'Cette commande est déjà réglée'; end if;
  for t in select * from transactions where commande_id = c.id order by reference_paiement loop
    if fn_palier_rank(t.produit) is not null then
      select palier_paye into v_palier from candidats where id = t.candidat_id;
      if v_palier is not null and fn_palier_rank(t.produit) <= fn_palier_rank(v_palier) then
        return format('Le palier %s est déjà payé (palier actuel : %s)', t.produit, v_palier);
      end if;
      if v_palier is distinct from t.palier_avant then
        return 'Montant calculé avant un autre paiement : refaites votre commande';
      end if;
    elsif t.produit = 'certif_entreprise' then
      if fn_certification_entreprise_payee(t.entreprise_id) then
        return 'La certification de cette entreprise est déjà payée';
      end if;
    elsif t.produit like 'abonnement\_%' then
      if fn_service_livre_depuis_commande(t.id) then
        return 'Cet abonnement a été payé depuis cette commande : refaites votre commande pour le renouveler';
      end if;
    elsif t.produit = 'revelation_profil' then
      if exists (select 1 from revelations_profil
                  where entreprise_id = t.entreprise_id and candidat_id = t.cible_candidat_id) then
        return 'Ce profil est déjà révélé à cette entreprise';
      end if;
      if not fn_entreprise_certifiee_active(t.entreprise_id) then
        return 'Seule une entreprise certifiée peut révéler un profil';
      end if;
      if not fn_candidat_visible(t.cible_candidat_id) then
        return 'Ce profil n''est pas visible des recruteurs';
      end if;
    end if;
  end loop;
  return null;
end;
$$;

-- Appelée avant toute ouverture de page : le refus passe avant la reprise des avoirs.
create or replace function fn_preparer_reprise_paiement(p_commande uuid)
returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_refus text := fn_refus_paiement_commande(p_commande);
begin
  if v_refus is not null then
    raise exception '%', v_refus;
  end if;
  perform fn_verrouiller_client(candidat_id, entreprise_id) from commandes where id = p_commande;
  if fn_reprendre_avoirs_commande(p_commande) then
    return;
  end if;
  -- Point 34 : l'avoir a pu suivre le client vers la page d'une commande du même service, non payée.
  perform fn_liberer_avoirs_commande(x, 'nouvelle_commande') from unnest(fn_pages_concurrentes(p_commande)) x;
  if not fn_reprendre_avoirs_commande(p_commande) then
    raise exception 'L''avoir prévu pour cette commande a déjà servi : refaites votre commande pour obtenir le bon montant';
  end if;
end;
$$;

-- Vrai si l'appelant peut ouvrir la page. Une réservation abandonnée (serveur arrêté) tombe après
-- 60 secondes, plus que les délais cumulés des deux appels à l'agrégateur (15 s chacun).
create or replace function fn_reserver_ouverture_paiement(p_commande uuid)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_verrouiller_client(candidat_id, entreprise_id) from commandes where id = p_commande;
  -- Point 34 : une autre commande du même service est en train d'ouvrir sa page.
  if exists (select 1 from commandes c join fn_commandes_concurrentes(p_commande) x on x = c.id
              where c.ouverture_reservee_le >= clock_timestamp() - interval '60 seconds') then
    return false;
  end if;
  update commandes set ouverture_reservee_le = clock_timestamp()
   where id = p_commande and statut = 'en_attente'
     and (ouverture_reservee_le is null or ouverture_reservee_le < clock_timestamp() - interval '60 seconds');
  return found;
end;
$$;

create or replace function fn_liberer_ouverture_paiement(p_commande uuid)
returns void
language sql
set search_path = public, pg_temp as $$
  update commandes set ouverture_reservee_le = null where id = p_commande;
$$;

create or replace function fn_derniere_ouverture_paiement(p_commande uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object('jeton', o.jeton, 'urlPaiement', o.url_paiement)
    from ouvertures_paiement o where o.commande_id = p_commande
   order by o.ouvert_le desc, o.id desc limit 1;
$$;

-- Point 34 : commandes concurrentes encore payables qui ont une page ouverte, la plus récente d'abord.
create or replace function fn_pages_concurrentes(p_commande uuid)
returns uuid[]
language sql stable
set search_path = public, pg_temp as $$
  select coalesce(array_agg(x.id order by x.le desc), '{}')
    from (select c as id, max(o.ouvert_le) as le
            from fn_commandes_concurrentes(p_commande) c
            join ouvertures_paiement o on o.commande_id = c
           where fn_refus_paiement_commande(c) is null
           group by c) x;
$$;

-- Le client est renvoyé vers la page d'une autre commande : l'avoir réservé la suit. Faux si cet
-- avoir n'est plus libre (la page n'aurait plus le bon montant) ; rien n'est alors changé.
create or replace function fn_basculer_avoirs_commande(p_de uuid, p_vers uuid)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_verrouiller_client(candidat_id, entreprise_id) from commandes where id = p_de;
  perform fn_liberer_avoirs_commande(p_de, 'nouvelle_commande');
  if fn_reprendre_avoirs_commande(p_vers) then
    return true;
  end if;
  perform fn_reprendre_avoirs_commande(p_de);
  return false;
end;
$$;

-- Confirmation : reçoit aussi le jeton de la page réglée. Le premier jeton réglé livre la commande ;
-- un autre jeton réglé ensuite est un second encaissement, tracé une seule fois. L'argent est déjà
-- pris par l'agrégateur : l'avoir automatique de DT-021 s'applique.
-- Avoir prévu pour cette ligne mais déjà utilisé par une autre commande : le client n'a pas versé le
-- prix. Le service n'est pas livré et l'argent reçu devient un avoir (décision du fondateur, DT-065).
create or replace function fn_ligne_avoir_deja_utilise(p_transaction uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (
    select 1 from transactions t join reservations_avoirs_liberees r on r.commande_id = t.commande_id
     where t.id = p_transaction and t.montant_avoir > 0 and r.motif = 'avoir_deja_utilise');
$$;

-- Parmi ces commandes, celles dont un service n'est pas livré pour cette raison, avec l'argent rendu en
-- avoir (0 si l'avoir payait toute la ligne) : {"<commande>": montant}. Dit au client.
create or replace function fn_commandes_non_livrees(p_commandes uuid[])
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(s.commande_id, s.montant), '{}'::jsonb)
    from (select x.commande_id, sum(coalesce(a.montant, 0)) as montant
            from anomalies_paiement x left join avoirs a on a.anomalie_id = x.id
           where x.commande_id = any(p_commandes) and x.nature = 'avoir_deja_utilise'
           group by x.commande_id) s;
$$;

-- Une certification non livrée pour cette raison n'est pas payée : elle peut se commander à nouveau.
create or replace function fn_certification_entreprise_payee(p_entreprise uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (select 1 from transactions
                  where entreprise_id = p_entreprise and produit = 'certif_entreprise' and statut = 'reussi' and not simulee
                    and not fn_ligne_avoir_deja_utilise(id))
$$;

-- Analyse multi-CV : même règle ; l'anomalie et l'avoir sont posés par fn_activer_ligne.
create or replace function fn_analyse_multi_cv_payee()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare l record; v_tx uuid;
begin
  if new.statut = 'reussi' and old.statut is distinct from 'reussi' then
    select id into v_tx from transactions where commande_id = new.id and produit = 'analyse_multi_cv' limit 1;
    if fn_ligne_avoir_deja_utilise(v_tx) then
      return new;
    end if;
    for l in select a.id, a.statut from commandes_analyses_multi_cv x join analyses_multi_cv a on a.id = x.analyse_id
              where x.commande_id = new.id for update of a loop
      if l.statut = 'a_payer' then
        update analyses_multi_cv set statut = 'prete', commande_id = new.id where id = l.id;
      else
        insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
        values (new.id, v_tx, 'analyse_deja_reglee', jsonb_build_object('analyse', l.id, 'statut_analyse', l.statut));
      end if;
    end loop;
  end if;
  return new;
end;
$$;

drop function fn_confirmer_paiement(text, text, text, numeric, text, text);
create function fn_confirmer_paiement(
  p_agregateur text, p_reference text, p_statut text, p_montant numeric, p_devise text,
  p_moyen text default null, p_jeton text default null)
returns text
language plpgsql
set search_path = public, pg_temp as $$
declare c commandes%rowtype; v_tx uuid; v_repris boolean;
begin
  perform fn_verrouiller_client(candidat_id, entreprise_id) from commandes
   where agregateur = p_agregateur and reference_paiement = p_reference;
  select * into c from commandes where agregateur = p_agregateur and reference_paiement = p_reference for update;
  if found and p_statut = 'reussi' and p_jeton is not null then
    update ouvertures_paiement set regle_le = now()
     where commande_id = c.id and jeton = p_jeton and regle_le is null;
    if found and c.statut = 'reussi' and p_montant > 0 and p_devise = c.devise
       and exists (select 1 from ouvertures_paiement
                    where commande_id = c.id and jeton <> p_jeton and regle_le is not null) then
      select id into v_tx from transactions where commande_id = c.id order by reference_paiement limit 1;
      insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
      values (c.id, v_tx, 'double_paiement', jsonb_build_object('montant', p_montant, 'jeton', p_jeton));
    end if;
  end if;
  if c.statut = 'en_attente' and p_statut = 'reussi'
     and exists (select 1 from reservations_avoirs_liberees where commande_id = c.id) then
    v_repris := fn_reprendre_avoirs_commande(c.id);
    if not v_repris then
      -- Avoir seulement réservé par une commande non payée du même client : la première payée le garde.
      perform fn_liberer_avoirs_commande(x.id, 'nouvelle_commande') from commandes x
       where x.id <> c.id and x.statut = 'en_attente'
         and exists (select 1 from avoirs_mouvements m join avoirs_mouvements n on n.avoir_id = m.avoir_id
                      where m.commande_id = c.id and m.nature = 'utilisation'
                        and n.commande_id = x.id and n.nature = 'utilisation');
      v_repris := fn_reprendre_avoirs_commande(c.id);
    end if;
    -- Noté avant l'activation : les lignes que cet avoir payait ne sont pas livrées (DT-065).
    if not v_repris then
      update reservations_avoirs_liberees set motif = 'avoir_deja_utilise' where commande_id = c.id;
    end if;
  end if;
  return fn_confirmer_paiement_base(p_agregateur, p_reference, p_statut, p_montant, p_devise, p_moyen);
end;
$$;

-- Avoir automatique : le double paiement rend le montant encaissé en trop.
create or replace function fn_avoir_sur_anomalie()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  t transactions%rowtype;
  v_montant numeric := 0; v_palier_pays text; v_prix_produit numeric; v_prix_actuel numeric;
  v_recu numeric;  -- part de la ligne vraiment versée : un avoir déjà utilisé ailleurs n'est pas rendu
begin
  select * into t from transactions where id = new.transaction_id;
  v_recu := t.montant_du - case when exists (select 1 from reservations_avoirs_liberees r where r.commande_id = t.commande_id)
                                then t.montant_avoir else 0 end;
  if new.nature in ('palier_deja_depasse', 'revelation_deja_faite', 'profil_non_visible', 'entreprise_non_certifiee',
                    'analyse_deja_reglee', 'avoir_deja_utilise') then
    v_montant := v_recu;
  elsif new.nature = 'double_paiement' then
    v_montant := coalesce((new.detail ->> 'montant')::numeric, 0);  -- encaissé une seconde fois
  elsif new.nature = 'quota_introuvable' then
    if (new.detail ->> 'quota_repris') is null and not coalesce((new.detail ->> 'illimite_repris')::boolean, false) then
      v_montant := v_recu;
    end if;
  elsif new.nature = 'delta_perime' then
    select palier_pays into v_palier_pays from pays where code = t.pays;
    select prix into v_prix_produit from grille_tarifaire
     where produit = t.produit and palier_pays = v_palier_pays and devise = t.devise;
    select prix into v_prix_actuel from grille_tarifaire
     where produit = new.detail ->> 'palier_a_la_confirmation' and palier_pays = v_palier_pays and devise = t.devise;
    if v_prix_produit is not null and v_prix_actuel is not null then
      v_montant := least(v_recu, greatest(t.montant_du - greatest(v_prix_produit - v_prix_actuel, 0), 0));
    end if;
  end if;

  if v_montant > 0 then
    insert into avoirs (candidat_id, entreprise_id, pays, devise, montant, origine, anomalie_id, transaction_id,
                        motif, simulee)
    values (t.candidat_id, t.entreprise_id, t.pays, t.devise, v_montant, new.nature, new.id, t.id,
            'Émis automatiquement : ' || new.nature, t.simulee);
  end if;
  return null;
end;
$$;

-- ----------------------------------------------------------------------------
-- Lot 2. Console : 5 essais au plus pour le code de l'application d'authentification
-- ----------------------------------------------------------------------------

alter table utilisateurs_plateforme add column totp_essais integer not null default 0;

-- Compte l'essai AVANT la vérification du code : des essais simultanés ne passent pas à côté.
-- Faux au-delà de 5 : seule une nouvelle connexion par le code reçu par email débloque.
create or replace function fn_console_totp_essai(p_acteur uuid)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
begin
  update utilisateurs_plateforme set totp_essais = totp_essais + 1
   where id = p_acteur and actif and totp_essais < 5;
  return found;
end;
$$;

create or replace function fn_console_totp_accepter(p_acteur uuid, p_pas bigint, p_activer boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare u utilisateurs_plateforme%rowtype;
begin
  select * into u from utilisateurs_plateforme where id = p_acteur and actif for update;
  if not found or u.totp_secret_chiffre is null then return false; end if;
  if u.totp_dernier_pas is not null and p_pas <= u.totp_dernier_pas then return false; end if;
  if not u.totp_active and not p_activer then return false; end if;
  update utilisateurs_plateforme
     set totp_dernier_pas = p_pas, totp_active = true, totp_essais = 0
   where id = p_acteur;
  insert into journal_admin (acteur_id, action, cible_id)
  values (p_acteur, case when u.totp_active then 'connexion_console' else 'authentification_activee' end, p_acteur);
  return true;
end;
$$;

create or replace function fn_verifier_code_connexion(p_espace text, p_email text, p_empreinte text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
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
    -- Le code n'a été envoyé qu'à cette adresse : elle est donc confirmée (jamais le téléphone).
    if p_espace = 'candidat' then
      update candidats set email_verifie = true where id = v_compte and not email_verifie;
    elsif p_espace = 'recruteur' then
      update comptes_recruteurs set email_verifie = true where id = v_compte and not email_verifie;
    elsif p_espace = 'console' then
      -- Nouvelle connexion depuis le début : les essais du code de l'application repartent à zéro.
      update utilisateurs_plateforme set totp_essais = 0 where id = v_compte;
    end if;
    return v_compte;
  end if;
  update codes_connexion
     set tentatives = tentatives + 1, consomme = (tentatives + 1 >= 5)
   where id = c.id;
  return null;
end;
$$;

-- ----------------------------------------------------------------------------
-- Lot 3. Révélation réservée aux entreprises certifiées (les profils déjà révélés restent visibles)
-- ----------------------------------------------------------------------------

create or replace function fn_reveler_profil_quota(p_entreprise uuid, p_candidat uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v_id uuid; a abonnements_recruteurs%rowtype; v_pays_candidat text;
begin
  select id into v_id from revelations_profil where entreprise_id = p_entreprise and candidat_id = p_candidat;
  if v_id is not null then
    return v_id;
  end if;
  if not fn_entreprise_certifiee_active(p_entreprise) then
    raise exception 'Seule une entreprise certifiée peut révéler un profil';
  end if;
  select pays_residence_declare into v_pays_candidat from candidats where id = p_candidat and visible_recruteur;
  if not found then
    raise exception 'Ce profil n''est pas visible des recruteurs';
  end if;
  for a in
    select * from abonnements_recruteurs
     where entreprise_id = p_entreprise and debut <= now() and fin > now()
       -- R3 (DT-053) : un abonnement ne couvre que les candidats qui résident dans son pays.
       and pays = v_pays_candidat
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
  raise exception 'Quota épuisé, aucun abonnement actif ou candidat hors du pays de l''abonnement : la révélation est payante';
end;
$$;

create or replace function fn_creer_commande(p_candidat uuid, p_entreprise uuid, p_lignes jsonb, p_moyen text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare v_c uuid;
begin
  -- S1 : pas de vente sans parcours de restitution (la correction de CV par la plateforme n'est
  -- pas encore livrable) ; la correction gratuite par le candidat reste ouverte.
  if exists (select 1 from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) l where l ->> 'produit' = 'correction_cv') then
    raise exception 'Ce service n''est pas encore disponible';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) l where l ->> 'produit' = 'revelation_profil')
     and p_entreprise is not null and not fn_entreprise_certifiee_active(p_entreprise) then
    raise exception 'Seule une entreprise certifiée peut révéler un profil';
  end if;
  perform fn_verrouiller_client(p_candidat, p_entreprise);
  -- F3 : le nouveau panier remplace l'ancien pour la réservation des avoirs.
  for v_c in select id from commandes
              where statut = 'en_attente'
                and candidat_id is not distinct from p_candidat and entreprise_id is not distinct from p_entreprise
              for update loop
    perform fn_liberer_avoirs_commande(v_c, 'nouvelle_commande');
  end loop;
  return fn_creer_commande_base(p_candidat, p_entreprise, p_lignes, p_moyen);
end;
$$;

-- Second paiement du même service par une autre commande : tracé, et rendu par un avoir (DT-021).
-- La part d'avoir de cette commande déjà utilisée ailleurs n'a pas été versée : elle n'est pas rendue.
create or replace function fn_noter_double_paiement(p_transaction uuid)
returns void
language sql
set search_path = public, pg_temp as $$
  insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
  select t.commande_id, t.id, 'double_paiement',
         jsonb_build_object('produit', t.produit, 'montant',
           t.montant_du - case when exists (select 1 from reservations_avoirs_liberees r where r.commande_id = t.commande_id)
                               then t.montant_avoir else 0 end)
    from transactions t where t.id = p_transaction;
$$;

create or replace function fn_activer_ligne(p_transaction uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  t transactions%rowtype;
  v_palier_pays text; v_quota integer; v_illimite boolean; v_palier_actuel text;
  v_livre boolean := true;  -- faux si ce paiement ne rend pas le service : pas de fourniture
begin
  select * into t from transactions where id = p_transaction;

  if fn_ligne_avoir_deja_utilise(t.id) then
    insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
    values (t.commande_id, t.id, 'avoir_deja_utilise', jsonb_build_object('montantAvoirNonCouvert', t.montant_avoir));
    return;
  end if;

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
    if v_livre and fn_service_livre_depuis_commande(t.id) then
      v_livre := false;
      perform fn_noter_double_paiement(t.id);
    end if;
    if v_livre then
      insert into abonnements_recruteurs (entreprise_id, pays, niveau, transaction_id, debut, fin, quota_cv, quota_illimite)
      values (t.entreprise_id, t.pays, t.produit, t.id, now(), now() + interval '30 days',
              case when coalesce(v_illimite, false) then null else v_quota end, coalesce(v_illimite, false));
    end if;
  elsif t.produit = 'certif_entreprise' then
    if fn_service_livre_depuis_commande(t.id) then
      v_livre := false;
      perform fn_noter_double_paiement(t.id);
    end if;
  elsif t.produit = 'revelation_profil' then
    -- Certification retirée depuis la commande : aucune identité livrée, le montant devient un avoir.
    if not fn_entreprise_certifiee_active(t.entreprise_id) then
      v_livre := false;
      insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
      values (t.commande_id, t.id, 'entreprise_non_certifiee', jsonb_build_object('candidat_id', t.cible_candidat_id));
    -- Anonymat : la visibilité est revérifiée à la confirmation (le profil a pu être rétrogradé).
    elsif not exists (select 1 from candidats where id = t.cible_candidat_id and visible_recruteur) then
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
    -- Heure réelle, et non celle du début de la transaction : comparée à celle des commandes (point 34).
    insert into fournitures_service (produit, candidat_id, entreprise_id, transaction_id, created_at)
    values (t.produit, t.candidat_id, t.entreprise_id, t.id, clock_timestamp());
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- Lot 4. Un même numéro IFU ne sert pas à plusieurs comptes
-- ----------------------------------------------------------------------------

-- Pays et numéro certifiés pour ce compte (majuscules, sans espace ni ponctuation). Posé par la base
-- à la certification et gardé si elle est retirée : le numéro reste celui de ce compte. Un numéro
-- envoyé mais non certifié n'y entre pas : il ne peut donc pas bloquer le vrai titulaire.
alter table entreprises add column ifu_certifie text;
-- Même règle pour le numéro RCCM, qui sert de preuve au Niger (DT-065).
alter table entreprises add column rccm_certifie text;

create or replace function fn_entreprises_ifu_certifie()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_numero text := upper(regexp_replace(coalesce(new.ifu, ''), '[^A-Za-z0-9]', '', 'g'));
  v_rccm text := upper(regexp_replace(coalesce(new.rccm, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if new.certifiee and v_numero <> '' then
    new.ifu_certifie := coalesce(new.tariff_country, '') || ':' || v_numero;
  end if;
  if new.certifiee and v_rccm <> '' then
    new.rccm_certifie := v_rccm;  -- commence déjà par le code du pays
  end if;
  return new;
end;
$$;

create trigger trg_entreprises_ifu_certifie before insert or update on entreprises
  for each row execute function fn_entreprises_ifu_certifie();

-- Entreprises déjà certifiées, s'il y en a. Un doublon existant arrête la migration : à trancher à la main.
update entreprises set ifu = ifu where certifiee and (ifu is not null or rccm is not null);
create unique index uq_entreprises_ifu_certifie on entreprises (ifu_certifie);
create unique index uq_entreprises_rccm_certifie on entreprises (rccm_certifie);

-- ----------------------------------------------------------------------------
-- Point 36 (DT-064) : une réponse arrivée après un changement ne valide plus rien
-- ----------------------------------------------------------------------------

-- Version de l'identité à vérifier : augmente à chaque nouvelle lecture de pièce et à chaque
-- changement de nom ou de prénoms. Une réponse n'est retenue que pour la version encore courante.
alter table comptes_recruteurs add column identite_version integer not null default 0;

create or replace function fn_reverifier_responsable()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.email is distinct from old.email then
    new.email_verifie := false;
  end if;
  if new.telephone is distinct from old.telephone then
    new.telephone_verifie := false;
  end if;
  if new.nom is distinct from old.nom or new.prenoms is distinct from old.prenoms then
    new.identite_verifiee := false;
    new.identite_verifiee_le := null;
    new.identite_version := old.identite_version + 1;
  end if;
  return new;
end;
$$;

-- Ouvre une lecture de pièce pour ce nom ; null si le nom du compte n'est déjà plus celui-là.
create or replace function fn_commencer_identite_recruteur(p_recruteur uuid, p_nom text, p_prenoms text)
returns integer
language sql
set search_path = public, pg_temp as $$
  update comptes_recruteurs set identite_version = identite_version + 1
   where id = p_recruteur and nom = p_nom and prenoms = p_prenoms
  returning identite_version;
$$;

-- Résultat de la lecture ; faux (et rien d'écrit) si une autre pièce ou un autre nom a pris la suite.
drop function fn_enregistrer_identite_recruteur(uuid, boolean);
create function fn_enregistrer_identite_recruteur(p_recruteur uuid, p_conforme boolean, p_version integer)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
begin
  update comptes_recruteurs
     set identite_verifiee = coalesce(p_conforme, false),
         identite_verifiee_le = case when coalesce(p_conforme, false) then now() end
   where id = p_recruteur and identite_version = p_version;
  return found;
end;
$$;

-- Ordre d'arrivée des demandes : deux demandes de la même milliseconde restent départagées.
alter table demandes_certification_entreprise add column rang bigint generated always as identity;

-- Résultat de la vérification, écrit sur la fiche seulement si la demande est la dernière, si le nom
-- et le pays vérifiés sont toujours ceux de l'entreprise et si le responsable est toujours vérifié.
create or replace function fn_enregistrer_verification_demande(
  p_demande uuid, p_denomination text, p_pays text, p_verification jsonb)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare d demandes_certification_entreprise%rowtype; e entreprises%rowtype;
begin
  select * into d from demandes_certification_entreprise where id = p_demande;
  if not found then
    raise exception 'Demande de certification introuvable';
  end if;
  -- Responsable puis entreprise : même ordre que la modification du profil (pas d'interblocage).
  perform 1 from comptes_recruteurs where id = d.recruteur_id for share;
  select * into e from entreprises where id = d.entreprise_id for update;
  if e.nom is distinct from p_denomination or e.tariff_country is distinct from p_pays
     or d.recruteur_id is null or not fn_responsable_verifie(d.recruteur_id)
     or exists (select 1 from demandes_certification_entreprise x
                 where x.entreprise_id = d.entreprise_id and x.rang > d.rang) then
    return false;
  end if;
  update entreprises
     set certifiee = coalesce((p_verification ->> 'certifiee')::boolean, false),
         -- Certifiée : seuls les numéros de CETTE vérification restent. Un numéro d'une demande
         -- précédente, jamais confirmé, ne doit pas être réservé à ce compte.
         ifu = case when (p_verification ->> 'certifiee')::boolean then p_verification ->> 'ifu'
                    else coalesce(p_verification ->> 'ifu', ifu) end,
         rccm = case when (p_verification ->> 'certifiee')::boolean then p_verification ->> 'rccm'
                     else coalesce(p_verification ->> 'rccm', rccm) end,
         ifu_statut = coalesce(p_verification ->> 'ifuStatut', ifu_statut),
         ifu_derniere_verif = case when p_verification ? 'ifuStatut' then now() else ifu_derniere_verif end
   where id = e.id;
  return true;
end;
$$;

-- Agent #26a (DT-064) : des conseils vides ou répétés sont relus une fois par le modèle fort.
update routes_ia set modele_escalade = 'deepseek-v4-pro'
 where tache = 'conseils-entretien' and modele_escalade is null and modele_principal <> 'deepseek-v4-pro';

-- ----------------------------------------------------------------------------
-- Droits : serveur seulement
-- ----------------------------------------------------------------------------

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.proname in ('fn_refus_paiement_commande', 'fn_preparer_reprise_paiement', 'fn_reserver_ouverture_paiement',
                         'fn_liberer_ouverture_paiement', 'fn_derniere_ouverture_paiement', 'fn_confirmer_paiement',
                         'fn_avoir_sur_anomalie', 'fn_console_totp_essai', 'fn_console_totp_accepter',
                         'fn_verifier_code_connexion', 'fn_entreprise_certifiee_active', 'fn_reveler_profil_quota',
                         'fn_verrouiller_client', 'fn_service_livre_depuis_commande', 'fn_commandes_concurrentes',
                         'fn_pages_concurrentes', 'fn_basculer_avoirs_commande', 'fn_noter_double_paiement',
                         'fn_commencer_identite_recruteur', 'fn_enregistrer_identite_recruteur',
                         'fn_enregistrer_verification_demande',
                         'fn_creer_commande', 'fn_activer_ligne', 'fn_entreprises_ifu_certifie',
                         'fn_ligne_avoir_deja_utilise', 'fn_commandes_non_livrees',
                         'fn_certification_entreprise_payee', 'fn_analyse_multi_cv_payee')
  loop
    execute format('revoke execute on function %s from public', r.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function %s from anon, authenticated', r.sig);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', r.sig);
    end if;
  end loop;
end;
$$;
