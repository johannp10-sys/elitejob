import re
T='/home/claude/t1/'
SECT=re.findall(r"\('secteur', '((?:[^']|'')+)', (\d+)\)",open('/home/claude/elitejob/supabase/migrations/20261217060000_sourcing.sql').read())
SECT={int(n):l.replace("''","'") for l,n in SECT}; assert len(SECT)==25
CAD={'C':'cabinet','S':'societe_specialisee','E':'entreprise','O':'ong','A':'administration','P':'etablissement_public','V':'etablissement_prive'}
CITP=set("""111 112 121 122 131 132 133 134 141 142 143 211 212 213 214 215 216 221 222 223 224 225 226 231 232 233 234 235 241 242 243 251 252 261 262 263 264 265 311 312 313 314 315 321 322 323 324 325 331 332 333 334 335 341 342 343 351 352 411 412 413 421 422 431 432 441 511 512 513 514 515 516 521 522 523 524 531 532 541 611 612 613 621 622 711 712 713 721 722 723 731 732 741 742 751 752 753 754 811 812 813 814 815 816 817 818 821 831 832 833 834 835 911 912 921 931 932 933 941 951 952 961 962""".split())
q=lambda s:'null' if s in (None,'') else "'"+s.replace("'","''")+"'"
rows=[l.rstrip('\n').split('|') for l in open(T+'metiers.txt') if l.strip() and l[0]!='#']
FEM={'Coordonnateur':'Coordonnatrice','Téléconseiller':'Téléconseillère','Télévendeur':'Télévendeuse','Chargé':'Chargée','Conseiller':'Conseillère','Technicien':'Technicienne','Assistant':'Assistante','Ingénieur':'Ingénieure','Directeur':'Directrice','Administrateur':'Administratrice','Coordinateur':'Coordinatrice','Chef':'Cheffe','Enseignant':'Enseignante','Développeur':'Développeuse','Contrôleur':'Contrôleuse','Mécanicien':'Mécanicienne','Opérateur':'Opératrice','Conducteur':'Conductrice','Formateur':'Formatrice','Animateur':'Animatrice','Agent':'Agente','Dessinateur':'Dessinatrice','Informaticien':'Informaticienne','Auditeur':'Auditrice','Électricien':'Électricienne','Électromécanicien':'Électromécanicienne','Logisticien':'Logisticienne','Soudeur':'Soudeuse','Expert-comptable':'Experte-comptable','Superviseur':'Superviseuse','Professeur':'Professeure','Ouvrier':'Ouvrière','Vendeur':'Vendeuse','Recruteur':'Recruteuse','Délégué':'Déléguée','Attaché':'Attachée','Déclarant':'Déclarante','Travailleur':'Travailleuse','Statisticien':'Statisticienne','Gérant':'Gérante','Cuisinier':'Cuisinière','Visiteur':'Visiteuse','Programmeur':'Programmeuse','Acheteur':'Acheteuse','Hydrogéologue':None}
def norm(s):
    import unicodedata
    return re.sub('[^a-z0-9+#]+',' ',unicodedata.normalize('NFD',s.lower()).encode('ascii','ignore').decode()).strip()
ADJ={'biomédical':'biomédicale','cuisinier':'cuisinière','administratif':'administrative','financier':'financière','général':'générale','commercial':'commerciale','médical':'médicale','social':'sociale','civil':'civile','minier':'minière','industriel':'industrielle','supérieur':'supérieure','électricien':'électricienne','électrotechnicien':'électrotechnicienne','électromécanicien':'électromécanicienne','chercheur':'chercheuse','projeteur':'projeteuse'}
def accord(f,reste):
    if re.search('accountant',reste): return None
    out=[];stop=False
    for w in reste.split():
        stop=stop or w in('de','des','du','en','génie') or w.startswith("d'")
        out.append(w if stop else ADJ.get(w,w))
    return ' '.join([f]+out)
for r in rows:
    noms=[r[1]]+[n for n in r[5].split(';') if n]; vus={norm(n) for n in noms}
    for n in list(noms):
        m=n.split(' ',1); f=FEM.get(m[0])
        if f:
            x=accord(f,m[1] if len(m)>1 else '')
            if x is None: continue
            if norm(x) not in vus: vus.add(norm(x)); noms.append(x)
    r[5]=';'.join(noms[1:])
L=[l.rstrip('\n').split('|') for l in open(T+'listes.txt') if l.strip() and l[0]!='#']
o=open(T+'entete.sql').read()
o+="\ninsert into referentiel_termes (liste, code, libelle, ordre, niveau, pays) values\n"
v=[];cnt={}
for r in L:
    r=r+['']*(6-len(r)); cnt[r[0]]=cnt.get(r[0],0)+1
    v.append(f"  ({q(r[0])}, {q(r[1])}, {q(r[2])}, {cnt[r[0]]}, {q(r[4])}, {q(r[5])})")
o+=",\n".join(v)+";\n"
o+="\ninsert into referentiel_termes_noms (liste, code, nom) values\n"
o+=",\n".join("  "+", ".join(f"({q(r[0])}, {q(r[1])}, {q(n)})" for n in r[3].split(';')) for r in L if len(r)>3 and r[3])+";\n"
o+="""
-- ----------------------------------------------------------------------------
-- Métiers : nom officiel et groupe CITP-08
-- ----------------------------------------------------------------------------
"""
o+="\ninsert into referentiel_termes (liste, code, libelle, ordre, citp) values\n"
v=[]
for i,r in enumerate(rows,1):
    assert len(r)==6,r; assert r[2] in CITP,r
    v.append(f"  ('metier', {q(r[0])}, {q(r[1])}, {i}, '{r[2]}')")
o+=",\n".join(v)+";\n"
o+="\ninsert into referentiel_termes_noms (liste, code, nom) values\n"
o+=",\n".join("  "+", ".join(f"('metier', {q(r[0])}, {q(n)})" for n in r[5].split(';')) for r in rows if r[5])+";\n"
o+="\ninsert into referentiel_metiers_secteurs (metier, secteur) values\n"
o+=",\n".join("  "+", ".join(f"({q(r[0])}, {q(SECT[int(s)])})" for s in r[3].split(',')) for r in rows)+";\n"
o+="""
-- Types d'expérience : (métier, type, nom propre au métier, expérience plus riche, ordre)
insert into referentiel_metiers_cadres (metier, cadre, libelle, plus_riche, ordre) values
"""
v=[]
for r in rows:
    c=[]
    for i,x in enumerate(r[4].split(';'),1):
        k,_,lab=x.partition(':'); c.append(f"({q(r[0])}, '{CAD[k[0]]}', {q(lab)}, {'true' if k.endswith('*') else 'false'}, {i})")
    v.append("  "+", ".join(c))
o+=",\n".join(v)+";\n"
open('/home/claude/elitejob/supabase/migrations/20261225030000_referentiels_contenu.sql','w').write(o)
print(len(rows),cnt)
