-- ============================================================================
-- Décisions du fondateur du 20/12/2026 sur l'audit du 19/12/2026 (DT-053).
--
-- R1 : la certification d'entreprise se paie AVANT la vérification, au tarif du pays déclaré à
--      l'inscription : on certifie ce qui est déclaré et on paie le processus, pas son résultat
--      (aucun remboursement ; nouveaux envois des pièces sans nouveau paiement).
--      → fn_creer_compte_recruteur fige le pays tarifaire déclaré ; fn_ouvrir_demande_certification
--        refuse une vérification non payée. L'Agent #6 exige un RCCM du pays déclaré.
-- R3 : un abonnement ne révèle que les candidats qui résident dans son pays (décision du
--      26/09/2026 : portée = pays de résidence déclaré par le candidat), pendant sa période.
--      Hors pays : révélation payante à l'unité, comme hors quota.
-- Base sans données clients : aucune entreprise existante à reprendre.
-- ============================================================================

-- R1 — pays tarifaire figé à l'inscription.
create or replace function fn_creer_compte_recruteur(
  p_entreprise jsonb, p_recruteur jsonb, p_version_cgu uuid, p_adresse_ip inet, p_appareil text
)
returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_pays       text := nullif(upper(btrim(p_entreprise->>'pays')), '');
  v_nom_ent    text := nullif(btrim(p_entreprise->>'nom'), '');
  v_email      text := lower(btrim(p_recruteur->>'email'));
  v_vigueur    uuid;
  v_entreprise uuid;
  v_recruteur  uuid;
begin
  if v_pays is null or not exists (select 1 from pays where code = v_pays) then
    raise exception 'Pays de l''entreprise inconnu';
  end if;
  if v_nom_ent is null or length(v_nom_ent) > 200 then
    raise exception 'Nom de l''entreprise obligatoire (200 caractères au plus)';
  end if;
  v_vigueur := (fn_version_cgu_en_vigueur('recruteur', v_pays)).id;
  if p_version_cgu is null or v_vigueur is null or p_version_cgu <> v_vigueur then
    raise exception 'Le recruteur doit accepter la version des CGU en vigueur pour son pays';
  end if;
  if p_adresse_ip is null then
    raise exception 'Adresse IP obligatoire pour enregistrer l''acceptation des CGU';
  end if;
  if exists (select 1 from comptes_recruteurs where email = v_email) then
    raise exception 'Un compte recruteur existe déjà avec cette adresse email';
  end if;

  -- DT-053 : on certifie ce qui est déclaré ; le pays tarifaire est celui déclaré à l'inscription
  -- (facture de la certification avant la vérification ; #6 exige un RCCM de ce pays).
  insert into entreprises (nom, tariff_country) values (v_nom_ent, v_pays) returning id into v_entreprise;

  insert into comptes_recruteurs (entreprise_id, email, nom, prenoms, telephone, fonction)
  values (
    v_entreprise, v_email, btrim(p_recruteur->>'nom'), btrim(p_recruteur->>'prenoms'),
    nullif(btrim(p_recruteur->>'telephone'), ''), nullif(btrim(p_recruteur->>'fonction'), '')
  ) returning id into v_recruteur;

  insert into acceptations_cgu (compte_recruteur_id, version_id, adresse_ip, appareil)
  values (v_recruteur, p_version_cgu, p_adresse_ip, left(p_appareil, 300));

  return jsonb_build_object('recruteurId', v_recruteur, 'entrepriseId', v_entreprise);
end;
$$;

-- R1 — vérification ouverte seulement après paiement de la certification (une fois pour toutes).
create or replace function fn_certification_entreprise_payee(p_entreprise uuid)
returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select exists (select 1 from transactions
                  where entreprise_id = p_entreprise and produit = 'certif_entreprise' and statut = 'reussi' and not simulee)
$$;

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
  if not fn_certification_entreprise_payee(p_entreprise) then
    raise exception 'Certification de l''entreprise non réglée : payez-la avant d''envoyer vos pièces';
  end if;
  insert into demandes_certification_entreprise (entreprise_id, recruteur_id, statut, chemin_rccm, chemin_ifu)
  values (p_entreprise, p_recruteur, 'en_cours', p_chemin_rccm, p_chemin_ifu)
  returning id into v_id;
  return v_id;
end;
$$;

-- R3 — révélation par abonnement limitée au pays de résidence du candidat.
create or replace function fn_reveler_profil_quota(p_entreprise uuid, p_candidat uuid)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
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
$$;
