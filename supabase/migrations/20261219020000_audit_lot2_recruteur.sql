-- ============================================================================
-- Corrections de l'audit du 19/12/2026, lot 2 « Recruteur » (DT-047) — PROPOSITION DE
-- SCHÉMA, à relire par le fondateur avant `supabase db push`.
--
-- R1. Certification de l'entreprise depuis l'espace recruteur : chaque envoi du RCCM et de
--     l'IFU et la décision de l'Agent #6 sont gardés (statut, motifs, responsable) et montrés
--     au recruteur. Le pays de facturation vient toujours du registre vérifié (#6).
-- R2. Historiques complets : totaux indépendants de la page affichée, pages et recherche pour
--     les profils révélés, les offres, les commandes et les analyses. Un profil déjà acquis se
--     rouvre sans nouvelle consommation (inchangé : fn_reveler_profil_quota le rend tel quel).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- R1. Demandes de certification de l'entreprise
-- ----------------------------------------------------------------------------

create table demandes_certification_entreprise (
  id             uuid primary key default gen_random_uuid(),
  entreprise_id  uuid not null references entreprises(id) on delete cascade,
  recruteur_id   uuid references comptes_recruteurs(id) on delete set null,
  statut         text not null check (statut in ('en_cours', 'certifiee', 'a_corriger', 'en_attente')),
  motifs         jsonb not null default '[]'::jsonb check (jsonb_typeof(motifs) = 'array'),
  chemin_rccm    text not null,
  chemin_ifu     text not null,
  created_at     timestamptz not null default now(),
  decide_le      timestamptz
);

alter table demandes_certification_entreprise enable row level security;
create index idx_demandes_certif_entreprise on demandes_certification_entreprise (entreprise_id, created_at desc);

-- Ouverture d'une demande (pièces reçues, contrôle en cours).
create or replace function fn_ouvrir_demande_certification(
  p_entreprise uuid, p_recruteur uuid, p_chemin_rccm text, p_chemin_ifu text
)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not exists (select 1 from comptes_recruteurs where id = p_recruteur and entreprise_id = p_entreprise) then
    raise exception 'Recruteur étranger à cette entreprise';
  end if;
  insert into demandes_certification_entreprise (entreprise_id, recruteur_id, statut, chemin_rccm, chemin_ifu)
  values (p_entreprise, p_recruteur, 'en_cours', p_chemin_rccm, p_chemin_ifu)
  returning id into v_id;
  return v_id;
end;
$$;

-- Décision de l'Agent #6 sur une demande (une seule fois).
create or replace function fn_decider_demande_certification(p_demande uuid, p_statut text, p_motifs jsonb)
returns void
language plpgsql
set search_path = public, pg_temp as $$
begin
  if p_statut not in ('certifiee', 'a_corriger', 'en_attente') then
    raise exception 'Statut de décision inconnu';
  end if;
  update demandes_certification_entreprise
     set statut = p_statut, motifs = coalesce(p_motifs, '[]'::jsonb), decide_le = now()
   where id = p_demande and statut = 'en_cours';
  if not found then
    raise exception 'Demande de certification introuvable ou déjà décidée';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- R2. Historiques du recruteur : pages, recherche, totaux
-- ----------------------------------------------------------------------------

create or replace function fn_historique_recruteur(
  p_recruteur uuid, p_type text, p_recherche text default null,
  p_decalage integer default 0, p_limite integer default 20
)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
declare
  v_entreprise uuid := fn_entreprise_du_recruteur(p_recruteur);
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 100);
  v_decalage integer := greatest(coalesce(p_decalage, 0), 0);
  v_motif text := case when nullif(btrim(p_recherche), '') is null then null
                       else '%' || replace(replace(replace(lower(btrim(p_recherche)), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  v_total bigint;
  v_elements jsonb;
begin
  if v_entreprise is null then
    raise exception 'Recruteur inconnu';
  end if;
  if p_type = 'revelations' then
    select count(*) into v_total
      from revelations_profil v join candidats ca on ca.id = v.candidat_id
     where v.entreprise_id = v_entreprise
       and (v_motif is null or lower(ca.prenoms || ' ' || ca.nom || ' ' || ca.email) like v_motif);
    select coalesce(jsonb_agg(x.j order by x.le desc), '[]'::jsonb) into v_elements from (
      select jsonb_build_object('reference', v.candidat_id, 'prenoms', ca.prenoms, 'nom', ca.nom, 'email', ca.email,
                                'telephone', ca.telephone, 'palier', ca.palier_valide_actuel, 'le', v.created_at) as j,
             v.created_at as le
        from revelations_profil v join candidats ca on ca.id = v.candidat_id
       where v.entreprise_id = v_entreprise
         and (v_motif is null or lower(ca.prenoms || ' ' || ca.nom || ' ' || ca.email) like v_motif)
       order by v.created_at desc offset v_decalage limit v_limite) x;
  elsif p_type = 'offres' then
    select count(*) into v_total from offres o
     where o.entreprise_id = v_entreprise and o.source = 'plateforme' and o.statut <> 'purgee'
       and (v_motif is null or lower(o.titre) like v_motif);
    select coalesce(jsonb_agg(x.j order by x.le desc), '[]'::jsonb) into v_elements from (
      select jsonb_build_object('id', o.id, 'titre', o.titre, 'secteur', o.secteur, 'typeContrat', o.type_contrat,
                                'pays', o.pays, 'statut', o.statut, 'dateLimite', o.date_limite_soumission) as j,
             o.date_publication as le
        from offres o
       where o.entreprise_id = v_entreprise and o.source = 'plateforme' and o.statut <> 'purgee'
         and (v_motif is null or lower(o.titre) like v_motif)
       order by o.date_publication desc offset v_decalage limit v_limite) x;
  elsif p_type = 'commandes' then
    select count(*) into v_total from commandes c
     where c.entreprise_id = v_entreprise and (v_motif is null or lower(c.reference_paiement) like v_motif);
    select coalesce(jsonb_agg(x.j order by x.le desc), '[]'::jsonb) into v_elements from (
      select jsonb_build_object('id', c.id, 'reference', c.reference_paiement, 'montant', c.montant_total,
                                'devise', c.devise, 'statut', c.statut, 'le', c.created_at) as j,
             c.created_at as le
        from commandes c
       where c.entreprise_id = v_entreprise and (v_motif is null or lower(c.reference_paiement) like v_motif)
       order by c.created_at desc offset v_decalage limit v_limite) x;
  elsif p_type = 'analyses' then
    select count(*) into v_total from analyses_multi_cv a left join offres o on o.id = a.offre_id
     where a.entreprise_id = v_entreprise and (v_motif is null or lower(coalesce(o.titre, a.poste, '')) like v_motif);
    select coalesce(jsonb_agg(x.j order by x.le desc), '[]'::jsonb) into v_elements from (
      select jsonb_build_object('id', a.id, 'mode', a.mode, 'poste', coalesce(o.titre, a.poste), 'nbCv', a.nb_cv,
                                'montant', a.montant, 'incluse', a.incluse_abonnement, 'statut', a.statut,
                                'analyses', (select count(*) from resultats_analyse_multi_cv r where r.analyse_id = a.id),
                                'le', a.created_at) as j,
             a.created_at as le
        from analyses_multi_cv a left join offres o on o.id = a.offre_id
       where a.entreprise_id = v_entreprise and (v_motif is null or lower(coalesce(o.titre, a.poste, '')) like v_motif)
       order by a.created_at desc offset v_decalage limit v_limite) x;
  else
    raise exception 'Historique inconnu';
  end if;
  return jsonb_build_object('total', v_total, 'decalage', v_decalage, 'limite', v_limite, 'elements', v_elements);
end;
$$;

-- ----------------------------------------------------------------------------
-- Espace recruteur : certification de l'entreprise et totaux indépendants de la page
-- ----------------------------------------------------------------------------

alter function fn_espace_recruteur(uuid) rename to fn_espace_recruteur_base;

create or replace function fn_espace_recruteur(p_recruteur uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select fn_espace_recruteur_base(p_recruteur) || jsonb_build_object(
    'certification', (
      select jsonb_build_object('statut', d.statut, 'motifs', d.motifs, 'le', d.created_at, 'decideLe', d.decide_le,
                                'responsable', 'Vérification automatique Elite Job (Agent #6)')
        from demandes_certification_entreprise d
       where d.entreprise_id = r.entreprise_id
       order by d.created_at desc limit 1
    ),
    'totaux', jsonb_build_object(
      'revelations', (select count(*) from revelations_profil v where v.entreprise_id = r.entreprise_id),
      'offres', (select count(*) from offres o where o.entreprise_id = r.entreprise_id and o.source = 'plateforme' and o.statut <> 'purgee'),
      'commandes', (select count(*) from commandes c where c.entreprise_id = r.entreprise_id),
      'analyses', (select count(*) from analyses_multi_cv a where a.entreprise_id = r.entreprise_id)
    )
  )
  from comptes_recruteurs r
  where r.id = p_recruteur;
$$;

-- Index de clé étrangère (relecture SQL du 20/12/2026).
create index idx_demandes_certification_recruteur on demandes_certification_entreprise (recruteur_id);
