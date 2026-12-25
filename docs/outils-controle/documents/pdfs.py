import re,html,sys
sys.path.insert(0,'/home/claude/t1')
exec(open('/home/claude/t1/doc.py').read().replace("if __name__=='__main__':","if False:"))
from playwright.sync_api import sync_playwright
x=open('/home/claude/audit/x.html').read(); css=x[x.index('<style>'):x.index('</style>')+8]
x=re.sub(r"<li><b>Votre décision :</b>.*?</li>","<li><b>Réglé le 25 décembre :</b> une entreprise non certifiée peut acheter un abonnement. Elle ne voit que des profils anonymes et ne révèle personne avant sa certification. Elle trouvera les profils par la recherche à filtres, en préparation.</li>",x,flags=re.S)
e=html.escape; D='/home/claude/elitejob/docs/plans/2026-12-25-agents-tables-matching/'
def page(titre,sous,corps): return f'<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Elite Job – {titre}</title>{css}</head><body><div class="tete"><h1>{titre}</h1><p>{sous}</p></div>{corps}</body></html>'
# --- liste
c='''<div class="verdict"><p><b>À relire avant tout envoi dans Supabase.</b></p><p>★ = expérience plus riche : à diplôme et années égaux, ce profil passe devant. Vous l'avez dit pour le <b>juriste</b> (cabinet) et l'<b>informaticien</b> (société informatique). Pour tous les autres métiers, c'est ma proposition, sur la même règle : travailler pour plusieurs clients.</p><p>Tout reste modifiable ensuite dans la console, onglet « Métiers et listes ».</p></div>
<h2>1. Diplômes</h2><table><tr><th style="width:36%">Niveau</th><th>Intitulés reconnus</th></tr>'''
for k,n in niv: c+=f"<tr><td><b>{n}</b></td><td>"+', '.join(e(r[2])+({'CI':" (Côte d'Ivoire)",'SN':' (Sénégal)'}.get(r[5],'')) for r in lst('diplome') if r[4]==k)+"</td></tr>"
c+="<tr><td><b>À faire préciser par le candidat</b></td><td>« Ingénieur » seul (travaux ou conception ?) ; CAP pédagogique et CEAP des enseignants</td></tr></table>"
c+="<p>« Master » écrit seul compte comme BAC+5. « Licence 1 » compte comme BAC+1, « Licence 2 » comme BAC+2.</p>"
c+=f"<h2>2. Métiers ({len(rows)})</h2><p>Les noms anglais et féminins sont aussi reconnus ; la liste complète des noms est sur GitHub, dans <code>docs/REFERENTIELS_A_VALIDER.md</code>.</p>"
for s in sorted(par):
    c+=f"<div style='break-inside:avoid'><h3 style='margin-top:16px;break-after:avoid'>{e(SECT[s])}</h3><table><tr><th style='width:38%'>Métier</th><th>Types d'expérience</th></tr>"+''.join(f"<tr><td>{e(r[1])}</td><td>{e(types(r))}</td></tr>" for r in par[s])+"</table></div>"
k=3
for l,t in [('competence','Compétences'),('specialite','Spécialités de diplôme'),('certificat','Certificats'),('langue','Langues'),('niveau_langue','Niveaux de langue'),('permis','Permis')]:
    c+=f"<h2>{k}. {t} ({len(lst(l))})</h2><p>"+e(', '.join(r[2] for r in lst(l)))+".</p>"; k+=1
liste=page('Listes à valider','Elite Job · Lot T1 · 25 décembre 2026',c)
# --- rapport
r='''<div class="verdict"><p><b>Le lot T1 est codé et contrôlé.</b></p><p>673 tests sur 673 passent, dont 30 nouveaux. Rien n'a été envoyé dans Supabase : les migrations attendent votre relecture et votre accord.</p></div>
<h2>1. Ce qui est fait</h2>
<table><tr><th></th><th>Élément</th><th>Résultat</th></tr>
<tr><td class="n">1</td><td>Métiers</td><td>146 métiers pour le Sénégal et la Côte d'Ivoire, avec leurs autres noms en français, en anglais et au féminin. « Accountant » mène à « Comptable ».</td></tr>
<tr><td class="n">2</td><td>Type d'expérience</td><td>Chaque métier a ses types : cabinet, entreprise ou ONG pour le comptable ; cabinet ou entreprise pour le juriste.</td></tr>
<tr><td class="n">3</td><td>Expérience plus riche</td><td>Marque ★ sur le cabinet pour le juriste et sur la société informatique pour l'informaticien ; proposée pour les autres métiers.</td></tr>
<tr><td class="n">4</td><td>Diplômes</td><td>Votre grille, du CEPE au doctorat. BEP et BT au niveau BAC, CAP au niveau BEPC, BTS, DUT et DTS à BAC+2.</td></tr>
<tr><td class="n">5</td><td>Autres listes</td><td>119 compétences, 44 spécialités, 21 certificats, 25 langues, 5 permis.</td></tr>
<tr><td class="n">6</td><td>Console</td><td>Onglet « Métiers et listes » : chercher, ajouter, modifier, désactiver. Réservé aux membres qui en ont le droit ; chaque changement est noté au journal.</td></tr></table>
<p>Ce lot prépare les listes. La CVthèque (T2) et la recherche à filtres (T2b) ne sont pas encore codées.</p>
<h2>2. Règle appliquée partout : ne rien deviner</h2>
<p>Un métier ou un diplôme non reconnu reste vide et sera demandé au candidat. « Ingénieur » seul n'a pas de niveau, car il peut valoir BAC+3 ou BAC+5. « Maîtrise d'Excel » ou « Master en cours » ne comptent pas comme des diplômes.</p>
<h2>3. Contrôles</h2>
<table><tr><th></th><th>Contrôle</th><th>Résultat</th></tr>
<tr><td class="n">1</td><td>Tous les tests, types et règles de code</td><td>673 sur 673, aucune erreur</td></tr>
<tr><td class="n">2</td><td>Grille des diplômes, un test par niveau</td><td>Conforme ; « BAC+2 minimum » accepte BTS, DUT et DTS</td></tr>
<tr><td class="n">3</td><td>Casses volontaires du code, pour éprouver les tests</td><td>18 sur 18 détectées</td></tr>
<tr><td class="n">4</td><td>Vrai PostgreSQL 16, 47 migrations depuis zéro</td><td>Passent toutes ; 20 ajouts simultanés du même nom : 1 accepté, 19 refusés</td></tr>
<tr><td class="n">5</td><td>Accès</td><td>Aucune table ni fonction ouverte au public</td></tr>
<tr><td class="n">6</td><td>Écran dans le navigateur, 4 largeurs de l'ordinateur au téléphone</td><td>Aucun débordement ; ajout, modification et refus vérifiés</td></tr>
<tr><td class="n">7</td><td>Relecture par un second regard, qui n'avait pas vu le travail</td><td>Aucun défaut critique, 6 importants, 6 mineurs : tous traités</td></tr></table>
<h2>4. Défauts trouvés pendant le contrôle, et corrigés</h2>
<ol><li>« Licence 1 » était lue comme une licence complète.</li>
<li>« Maîtrise d'Excel », « Scrum Master » et « licence de cariste » étaient lus comme des diplômes.</li>
<li>« Bac G2 et BTS » donnait BAC au lieu de BAC+2.</li>
<li>Le CAP pédagogique des enseignants était rangé avec le CAP d'atelier.</li>
<li>Renommer une fiche faisait oublier son ancien nom.</li>
<li>Désactiver le BTS faisait ressortir « BT », un niveau plus bas.</li>
<li>Deux personnes modifiant la même fiche : la seconde effaçait le travail de la première.</li></ol>
<h2>5. Ce qui n'a pas pu être fait ou vérifié</h2>
<ol><li><b>ESCO n'est pas importée.</b> Son site n'est pas accessible depuis mon environnement et le fichier s'obtient par email. J'ai préparé la liste moi-même et rattaché chaque métier à la classification internationale sur laquelle ESCO est construite : l'import reste possible.</li>
<li>L'étude des 50 offres n'est pas dans le dépôt. Je n'ai repris que les noms de métiers cités dans le plan.</li>
<li>Les marques ★ et les autres noms viennent de moi, sauf vos exemples : ils demandent votre relecture.</li>
<li>Pas de test sur un téléphone réel, ni de lecture de vrais CV (elle vient avec T2).</li></ol>
<h2>6. Skills utilisés</h2>
<p>Superpowers : exécution de plan, test d'abord, vérification avant conclusion, demande de relecture. Supabase : bonnes pratiques PostgreSQL. Engineering : conception du système. PDF.</p>
<div style="break-inside:avoid"><h2>7. Ce que j'attends de vous</h2>
<ol><li><b>Relire la liste</b> (document « Listes à valider »), surtout les marques ★.</li>
<li><b>Votre accord pour envoyer dans Supabase</b> les migrations <code>20261225010000</code> (corrections de l'audit), <code>20261225020000</code> et <code>20261225030000</code> (T1).</li>
<li><b>Votre go pour T2</b> : la CVthèque, avec chaque CV rangé en données.</li></ol></div>'''
rap=page("Rapport d'exécution du lot T1","Elite Job · Métiers, types d'expérience et diplômes · 25 décembre 2026",r)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for h,nom,pied in [(liste,D+'EliteJob_Listes_A_Valider.pdf','Listes à valider'),(rap,D+'EliteJob_Rapport_Execution_T1.pdf','Rapport d’exécution T1'),(x,'/home/claude/elitejob/docs/plans/2026-12-25-corrections-audit/EliteJob_Rapport_Execution_Corrections.pdf','Rapport d’exécution')]:
        g=b.new_page(); open('/home/claude/t1/tmp.html','w').write(h); g.goto('file:///home/claude/t1/tmp.html')
        g.pdf(path=nom,prefer_css_page_size=True,print_background=True,display_header_footer=True,header_template='<span></span>',tagged=True,footer_template=f'<div style="font:8pt Inter;color:#4a5a69;width:100%;padding:0 18mm;display:flex;justify-content:space-between"><span>Elite Job · {pied} · Confidentiel</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>')
    b.close()
