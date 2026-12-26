-- Retour arrière des migrations 20261225010000, 20261225020000 et 20261225030000 (45 à 47).
-- À N'UTILISER QU'AVEC L'ACCORD DU FONDATEUR, si l'envoi se passe mal. Remet la base dans l'état de la 44e.
-- Refusé si un double paiement, un avoir ou une anomalie des nouvelles natures est déjà enregistré :
-- ces lignes parlent d'argent reçu et ne doivent pas être effacées.
-- Efface les listes de référence (métiers, diplômes) et leurs modifications faites dans la console.
-- Remettre en même temps l'ancien code de l'application.
-- Ensuite, retirer ces versions de l'historique, sinon un nouvel envoi les croirait déjà faites :
--   npx supabase migration repair --status reverted 20261225010000 20261225020000 20261225030000
begin;
do $$ begin
  if exists (select 1 from anomalies_paiement where nature in ('double_paiement', 'entreprise_non_certifiee'))
     or exists (select 1 from avoirs where origine in ('double_paiement', 'entreprise_non_certifiee', 'analyse_deja_reglee', 'avoir_deja_utilise')) then
    raise exception 'Retour arrière refusé : des paiements ont été enregistrés avec les nouvelles règles';
  end if;
end $$;

drop trigger trg_entreprises_ifu_certifie on entreprises;
drop table referentiel_niveaux_diplome, referentiel_termes, referentiel_termes_noms, referentiel_metiers_secteurs, referentiel_metiers_cadres cascade;
drop function fn_admin_enregistrer_terme(uuid,text,text,text,text[],boolean,text,text,text,text[],jsonb,timestamp with time zone) cascade;
drop function fn_admin_lire_referentiels(uuid) cascade;
drop function fn_ajouter_nom_terme(text,text,text) cascade;
drop function fn_basculer_avoirs_commande(uuid,uuid) cascade;
drop function fn_commandes_concurrentes(uuid) cascade;
drop function fn_commandes_non_livrees(uuid[]) cascade;
drop function fn_commencer_identite_recruteur(uuid,text,text) cascade;
drop function fn_confirmer_paiement(text,text,text,numeric,text,text,text) cascade;
drop function fn_console_totp_essai(uuid) cascade;
drop function fn_derniere_ouverture_paiement(uuid) cascade;
drop function fn_diplome_dans(text) cascade;
drop function fn_diplome_reconnu(text) cascade;
drop function fn_diplomes_lus(text) cascade;
drop function fn_enregistrer_identite_recruteur(uuid,boolean,integer) cascade;
drop function fn_enregistrer_verification_demande(uuid,text,text,jsonb) cascade;
drop function fn_entreprise_certifiee_active(uuid) cascade;
drop function fn_entreprises_ifu_certifie() cascade;
drop function fn_liberer_ouverture_paiement(uuid) cascade;
drop function fn_ligne_avoir_deja_utilise(uuid) cascade;
drop function fn_nettoyer_diplome(text) cascade;
drop function fn_normaliser_terme(text) cascade;
drop function fn_noter_double_paiement(uuid) cascade;
drop function fn_pages_concurrentes(uuid) cascade;
drop function fn_rang_diplome(text) cascade;
drop function fn_refus_paiement_commande(uuid) cascade;
drop function fn_reserver_ouverture_paiement(uuid) cascade;
drop function fn_segments_diplome(text) cascade;
drop function fn_service_livre_depuis_commande(uuid) cascade;
drop function fn_terme_reconnu(text,text) cascade;
drop function fn_termes_nom_officiel() cascade;
drop function fn_texte_diplome(text) cascade;
drop function fn_verrouiller_client(uuid,uuid) cascade;
alter table anomalies_paiement drop constraint if exists anomalies_paiement_nature_check;
alter table avoirs drop constraint if exists avoirs_origine_check;
alter table demandes_certification_entreprise drop column rang;
alter table entreprises drop column ifu_certifie;
alter table commandes drop column ouverture_reservee_le;
alter table ouvertures_paiement drop column regle_le;
alter table comptes_recruteurs drop column identite_version;
alter table utilisateurs_plateforme drop column totp_essais;
alter table entreprises drop column rccm_certifie;
alter table commandes alter column created_at set default now();
alter table anomalies_paiement add constraint anomalies_paiement_nature_check CHECK ((nature = ANY (ARRAY['palier_deja_depasse'::text, 'delta_perime'::text, 'revelation_deja_faite'::text, 'profil_non_visible'::text, 'quota_introuvable'::text, 'analyse_deja_reglee'::text, 'avoir_deja_utilise'::text])));
alter table avoirs add constraint avoirs_origine_check CHECK ((origine = ANY (ARRAY['palier_deja_depasse'::text, 'delta_perime'::text, 'revelation_deja_faite'::text, 'profil_non_visible'::text, 'quota_introuvable'::text, 'geste_commercial'::text])));
CREATE OR REPLACE FUNCTION public.fn_activer_ligne(p_transaction uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  t transactions%rowtype;
  v_palier_pays text; v_quota integer; v_illimite boolean; v_palier_actuel text;
  v_livre boolean := true;  -- faux si ce paiement ne rend pas le service : pas de fourniture
begin
  select * into t from transactions where id = p_transaction;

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
    if v_livre then
      insert into abonnements_recruteurs (entreprise_id, pays, niveau, transaction_id, debut, fin, quota_cv, quota_illimite)
      values (t.entreprise_id, t.pays, t.produit, t.id, now(), now() + interval '30 days',
              case when coalesce(v_illimite, false) then null else v_quota end, coalesce(v_illimite, false));
    end if;
  elsif t.produit = 'revelation_profil' then
    -- Anonymat : la visibilité est revérifiée à la confirmation (le profil a pu être rétrogradé).
    if not exists (select 1 from candidats where id = t.cible_candidat_id and visible_recruteur) then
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
    insert into fournitures_service (produit, candidat_id, entreprise_id, transaction_id)
    values (t.produit, t.candidat_id, t.entreprise_id, t.id);
  end if;
end;
$function$;
CREATE OR REPLACE FUNCTION public.fn_analyse_multi_cv_payee()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION public.fn_avoir_sur_anomalie()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  t transactions%rowtype;
  v_montant numeric := 0; v_palier_pays text; v_prix_produit numeric; v_prix_actuel numeric;
begin
  select * into t from transactions where id = new.transaction_id;
  if new.nature in ('palier_deja_depasse', 'revelation_deja_faite', 'profil_non_visible') then
    v_montant := t.montant_du;
  elsif new.nature = 'quota_introuvable' then
    if (new.detail ->> 'quota_repris') is null and not coalesce((new.detail ->> 'illimite_repris')::boolean, false) then
      v_montant := t.montant_du;
    end if;
  elsif new.nature = 'delta_perime' then
    select palier_pays into v_palier_pays from pays where code = t.pays;
    select prix into v_prix_produit from grille_tarifaire
     where produit = t.produit and palier_pays = v_palier_pays and devise = t.devise;
    select prix into v_prix_actuel from grille_tarifaire
     where produit = new.detail ->> 'palier_a_la_confirmation' and palier_pays = v_palier_pays and devise = t.devise;
    if v_prix_produit is not null and v_prix_actuel is not null then
      v_montant := least(t.montant_du, greatest(t.montant_du - greatest(v_prix_produit - v_prix_actuel, 0), 0));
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
$function$;
CREATE OR REPLACE FUNCTION public.fn_certification_entreprise_payee(p_entreprise uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (select 1 from transactions
                  where entreprise_id = p_entreprise and produit = 'certif_entreprise' and statut = 'reussi' and not simulee)
$function$;
CREATE OR REPLACE FUNCTION public.fn_confirmer_paiement(p_agregateur text, p_reference text, p_statut text, p_montant numeric, p_devise text, p_moyen text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare c commandes%rowtype; v_ecart boolean := false; v_res text; v_tx uuid;
begin
  select * into c from commandes where agregateur = p_agregateur and reference_paiement = p_reference for update;
  if found and c.statut = 'en_attente' and p_statut = 'reussi'
     and exists (select 1 from reservations_avoirs_liberees where commande_id = c.id) then
    v_ecart := not fn_reprendre_avoirs_commande(c.id);
  end if;
  v_res := fn_confirmer_paiement_base(p_agregateur, p_reference, p_statut, p_montant, p_devise, p_moyen);
  if v_ecart and v_res = 'reussi' then
    update reservations_avoirs_liberees set motif = 'avoir_deja_utilise' where commande_id = c.id;
    select id into v_tx from transactions where commande_id = c.id order by reference_paiement limit 1;
    insert into anomalies_paiement (commande_id, transaction_id, nature, detail)
    values (c.id, v_tx, 'avoir_deja_utilise', jsonb_build_object('montantAvoirNonCouvert', c.montant_avoir));
  end if;
  return v_res;
end;
$function$;
revoke all on function fn_confirmer_paiement(text,text,text,numeric,text,text) from public, anon, authenticated;
grant execute on function fn_confirmer_paiement(text,text,text,numeric,text,text) to service_role;
CREATE OR REPLACE FUNCTION public.fn_console_totp_accepter(p_acteur uuid, p_pas bigint, p_activer boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION public.fn_creer_commande(p_candidat uuid, p_entreprise uuid, p_lignes jsonb, p_moyen text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_c uuid;
begin
  -- S1 : pas de vente sans parcours de restitution (la correction de CV par la plateforme n'est
  -- pas encore livrable) ; la correction gratuite par le candidat reste ouverte.
  if exists (select 1 from jsonb_array_elements(coalesce(p_lignes, '[]'::jsonb)) l where l ->> 'produit' = 'correction_cv') then
    raise exception 'Ce service n''est pas encore disponible';
  end if;
  -- F3 : le nouveau panier remplace l'ancien pour la réservation des avoirs.
  for v_c in select id from commandes
              where statut = 'en_attente'
                and candidat_id is not distinct from p_candidat and entreprise_id is not distinct from p_entreprise
              for update loop
    perform fn_liberer_avoirs_commande(v_c, 'nouvelle_commande');
  end loop;
  return fn_creer_commande_base(p_candidat, p_entreprise, p_lignes, p_moyen);
end;
$function$;
CREATE OR REPLACE FUNCTION public.fn_enregistrer_identite_recruteur(p_recruteur uuid, p_conforme boolean)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  update comptes_recruteurs
     set identite_verifiee = coalesce(p_conforme, false),
         identite_verifiee_le = case when coalesce(p_conforme, false) then now() end
   where id = p_recruteur;
  if not found then
    raise exception 'Compte recruteur inconnu';
  end if;
end;
$function$;
revoke all on function fn_enregistrer_identite_recruteur(uuid,boolean) from public, anon, authenticated;
grant execute on function fn_enregistrer_identite_recruteur(uuid,boolean) to service_role;
CREATE OR REPLACE FUNCTION public.fn_preparer_reprise_paiement(p_commande uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not fn_reprendre_avoirs_commande(p_commande) then
    raise exception 'L''avoir prévu pour cette commande a déjà servi : refaites votre commande pour obtenir le bon montant';
  end if;
end;
$function$;
CREATE OR REPLACE FUNCTION public.fn_reveler_profil_quota(p_entreprise uuid, p_candidat uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_id uuid; a abonnements_recruteurs%rowtype; v_pays_candidat text;
begin
  select id into v_id from revelations_profil where entreprise_id = p_entreprise and candidat_id = p_candidat;
  if v_id is not null then
    return v_id;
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
$function$;
CREATE OR REPLACE FUNCTION public.fn_reverifier_responsable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.fn_verifier_code_connexion(p_espace text, p_email text, p_empreinte text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    end if;
    return v_compte;
  end if;
  update codes_connexion
     set tentatives = tentatives + 1, consomme = (tentatives + 1 >= 5)
   where id = c.id;
  return null;
end;
$function$;
update routes_ia set modele_escalade = null where tache = 'conseils-entretien' and modele_escalade = 'deepseek-v4-pro';
delete from utilisateurs_droits where droit_code in ('referentiels.lire', 'referentiels.modifier');
delete from droits_plateforme where code in ('referentiels.lire', 'referentiels.modifier');
commit;
