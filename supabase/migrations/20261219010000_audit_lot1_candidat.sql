-- ============================================================================
-- Corrections de l'audit du 19/12/2026, lot 1 « Candidat » (DT-046) — PROPOSITION DE
-- SCHÉMA, à relire par le fondateur avant `supabase db push`.
--
-- E1. Texte des CGU publié avec sa version : la console garde le texte collé (empreinte
--     SHA-256 recalculée et contrôlée par la base), une page publique le sert par version,
--     ou la version en vigueur par public et pays. Rien n'est servi pour un pays sans version.
-- C1. Connexion par code email : un code valable reçu sur l'adresse prouve l'adresse, le
--     compte candidat passe `email_verifie`. Le téléphone reste confirmé par SMS seulement.
-- C2. Déclarations du CV (études, expériences) rattachées à la version du CV lue, pour que
--     les niveaux 2 et 3 les comparent aux pièces, même déposées plus tard.
-- V1. Palier validé recalculé par la base après CHAQUE événement : niveau écrit, niveau
--     retiré, palier payé. Même règle partout : plus haut niveau validé sans trou, plafonné
--     au palier payé, rien sans palier payé. L'ordre paiement / pièces ne change plus rien.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- V1. Palier validé : une seule règle, appliquée par la base
-- ----------------------------------------------------------------------------

create or replace function fn_recalculer_palier_valide(p_candidat uuid)
returns text
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_paye text;
  v_actuel text;
  v_niveau smallint := 0;
  v_nouveau text;
begin
  select palier_paye, palier_valide_actuel into v_paye, v_actuel
    from candidats where id = p_candidat for update;
  if not found then
    return null;
  end if;
  -- Chaîne sans trou : un niveau suspendu, rejeté ou en attente arrête la chaîne.
  for i in 1..4 loop
    exit when not exists (select 1 from certifications_niveaux
                           where candidat_id = p_candidat and niveau = i and statut = 'valide');
    v_niveau := i;
  end loop;
  v_nouveau := case
    when v_niveau = 0 or v_paye is null then null
    when v_niveau >= fn_palier_rank(v_paye) then v_paye
    else (array['bronze', 'argent', 'or', 'diamant'])[v_niveau]
  end;
  if v_nouveau is distinct from v_actuel then
    update candidats set palier_valide_actuel = v_nouveau where id = p_candidat;
  end if;
  return v_nouveau;
end;
$$;

create or replace function fn_trg_recalcul_apres_niveau()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_recalculer_palier_valide(coalesce(new.candidat_id, old.candidat_id));
  return null;
end;
$$;

create trigger trg_recalcul_apres_niveau
  after insert or update of statut or delete on certifications_niveaux
  for each row execute function fn_trg_recalcul_apres_niveau();

create or replace function fn_trg_recalcul_apres_paiement()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_recalculer_palier_valide(new.id);
  return null;
end;
$$;

-- Le palier payé change à la confirmation du paiement (fn_activer_ligne, idempotente) :
-- le recalcul a lieu dans la même transaction que la fourniture.
create trigger trg_recalcul_apres_paiement
  after update of palier_paye on candidats
  for each row when (old.palier_paye is distinct from new.palier_paye)
  execute function fn_trg_recalcul_apres_paiement();

-- ----------------------------------------------------------------------------
-- C1. Adresse email confirmée par le code de connexion
-- ----------------------------------------------------------------------------

create or replace function fn_verifier_code_connexion(p_espace text, p_email text, p_empreinte text)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_compte uuid := fn_compte_par_email(p_espace, p_email);
  c codes_connexion%rowtype;
begin
  if v_compte is null then
    return null;
  end if;
  select * into c from codes_connexion
   where espace = p_espace and compte_id = v_compte and not consomme
     and expire_le > now() and tentatives < 5
   order by created_at desc limit 1
   for update;
  if not found then
    return null;
  end if;
  if c.empreinte = p_empreinte then
    update codes_connexion set consomme = true where id = c.id;
    -- Le code n'a été envoyé qu'à cette adresse : elle est donc confirmée (jamais le téléphone).
    if p_espace = 'candidat' then
      update candidats set email_verifie = true where id = v_compte and not email_verifie;
    end if;
    return v_compte;
  end if;
  update codes_connexion
     set tentatives = tentatives + 1, consomme = (tentatives + 1 >= 5)
   where id = c.id;
  return null;
end;
$$;

-- ----------------------------------------------------------------------------
-- C2. Déclarations du CV, par version de CV lue
-- ----------------------------------------------------------------------------
-- Écrites par l'Agent #8 (lecture « analyse-cv ») ; lues par l'Agent #23 pour les niveaux 2
-- et 3. `chemin_cv` est l'emplacement du CV dans l'espace privé des pièces : un nouveau CV
-- donne une nouvelle ligne, la plus récente fait foi. Aucune donnée d'identité ici.

create table declarations_cv (
  id           uuid primary key default gen_random_uuid(),
  candidat_id  uuid not null references candidats(id) on delete cascade,
  chemin_cv    text not null,
  diplomes     jsonb not null default '[]'::jsonb,
  experiences  jsonb not null default '[]'::jsonb,
  lu_le        timestamptz not null default now(),
  constraint uq_declarations_cv unique (candidat_id, chemin_cv),
  constraint chk_declarations_cv_listes check (jsonb_typeof(diplomes) = 'array' and jsonb_typeof(experiences) = 'array')
);

alter table declarations_cv enable row level security;
create index idx_declarations_cv_candidat on declarations_cv (candidat_id, lu_le desc);

create or replace function fn_enregistrer_declarations_cv(
  p_candidat uuid, p_chemin_cv text, p_diplomes jsonb, p_experiences jsonb
)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if p_chemin_cv is null or btrim(p_chemin_cv) = '' then
    raise exception 'Chemin du CV obligatoire';
  end if;
  insert into declarations_cv (candidat_id, chemin_cv, diplomes, experiences)
  values (p_candidat, p_chemin_cv, coalesce(p_diplomes, '[]'::jsonb), coalesce(p_experiences, '[]'::jsonb))
  on conflict (candidat_id, chemin_cv) do update
     set diplomes = excluded.diplomes, experiences = excluded.experiences, lu_le = now()
  returning id into v_id;
  return v_id;
end;
$$;

-- Dernière lecture du CV : NULL si aucun CV n'a encore été lu (déclarations « indéterminées »).
create or replace function fn_dernieres_declarations_cv(p_candidat uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object('cheminCv', d.chemin_cv, 'diplomes', d.diplomes,
                            'experiences', d.experiences, 'luLe', d.lu_le)
    from declarations_cv d
   where d.candidat_id = p_candidat
   order by d.lu_le desc
   limit 1;
$$;

-- ----------------------------------------------------------------------------
-- E1. Texte des CGU publié avec sa version
-- ----------------------------------------------------------------------------
-- Ajout seul : le texte d'une version publiée ne change jamais. Son empreinte doit être
-- celle que la version a enregistrée (preuve de ce qui a été accepté).

create table textes_cgu (
  version_id  uuid primary key references versions_cgu(id),
  texte       text not null,
  created_at  timestamptz not null default now(),
  constraint chk_textes_cgu_longueur check (char_length(texte) between 1 and 200000)
);

alter table textes_cgu enable row level security;

create or replace function fn_controler_texte_cgu()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_empreinte text;
begin
  select empreinte_texte into v_empreinte from versions_cgu where id = new.version_id;
  if v_empreinte is distinct from encode(sha256(convert_to(new.texte, 'UTF8')), 'hex') then
    raise exception 'Texte des CGU différent de la version enregistrée';
  end if;
  return new;
end;
$$;

create trigger trg_controle_texte_cgu before insert on textes_cgu
  for each row execute function fn_controler_texte_cgu();
create trigger trg_immuable_textes_cgu before update or delete on textes_cgu
  for each row execute function fn_immuable();
create trigger trg_truncate_textes_cgu before truncate on textes_cgu
  for each statement execute function fn_immuable();

-- Publication depuis la console : la version et son texte, ensemble ou rien.
create or replace function fn_admin_publier_cgu_avec_texte(
  p_acteur uuid, p_public text, p_pays text, p_version text,
  p_texte text, p_clause_ia boolean, p_en_vigueur_le timestamptz
)
returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if p_texte is null or btrim(p_texte) = '' then
    raise exception 'Texte des CGU obligatoire';
  end if;
  v_id := fn_admin_publier_version_cgu(p_acteur, p_public, p_pays, p_version,
                                       encode(sha256(convert_to(p_texte, 'UTF8')), 'hex'),
                                       p_clause_ia, p_en_vigueur_le);
  insert into textes_cgu (version_id, texte) values (v_id, p_texte);
  return v_id;
end;
$$;

-- Lecture publique d'une version précise (lien donné à l'inscription).
create or replace function fn_texte_cgu(p_version uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object('id', v.id, 'public', v.public, 'pays', v.pays, 'version', v.version,
                            'enVigueurLe', v.en_vigueur_le, 'texte', t.texte)
    from versions_cgu v join textes_cgu t on t.version_id = v.id
   where v.id = p_version;
$$;

-- Lecture publique de la version en vigueur (pied de page, par public et pays).
create or replace function fn_texte_cgu_en_vigueur(p_public text, p_pays text)
returns jsonb
language sql stable
set search_path = public, pg_temp as $$
  select fn_texte_cgu(v.id) from fn_version_cgu_en_vigueur(p_public, p_pays) v where v.id is not null;
$$;

-- Liste de la console : indique si le texte de chaque version est publié.
create or replace function fn_admin_lister_versions_cgu(p_acteur uuid)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_droit(p_acteur, 'cgu.publier');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', v.id, 'public', v.public, 'pays', v.pays, 'version', v.version,
             'clauseIa', v.clause_analyse_ia, 'enVigueurLe', v.en_vigueur_le, 'empreinte', v.empreinte_texte,
             'textePublie', exists (select 1 from textes_cgu t where t.version_id = v.id),
             'publieePar', u.nom)
           order by v.en_vigueur_le desc)
      from versions_cgu v join utilisateurs_plateforme u on u.id = v.publiee_par
  ), '[]'::jsonb);
end;
$$;
