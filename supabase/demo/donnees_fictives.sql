-- ============================================================================
-- Elite Job — Lot 2 Finance, phase 6 : jeu de données fictives (DT-019)
-- ============================================================================
-- CE N'EST PAS UNE MIGRATION. Script de démonstration, lancé à la main, sur une base
-- de démonstration uniquement. Il crée 30 candidats et 10 entreprises fictifs, leurs
-- commandes, abonnements et révélations, en passant par les mêmes fonctions qu'un vrai
-- client : facture calculée par la base (`fn_creer_commande`, prix lus dans la grille,
-- palier en delta), puis confirmation par l'agrégateur de démonstration
-- (`fn_confirmer_paiement`). Quelques commandes restent « en cours de traitement et de
-- confirmation ».
--
-- Garde-fous :
-- - refusé si la base contient un vrai client (candidat ou entreprise non fictif), une
--   transaction réelle, un agrégateur réel actif, ou un compte d'administration (la base de
--   production a son super-administrateur depuis le 06/11/2026). Sur la base de
--   démonstration, le super-administrateur se crée donc APRÈS ce script ;
-- - refusé s'il a déjà été chargé ;
-- - tout passe par l'agrégateur « demo » : commandes et transactions marquées simulées
--   par la base, donc exclues des revenus réels ;
-- - adresses en @elitejob.example (domaine réservé, aucun courriel ne part), entreprises
--   suffixées « (démo) » ; noms inventés ;
-- - l'agrégateur « demo » est activé directement (aucun administrateur n'existe encore pour
--   le journaliser) et reste actif pour les démonstrations en direct, avec la priorité la
--   plus basse : un agrégateur réel ajouté plus tard passe toujours devant ;
-- - un seul bloc : tout est écrit, ou rien.
--
-- Lancement (base de démonstration) : psql "<connexion>" -f supabase/demo/donnees_fictives.sql
-- ============================================================================

do $$
declare
  c_pays      constant text[] := array['CI', 'SN', 'ML', 'BF', 'NE'];
  c_villes    constant text[] := array['Abidjan', 'Dakar', 'Bamako', 'Ouagadougou', 'Niamey'];
  c_noms      constant text[] := array['Kouassi', 'Diallo', 'Traoré', 'Ouédraogo', 'Moussa', 'Koné', 'Ndiaye',
                                       'Coulibaly', 'Sawadogo', 'Issoufou', 'Yao', 'Sow', 'Keïta', 'Kaboré', 'Abdou'];
  c_prenoms_h constant text[] := array['Aya Jean', 'Mamadou', 'Ibrahim', 'Seydou', 'Ousmane', 'Yves', 'Cheikh', 'Adama'];
  c_prenoms_f constant text[] := array['Awa', 'Fatou', 'Aminata', 'Mariam', 'Salimata', 'Aïcha', 'Rokia', 'Nafissatou'];
  c_secteurs  constant text[] := array['BTP', 'Mines', 'Télécoms', 'Énergie'];
  c_moyens    constant text[] := array['orange_money', 'wave', 'moov_money', 'mtn_money'];
  c_paliers   constant text[] := array['bronze', 'argent', 'or', 'diamant'];
  c_abos      constant text[] := array['abonnement_bronze', 'abonnement_argent', 'abonnement_or',
                                       'abonnement_diamant', 'abonnement_platinium'];
  c_entreprises constant text[] := array['Bâtisseurs du Sahel', 'Ivoire Génie Civil', 'Teranga Mines',
    'Niger Énergie Nouvelle', 'Faso Télécom Services', 'Lagune Construction', 'Bamako Forages',
    'Sénégal Solaire', 'Volta Réseaux', 'Comoé Infrastructures'];
  v_i integer; v_pays text; v_ville text; v_id uuid; v_cmd uuid; v_mh boolean;
  v_candidats uuid[] := '{}'; v_entreprises uuid[] := '{}'; v_visibles uuid[];
  v_k integer;
begin
  -- -------------------------------------------------------------- garde-fous
  if exists (select 1 from candidats where email is null or email not like '%@elitejob.example')
     or exists (select 1 from entreprises where nom not like '%(démo)')
     or exists (select 1 from transactions where not simulee)
     or exists (select 1 from utilisateurs_plateforme)
     or exists (select 1 from journal_admin) then
    raise exception 'Base contenant de vrais clients ou paiements : données fictives refusées (base de démonstration uniquement)';
  end if;
  if exists (select 1 from candidats where email like '%@elitejob.example') then
    raise exception 'Données fictives déjà chargées';
  end if;
  if exists (select 1 from agregateurs a join agregateurs_pays ap on ap.agregateur = a.code
              where a.actif and ap.actif and a.mode <> 'demo') then
    raise exception 'Un agrégateur réel est actif : données fictives refusées (base de démonstration uniquement)';
  end if;

  -- ------------------------------------------- agrégateur de démonstration
  update agregateurs set actif = true where code = 'demo' and not actif;
  insert into agregateurs_pays (agregateur, pays, priorite)
    select 'demo', code, 1000 from pays where code = any (c_pays)
  on conflict (agregateur, pays) do update set actif = true, priorite = excluded.priorite;

  -- --------------------------------------------------------------- candidats
  for v_i in 1 .. 30 loop
    v_pays  := c_pays[1 + (v_i - 1) % 5];
    v_ville := c_villes[1 + (v_i - 1) % 5];
    v_mh    := v_i % 2 = 1;
    insert into candidats
      (nom, prenoms, date_naissance, lieu_naissance, nationalite, civilite, statut_matrimonial,
       telephone, numero_whatsapp, email, pays_residence_declare,
       consentement_non_remboursement, consentement_non_remboursement_le)
    select c_noms[1 + (v_i - 1) % array_length(c_noms, 1)],
           case when v_mh then c_prenoms_h[1 + (v_i - 1) % 8] else c_prenoms_f[1 + (v_i - 1) % 8] end,
           (date '1980-01-01' + v_i * 211),
           v_ville, v_pays,
           case when v_mh then 'mr' else 'mlle' end,
           case when v_mh and v_i % 3 = 0 then 'marie' else 'celibataire' end,
           p.indicatif_tel || '7' || lpad(v_i::text, 7, '0'),
           p.indicatif_tel || '7' || lpad(v_i::text, 7, '0'),
           'demo.candidat.' || lpad(v_i::text, 2, '0') || '@elitejob.example',
           v_pays, true, now()
      from pays p where p.code = v_pays
    returning id into v_id;
    v_candidats := v_candidats || v_id;

    insert into profils_candidats (candidat_id, secteurs, types_contrat, localisations, pays_cibles, competences, score_profil)
    values (v_id, array[c_secteurs[1 + (v_i - 1) % 4]], array['CDI'], array[v_ville], array[v_pays],
            case (v_i - 1) % 4
              when 0 then array['Conduite de travaux', 'AutoCAD', 'Gestion de chantier']
              when 1 then array['Géologie', 'Sécurité HSE', 'Planification minière']
              when 2 then array['Réseaux 4G/5G', 'Fibre optique', 'Gestion de projet']
              else array['Électricité HT', 'Solaire photovoltaïque', 'Maintenance'] end,
            55 + (v_i * 7) % 41);
  end loop;

  -- Paliers : un sixième des candidats n'achète rien ; les autres paient un palier,
  -- certains montent ensuite d'un palier (paiement du delta, calculé par la base).
  for v_i in 1 .. 30 loop
    v_k := v_i % 6;
    continue when v_k = 0;
    v_cmd := fn_creer_commande(v_candidats[v_i], null,
               jsonb_build_array(jsonb_build_object('produit', c_paliers[case when v_k = 5 then 1 else v_k end])),
               c_moyens[1 + v_i % 4]);
    perform fn_confirmer_paiement('demo', c.reference_paiement, 'reussi', c.montant_total, c.devise, c_moyens[1 + v_i % 4])
       from commandes c where c.id = v_cmd;
    if v_k = 5 then  -- montée de Bronze à Or : seul le delta est facturé
      v_cmd := fn_creer_commande(v_candidats[v_i], null, '[{"produit":"or"}]'::jsonb, c_moyens[1 + v_i % 4]);
      perform fn_confirmer_paiement('demo', c.reference_paiement, 'reussi', c.montant_total, c.devise, c_moyens[1 + v_i % 4])
         from commandes c where c.id = v_cmd;
    end if;
  end loop;

  -- Services de rédaction (payés) et paniers encore en attente de confirmation.
  for v_i in 1 .. 30 loop
    if v_i % 4 = 0 then
      v_cmd := fn_creer_commande(v_candidats[v_i], null,
                 '[{"produit":"cv_personnalise"},{"produit":"lettre_motivation"}]'::jsonb, 'wave');
      perform fn_confirmer_paiement('demo', c.reference_paiement, 'reussi', c.montant_total, c.devise, 'wave')
         from commandes c where c.id = v_cmd;
    elsif v_i % 7 = 0 then
      perform fn_creer_commande(v_candidats[v_i], null, '[{"produit":"pack_complet"}]'::jsonb, 'orange_money');
    end if;
  end loop;

  -- Certification (simulée) : les candidats ayant payé Or ou Diamant sont certifiés à
  -- ce palier, donc visibles des recruteurs ; les autres à leur palier payé, une fois sur deux.
  update candidats set palier_valide_actuel = palier_paye
   where id = any (v_candidats) and palier_paye is not null
     and (palier_paye in ('or', 'diamant') or (array_position(v_candidats, id) % 2 = 0));

  -- -------------------------------------------------------------- entreprises
  for v_i in 1 .. 10 loop
    insert into entreprises (nom, type_structure, tariff_country, certifiee,
                             consentement_non_remboursement, consentement_non_remboursement_le)
    values (c_entreprises[v_i] || ' (démo)', 'sarl_sa', c_pays[1 + (v_i - 1) % 5], v_i <= 8, true, now())
    returning id into v_id;
    v_entreprises := v_entreprises || v_id;

    -- Certification de l'entreprise et abonnement dans le même panier ; les deux
    -- dernières restent en attente de confirmation (et ne sont donc pas certifiées).
    v_cmd := fn_creer_commande(null, v_id,
               jsonb_build_array(jsonb_build_object('produit', 'certif_entreprise'),
                                 jsonb_build_object('produit', c_abos[1 + (v_i - 1) % 5])),
               c_moyens[1 + v_i % 4]);
    if v_i <= 8 then
      perform fn_confirmer_paiement('demo', c.reference_paiement, 'reussi', c.montant_total, c.devise, c_moyens[1 + v_i % 4])
         from commandes c where c.id = v_cmd;
    end if;
  end loop;

  -- -------------------------------------------------------------- révélations
  select array_agg(id order by array_position(v_candidats, id)) into v_visibles
    from candidats where id = any (v_candidats) and visible_recruteur;

  -- Au titre du quota d'abonnement : deux profils par entreprise abonnée, tant que le quota le permet.
  for v_i in 1 .. 8 loop
    for v_k in 0 .. 1 loop
      begin
        perform fn_reveler_profil_quota(v_entreprises[v_i],
                                        v_visibles[1 + (v_i + v_k) % array_length(v_visibles, 1)]);
      exception when raise_exception then
        if sqlerrm not like 'Quota épuisé%' then
          raise;
        end if;  -- quota épuisé : la révélation suivante serait payante
      end;
    end loop;
  end loop;

  -- Révélations payées (hors quota) par deux entreprises certifiées (DT-062 : une entreprise non
  -- certifiée ne révèle personne), sur un profil qu'elles n'ont pas encore révélé.
  for v_i in 7 .. 8 loop
    v_cmd := fn_creer_commande(null, v_entreprises[v_i],
               jsonb_build_array(jsonb_build_object('produit', 'revelation_profil', 'cible_candidat_id',
                 (select x from unnest(v_visibles) x
                   where not exists (select 1 from revelations_profil r
                                      where r.entreprise_id = v_entreprises[v_i] and r.candidat_id = x) limit 1))),
               'orange_money');
    perform fn_confirmer_paiement('demo', c.reference_paiement, 'reussi', c.montant_total, c.devise, 'orange_money')
       from commandes c where c.id = v_cmd;
  end loop;
end;
$$;
