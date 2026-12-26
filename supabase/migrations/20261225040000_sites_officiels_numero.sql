-- ============================================================================
-- Sites officiels où un numéro donne le nom de l'entreprise (DT-066, décision du fondateur du
-- 25/12/2026 : « prendre tous les sites officiels qui affichent le nom de l'entreprise en
-- saisissant le RCCM ou l'IFU »). PROPOSITION, à relire par le fondateur avant `db push`.
-- À envoyer avec le code (« {numero} » n'est compris que par lui). Aucune ligne supprimée.
--
-- 1. Sites :
--    Sénégal : page de recherche de l'annuaire NINEA, au lieu de l'accueil du site.
--    Niger : impôts, par NIF ; « {numero} » est remplacé par le numéro (service sans formulaire).
--    Côte d'Ivoire : annuaire IDU (le site des impôts a un test anti-robot, jamais contourné).
--    Burkina Faso : fichier national RCCM, quand le site des impôts ne répond pas.
-- 2. Statut de l'entreprise tel que le site l'affiche, gardé sur la demande : lu dans la console
--    seulement (droit console.lire), jamais montré au recruteur ni aux candidats.
-- ============================================================================

update services_officiels set url_verification = 'https://e-ninea.ansd.sn/searchannuaire'
 where pays = 'SN' and type = 'verification_ifu' and domaine = 'e-ninea.ansd.sn';

insert into services_officiels (pays, type, domaine, url_verification) values
  ('NE', 'verification_ifu', 'impots.ne', 'https://www.impots.ne/api-excel/contribuables/nif/{numero}'),
  ('CI', 'registre_entreprises', 'idu.ci', 'https://www.idu.ci/annuaire-entreprise.xhtml'),
  ('BF', 'registre_entreprises', 'fichiernationalrccm.bf', 'https://fichiernationalrccm.bf/')
on conflict do nothing;

alter table demandes_certification_entreprise
  add column statut_site text check (length(statut_site) between 1 and 200),
  add column statut_site_a_verifier boolean not null default false,
  add column statut_site_domaine text check (length(statut_site_domaine) <= 120);

create index idx_demandes_certif_statut_site on demandes_certification_entreprise (statut_site_a_verifier desc, created_at desc)
  where statut_site is not null;

create function fn_noter_statut_site(p_demande uuid, p_statut text, p_a_verifier boolean, p_domaine text)
returns void
language sql
set search_path = public, pg_temp as $$
  update demandes_certification_entreprise
     set statut_site = left(nullif(trim(p_statut), ''), 200),
         statut_site_a_verifier = coalesce(p_a_verifier, false),
         statut_site_domaine = left(p_domaine, 120)
   where id = p_demande;
$$;

-- Termes inconnus d'abord, puis les plus récents.
create function fn_admin_statuts_entreprises(p_acteur uuid, p_limite integer default 100)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_droit(p_acteur, 'console.lire');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'entreprise', e.nom, 'pays', e.tariff_country, 'statutSite', d.statut_site,
             'aVerifier', d.statut_site_a_verifier, 'site', d.statut_site_domaine,
             'decision', d.statut, 'le', d.created_at
           ) order by d.statut_site_a_verifier desc, d.created_at desc)
      from (select * from demandes_certification_entreprise
             where statut_site is not null
             order by statut_site_a_verifier desc, created_at desc
             limit greatest(1, least(coalesce(p_limite, 100), 200))) d
      join entreprises e on e.id = d.entreprise_id
  ), '[]'::jsonb);
end;
$$;

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('fn_noter_statut_site', 'fn_admin_statuts_entreprises')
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
