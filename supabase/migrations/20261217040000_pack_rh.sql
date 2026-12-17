-- Pack RH (Agents #26a et #26b, DT-030, 17/12/2026). PROPOSITION de schéma, à relire par le
-- fondateur avant tout envoi.
--
-- #26b, simulation d'entretien payante : une session par fourniture de service
-- « simulation_entretien » payée (ou offerte). Les questions sont générées au départ, le candidat
-- répond une à une, puis l'évaluation clôt la session. Une session terminée n'est plus modifiable ;
-- elle reste supprimable (purge des données du candidat).
--
-- #26a, conseils d'entretien gratuits : aucune table (rien n'est conservé), une route IA Flash.

create table simulations_entretien (
  id             uuid primary key default gen_random_uuid(),
  candidat_id    uuid not null references candidats(id),
  fourniture_id  uuid not null unique references fournitures_service(id),
  -- Offre supprimée après sa date limite (purge DT-007) : le lien est effacé, la session reste.
  offre_id       uuid references offres(id) on delete set null,
  poste          text not null check (length(poste) between 2 and 200),
  questions      jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 3 and 12),
  reponses       jsonb not null default '[]'::jsonb check (jsonb_typeof(reponses) = 'array'),
  evaluation     jsonb,
  statut         text not null default 'en_cours' check (statut in ('en_cours', 'terminee')),
  created_at     timestamptz not null default now(),
  terminee_le    timestamptz,
  constraint chk_simulation_terminee check ((statut = 'terminee') = (evaluation is not null and terminee_le is not null)),
  constraint chk_simulation_reponses check (jsonb_array_length(reponses) <= jsonb_array_length(questions))
);

create index idx_simulations_entretien_candidat on simulations_entretien (candidat_id, created_at desc);

alter table simulations_entretien enable row level security;

create or replace function fn_check_simulation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare f fournitures_service%rowtype;
begin
  if tg_op = 'UPDATE' then
    -- Effacement du lien vers une offre supprimée par la purge (DT-007), seul changement permis
    -- sur une session terminée.
    if new.offre_id is null and old.offre_id is not null
       and new.candidat_id = old.candidat_id and new.fourniture_id = old.fourniture_id
       and new.poste = old.poste and new.questions = old.questions and new.reponses = old.reponses
       and new.evaluation is not distinct from old.evaluation and new.statut = old.statut
       and new.terminee_le is not distinct from old.terminee_le then
      return new;
    end if;
    if old.statut = 'terminee' then
      raise exception 'Simulation terminée : plus de modification possible';
    end if;
    if new.candidat_id <> old.candidat_id or new.fourniture_id <> old.fourniture_id
       or new.questions <> old.questions or new.poste <> old.poste
       or new.offre_id is distinct from old.offre_id then
      raise exception 'Simulation : seules les réponses et l''évaluation se complètent';
    end if;
    return new;
  end if;
  select * into f from fournitures_service where id = new.fourniture_id;
  if f.candidat_id is distinct from new.candidat_id then
    raise exception 'Simulation refusée : la fourniture n''appartient pas à ce candidat';
  end if;
  if f.produit is distinct from 'simulation_entretien' then
    raise exception 'Simulation refusée : la fourniture concerne le produit %', f.produit;
  end if;
  return new;
end;
$$;

create trigger trg_check_simulation before insert or update on simulations_entretien
  for each row execute function fn_check_simulation();

insert into routes_ia (tache, difficulte, avec_image, modele_principal, modele_escalade, max_jetons_sortie, delai_ms) values
  ('conseils-entretien', 'simple', false, 'deepseek-flash', null, 1200, 60000)
on conflict (tache) do nothing;

-- Ajout d'une réponse, atomique : verrou sur la session, candidat propriétaire, session en cours,
-- pas plus de réponses que de questions. Rend le nombre de réponses enregistrées. (Droits : ceux
-- par défaut posés par 20260926050000, réservés au backend.)
create or replace function fn_ajouter_reponse_simulation(p_simulation uuid, p_candidat uuid, p_reponse text)
returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare s simulations_entretien%rowtype;
begin
  select * into s from simulations_entretien where id = p_simulation for update;
  if not found or s.candidat_id <> p_candidat then
    raise exception 'Simulation introuvable pour ce candidat';
  end if;
  if s.statut <> 'en_cours' then
    raise exception 'Simulation terminée : plus de réponse possible';
  end if;
  if jsonb_array_length(s.reponses) >= jsonb_array_length(s.questions) then
    raise exception 'Toutes les questions ont déjà une réponse';
  end if;
  if length(trim(coalesce(p_reponse, ''))) = 0 or length(p_reponse) > 4000 then
    raise exception 'Réponse vide ou trop longue (4 000 caractères au plus)';
  end if;
  update simulations_entretien
     set reponses = reponses || jsonb_build_array(jsonb_build_object('reponse', trim(p_reponse), 'le', now()))
   where id = p_simulation;
  return jsonb_array_length(s.reponses) + 1;
end;
$$;

