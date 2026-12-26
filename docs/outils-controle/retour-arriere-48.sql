-- Retour arrière de la migration 20261225040000 (48). À N'UTILISER QU'AVEC L'ACCORD DU FONDATEUR.
-- À lancer AVANT retour-arriere-45-47.sql, avec l'ancien code. Efface les statuts relevés sur les sites.
-- Ensuite, retirer ces versions de l'historique, sinon un nouvel envoi les croirait déjà faites :
--   npx supabase migration repair --status reverted 20261225040000
begin;
drop function fn_admin_statuts_entreprises(uuid, integer);
drop function fn_noter_statut_site(uuid, text, boolean, text);
drop index idx_demandes_certif_statut_site;
alter table demandes_certification_entreprise drop column statut_site, drop column statut_site_a_verifier, drop column statut_site_domaine;
delete from services_officiels where (pays, type, domaine) in
  (('NE', 'verification_ifu', 'impots.ne'), ('CI', 'registre_entreprises', 'idu.ci'), ('BF', 'registre_entreprises', 'fichiernationalrccm.bf'));
update services_officiels set url_verification = 'https://e-ninea.ansd.sn/'
 where pays = 'SN' and type = 'verification_ifu' and domaine = 'e-ninea.ansd.sn';
commit;
