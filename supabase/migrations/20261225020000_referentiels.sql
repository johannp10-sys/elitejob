-- ============================================================================
-- Elite Job — Lot T1 du Plan 2 du 25/12/2026 (DT-063) : listes de référence
-- ============================================================================
-- À RELIRE PAR LE FONDATEUR avant tout envoi. Aucune table existante n'est modifiée.
-- Le contenu des listes est dans la migration suivante (20261225030000).
--
-- 1. referentiel_niveaux_diplome : la grille des diplômes, un rang par niveau pour comparer.
-- 2. referentiel_termes : métiers, intitulés de diplômes, compétences, langues, permis,
--    certificats, spécialités et types d'expérience. Un code et un nom officiel par terme.
-- 3. referentiel_termes_noms : tous les noms qui désignent un terme (nom officiel compris).
--    Un nom ne désigne qu'un seul terme dans une liste.
-- 4. referentiel_metiers_secteurs, referentiel_metiers_cadres : les secteurs d'un métier et les
--    types d'expérience possibles (cabinet, entreprise, ONG…), avec la marque « expérience plus
--    riche » (règle du fondateur : travailler pour plusieurs clients enrichit l'expérience).
-- 5. fn_terme_reconnu, fn_diplome_reconnu, fn_rang_diplome : reconnaître un texte. Ce qui n'est
--    pas reconnu rend « rien », jamais une valeur devinée.
-- 6. Console : lire et modifier les listes, avec deux droits et le journal d'administration.
-- ============================================================================

insert into droits_plateforme (code, description) values
  ('referentiels.lire',     'Consulter les listes de référence (métiers, diplômes, compétences…)'),
  ('referentiels.modifier', 'Ajouter et modifier les listes de référence (métiers, diplômes, compétences…)')
on conflict (code) do nothing;

-- ----------------------------------------------------------------------------
-- Tables
-- ----------------------------------------------------------------------------

create table referentiel_niveaux_diplome (
  code     text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  rang     smallint not null unique check (rang > 0),
  libelle  text not null check (length(trim(libelle)) between 2 and 120),
  cite     smallint check (cite between 0 and 8)   -- équivalent international (CITE 2011), indicatif
);

create table referentiel_termes (
  liste       text not null check (liste in ('metier', 'diplome', 'specialite', 'competence', 'certificat',
                                             'langue', 'niveau_langue', 'permis', 'cadre')),
  code        text not null check (length(code) between 1 and 60 and code = lower(code) and code !~ '\s'),
  libelle     text not null check (length(trim(libelle)) between 1 and 120),
  ordre       integer not null default 0,
  actif       boolean not null default true,
  citp        text check (citp ~ '^[0-9]{3}$'),      -- métiers : groupe CITP-08, socle d'ESCO
  niveau      text references referentiel_niveaux_diplome(code),  -- diplômes ; vide = à faire préciser
  pays        text references pays(code),            -- diplômes propres à un pays
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (liste, code),
  constraint chk_terme_citp    check (citp is null or liste = 'metier'),
  constraint chk_terme_diplome check ((niveau is null and pays is null) or liste = 'diplome')
);

create index idx_referentiel_termes_niveau on referentiel_termes (niveau) where niveau is not null;
create index idx_referentiel_termes_pays on referentiel_termes (pays) where pays is not null;

create trigger trg_referentiel_termes_updated_at before update on referentiel_termes
  for each row execute function fn_set_updated_at();

-- Forme comparable d'un nom : minuscules, sans accents (même séparés, comme dans certains PDF), sans
-- ponctuation, sans « H/F », « (e) », « .e », « senior » ni « junior ». « + » et « # » sont gardés
-- (BAC+2, C++, C#) et « Bac + 2 » devient « bac+2 ».
create or replace function fn_normaliser_terme(t text)
returns text
language plpgsql immutable
set search_path = public, pg_temp as $$
declare v text := coalesce(fn_normaliser_texte(normalize(t, NFC)), '');
begin
  v := replace(replace(v, 'œ', 'oe'), 'æ', 'ae');
  v := regexp_replace(v, '\((e|s|es|ne|se|euse|rice|trice)\)', '', 'g');
  v := regexp_replace(v, '([a-z])[.·]e(s)?\M', '\1', 'g');
  v := regexp_replace(v, '\m(h ?[/-] ?f|f ?[/-] ?h|m ?/ ?f)\M', ' ', 'g');
  v := regexp_replace(v, '\s*\+\s*([0-9])', '+\1', 'g');
  v := regexp_replace(v, '[^a-z0-9+#]+', ' ', 'g');
  v := regexp_replace(v, '\m(senior|junior|confirmee?)\M', ' ', 'g');
  return fn_normaliser_texte(v);
end;
$$;

create table referentiel_termes_noms (
  liste      text not null,
  code       text not null,
  nom        text not null check (length(trim(nom)) between 1 and 120),
  nom_norm   text not null generated always as (coalesce(fn_normaliser_terme(nom), '')) stored check (nom_norm <> ''),
  primary key (liste, nom_norm),
  foreign key (liste, code) references referentiel_termes (liste, code)
);
create index idx_referentiel_termes_noms_terme on referentiel_termes_noms (liste, code);

create table referentiel_metiers_secteurs (
  liste         text not null generated always as ('metier') stored,
  metier        text not null,
  type_secteur  text not null generated always as ('secteur') stored,
  secteur       text not null,
  primary key (metier, secteur),
  foreign key (liste, metier) references referentiel_termes (liste, code),
  foreign key (type_secteur, secteur) references referentiel_offres (type, libelle)
);
create index idx_referentiel_metiers_secteurs_secteur on referentiel_metiers_secteurs (secteur);

create table referentiel_metiers_cadres (
  liste        text not null generated always as ('metier') stored,
  metier       text not null,
  liste_cadre  text not null generated always as ('cadre') stored,
  cadre        text not null,
  libelle      text check (length(trim(libelle)) between 1 and 120),  -- nom propre à ce métier (« Cabinet d'avocats »)
  plus_riche   boolean not null default false,
  ordre        integer not null default 0,
  primary key (metier, cadre),
  foreign key (liste, metier) references referentiel_termes (liste, code),
  foreign key (liste_cadre, cadre) references referentiel_termes (liste, code)
);
create index idx_referentiel_metiers_cadres_cadre on referentiel_metiers_cadres (cadre);

alter table referentiel_niveaux_diplome  enable row level security;
alter table referentiel_termes           enable row level security;
alter table referentiel_termes_noms      enable row level security;
alter table referentiel_metiers_secteurs enable row level security;
alter table referentiel_metiers_cadres   enable row level security;

-- ----------------------------------------------------------------------------
-- Noms : un nom ne désigne qu'un seul terme d'une liste
-- ----------------------------------------------------------------------------

create or replace function fn_ajouter_nom_terme(p_liste text, p_code text, p_nom text)
returns void
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_code text;
  v_norm text := fn_normaliser_terme(p_nom);
begin
  if v_norm is null then
    raise exception 'Nom illisible : « % »', left(p_nom, 80);
  end if;
  insert into referentiel_termes_noms (liste, code, nom) values (p_liste, p_code, trim(p_nom))
    on conflict (liste, nom_norm) do nothing;
  select n.code into v_code from referentiel_termes_noms n where n.liste = p_liste and n.nom_norm = v_norm;
  if v_code is distinct from p_code then
    raise exception '« % » désigne déjà « % »', left(trim(p_nom), 80),
      (select t.libelle from referentiel_termes t where t.liste = p_liste and t.code = v_code);
  end if;
end;
$$;

-- Le nom officiel est toujours reconnu.
create or replace function fn_termes_nom_officiel()
returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  perform fn_ajouter_nom_terme(new.liste, new.code, new.libelle);
  return new;
end;
$$;

create trigger trg_referentiel_termes_nom_officiel after insert or update of libelle on referentiel_termes
  for each row execute function fn_termes_nom_officiel();

-- ----------------------------------------------------------------------------
-- Reconnaître un texte
-- ----------------------------------------------------------------------------

-- Correspondance exacte (aux accents, majuscules et ponctuation près) : « Assistant comptable »
-- n'est pas « Comptable ».
create or replace function fn_terme_reconnu(p_liste text, p_texte text)
returns text
language sql stable
set search_path = public, pg_temp as $$
  select t.code
    from referentiel_termes_noms n
    join referentiel_termes t on t.liste = n.liste and t.code = n.code and t.actif
   where n.liste = p_liste and n.nom_norm = fn_normaliser_terme(p_texte)
$$;

-- Diplôme écrit dans un CV. Les intitulés connus sont cherchés en mots entiers ; un intitulé compris
-- dans un autre est écarté (« Brevet de technicien supérieur » = BTS, pas BT ; « Licence 1 » n'est pas
-- « Licence »). S'il en reste plusieurs, le niveau le plus élevé compte ; un intitulé « à faire
-- préciser » ne compte que s'il est seul. Une fiche désactivée n'est jamais remplacée par une autre.
-- « Licence de… » et « maîtrise de… » ne sont des diplômes que devant une spécialité connue
-- (« licence de droit », pas « licence de cariste » ni « maîtrise d'Excel »).
create or replace function fn_diplome_dans(p_texte_nettoye text)
returns text
language sql stable
set search_path = public, pg_temp as $$
  with texte as (
    select ' ' || p_texte_nettoye || ' ' as v
  ), trouves as (
    select t.code, t.actif, r.rang, n.nom_norm
      from texte x
      join referentiel_termes_noms n on n.liste = 'diplome' and position(' ' || n.nom_norm || ' ' in x.v) > 0
      join referentiel_termes t on t.liste = n.liste and t.code = n.code
      left join referentiel_niveaux_diplome r on r.code = t.niveau
     where n.nom_norm not in ('licence', 'maitrise')
        or x.v !~ (' ' || n.nom_norm || ' (de|d|du|des) ')
        or exists (select 1 from referentiel_termes_noms s
                    where s.liste = 'specialite'
                      and (position(' ' || n.nom_norm || ' de ' || s.nom_norm || ' ' in x.v) > 0
                           or position(' ' || n.nom_norm || ' d ' || s.nom_norm || ' ' in x.v) > 0))
  )
  select a.code
    from trouves a
   where a.actif
     and not exists (select 1 from trouves b
                      where b.nom_norm <> a.nom_norm
                        and position(' ' || a.nom_norm || ' ' in ' ' || b.nom_norm || ' ') > 0)
   order by a.rang desc nulls last, length(a.nom_norm) desc, a.nom_norm
   limit 1
$$;

-- Texte prêt pour la recherche d'intitulés : ce qui ressemble à un diplôme sans en être un est retiré
-- (« BAC + 2 ans d'expérience », « Scrum Master »).
create or replace function fn_nettoyer_diplome(p_texte text)
returns text
language plpgsql immutable
set search_path = public, pg_temp as $$
declare v text := fn_normaliser_terme(p_texte);
begin
  v := regexp_replace(v, '\+[0-9]+ ans?( [a-z]+){0,3} experience', ' ', 'g');
  v := regexp_replace(v, '\m(scrum|web) master\M|\mmaster class\M', ' ', 'g');
  v := regexp_replace(v, '\m(licence|master)([1-3])\M', '\1 \2', 'g');
  v := regexp_replace(v, '\m(licence|master) 1 (et |a |2 )*([23])\M', '\1 \3', 'g');
  return fn_normaliser_texte(v);
end;
$$;

-- Morceaux d'un texte de CV et statut de chacun (point 37, DT-064) : seul « obtenu » compte. Une
-- mention isolée (« Master 2, finance, en cours ») porte sur le diplôme écrit juste avant, ou à défaut
-- juste après. Rien d'écrit = obtenu. Dans le doute, un diplôme n'est pas compté : il est à préciser.
create or replace function fn_segments_diplome(p_texte text)
returns table (ordre integer, segment text, statut text)
language plpgsql stable
set search_path = public, pg_temp as $$
declare
  c_intitules constant text := '(master|bachelor|licence|maitrise|doctorat|these|phd|ingenieur|bac|baccalaureat|bts|dut|dts|deug|dess|dea|bep|bepc|bfem|cap|bt|brevet|diplome|m[12]|l[123])';
  v           text;
  v_morceaux  text[];
  v_statuts   text[] := '{}';
  v_statut    text;
  v_diplome   boolean;
  v_dernier   integer;          -- dernier morceau portant un diplôme
  v_attente   text;             -- mention lue avant tout diplôme
  v_futur     boolean;
  v_isole     boolean;          -- morceau qui n'est qu'une mention de statut
  v_a_diplome boolean;
  v_acquis    boolean;          -- « obtenu », « soutenu », « titulaire » : écrit en toutes lettres
  v_annonce   integer;          -- titre « Objectif » seul sur sa ligne : porte sur la ligne suivante
  -- Un projet, une candidature ou un souhait n'est pas un diplôme (contre-audit du 26/12/2026, DT-067).
  -- Entre l'intention et le diplôme, seuls des mots de liaison : « projet de fin d'études de Master 2 »,
  -- « chef de projet, Master 2 » et « candidature : comptable » n'annoncent pas un diplôme à venir.
  c_vise      constant text := '(' || c_intitules || '|mba|certificat|ecole)[0-9]?\M';
  c_superieur constant text := '(master|bachelor|licence|maitrise|doctorat|these|phd|ingenieur|bts|dut|dts|mba|ecole|m[12]|l[123])[0-9]?\M';
  c_liaison   constant text := '([ :]|d''|l''|m''|s'')+((de|du|des|a|au|aux|en|un|une|le|la|les|mon|ma|son|sa|ce|est|pour|vers|futur|future|prochain|prochaine|professionnel|personnel|academique|etudes?|faire|obtenir|obtention|integrer|integration|suivre|preparer|poursuivre|poursuite|continuer|passer|valider|commencer|reprendre|entrer|entree|inscrire|inscription|admission|reponse|candidature|formation|cycle|programme|diplome|etape|alternance|depose|deposee|envoye|envoyee|for|to|an|the|of|get|do|obtain)([ :]|d''|l''|m''|s'')+)*';
  c_intention constant text := '((?<=(^|(mon|mes|son|un|le|pour|ai|avec|comme) ))projets?(?= (de |d''|:|professionnel|personnel))|^projets?|candidatures?|objectifs?|ambition|but(?= :)|souhaits?(?= (de|d''|:))|desirs?|intention|volonte|envie|reve|en vue|prevision|(accepte|selectionne|retenu)e? (en|pour|au|a)|reprise d''etudes|dossier|demande|en attente|dans l''attente|futur|future|prochain|prochaine|admissible|(re)?cherche(?= (d''une? |une? |alternance ))|interessee? par|goal|(application|project)(?= (for|to) ))';
  c_verbe     constant text := '(souhait(e|es|er|ant|erais|erait)|postul(e|er|ant)|desir(e|er|ant|erais|erait|eux|euse)|aimerai[st]|voudrai[st]|veu[xt]|ambitionne|prevoi[st]|aspir(e|er|ant)|vis(e|er|ant)|envisag(e|er|ant)|espere|esperant|compte (faire|passer|obtenir|integrer|preparer|suivre|poursuivre|m''inscrire|s''inscrire)|applying|seeking|looking for|would like|hop(e|es|ing) to|plan(s|ning)? to|wish(es)? to|want(s)? to|intend(s)? to)';
  c_complement constant text := '( (en|pour|a|au|de|des|d''ici|la|le|l''annee|annee|rentree|reponse|prochaine?|prochainement|debut|fin|courant|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|[0-9/-]+))*';
  c_futur     constant text := '\m' || c_intention || c_liaison || c_vise ||
    '|\m' || c_verbe || c_liaison || c_vise ||
    '|\m' || c_verbe || '( (?!(apres|avec|suite|titulaire|depuis|grace|fort|forte|mon|ma|mes|comme|tant|poste|emploi|exercer|travailler)\M)[^ ]+){0,6}[ '']' || c_vise ||
    '|\m(admission|inscription|pre-?inscription|pre-?inscrite?s?)' || c_liaison || c_superieur ||
    '|^(obtenir|integrer|faire|passer|preparer)' || c_liaison || c_vise ||
    '|\m(diplomes?|formations?|niveaux?|etudes?) (visee?s?|souhaitee?s?|preparee?s?|recherchee?s?|envisagee?s?) :' ||
    '|\m(visee?s?|souhaitee?s?|desiree?s?|en projet|en prevision|en attente|a (obtenir|valider|passer|faire)|non commencee?)' || c_complement || '$';
  -- Mention seule entre deux virgules ou entre parenthèses : « Master 2 (candidature déposée) ».
  c_demande   constant text := '((visee?s?|souhaitee?s?|desiree?s?|en projet|en prevision|a (obtenir|valider|passer|faire)|non commence)' || c_complement || '|(candidature|dossier|demande)( (de candidature|d''admission|d''inscription|deposee?|envoyee?|en cours|en attente))+|en attente( (de|des|d''admission|d''inscription|d''une reponse|reponse|resultats?|admission|inscription))*)';
  -- Premier tri : sans aucun de ces mots, un morceau ne dit rien du statut (gain de temps sur un long CV).
  c_alerte    constant text := '20[0-9]{2}|abandon|drop|inter|arret|suspen|non|pas|jamais|not|inach|echou|echec|ajourn|unfin|incompl|fail|sans|prev|venir|vis|envisag|planif|plan|expect|anticip|cours|prepar|commenc|inscr|admi|etud|candidat|eleve|aujourd|jour|progress|ongoing|pursu|current|student|date|present|niveau|projet|project|object|ambition|but|souhait|desir|intention|volont|envie|reve|vue|accept|selection|retenu|repris|dossier|demand|attente|futur|prochain|cherch|appl|goal|postul|aimerai|voudrai|veu|aspir|esper|compte|seek|look|would|hop|wish|want|intend|obtenir|valider|passer|faire|integrer';
  v_suite constant text := '( (depuis|en|pour|fin|debut|courant|cette|l''annee|annee|in|since|by|for|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|[0-9/-]+))*$';
begin
  -- Séparateurs : ponctuation, retour à la ligne, tiret entouré d'espaces, « puis », « mais », et « et »
  -- devant un autre diplôme (« droit et économie » reste entier).
  v := normalize(coalesce(p_texte, ''), NFC);
  -- « Objectifs : Licence, Master 2 » : la rubrique porte sur chaque diplôme de sa ligne.
  for i in 1 .. 3 loop
    exit when v !~* '(objectifs?|vis[ée]e?s?|souhait[ée]e?s?)[^\n:]{0,20}:';
    v := regexp_replace(v, '(\m(?:objectifs?|dipl[ôo]mes? vis[ée]s?|formations? (?:vis[ée]es?|souhait[ée]es?))[^\n:]{0,20}:[^\n,;.]*\m' || c_intitules || '[0-9]?\M[^\n,;.]*?)(?:,|\s+et)\s+(?=(?:(?:un|une)\s+)?' || c_intitules || '[0-9]?\M)', '\1, objectif : ', 'gi');
  end loop;
  v := replace(regexp_replace(regexp_replace(v, '\(\s*candidatures?\s*\)', '(candidature deposee)', 'gi'), '[\n\r;|•()–—]+|\s-\s|\s/\s', ' , ', 'g'), '’', '''');
  v := coalesce(fn_normaliser_texte(v), '');
  v := regexp_replace(v, '([a-z0-9]{3,})\. ', '\1 , ', 'g');
  v := regexp_replace(v, ' (puis|mais|ensuite|apres|then|but) ', ' , ', 'g');
  v := regexp_replace(v, ' (et|and) (?=((un|une|le|la) )?' || c_intitules || '\M|(inscrite?|actuellement|currently|prepar))', ' , ', 'g');
  -- « Diplôme visé » par l'État : un vrai diplôme.
  v := regexp_replace(v, '\m(diplomes?|titres?) visee?s?\M(?! ?:)', '\1', 'g');
  -- « BTS avec projet de Master 2 », « Titulaire d'un BTS souhaite faire un Master » : deux morceaux.
  v := regexp_replace(v, ' ((et|and|avec|with|pour) )?(?=((un|une|mon|son|je|j''|actuellement) ?)?((?<!\m(de|des|du|ingenieure?|manager|assistante?|responsable|technicien|technicienne|directeur|directrice|chargee?) )projet(?= (de |d''|:))|futur(?= master| doctorat)|interessee? par|reve(?= (de |d''))|demande(?= (de |d''|admission|inscription))|admission(?= (en|au|a) )|inscription(?= (en|au|a) )|prochain(e|ement)?|dans l''attente|dossier(?= (de |d''|pour ))|en attente(?= (de |des |d''))|ambition|admissible|en vue(?= (de |d''))|candidature|objectif|desir(?= (de |d''))|' || c_verbe || ')\M)', ' , ', 'g');
  -- « Sans interruption » et la recherche d'un emploi ne disent rien du diplôme.
  v := regexp_replace(v, '\m(sans|without) interruption\M|\m((en cours de|en|a la) )?recherche (active )?(d''un |d''|d un |d )?(emploi|poste|travail|stage)\M', ' ', 'g');
  v_morceaux := regexp_split_to_array(btrim(v), '\s*,(\s*,)*\s*');

  for i in 1 .. coalesce(array_length(v_morceaux, 1), 0) loop
    v := btrim(v_morceaux[i], ' .:;');
    v_futur := exists (select 1 from regexp_matches(v, '\m(20[0-9]{2})\M', 'g') m
                        where m[1]::integer > extract(year from current_date));
    v_a_diplome := v ~ ('\m' || c_vise);
    v_acquis := v ~ '\m(obtenue?s?|soutenue?s?|diplomee? (en|depuis) [0-9]+)\M|\mvalidee?s?$'
      and v !~ '\m(admissions?|(pre-?)?inscriptions?|candidatures?|demandes?|bourses?)\M';
    v_statut := case
      when v !~ c_alerte then 'obtenu'
      when v ~ '\m(abandon(ne|nee|nes|nees)?|abandoned|drop(ped)? out)\M' then 'abandonne'
      when v ~ '\m(interromp(u|ue|us|ues)|interruption|interrupted|arretee?s?|suspendue?s?)\M' then 'interrompu'
      when v ~ '\m(non|pas|pas encore|jamais|not|not yet) (diplome|obtenu|valide|termine|acheve|fini|soutenu|delivre|completed|obtained|finished|awarded)(e|s|es)?\M'
        or v ~ '\m(inacheve(e|s|es)?|echoue(e|s|es)?|echec|ajourne(e|s|es)?|unfinished|incomplete|failed)\M'
        or v ~ '\msans (obtenir|obtention|soutenance|soutenir|valider|validation|terminer)\M'
        -- « Sans diplôme » écrit seul est un niveau de la grille ; après un diplôme, il le nie.
        or (v ~ '\msans (diplome|certificat)\M' and not (v = 'sans diplome' and v_dernier is null)) then 'non_obtenu'
      when v_futur or v ~ '\m(prevue?s?|a venir|envisagee?s?|planifiee?s?|expected|planned|anticipated)\M' then 'prevu'
      when v_a_diplome and not v_acquis and v ~ c_futur or v ~ ('^' || c_demande || '$') then 'prevu'
      when v ~ '\m(en cours|en preparation|preparation (d|de|du|des|a|au|aux)|preparant|je prepare|prepare (un|une|le|la|mon|ma|son|sa|actuellement)|commencee?s?)\M'
        or v ~ '\m(inscrite?s?|admise?s?|etudiante?s?) (en|au|a)\M|\mcandidate?s? (a|au|en)\M|\meleve ingenieure?\M|\maujourd''hui\M|\ma ce jour\M'
        or v ~ '\m(in progress|ongoing|pursuing|currently|student|candidate|to date)\M|^present\M|[0-9] (a|to) present\M'
        or (v ~ '\mdepuis (20[0-9]{2})\M' and v !~ '\m(obtenu(e|s|es)?|valide(e|s|es)?|titulaires?|diplome(e|s|es)?|detenteur|detentrice)\M') then 'en_cours'
      when v ~ ('\mniveau ((de|du|d|en) )?(bac ?(\+|plus)|(?!bac\M|bep\M|bepc\M|bfem\M|cap\M|bt\M)' || c_intitules || '\M)') then 'incertain'
      else 'obtenu'
    end;
    v_diplome := not (v ~ '^sans ' and v_statut = 'non_obtenu')
      and (v ~ ('\m' || c_intitules || '[0-9]?\M') or fn_diplome_dans(fn_nettoyer_diplome(v)) is not null);
    -- « Diplôme non obtenu », « non diplômé » : le mot seul parle du diplôme écrit avant.
    if v_statut <> 'obtenu' and fn_diplome_dans(fn_nettoyer_diplome(v)) is null
       and v !~ ('\m(?!diplome\M)' || c_intitules || '[0-9]?\M') then
      v_diplome := false;
    end if;
    -- Refus et abandons : une raison peut suivre (« interrompu faute de moyens »). En cours et prévu :
    -- la mention doit être seule, sinon elle parle d'un emploi ou d'un concours.
    v_isole := v ~ ('^((actuellement|toujours|encore|memoire|soutenance|etudes?|cursus|annee|cycle|statut|obtention|diplome|du|est|a ete) )*' ||
                    case when v_statut in ('abandonne', 'interrompu', 'non_obtenu')
                      then '(non|pas|jamais|not|abandon|abandoned|drop|dropped|inter|arrete|suspend|inach|echou|echec|ajourn|unfinished|incomplete|failed|sans)'
                      else '(en cours( (de |d'')(formation|preparation|redaction|validation|finalisation|realisation|obtention|soutenance))?|en preparation|preparation|prevue?s?|a venir|envisagee?s?|planifiee?s?|expected|planned|anticipated|commencee?s?|(inscrite?s?|admise?s?) (en|depuis) [0-9]+|' || c_demande || '|in progress|ongoing|pursuing|currently)' || v_suite
                    end);
    -- « 2025 - présent », « depuis 2025 » : seulement pour le diplôme écrit juste avant.
    if v ~ ('^(present|aujourd''hui|a ce jour|to date|depuis [0-9]{4})' || v_suite) then
      v_isole := coalesce(v_dernier = i - 1 or (v_dernier = i - 2 and v_morceaux[i - 1] ~ '^[0-9 /-]+$'), false);
    end if;
    if v ~ '^(mon |mes )?(objectifs?|projet)( professionnels?)?$' and v <> 'projet' then
      v_annonce := i;
    end if;
    -- « Je souhaite, fort de mon Master 2, … » : le verbe seul ne parle pas du diplôme qui suit.
    if v ~ '^(visee?s?|souhaitee?s?|desiree?s?)$' then
      v_isole := coalesce(v_dernier >= i - 2 and v_morceaux[i - 1] not in ('je', 'j'''), false);
    end if;
    v_statuts := v_statuts || v_statut;

    if v_diplome then
      if v_attente is not null and v_statut = 'obtenu' then
        v_statuts[i] := v_attente;
      end if;
      if v_annonce = i - 1 and v_statut = 'obtenu' and not v_acquis and v !~ '\m(titulaires?|(19|20)[0-9]{2})\M' then
        v_statuts[i] := 'prevu';
      end if;
      v_attente := null;
      v_dernier := i;
    elsif v_statut <> 'obtenu'
      and (v_futur and v ~ '^[0-9 :/-]+$' or v_isole) then
      if v_dernier is not null then
        v_statuts[v_dernier] := v_statut;
      else
        v_attente := v_statut;
      end if;
    end if;
  end loop;

  return query
    select g::integer, v_morceaux[g], v_statuts[g]
      from generate_series(1, coalesce(array_length(v_morceaux, 1), 0)) g;
end;
$$;

-- Texte d'un CV réduit à ses diplômes obtenus.
create or replace function fn_texte_diplome(p_texte text)
returns text
language sql stable
set search_path = public, pg_temp as $$
  select coalesce(fn_nettoyer_diplome(string_agg(s.segment, ' , ' order by s.ordre)), '')
    from fn_segments_diplome(p_texte) s
   where s.statut = 'obtenu'
$$;

-- Diplôme obtenu le plus élevé d'un texte de CV, ou null.
create or replace function fn_diplome_reconnu(p_texte text)
returns text
language sql stable
set search_path = public, pg_temp as $$
  select fn_diplome_dans(fn_texte_diplome(p_texte))
$$;

-- Tous les diplômes lus dans un texte, avec leur statut : obtenu, en_cours, prevu, interrompu,
-- abandonne, non_obtenu, incertain. Sert à demander une précision ; seul « obtenu » compte.
create or replace function fn_diplomes_lus(p_texte text)
returns table (segment text, diplome text, statut text)
language sql stable
set search_path = public, pg_temp as $$
  select x.segment, x.diplome, x.statut
    from (select s.ordre, s.segment, s.statut, fn_diplome_dans(fn_nettoyer_diplome(s.segment)) as diplome
            from fn_segments_diplome(p_texte) s) x
   where x.diplome is not null
   order by x.ordre
$$;

create or replace function fn_rang_diplome(p_texte text)
returns smallint
language sql stable
set search_path = public, pg_temp as $$
  select v.rang
    from referentiel_termes t
    join referentiel_niveaux_diplome v on v.code = t.niveau
   where t.liste = 'diplome' and t.code = fn_diplome_reconnu(p_texte)
$$;

-- ----------------------------------------------------------------------------
-- Console
-- ----------------------------------------------------------------------------

create or replace function fn_admin_lire_referentiels(p_acteur uuid)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp as $$
begin
  perform fn_exiger_droit(p_acteur, 'referentiels.lire');
  return jsonb_build_object(
    'niveaux', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'rang', rang, 'libelle', libelle) order by rang), '[]'::jsonb)
                  from referentiel_niveaux_diplome),
    'pays', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'nom', nom) order by nom), '[]'::jsonb) from pays),
    'secteurs', (select coalesce(jsonb_agg(libelle order by ordre), '[]'::jsonb) from referentiel_offres where type = 'secteur' and actif),
    'termes', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'liste', t.liste, 'code', t.code, 'libelle', t.libelle, 'actif', t.actif,
          'citp', t.citp, 'niveau', t.niveau, 'pays', t.pays, 'majLe', t.updated_at,
          'synonymes', coalesce(n.noms, '[]'::jsonb), 'secteurs', coalesce(s.secteurs, '[]'::jsonb),
          'cadres', coalesce(c.cadres, '[]'::jsonb)) order by t.liste, t.ordre, t.libelle), '[]'::jsonb)
        from referentiel_termes t
        left join (select x.liste, x.code, jsonb_agg(x.nom order by x.nom) as noms
                     from referentiel_termes_noms x
                     join referentiel_termes y on y.liste = x.liste and y.code = x.code
                    where x.nom_norm <> fn_normaliser_terme(y.libelle)
                    group by x.liste, x.code) n on n.liste = t.liste and n.code = t.code
        left join (select metier, jsonb_agg(secteur order by secteur) as secteurs
                     from referentiel_metiers_secteurs group by metier) s on t.liste = 'metier' and s.metier = t.code
        left join (select m.metier, jsonb_agg(jsonb_build_object('code', m.cadre, 'libelle', coalesce(m.libelle, g.libelle),
                            'plusRiche', m.plus_riche) order by m.ordre, m.cadre) as cadres
                     from referentiel_metiers_cadres m
                     join referentiel_termes g on g.liste = 'cadre' and g.code = m.cadre
                    group by m.metier) c on t.liste = 'metier' and c.metier = t.code));
end;
$$;

-- Ajoute (code absent) ou remplace une fiche : nom, synonymes et, pour un métier, secteurs et types
-- d'expérience. Tout ou rien. Rien n'est supprimé : une fiche se désactive, et un nom officiel remplacé
-- reste un autre nom. p_maj_le : date de la fiche lue ; si elle a changé depuis, rien n'est écrasé.
create or replace function fn_admin_enregistrer_terme(
  p_acteur     uuid,
  p_liste      text,
  p_code       text,
  p_libelle    text,
  p_synonymes  text[],
  p_actif      boolean,
  p_niveau     text default null,
  p_pays       text default null,
  p_citp       text default null,
  p_secteurs   text[] default null,
  p_cadres     jsonb default null,
  p_maj_le     timestamptz default null
)
returns text
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_code     text := p_code;
  v_libelle  text := trim(coalesce(p_libelle, ''));
  v_inconnu  text;
  v_nom      text;
  v_ancien   text;
  v_maj_le   timestamptz;
begin
  perform fn_exiger_droit(p_acteur, 'referentiels.modifier');
  if p_liste is null or p_liste not in ('metier', 'diplome', 'specialite', 'competence', 'certificat', 'langue', 'permis', 'cadre') then
    raise exception 'Liste inconnue';
  end if;
  if fn_normaliser_terme(v_libelle) is null then
    raise exception 'Nom obligatoire';
  end if;
  if p_liste = 'diplome' and p_niveau is not null
     and not exists (select 1 from referentiel_niveaux_diplome where code = p_niveau) then
    raise exception 'Niveau de diplôme inconnu';
  end if;
  if p_liste = 'diplome' and p_pays is not null and not exists (select 1 from pays where code = p_pays) then
    raise exception 'Pays inconnu : %', p_pays;
  end if;
  if p_liste = 'metier' then
    if coalesce(cardinality(p_secteurs), 0) = 0 then
      raise exception 'Choisissez au moins un secteur';
    end if;
    select s into v_inconnu from unnest(p_secteurs) s
     where not exists (select 1 from referentiel_offres o where o.type = 'secteur' and o.libelle = s) limit 1;
    if v_inconnu is not null then
      raise exception 'Secteur inconnu : %', v_inconnu;
    end if;
    if p_cadres is null or jsonb_typeof(p_cadres) <> 'array' or jsonb_array_length(p_cadres) = 0 then
      raise exception 'Choisissez au moins un type d''expérience';
    end if;
    select coalesce(c->>'code', '?') into v_inconnu from jsonb_array_elements(p_cadres) c
     where not exists (select 1 from referentiel_termes t where t.liste = 'cadre' and t.code = c->>'code') limit 1;
    if v_inconnu is not null then
      raise exception 'Type d''expérience inconnu : %', v_inconnu;
    end if;
  end if;

  if v_code is null then
    v_code := left(replace(fn_normaliser_terme(v_libelle), ' ', '_'), 60);
    if exists (select 1 from referentiel_termes where liste = p_liste and code = v_code) then
      raise exception '« % » désigne déjà « % »', v_libelle,
        (select libelle from referentiel_termes where liste = p_liste and code = v_code);
    end if;
    insert into referentiel_termes (liste, code, libelle, actif, citp, niveau, pays, ordre)
      values (p_liste, v_code, v_libelle, p_actif,
              case when p_liste = 'metier' then p_citp end,
              case when p_liste = 'diplome' then p_niveau end,
              case when p_liste = 'diplome' then p_pays end,
              (select coalesce(max(ordre), 0) + 1 from referentiel_termes where liste = p_liste));
  else
    select libelle, updated_at into v_ancien, v_maj_le from referentiel_termes
     where liste = p_liste and code = v_code for update;
    if not found then
      raise exception 'Fiche inconnue';
    end if;
    if p_maj_le is not null and p_maj_le <> v_maj_le then
      raise exception 'Cette fiche a été modifiée entre-temps : rouvrez la liste avant de la changer';
    end if;
    -- Les synonymes sont remplacés par la liste reçue ; le nom officiel est remis par le trigger.
    delete from referentiel_termes_noms where liste = p_liste and code = v_code;
    update referentiel_termes
       set libelle = v_libelle, actif = p_actif,
           citp   = case when p_liste = 'metier' then p_citp end,
           niveau = case when p_liste = 'diplome' then p_niveau end,
           pays   = case when p_liste = 'diplome' then p_pays end
     where liste = p_liste and code = v_code;
  end if;

  if v_ancien is not null and fn_normaliser_terme(v_ancien) <> fn_normaliser_terme(v_libelle) then
    perform fn_ajouter_nom_terme(p_liste, v_code, v_ancien);
  end if;
  foreach v_nom in array coalesce(p_synonymes, '{}') loop
    if fn_normaliser_terme(v_nom) is not null then
      perform fn_ajouter_nom_terme(p_liste, v_code, v_nom);
    end if;
  end loop;

  if p_liste = 'metier' then
    delete from referentiel_metiers_secteurs where metier = v_code;
    insert into referentiel_metiers_secteurs (metier, secteur) select distinct v_code, s from unnest(p_secteurs) s;
    delete from referentiel_metiers_cadres where metier = v_code;
    insert into referentiel_metiers_cadres (metier, cadre, libelle, plus_riche, ordre)
      select distinct on (c.valeur->>'code') v_code, c.valeur->>'code', nullif(trim(c.valeur->>'libelle'), ''),
             coalesce((c.valeur->>'plusRiche')::boolean, false), c.position::integer
        from jsonb_array_elements(p_cadres) with ordinality as c(valeur, position)
       order by c.valeur->>'code', c.position;
  end if;

  insert into journal_admin (acteur_id, action, detail)
    values (p_acteur, 'referentiel_modifie', jsonb_build_object(
      'liste', p_liste, 'code', v_code, 'libelle', v_libelle, 'actif', p_actif, 'synonymes', to_jsonb(coalesce(p_synonymes, '{}')),
      'niveau', p_niveau, 'pays', p_pays, 'citp', p_citp, 'secteurs', to_jsonb(p_secteurs), 'cadres', p_cadres));
  return v_code;
end;
$$;

-- ----------------------------------------------------------------------------
-- Droits : serveur seulement
-- ----------------------------------------------------------------------------

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and p.proname in ('fn_normaliser_terme', 'fn_ajouter_nom_terme', 'fn_termes_nom_officiel', 'fn_terme_reconnu',
                         'fn_nettoyer_diplome', 'fn_segments_diplome', 'fn_diplome_dans', 'fn_diplomes_lus',
                         'fn_texte_diplome', 'fn_diplome_reconnu', 'fn_rang_diplome', 'fn_admin_lire_referentiels', 'fn_admin_enregistrer_terme')
  loop
    execute format('revoke execute on function %s from public', r.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function %s from anon, authenticated', r.sig);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', r.sig);
    end if;
  end loop;
end;
$$;
