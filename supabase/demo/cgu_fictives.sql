-- ============================================================================
-- Base de démonstration seulement (DT-019, DT-046) : CGU FICTIVES pour la recette.
-- À lancer APRÈS donnees_fictives.sql et la création de l'administrateur de la démo.
-- Publie une version commune « recette-fictive » pour les candidats et les recruteurs, avec un
-- texte qui annonce clairement qu'il n'a aucune valeur. Refuse de tourner hors de la démo.
-- Les vraies CGU sont rédigées par l'Agent #19, validées par le fondateur et publiées depuis
-- la console (onglet CGU).
-- ============================================================================
do $$
declare
  v_admin uuid;
  v_texte text := $t$CONDITIONS GÉNÉRALES FICTIVES — BASE DE DÉMONSTRATION ELITE JOB

Ce texte sert uniquement aux essais de la base de démonstration. Il n'a aucune valeur juridique et ne s'applique à personne.

Les conditions réelles sont publiées pays par pays, après validation, depuis la console de l'équipe.$t$;
begin
  if not exists (select 1 from entreprises where nom like '%(démo)') then
    raise exception 'Base de démonstration introuvable : chargez d''abord donnees_fictives.sql (jamais sur la production)';
  end if;
  select id into v_admin from utilisateurs_plateforme where super_admin order by created_at limit 1;
  if v_admin is null then
    raise exception 'Créez d''abord l''administrateur de la démo (fn_creer_super_admin)';
  end if;
  perform fn_admin_publier_cgu_avec_texte(v_admin, 'candidat', null, 'recette-fictive', v_texte, true, now());
  perform fn_admin_publier_cgu_avec_texte(v_admin, 'recruteur', null, 'recette-fictive', v_texte, true, now());
end;
$$;
