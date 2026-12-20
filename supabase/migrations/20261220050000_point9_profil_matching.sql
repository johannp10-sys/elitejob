-- ============================================================================
-- Point 9 de la fiche de suivi de l'audit du 19/12/2026 (recette du 20/12/2026).
--
-- 1. Le téléphone du recruteur est rendu à son espace : le formulaire « Mon profil » l'affiche
--    (il était modifiable mais restait vide à l'écran, DT-054).
-- 2. La fonction de pré-filtre du Matching fixe son search_path (alerte de sécurité Supabase
--    « Function Search Path Mutable », antérieure à l'audit). Elle n'appelle que des fonctions
--    intégrées de PostgreSQL : public, pg_temp suffit.
-- Aucune table modifiée, aucune donnée touchée.
-- ============================================================================

create or replace function fn_espace_recruteur(p_recruteur uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select x.base
      || jsonb_build_object(
           'recruteur', coalesce(x.base -> 'recruteur', '{}'::jsonb) || jsonb_build_object('telephone', r.telephone),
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
  cross join lateral (select fn_espace_recruteur_base(p_recruteur) as base) x
  where r.id = p_recruteur;
$$;

alter function prefiltrer_candidats_pour_offre(uuid, boolean, integer) set search_path = public, pg_temp;
