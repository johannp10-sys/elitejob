-- ============================================================================
-- Elite Job — Équipe de la plateforme : un super-administrateur (le fondateur) crée
-- des comptes utilisateur et leur affecte des droits (décision du 21/10/2026, Q-005).
-- ============================================================================
-- - Un seul super-administrateur ; lui seul crée des comptes, affecte ou retire des droits,
--   désactive un compte. Il ne peut pas être désactivé ni perdre ses droits.
-- - Un membre de l'équipe n'a que les droits qui lui sont affectés (liste fermée).
-- - Les modifications de prix prennent effet immédiatement (aucun mécanisme de date d'effet)
--   et sont tracées dans historique_prix avec l'identifiant de l'acteur.
-- - Les droits sont vérifiés dans la base (fonctions fn_admin_*), appelées par l'Agent #21 ;
--   RLS sans policy : seule la clé service_role y accède.
-- - L'authentification (Supabase Auth, double authentification) se branche sur
--   utilisateurs_plateforme.auth_user_id : non traité ici.

create table droits_plateforme (
  code        text primary key,
  description text not null
);

insert into droits_plateforme (code, description) values
  ('prix.lire',        'Consulter la grille tarifaire et l''analyse multi-CV'),
  ('prix.modifier',    'Modifier les prix, quotas et nombres d''utilisateurs de la grille'),
  ('historique.lire',  'Consulter l''historique des modifications de prix et le journal d''administration')
on conflict (code) do update set description = excluded.description;

create table utilisateurs_plateforme (
  id            uuid primary key default gen_random_uuid(),
  auth_user_id  uuid unique,
  email         text not null unique,
  nom           text not null check (length(trim(nom)) > 0),
  super_admin   boolean not null default false,
  actif         boolean not null default true,
  cree_par      uuid references utilisateurs_plateforme(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- le super-administrateur ne peut jamais être désactivé
  constraint chk_super_admin_actif check (not super_admin or actif)
);

-- Un seul super-administrateur.
create unique index uq_un_seul_super_admin on utilisateurs_plateforme (super_admin) where super_admin;

create trigger trg_utilisateurs_plateforme_updated_at
  before update on utilisateurs_plateforme
  for each row execute function fn_set_updated_at();

create table utilisateurs_droits (
  utilisateur_id uuid not null references utilisateurs_plateforme(id) on delete cascade,
  droit_code     text not null references droits_plateforme(code),
  accorde_par    uuid not null references utilisateurs_plateforme(id),
  accorde_le     timestamptz not null default now(),
  primary key (utilisateur_id, droit_code)
);

-- Journal de toutes les actions d'administration (qui, quoi, sur qui, quand).
create table journal_admin (
  id          uuid primary key default gen_random_uuid(),
  acteur_id   uuid not null references utilisateurs_plateforme(id),
  action      text not null,
  cible_id    uuid references utilisateurs_plateforme(id),
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

alter table droits_plateforme       enable row level security;
alter table utilisateurs_plateforme enable row level security;
alter table utilisateurs_droits     enable row level security;
alter table journal_admin           enable row level security;

-- ----------------------------------------------------------------------------
-- Vérification des droits
-- ----------------------------------------------------------------------------

create or replace function fn_a_droit(p_acteur uuid, p_droit text)
returns boolean
language sql stable as $$
  select exists (
    select 1 from utilisateurs_plateforme u
     where u.id = p_acteur and u.actif
       and (u.super_admin
            or exists (select 1 from utilisateurs_droits d
                        where d.utilisateur_id = u.id and d.droit_code = p_droit))
  );
$$;

create or replace function fn_exiger_super_admin(p_acteur uuid)
returns void
language plpgsql stable as $$
begin
  if not exists (select 1 from utilisateurs_plateforme where id = p_acteur and super_admin and actif) then
    raise exception 'Action réservée au super-administrateur';
  end if;
end;
$$;

create or replace function fn_exiger_droit(p_acteur uuid, p_droit text)
returns void
language plpgsql stable as $$
begin
  if not fn_a_droit(p_acteur, p_droit) then
    raise exception 'Droit % requis', p_droit;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- Premier super-administrateur : possible une seule fois (aucun n'existe encore).
-- ----------------------------------------------------------------------------

create or replace function fn_creer_super_admin(p_email text, p_nom text)
returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  if exists (select 1 from utilisateurs_plateforme where super_admin) then
    raise exception 'Un super-administrateur existe déjà';
  end if;
  insert into utilisateurs_plateforme (email, nom, super_admin) values (lower(trim(p_email)), p_nom, true)
    returning id into v_id;
  insert into journal_admin (acteur_id, action, cible_id) values (v_id, 'super_admin_cree', v_id);
  return v_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- Gestion de l'équipe (super-administrateur uniquement)
-- ----------------------------------------------------------------------------

create or replace function fn_admin_creer_utilisateur(p_acteur uuid, p_email text, p_nom text, p_droits text[])
returns uuid
language plpgsql as $$
declare
  v_id uuid;
  v_droit text;
begin
  perform fn_exiger_super_admin(p_acteur);
  insert into utilisateurs_plateforme (email, nom, cree_par) values (lower(trim(p_email)), p_nom, p_acteur)
    returning id into v_id;
  foreach v_droit in array coalesce(p_droits, '{}') loop
    insert into utilisateurs_droits (utilisateur_id, droit_code, accorde_par) values (v_id, v_droit, p_acteur);
  end loop;
  insert into journal_admin (acteur_id, action, cible_id, detail)
    values (p_acteur, 'utilisateur_cree', v_id, jsonb_build_object('email', lower(trim(p_email)), 'droits', coalesce(p_droits, '{}')));
  return v_id;
end;
$$;

-- Remplace l'ensemble des droits d'un membre de l'équipe (pas du super-administrateur).
create or replace function fn_admin_definir_droits(p_acteur uuid, p_cible uuid, p_droits text[])
returns void
language plpgsql as $$
declare v_droit text;
begin
  perform fn_exiger_super_admin(p_acteur);
  if exists (select 1 from utilisateurs_plateforme where id = p_cible and super_admin) then
    raise exception 'Les droits du super-administrateur ne sont pas modifiables';
  end if;
  if not exists (select 1 from utilisateurs_plateforme where id = p_cible) then
    raise exception 'Utilisateur inconnu';
  end if;
  delete from utilisateurs_droits where utilisateur_id = p_cible;
  foreach v_droit in array coalesce(p_droits, '{}') loop
    insert into utilisateurs_droits (utilisateur_id, droit_code, accorde_par) values (p_cible, v_droit, p_acteur);
  end loop;
  insert into journal_admin (acteur_id, action, cible_id, detail)
    values (p_acteur, 'droits_modifies', p_cible, jsonb_build_object('droits', coalesce(p_droits, '{}')));
end;
$$;

-- Désactivation (jamais de suppression : traçabilité). Le super-administrateur reste actif.
create or replace function fn_admin_changer_statut_utilisateur(p_acteur uuid, p_cible uuid, p_actif boolean)
returns void
language plpgsql as $$
begin
  perform fn_exiger_super_admin(p_acteur);
  if exists (select 1 from utilisateurs_plateforme where id = p_cible and super_admin) then
    raise exception 'Le super-administrateur ne peut pas être désactivé';
  end if;
  update utilisateurs_plateforme set actif = p_actif where id = p_cible;
  if not found then
    raise exception 'Utilisateur inconnu';
  end if;
  insert into journal_admin (acteur_id, action, cible_id, detail)
    values (p_acteur, case when p_actif then 'utilisateur_reactive' else 'utilisateur_desactive' end, p_cible, '{}'::jsonb);
end;
$$;

-- ----------------------------------------------------------------------------
-- Modification des prix : effet immédiat, tracé dans historique_prix (modifie_par = acteur).
-- app.admin_id est posé pour la durée de la transaction de la fonction.
-- ----------------------------------------------------------------------------

create or replace function fn_admin_modifier_prix(p_acteur uuid, p_produit text, p_palier_pays text, p_prix numeric)
returns void
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'prix.modifier');
  perform set_config('app.admin_id', p_acteur::text, true);
  update grille_tarifaire set prix = p_prix where produit = p_produit and palier_pays = p_palier_pays;
  if not found then
    raise exception 'Produit % / palier % introuvable dans la grille', p_produit, p_palier_pays;
  end if;
  insert into journal_admin (acteur_id, action, detail)
    values (p_acteur, 'prix_modifie', jsonb_build_object('produit', p_produit, 'palier_pays', p_palier_pays, 'prix', p_prix));
end;
$$;

create or replace function fn_admin_modifier_tranche_analyse(p_acteur uuid, p_min_cv integer, p_prix_par_cv numeric)
returns void
language plpgsql as $$
begin
  perform fn_exiger_droit(p_acteur, 'prix.modifier');
  perform set_config('app.admin_id', p_acteur::text, true);
  update grille_analyse_multi_cv set prix_par_cv = p_prix_par_cv where min_cv = p_min_cv;
  if not found then
    raise exception 'Tranche % introuvable', p_min_cv;
  end if;
  insert into journal_admin (acteur_id, action, detail)
    values (p_acteur, 'tranche_analyse_modifiee', jsonb_build_object('min_cv', p_min_cv, 'prix_par_cv', p_prix_par_cv));
end;
$$;

-- Lecture de l'historique : droit historique.lire.
create or replace function fn_admin_lire_historique(p_acteur uuid, p_limite integer default 100)
returns setof historique_prix
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'historique.lire');
  return query select * from historique_prix order by modifie_le desc limit greatest(p_limite, 1);
end;
$$;
