-- ============================================================================
-- Console : un avoir réservé par une commande en attente n'est plus compté comme « utilisé »
-- (limite relevée au lot 4 de l'audit du 19/12/2026, F3 / interface 01 ; DT-052).
--   avoirs_utilises : déduits d'une commande payée, comptés à la date de confirmation ;
--   avoirs_reserves : retenus à date par une commande en attente (ni payée, ni libérée) ;
--   avoirs_expires  : inchangé.
-- Aucune table modifiée : seule la fonction de lecture du tableau de bord est remplacée.
-- ============================================================================

create or replace function fn_admin_tableau_de_bord(p_acteur uuid, p_debut timestamptz, p_fin timestamptz)
returns table (indicateur text, devise text, nombre bigint, montant numeric)
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_droit(p_acteur, 'console.lire');
  return query
    select 'inscriptions_candidats'::text, null::text, count(*), null::numeric
      from candidats where created_at >= p_debut and created_at < p_fin
    union all
    select 'inscriptions_recruteurs', null, count(*), null
      from entreprises where created_at >= p_debut and created_at < p_fin
    union all
    select case when c.simulee then 'paiements_simules_reussis' else 'paiements_reussis' end, c.devise,
           count(*), sum(c.montant_total)
      from commandes c
     where c.statut = 'reussi' and c.montant_total > 0 and c.confirmee_le >= p_debut and c.confirmee_le < p_fin
     group by c.simulee, c.devise
    union all
    select case when c.simulee then 'commandes_simulees_reglees_par_avoir' else 'commandes_reglees_par_avoir' end, c.devise,
           count(*), sum(c.montant_avoir)
      from commandes c
     where c.statut = 'reussi' and c.montant_total = 0 and c.confirmee_le >= p_debut and c.confirmee_le < p_fin
     group by c.simulee, c.devise
    union all
    select case when c.simulee then 'paiements_simules_en_attente' else 'paiements_en_attente' end, c.devise,
           count(*), sum(c.montant_total)
      from commandes c where c.statut = 'en_attente'
     group by c.simulee, c.devise
    union all
    select 'abonnements_actifs', null, count(*), null
      from abonnements_recruteurs a where a.debut <= now() and a.fin > now()
    union all
    select 'abonnements_expirant_7j', null, count(*), null
      from abonnements_recruteurs a where a.fin > now() and a.fin <= now() + interval '7 days'
    union all
    select case when t.simulee then 'anomalies_paiement_simulees' else 'anomalies_paiement' end, null, count(*), null
      from anomalies_paiement x join transactions t on t.id = x.transaction_id
     where x.created_at >= p_debut and x.created_at < p_fin
     group by t.simulee
    -- Avoirs (DT-021) : émis et consommés sur la période, encours (dette envers les clients) à date.
    union all
    select case when a.simulee then 'avoirs_simules_emis' else 'avoirs_emis' end, a.devise, count(*), sum(a.montant)
      from avoirs a where a.created_at >= p_debut and a.created_at < p_fin
     group by a.simulee, a.devise
    union all
    -- Utilisé = déduit d'une commande payée (sur la période de confirmation) ; expiré = sur la période.
    select case when a.simulee then 'avoirs_simules_utilises' else 'avoirs_utilises' end,
           a.devise, count(*), sum(m.montant)
      from avoirs_mouvements m join avoirs a on a.id = m.avoir_id join commandes c on c.id = m.commande_id
     where m.nature = 'utilisation' and c.statut = 'reussi'
       and c.confirmee_le >= p_debut and c.confirmee_le < p_fin
       and not exists (select 1 from reservations_avoirs_liberees l where l.commande_id = m.commande_id)
     group by a.simulee, a.devise
    union all
    select case when a.simulee then 'avoirs_simules_expires' else 'avoirs_expires' end,
           a.devise, count(*), sum(m.montant)
      from avoirs_mouvements m join avoirs a on a.id = m.avoir_id
     where m.nature = 'expiration' and m.created_at >= p_debut and m.created_at < p_fin
     group by a.simulee, a.devise
    union all
    -- Réservé (à date) = retenu par une commande encore en attente, ni payée ni libérée (F3, DT-049).
    select case when a.simulee then 'avoirs_simules_reserves' else 'avoirs_reserves' end,
           a.devise, count(*), sum(m.montant)
      from avoirs_mouvements m join avoirs a on a.id = m.avoir_id join commandes c on c.id = m.commande_id
     where m.nature = 'utilisation' and c.statut = 'en_attente' and a.expire_le > now()
       and not exists (select 1 from reservations_avoirs_liberees l where l.commande_id = m.commande_id)
     group by a.simulee, a.devise
    union all
    select case when a.simulee then 'avoirs_simules_en_cours' else 'avoirs_en_cours' end, a.devise, count(*), sum(s.solde)
      from avoirs a cross join lateral (select fn_solde_avoir(a.id) as solde) s
     where a.expire_le > now() and s.solde > 0
     group by a.simulee, a.devise;
end;
$$;
