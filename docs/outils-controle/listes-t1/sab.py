import subprocess
R='/home/claude/elitejob/'; S='supabase/migrations/20261225020000_referentiels.sql'; C='supabase/migrations/20261225030000_referentiels_contenu.sql'; A='src/api/console.ts'
cas=[("BTS rangé au niveau BAC",C,"'bts', 'BTS', 13, 'bac2'","'bts', 'BTS', 13, 'bac'"),
("marque « plus riche » du cabinet d'avocats retirée",C,"('juriste', 'cabinet', 'Cabinet d''avocats ou de conseil', true","('juriste', 'cabinet', 'Cabinet d''avocats ou de conseil', false"),
("un nom pour deux fiches accepté",S,"if v_code is distinct from p_code then","if false then"),
("niveau le plus bas choisi",S,"order by a.rang desc nulls last","order by a.rang asc nulls last"),
("nom propre du type d'expérience perdu",S,"nullif(trim(c.valeur->>'libelle'), '')","null"),
("ordre des types d'expérience perdu",S,"false), c.position::integer","false), 0"),
("anciens secteurs gardés",S,"delete from referentiel_metiers_secteurs where metier = v_code;","null;"),
("diplôme désactivé encore reconnu",S,"where a.actif\n     and not","where true\n     and not"),
("fiche écrasée",S,"if p_maj_le is not null and p_maj_le <> v_maj_le then","if false then"),
("groupe CITP effacé",S,"citp   = case when p_liste = 'metier' then p_citp end","citp   = null"),
("pays effacé",S,"pays   = case when p_liste = 'diplome' then p_pays end","pays   = null"),
("fonctions ouvertes au public",S,"execute format('revoke execute on function %s from public', r.sig);","null;"),
("fiche désactivée encore reconnue",S,"t.actif\n   where n.liste = p_liste","true\n   where n.liste = p_liste"),
("modification sans droit",S,"perform fn_exiger_droit(p_acteur, 'referentiels.modifier');","null;"),
("lecture sans droit",S,"perform fn_exiger_droit(p_acteur, 'referentiels.lire');","null;"),
("table sans protection",S,"alter table referentiel_termes_noms      enable row level security;",""),
("journal oublié",S,"values (p_acteur, 'referentiel_modifie'","values (p_acteur, 'autre'"),
("API : code de métier non contrôlé",A,"if (/\\s/.test(c)) throw","if (false) throw")]
ok=0
for nom,f,x,y in cas:
    t=open(R+f).read(); assert t.count(x)==1,(nom,t.count(x))
    open(R+f,'w').write(t.replace(x,y))
    try: r=subprocess.run('npx tsx --test src/test-support/referentiels.test.ts src/api/console.test.ts',shell=True,cwd=R,capture_output=True,text=True)
    finally: open(R+f,'w').write(t)
    ok+=r.returncode!=0; print('détecté ' if r.returncode else 'NON VU  ',nom)
print(ok,'/',len(cas))
