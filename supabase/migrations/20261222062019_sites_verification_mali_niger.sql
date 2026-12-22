-- ============================================================================
-- Sites officiels de vérification des entreprises : Mali et Niger (demande du fondateur,
-- 21/12/2026). PROPOSITION DE SCHÉMA, à relire par le fondateur avant application. Aucune
-- ligne supprimée. Sénégal et Côte d'Ivoire inchangés.
--
-- 1. Mali : le portail public de la DGI « vérification des contribuables actifs (NIF) »,
--    gratuit et sans compte : https://www.dgi.gouv.ml/nif. Le domaine noté le 17/12/2026
--    (« dgi.gov.ml ») n'était pas le bon : la DGI du Mali est sur « dgi.gouv.ml ». L'ancienne
--    ligne est désactivée, pas supprimée.
-- 2. Niger : aucune page fiscale publique connue. Le portail RCCM de l'OHADA (Fichier régional
--    tenu par la CCJA, 17 États dont le Niger) permet de chercher une entreprise par son nom,
--    sans compte. Nouveau type « registre_entreprises » : page de recherche par dénomination.
-- 3. Route IA « verification-registre » : lecture de la page de résultat du registre (texte
--    public ; seul le nom de l'entreprise est cherché).
-- Écarté : le site « Valider le TIN », qui est privé (non officiel).
-- ============================================================================

alter table services_officiels drop constraint services_officiels_type_check;
alter table services_officiels add constraint services_officiels_type_check
  check (type in ('verification_ifu', 'fiscal', 'registre', 'registre_entreprises'));

alter table services_officiels drop constraint chk_service_verification_url;
alter table services_officiels add constraint chk_service_verification_url
  check (type not in ('verification_ifu', 'registre_entreprises') or url_verification is not null);

update services_officiels set actif = false
 where pays = 'ML' and type = 'fiscal' and domaine = 'dgi.gov.ml';

insert into services_officiels (pays, type, domaine, url_verification) values
  ('ML', 'verification_ifu', 'dgi.gouv.ml', 'https://www.dgi.gouv.ml/nif'),
  ('ML', 'fiscal', 'dgi.gouv.ml', null),
  ('NE', 'registre_entreprises', 'rccm.ohada.org', 'https://rccm.ohada.org/prsCompany/index?typePrs=M')
on conflict do nothing;

insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('verification-registre', 'simple', false, 'deepseek-flash', 'deepseek-v4-pro', 400, 60000)
on conflict (tache) do nothing;
