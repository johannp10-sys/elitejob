-- ============================================================================
-- Elite Job — Identité déclarée à l'inscription, confirmée au niveau 1 (DT-015)
-- ============================================================================
-- L'inscription recueille : nom, prénoms, date et lieu de naissance, nationalité,
-- pays de résidence (déjà présent : pays_residence_declare), téléphone (déjà
-- présent), numéro WhatsApp (peut être identique au téléphone) et email (déjà
-- présent). L'inscription est validée par la confirmation de l'email
-- (email_verifie, déjà présent). Le niveau 1 confirme ensuite le téléphone
-- (telephone_verifie, déjà présent) et l'identité (nom, prénoms, date et lieu de
-- naissance, nationalité) à partir de la CNI ou du passeport.
--
-- NOT NULL sans valeur par défaut : possible car la table candidats est vide
-- (aucune donnée à ce jour). Si elle contenait des lignes, l'ajout échouerait.
-- Pas de liste de pays en dur sur la nationalité (DT-011).

alter table candidats
  add column nom            text not null,
  add column prenoms        text not null,
  add column date_naissance date not null,
  add column lieu_naissance text not null,
  add column nationalite    text not null,
  add column numero_whatsapp text not null,
  -- Listes de choix à l'inscription. Valeurs neutres (l'affichage s'accorde
  -- avec le genre : « Mariée » / « Marié »).
  add column genre           text not null,
  add column statut_matrimonial text not null,
  -- Nom d'épouse (optionnel), tel que porté par la CNI ou le passeport ; sert à
  -- reconnaître un nom légitime sur le CV (« Mme Kaboré née Ouedraogo »).
  add column nom_epouse      text;

alter table candidats
  add constraint chk_candidats_identite_non_vide check (
    btrim(nom) <> '' and btrim(prenoms) <> ''
    and btrim(lieu_naissance) <> '' and btrim(nationalite) <> ''
  ),
  add constraint chk_candidats_date_naissance check (date_naissance >= date '1900-01-01'),
  -- Nationalité : code pays ISO 3166-1 alpha-2 (ex. CI, SN, BF), choisi dans une
  -- liste à l'inscription. Seul le FORMAT est contrôlé : aucune liste de pays en
  -- dur (DT-011), pour pouvoir étendre à d'autres pays sans migration.
  add constraint chk_candidats_nationalite_code check (nationalite ~ '^[A-Z]{2}$'),
  add constraint chk_candidats_genre check (genre in ('feminin', 'masculin')),
  add constraint chk_candidats_statut_matrimonial check (
    statut_matrimonial in ('celibataire', 'marie', 'veuf', 'divorce')
  ),
  -- Un nom d'épouse n'a de sens que pour une femme qui n'est pas célibataire.
  add constraint chk_candidats_nom_epouse check (
    nom_epouse is null
    or (btrim(nom_epouse) <> '' and genre = 'feminin' and statut_matrimonial <> 'celibataire')
  ),
  -- E.164 : "+" puis 8 à 15 chiffres, premier chiffre non nul (BACKEND_SPEC §2 :
  -- format E.164 obligatoire pour le téléphone ; même règle pour WhatsApp).
  add constraint chk_candidats_telephone_e164 check (telephone ~ '^\+[1-9][0-9]{7,14}$'),
  add constraint chk_candidats_whatsapp_e164 check (numero_whatsapp ~ '^\+[1-9][0-9]{7,14}$');

-- ----------------------------------------------------------------------------
-- Verrou d'identité : une fois le niveau 1 validé (identité confirmée par la CNI
-- ou le passeport), nom, prénoms, date et lieu de naissance, nationalité, genre
-- et nom d'épouse ne sont plus modifiables. Sans cela, un candidat pourrait
-- changer son identité après coup pour la faire coïncider avec le casier ou le
-- CV d'un tiers (DT-014). Même principe que fn_lock_tariff_country. Le statut
-- matrimonial (peut changer dans la vie), le numéro WhatsApp, le téléphone et
-- l'email restent modifiables ; les deux derniers sont soumis à une nouvelle
-- vérification gratuite (trigger fn_reverifier_contact_candidat plus bas).
-- ----------------------------------------------------------------------------

create or replace function fn_lock_identite_candidat()
returns trigger
language plpgsql as $$
begin
  if (
    new.nom is distinct from old.nom
    or new.prenoms is distinct from old.prenoms
    or new.date_naissance is distinct from old.date_naissance
    or new.lieu_naissance is distinct from old.lieu_naissance
    or new.nationalite is distinct from old.nationalite
    or new.genre is distinct from old.genre
    or new.nom_epouse is distinct from old.nom_epouse
  ) and exists (
    select 1 from certifications_niveaux
    where candidat_id = old.id and niveau = 1 and statut = 'valide'
  ) then
    raise exception 'Identité figée : le niveau 1 est validé, nom, prénoms, date et lieu de naissance, nationalité, genre et nom d''épouse ne sont plus modifiables';
  end if;
  return new;
end;
$$;

create trigger trg_candidats_lock_identite
  before update of nom, prenoms, date_naissance, lieu_naissance, nationalite, genre, nom_epouse on candidats
  for each row execute function fn_lock_identite_candidat();

-- ----------------------------------------------------------------------------
-- Changement de contact (téléphone, email, WhatsApp) — décision du fondateur,
-- DT-015 : TOUTE modification de contact déclenche une re-vérification, GRATUITE.
-- Un code (ou lien) est envoyé au NOUVEAU contact ; tant qu'il n'est pas vérifié,
-- l'ANCIEN contact reste en place et la modification ne prend pas effet.
--
-- On enregistre donc dans verifications_contact le contact visé (cible) et la
-- date de vérification ; la modification de candidats n'est acceptée que si ce
-- nouveau contact précis a été vérifié, et une vérification ne sert qu'une fois
-- (applique_le) : revenir à un ancien numéro exige un nouveau code.
-- ----------------------------------------------------------------------------

alter table verifications_contact drop constraint verifications_contact_canal_check;
alter table verifications_contact add constraint verifications_contact_canal_check
  check (canal in ('telephone', 'email', 'whatsapp'));

-- NOT NULL sans défaut : possible car verifications_contact est vide.
alter table verifications_contact
  add column cible       text not null,   -- le contact que ce code/lien permet de vérifier
  add column verifie_le  timestamptz,     -- renseigné quand le code/lien a été confirmé
  add column applique_le timestamptz;     -- renseigné quand le changement a été appliqué

create or replace function fn_appliquer_changement_contact()
returns trigger
language plpgsql as $$
declare
  v_id uuid;
begin
  if new.telephone is distinct from old.telephone then
    select id into v_id from verifications_contact
      where candidat_id = old.id and canal = 'telephone' and cible = new.telephone
        and verifie_le is not null and applique_le is null
      order by verifie_le desc limit 1;
    if v_id is null then
      raise exception 'Changement de téléphone refusé : le nouveau numéro n''a pas été vérifié (l''ancien reste en place)';
    end if;
    update verifications_contact set applique_le = now() where id = v_id;
    new.telephone_verifie := true;
  end if;

  if new.email is distinct from old.email then
    select id into v_id from verifications_contact
      where candidat_id = old.id and canal = 'email' and cible = new.email
        and verifie_le is not null and applique_le is null
      order by verifie_le desc limit 1;
    if v_id is null then
      raise exception 'Changement d''email refusé : le nouvel email n''a pas été vérifié (l''ancien reste en place)';
    end if;
    update verifications_contact set applique_le = now() where id = v_id;
    new.email_verifie := true;
  end if;

  if new.numero_whatsapp is distinct from old.numero_whatsapp then
    -- Hypothèse à confirmer : un WhatsApp identique au téléphone déjà vérifié n'exige
    -- pas de nouveau code (le numéro a déjà été vérifié).
    if not (new.numero_whatsapp = new.telephone and new.telephone_verifie) then
      select id into v_id from verifications_contact
        where candidat_id = old.id and canal = 'whatsapp' and cible = new.numero_whatsapp
          and verifie_le is not null and applique_le is null
        order by verifie_le desc limit 1;
      if v_id is null then
        raise exception 'Changement de WhatsApp refusé : le nouveau numéro n''a pas été vérifié (l''ancien reste en place)';
      end if;
      update verifications_contact set applique_le = now() where id = v_id;
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_candidats_changement_contact
  before update of telephone, email, numero_whatsapp on candidats
  for each row execute function fn_appliquer_changement_contact();
