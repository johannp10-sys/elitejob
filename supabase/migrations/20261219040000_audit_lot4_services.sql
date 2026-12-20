-- Audit du 19/12/2026, lot 4 « Services payés et récupération » (DT-049).
-- F2 : la référence de l'agrégateur (jeton PayDunya) est gardée dès l'ouverture du paiement, pour
--      relire le statut même si la notification se perd ; relances tracées.
-- F3 : un avoir est RÉSERVÉ par une commande en attente et CONSOMMÉ à sa confirmation ; une
--      réservation se libère (nouvelle commande du client, délai dépassé), se reprend si l'avoir
--      est encore libre, et un paiement tardif ne fait jamais servir deux fois le même avoir.
-- S1 : la correction de CV payante n'est plus proposée ni commandable tant qu'elle n'est pas
--      livrée ; les documents rédigés (CV, lettre, mail, pack) et les droits restants sont
--      renvoyés par l'espace, à chaque connexion.
-- S2 : les simulations d'entretien (en cours ou terminées) sont renvoyées par l'espace.
-- S4 : file de relecture des commentaires recruteurs en attente : responsable, décision tracée.

-- ----------------------------------------------------------------------------
-- F2. Ouvertures de paiement et relances
-- ----------------------------------------------------------------------------

create table ouvertures_paiement (
  id            uuid primary key default gen_random_uuid(),
  commande_id   uuid not null references commandes(id),
  agregateur    text not null,
  -- Identifiant du paiement chez l'agrégateur (PayDunya : jeton de la facture), s'il en donne un.
  jeton         text check (jeton is null or jeton ~ '^[A-Za-z0-9_-]{1,100}$'),
  url_paiement  text not null check (url_paiement ~ '^https://'),
  ouvert_le     timestamptz not null default now()
);
alter table ouvertures_paiement enable row level security;
create index idx_ouvertures_paiement_commande on ouvertures_paiement (commande_id, ouvert_le desc);

create table relances_paiement (
  commande_id    uuid primary key references commandes(id),
  relances       integer not null default 0,
  derniere_le    timestamptz,
  dernier_statut text
);
alter table relances_paiement enable row level security;

create or replace function fn_enregistrer_ouverture_paiement(p_commande uuid, p_jeton text, p_url text)
returns void
language plpgsql
set search_path = public, pg_temp as $$
declare c commandes%rowtype;
begin
  select * into c from commandes where id = p_commande;
  if not found then raise exception 'Commande inconnue'; end if;
  insert into ouvertures_paiement (commande_id, agregateur, jeton, url_paiement)
  values (p_commande, c.agregateur, nullif(btrim(p_jeton), ''), p_url);
end;
$$;

-- Jetons connus d'une commande, du plus récent au plus ancien (un client peut rouvrir sa page).
create or replace function fn_jetons_paiement(p_commande uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(o.jeton order by o.ouvert_le desc), '[]'::jsonb)
    from ouvertures_paiement o where o.commande_id = p_commande and o.jeton is not null;
$$;

-- Commandes à relancer : en attente, ouvertes chez l'agrégateur depuis moins de 7 jours ;
-- toutes les 5 minutes la première heure, puis toutes les heures.
create or replace function fn_commandes_a_relancer(p_limite integer default 100)
returns setof uuid
language sql stable
set search_path = public, pg_temp as $$
  select c.id
    from commandes c
    left join relances_paiement r on r.commande_id = c.id
   where c.statut = 'en_attente' and c.montant_total > 0
     and exists (select 1 from ouvertures_paiement o where o.commande_id = c.id and o.ouvert_le > now() - interval '7 days')
     and (r.derniere_le is null
          or r.derniere_le < now() - case when c.created_at > now() - interval '1 hour' then interval '5 minutes' else interval '1 hour' end)
   order by c.created_at
   limit greatest(1, least(coalesce(p_limite, 100), 500));
$$;

create or replace function fn_noter_relance_paiement(p_commande uuid, p_statut text)
returns void
language sql
set search_path = public, pg_temp as $$
  insert into relances_paiement (commande_id, relances, derniere_le, dernier_statut)
  values (p_commande, 1, now(), p_statut)
  on conflict (commande_id) do update
     set relances = relances_paiement.relances + 1, derniere_le = now(), dernier_statut = excluded.dernier_statut;
$$;

-- ----------------------------------------------------------------------------
-- F3. Réservation et consommation des avoirs
-- ----------------------------------------------------------------------------
-- Une utilisation d'avoir (avoirs_mouvements, nature 'utilisation') pèse sur le solde tant que sa
-- commande n'est pas libérée. Libérée = la réservation est rendue au client ; l'avoir n'a alors
-- aucune destination de plus.

create table reservations_avoirs_liberees (
  commande_id uuid primary key references commandes(id),
  motif       text not null check (motif in ('nouvelle_commande', 'delai_depasse', 'avoir_deja_utilise')),
  liberee_le  timestamptz not null default now()
);
alter table reservations_avoirs_liberees enable row level security;

create or replace function fn_solde_avoir(p_avoir uuid)
returns numeric
language sql stable
set search_path = public, pg_temp as $$
  select a.montant - coalesce((
           select sum(m.montant) from avoirs_mouvements m
            where m.avoir_id = a.id
              and (m.nature = 'expiration'
                   or not exists (select 1 from reservations_avoirs_liberees l where l.commande_id = m.commande_id))
         ), 0)
    from avoirs a where a.id = p_avoir
$$;

-- Libère la réservation d'une commande encore en attente (sans effet sinon). Vrai si libérée.
create or replace function fn_liberer_avoirs_commande(p_commande uuid, p_motif text)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from commandes where id = p_commande and statut = 'en_attente')
     or not exists (select 1 from avoirs_mouvements where commande_id = p_commande and nature = 'utilisation') then
    return false;
  end if;
  insert into reservations_avoirs_liberees (commande_id, motif) values (p_commande, p_motif)
  on conflict do nothing;
  return found;
end;
$$;

-- Reprend la réservation si chaque avoir a encore le montant prévu. Vrai si la commande n'avait
-- rien de libéré ou si tout est repris ; faux si un avoir a servi ailleurs entre-temps.
create or replace function fn_reprendre_avoirs_commande(p_commande uuid)
returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare m record;
begin
  if not exists (select 1 from reservations_avoirs_liberees where commande_id = p_commande) then
    return true;
  end if;
  for m in select avoir_id, montant from avoirs_mouvements
            where commande_id = p_commande and nature = 'utilisation' order by avoir_id loop
    perform 1 from avoirs where id = m.avoir_id for update;
    if fn_solde_avoir(m.avoir_id) < m.montant
       or exists (select 1 from avoirs where id = m.avoir_id and expire_le <= now()) then
      return false;
    end if;
  end loop;
  delete from reservations_avoirs_liberees where commande_id = p_commande;
  return true;
end;
$$;

-- Avant d'ouvrir le paiement d'une commande dont l'avoir a été libéré : reprise ou refus clair.
create or replace function fn_preparer_reprise_paiement(p_commande uuid)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if not fn_reprendre_avoirs_commande(p_commande) then
    raise exception 'L''avoir prévu pour cette commande a déjà servi : refaites votre commande pour obtenir le bon montant';
  end if;
end;
$$;

-- Réservations dépassant le délai (tâche planifiée) : rendues aux clients. Nombre libéré.
create or replace function fn_liberer_reservations_echues(p_duree interval)
returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v integer;
begin
  -- Commandes verrouillées (relecture SQL du 20/12/2026) : une confirmation de paiement simultanée
  -- attend ou est écartée, sinon l'avoir pourrait servir deux fois.
  insert into reservations_avoirs_liberees (commande_id, motif)
  select c.id, 'delai_depasse' from commandes c
   where c.statut = 'en_attente' and c.created_at < now() - p_duree
     and exists (select 1 from avoirs_mouvements m where m.commande_id = c.id and m.nature = 'utilisation')
     and not exists (select 1 from reservations_avoirs_liberees l where l.commande_id = c.id)
   for update of c skip locked
  on conflict do nothing;
  get diagnostics v = row_count;
  return v;
end;
$$;

alter table anomalies_paiement drop constraint anomalies_paiement_nature_check;
alter table anomalies_paiement add constraint anomalies_paiement_nature_check check (nature in
  ('palier_deja_depasse', 'delta_perime', 'revelation_deja_faite', 'profil_non_visible', 'quota_introuvable',
   'analyse_deja_reglee', 'avoir_deja_utilise'));

-- Confirmation : une commande libérée reprend son avoir s'il est encore libre ; sinon le service
-- est livré (le complément est payé) et l'écart est signalé pour le rapprochement, l'avoir gardant
-- sa seule autre destination.
alter function fn_confirmer_paiement(text, text, text, numeric, text, text) rename to fn_confirmer_paiement_base;

create or replace function fn_confirmer_paiement(
  p_agregateur text, p_reference text, p_statut text, p_montant numeric, p_devise text, p_moyen text default null)
returns text
language plpgsql
set search_path = public, pg_temp as $$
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
$$;

-- ----------------------------------------------------------------------------
-- S1 et F3. Commande : correction payante fermée ; réservations précédentes du client libérées.
-- ----------------------------------------------------------------------------

alter function fn_creer_commande(uuid, uuid, jsonb, text) rename to fn_creer_commande_base;

create or replace function fn_creer_commande(
  p_candidat uuid, p_entreprise uuid, p_lignes jsonb, p_moyen text default null)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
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
$$;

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
           when 'candidat' then array['bronze', 'argent', 'or', 'diamant', 'cv_personnalise',
                                      'lettre_motivation', 'mail_recruteur', 'pack_complet', 'simulation_entretien']
           else array['certif_entreprise', 'revelation_profil', 'abonnement_bronze', 'abonnement_argent',
                      'abonnement_or', 'abonnement_diamant', 'abonnement_platinium'] end);
$$;

-- ----------------------------------------------------------------------------
-- S1 et S2. Espace candidat : documents rédigés, droits restants, simulations
-- ----------------------------------------------------------------------------

-- Dernier CV lu du candidat (déposé par l'écran des pièces) : source des rédactions.
create or replace function fn_dernier_cv_candidat(p_candidat uuid)
returns text
language sql stable
set search_path = public, pg_temp as $$
  select chemin_cv from declarations_cv where candidat_id = p_candidat order by lu_le desc limit 1;
$$;

create or replace function fn_droits_redaction(p_candidat uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_object_agg(p.produit, (
           select count(*) from fournitures_service f
            where f.candidat_id = p_candidat and f.produit in (p.produit, 'pack_complet')
              and not exists (select 1 from redactions r where r.fourniture_id = f.id and r.produit = p.produit)))
    from unnest(array['cv_personnalise', 'lettre_motivation', 'mail_recruteur']) as p(produit);
$$;

create or replace function fn_document_candidat(p_candidat uuid, p_document uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object('id', r.id, 'produit', r.produit, 'offre', o.titre, 'contenu', r.contenu, 'le', r.created_at)
    from redactions r left join offres o on o.id = r.offre_id
   where r.id = p_document and r.candidat_id = p_candidat;
$$;

alter function fn_espace_candidat(uuid) rename to fn_espace_candidat_base;

create or replace function fn_espace_candidat(p_candidat uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select b || jsonb_build_object(
    'documents', jsonb_build_object(
      'droits', fn_droits_redaction(p_candidat),
      'cvDisponible', fn_dernier_cv_candidat(p_candidat) is not null,
      'liste', coalesce((
        select jsonb_agg(jsonb_build_object('id', x.id, 'produit', x.produit, 'offre', x.titre, 'le', x.created_at)
                         order by x.created_at desc)
          from (select r.id, r.produit, o.titre, r.created_at
                  from redactions r left join offres o on o.id = r.offre_id
                 where r.candidat_id = p_candidat order by r.created_at desc limit 30) x
      ), '[]'::jsonb)
    ),
    'simulations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'poste', s.poste, 'statut', s.statut,
               'repondues', jsonb_array_length(s.reponses), 'total', jsonb_array_length(s.questions),
               'le', s.created_at, 'termineeLe', s.terminee_le) order by s.created_at desc)
        from (select * from simulations_entretien where candidat_id = p_candidat order by created_at desc limit 10) s
    ), '[]'::jsonb)
  )
  from fn_espace_candidat_base(p_candidat) b
  where b is not null;
$$;

-- ----------------------------------------------------------------------------
-- S4. Relecture des commentaires recruteurs en attente
-- ----------------------------------------------------------------------------

insert into droits_plateforme (code, description) values
  ('commentaires.moderer', 'Relire les commentaires des recruteurs en attente et décider de leur envoi')
on conflict do nothing;

create table moderation_commentaires (
  reaction_id     uuid primary key references reactions_profil(id) on delete cascade,
  responsable_id  uuid references utilisateurs_plateforme(id),
  pris_le         timestamptz,
  decision        text check (decision in ('transmis', 'refuse')),
  motif           text check (motif is null or length(motif) <= 300),
  decide_par      uuid references utilisateurs_plateforme(id),
  decide_le       timestamptz,
  constraint chk_decision_complete check ((decision is null) = (decide_le is null and decide_par is null))
);
alter table moderation_commentaires enable row level security;

create or replace function fn_admin_commentaires_a_relire(p_acteur uuid, p_limite integer default 50)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_droit(p_acteur, 'commentaires.moderer');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id, 'texte', r.commentaire_texte, 'le', r.created_at,
             'entreprise', e.nom, 'responsable', u.nom, 'prisLe', m.pris_le
           ) order by r.created_at)
      from (select * from reactions_profil
             where type = 'commentaire' and commentaire_filtre_statut = 'en_attente_validation'
             order by created_at limit greatest(1, least(coalesce(p_limite, 50), 200))) r
      join comptes_recruteurs cr on cr.id = r.recruteur_id
      join entreprises e on e.id = cr.entreprise_id
      left join moderation_commentaires m on m.reaction_id = r.id
      left join utilisateurs_plateforme u on u.id = m.responsable_id
  ), '[]'::jsonb);
end;
$$;

create or replace function fn_admin_prendre_commentaire(p_acteur uuid, p_reaction uuid)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_droit(p_acteur, 'commentaires.moderer');
  if not exists (select 1 from reactions_profil where id = p_reaction and commentaire_filtre_statut = 'en_attente_validation') then
    raise exception 'Commentaire introuvable ou déjà traité';
  end if;
  insert into moderation_commentaires (reaction_id, responsable_id, pris_le) values (p_reaction, p_acteur, now())
  on conflict (reaction_id) do update
     set responsable_id = coalesce(moderation_commentaires.responsable_id, excluded.responsable_id),
         pris_le = coalesce(moderation_commentaires.pris_le, excluded.pris_le);
end;
$$;

create or replace function fn_admin_decider_commentaire(p_acteur uuid, p_reaction uuid, p_transmettre boolean, p_motif text default null)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_droit(p_acteur, 'commentaires.moderer');
  update reactions_profil
     set commentaire_filtre_statut = case when p_transmettre then 'ok' else 'bloque' end
   where id = p_reaction and type = 'commentaire' and commentaire_filtre_statut = 'en_attente_validation';
  if not found then raise exception 'Commentaire introuvable ou déjà traité'; end if;
  insert into moderation_commentaires (reaction_id, responsable_id, pris_le, decision, motif, decide_par, decide_le)
  values (p_reaction, p_acteur, now(), case when p_transmettre then 'transmis' else 'refuse' end,
          nullif(btrim(p_motif), ''), p_acteur, now())
  on conflict (reaction_id) do update
     set decision = excluded.decision, motif = excluded.motif, decide_par = excluded.decide_par, decide_le = excluded.decide_le,
         responsable_id = coalesce(moderation_commentaires.responsable_id, excluded.responsable_id),
         pris_le = coalesce(moderation_commentaires.pris_le, excluded.pris_le);
  insert into journal_admin (acteur_id, action, detail)
  values (p_acteur, case when p_transmettre then 'transmettre_commentaire' else 'refuser_commentaire' end,
          jsonb_build_object('reaction', p_reaction));
end;
$$;

-- Index des clés étrangères (relecture SQL du 20/12/2026).
create index idx_moderation_commentaires_responsable on moderation_commentaires (responsable_id);
create index idx_moderation_commentaires_decide_par on moderation_commentaires (decide_par);
