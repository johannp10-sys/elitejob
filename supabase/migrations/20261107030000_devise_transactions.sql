-- ============================================================================
-- Elite Job — Lot 2 Finance, phase 3 : devise, quantité, simulation, agrégateur relié
-- ============================================================================
-- - Chaque transaction, relevé et versement porte sa devise ; celle d'une transaction vient
--   du pays et ne change jamais. Les montants ne s'additionnent jamais entre devises.
-- - `quantite` : nombre d'unités achetées (par exemple de CV analysés).
-- - `simulee` : vrai si la transaction passe par un agrégateur de démonstration ; calculé par
--   la base (jamais fourni par l'appelant). Les transactions simulées sont exclues des revenus réels.
-- - `agregateur` pointe vers la table des agrégateurs (plus de texte libre).
-- Les tables financières sont vides en production : aucune reprise de données.

-- ----------------------------------------------------------------------------
-- Transactions
-- ----------------------------------------------------------------------------

alter table transactions add column if not exists devise text check (devise ~ '^[A-Z]{3}$');
alter table transactions add column if not exists quantite integer not null default 1 check (quantite > 0);
alter table transactions add column if not exists simulee boolean not null default false;

update transactions t set devise = p.devise from pays p where p.code = t.pays and t.devise is null;

alter table transactions alter column pays set not null;
alter table transactions alter column devise set not null;

alter table transactions add constraint fk_transactions_agregateur
  foreign key (agregateur) references agregateurs(code);

-- La devise est dérivée du pays ; une devise fournie doit lui correspondre. `simulee` est calculée.
create or replace function fn_transactions_devise_simulee()
returns trigger
language plpgsql as $$
declare
  v_devise text;
  v_mode text;
begin
  select devise into v_devise from pays where code = new.pays;
  if v_devise is null then
    raise exception 'Pays inconnu pour la transaction : %', new.pays;
  end if;
  if new.devise is null then
    new.devise := v_devise;
  elsif new.devise <> v_devise then
    raise exception 'La devise % ne correspond pas à celle du pays % (%)', new.devise, new.pays, v_devise;
  end if;
  new.simulee := false;
  if new.agregateur is not null then
    select mode into v_mode from agregateurs where code = new.agregateur;
    new.simulee := coalesce(v_mode = 'demo', false);
  end if;
  return new;
end;
$$;

create trigger trg_transactions_devise_simulee
  before insert or update of pays, devise, agregateur, simulee on transactions
  for each row execute function fn_transactions_devise_simulee();

-- Garde : la devise et la quantité rejoignent les champs figés.
create or replace function fn_transactions_garde()
returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Une transaction ne peut pas être supprimée';
  end if;
  if new.id is distinct from old.id
     or new.created_at is distinct from old.created_at
     or new.montant_du is distinct from old.montant_du
     or new.type is distinct from old.type
     or new.candidat_id is distinct from old.candidat_id
     or new.entreprise_id is distinct from old.entreprise_id
     or new.pays is distinct from old.pays
     or new.devise is distinct from old.devise
     or new.quantite is distinct from old.quantite
     or new.produit is distinct from old.produit
     or new.palier_avant is distinct from old.palier_avant
     or new.palier_apres is distinct from old.palier_apres
     or (old.reference_paiement is not null and new.reference_paiement is distinct from old.reference_paiement)
     or (old.agregateur is not null and new.agregateur is distinct from old.agregateur)
     or (old.moyen_paiement is not null and new.moyen_paiement is distinct from old.moyen_paiement) then
    raise exception 'Les champs financiers d''une transaction ne sont pas modifiables';
  end if;
  if new.statut is distinct from old.statut and old.statut <> 'en_attente' then
    raise exception 'Le statut % est définitif', old.statut;
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- Relevés et versements : devise obligatoire, agrégateur relié
-- ----------------------------------------------------------------------------

alter table releves_agregateur add column if not exists devise text check (devise ~ '^[A-Z]{3}$');
alter table versements_agregateur add column if not exists devise text check (devise ~ '^[A-Z]{3}$');
update releves_agregateur set devise = 'XOF' where devise is null;
update versements_agregateur set devise = 'XOF' where devise is null;
alter table releves_agregateur alter column devise set not null;
alter table versements_agregateur alter column devise set not null;

alter table releves_agregateur add constraint fk_releves_agregateur
  foreign key (agregateur) references agregateurs(code);
alter table versements_agregateur add constraint fk_versements_agregateur
  foreign key (agregateur) references agregateurs(code);

create index if not exists idx_transactions_agregateur on transactions (agregateur);
create index if not exists idx_releves_agregateur on releves_agregateur (agregateur);
create index if not exists idx_versements_agregateur on versements_agregateur (agregateur);

-- ----------------------------------------------------------------------------
-- Rapprochement : un écart de devise est détecté ; transactions simulées exclues
-- ----------------------------------------------------------------------------

create or replace view v_ecarts_rapprochement with (security_invoker = true) as
select coalesce(t.agregateur, r.agregateur) as agregateur,
       coalesce(t.reference_paiement, r.reference_paiement) as reference_paiement,
       case
         when r.id is null then 'absent_agregateur'
         when t.id is null then 'absent_plateforme'
         when t.devise <> r.devise then 'devise_differente'
         when t.montant_du <> r.montant_brut then 'montant_different'
         else 'statut_different'
       end as type_ecart,
       t.statut as statut_plateforme, r.statut as statut_agregateur,
       t.montant_du as montant_plateforme, r.montant_brut as montant_agregateur
  from transactions t
  full join releves_agregateur r
    on r.agregateur = t.agregateur and r.reference_paiement = t.reference_paiement
 where (t.id is null and r.id is not null)
    or (r.id is null and t.id is not null and t.statut = 'reussi' and not t.simulee)
    or (t.id is not null and r.id is not null
        and (t.devise <> r.devise or t.montant_du <> r.montant_brut or t.statut <> r.statut));

-- Contrôle d'un versement : attendu (net des paiements réussis de la période, dans la devise du versement).
drop function if exists fn_admin_controle_versement(uuid, uuid);
create or replace function fn_admin_controle_versement(p_acteur uuid, p_versement uuid)
returns table (devise text, attendu numeric, verse numeric, ecart numeric)
language plpgsql stable as $$
begin
  perform fn_exiger_droit(p_acteur, 'finance.lire');
  if not exists (select 1 from versements_agregateur where id = p_versement) then
    raise exception 'Versement inconnu';
  end if;
  return query
    select v.devise, coalesce(sum(r.montant_net), 0), v.montant, v.montant - coalesce(sum(r.montant_net), 0)
      from versements_agregateur v
      left join releves_agregateur r
        on r.agregateur = v.agregateur and r.devise = v.devise and r.statut = 'reussi'
       and r.date_paiement >= v.periode_debut and r.date_paiement <= v.periode_fin
     where v.id = p_versement
     group by v.id, v.devise, v.montant;
end;
$$;

-- search_path fixe sur les fonctions fn_*.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'fn\_%' and p.prokind = 'f'
  loop
    execute format('alter function %s set search_path = public, pg_temp', r.sig);
  end loop;
end;
$$;
