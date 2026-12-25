import sys; sys.argv=['x']
exec(open('/home/claude/t1/gen.py').read())
NOM={'cabinet':'Cabinet','societe_specialisee':'Société de services spécialisée','entreprise':'Entreprise','ong':'ONG','administration':'Administration publique','etablissement_public':'Établissement public','etablissement_prive':'Établissement privé'}
DIT={'juriste','informaticien'}
def types(r):
    o=[]
    for x in r[4].split(';'):
        k,_,lab=x.partition(':'); n=lab or NOM[CAD[k[0]]]; o.append(n+(' ★' if k.endswith('*') else ''))
    return ', '.join(o)
par={}
for r in rows: par.setdefault(int(r[3].split(',')[0]),[]).append(r)
niv=[('primaire','Sans diplôme ou niveau primaire'),('bepc','Niveau BEPC'),('bac','Niveau BAC'),('bac1','BAC+1'),('bac2','BAC+2'),('bac3','BAC+3'),('bac4','BAC+4'),('bac5','BAC+5'),('doctorat','Doctorat')]
lst=lambda l:[r+['']*(6-len(r)) for r in L if r[0]==l]
if __name__=='__main__':
    o=["# Listes de référence à valider (lot T1, DT-063)","","Préparé le 25/12/2026 pour relecture par le fondateur. **Rien n'est envoyé dans Supabase.** Tout reste modifiable depuis la console, onglet « Métiers et listes ».","",
    "★ = expérience plus riche : à diplôme et années égaux, ce type d'expérience passe devant. **Dicté par le fondateur** pour le juriste (cabinet) et l'informaticien (société informatique) ; **proposé** pour tous les autres métiers sur la même règle (travailler pour plusieurs clients).","",
    "## 1. Diplômes","","| Niveau | Intitulés reconnus |","|---|---|"]
    for c,n in niv: o.append(f"| {n} | "+', '.join(r[2]+(f" ({r[5]})" if r[5] else '') for r in lst('diplome') if r[4]==c)+" |")
    o+=["| À faire préciser par le candidat | "+', '.join(r[2] for r in lst('diplome') if not r[4])+" |","",f"## 2. Métiers ({len(rows)})",""]
    for s in sorted(par):
        o+=[f"### {SECT[s]}","","| Métier | Types d'expérience | Autres noms reconnus |","|---|---|---|"]+[f"| {r[1]} | {types(r)} | {r[5].replace(';',', ')} |" for r in par[s]]+[""]
    k=3
    for l,t in [('competence','Compétences'),('specialite','Spécialités de diplôme'),('certificat','Certificats'),('langue','Langues'),('niveau_langue','Niveaux de langue'),('permis','Permis')]:
        o+=[f"## {k}. {t} ({len(lst(l))})","",', '.join(r[2] for r in lst(l))+'.',""]; k+=1
    open('/home/claude/elitejob/docs/REFERENTIELS_A_VALIDER.md','w').write('\n'.join(o))
