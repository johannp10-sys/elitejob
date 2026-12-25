from playwright.sync_api import sync_playwright
x=open('/home/claude/audit/x.html').read(); css=x[x.index('<style>'):x.index('</style>')+8]
c='''<div class="verdict"><p><b>Notre architecture est la bonne pour notre taille. Mais trois pratiques des meilleurs nous manquent.</b></p><p>Vérifier à la source au lieu de seulement lire un document, garder un recours humain sur les refus définitifs, et se protéger des CV piégés.</p></div>
<h2>1. Les plateformes pilotées par l'IA</h2>
<table><tr><th style="width:19%">Plateforme</th><th>Architecture</th><th style="width:38%">Leçon pour Elite Job</th></tr>
<tr><td><b>LinkedIn</b><br>Hiring Assistant</td><td>Un agent superviseur et sept agents spécialisés. L'IA prépare un plan, puis l'exécute par petites tâches. Le travail long tourne en arrière-plan. Le recruteur garde la décision finale.</td><td>Même principe que notre agent #23 et ses agents. À reprendre : chaque conclusion de l'IA accompagnée de sa preuve.</td></tr>
<tr><td><b>Eightfold</b></td><td>L'IA sert à comprendre les CV et les postes. La note finale vient d'un modèle dédié, nourri de critères lisibles (compétences, titres).</td><td>Confirme notre choix : l'IA lit, le code note.</td></tr>
<tr><td><b>Mercor</b></td><td>Entretien vidéo de 20 minutes mené par l'IA, puis notation du candidat.</td><td>Fuite de données en mars 2026, par une brique logicielle tierce piégée. Limiter et contrôler nos dépendances.</td></tr>
<tr><td><b>Paradox</b><br>McHire</td><td>Assistant de discussion qui recrute pour McDonald's.</td><td>Jusqu'à 64 millions de dossiers exposés en 2025 : compte de test oublié (mot de passe 123456) et dossiers lisibles en changeant un numéro.</td></tr>
<tr><td><b>HackerRank</b><br>agent de tri</td><td>Six appels à l'IA par CV.</td><td>Le même CV a reçu de 66 à 99 sur 100 essais. Un texte invisible a fait monter un CV très faible à 91.</td></tr></table>
<h2 style="break-before:page;margin-top:0">2. Les fondations techniques</h2>
<table><tr><th style="width:19%">Plateforme</th><th>Ce qu'elle a fait</th><th style="width:38%">Notre décision</th></tr>
<tr><td><b>LinkedIn</b></td><td>Une seule application au départ (2003), découpée quand elle ne tenait plus : 150 services en 2010, 750 en 2015. Un journal central d'événements (Kafka).</td><td>Rester en une seule application modulaire. Un journal central : c'est l'Agent #28, dans notre base.</td></tr>
<tr><td><b>Gem</b><br>recherche de candidats</td><td>A quitté PostgreSQL pour Elasticsearch quand certaines recherches dépassaient 30 secondes. Aujourd'hui : plus de 200 millions de profils.</td><td>Garder PostgreSQL. Changer seulement si une recherche dépasse 1 seconde ou vers un million de profils.</td></tr>
<tr><td><b>Checkr</b><br>vérification de candidats</td><td>Accès du personnel aux données limité au besoin réel, clés séparées des données, tests d'intrusion par des tiers.</td><td>Repris dans l'Agent #28 et l'audit de sécurité.</td></tr></table>
<p><b>Forums.</b> Les développeurs de Hacker News conseillent surtout de commencer avec PostgreSQL et de changer si le classement ou le volume pose problème. Des difficultés sont rapportées autour de 1,5 à 4 millions d'enregistrements. Ce sont des témoignages, pas des mesures.</p>
<h2>3. Ce qui existe chez nous : vérifier à la source</h2>
<table><tr><th style="width:19%">Service</th><th>Ce qu'il offre</th><th style="width:38%">Usage possible</th></tr>
<tr><td><b>e-justice.ci</b><br>Côte d'Ivoire</td><td>Casier judiciaire délivré uniquement en ligne dans tout le pays depuis juin 2026 ; demandes d'authentification annoncées.</td><td>Niveau 4. À confirmer : l'accès pour une entreprise privée.</td></tr>
<tr><td><b>Verifdiploma</b></td><td>Vérification auprès des écoles, par API. Partenaire de l'INP-HB depuis 2023. Sénégal et Burkina Faso annoncés pour début 2026.</td><td>Niveau 2. À confirmer : tarif et écoles couvertes.</td></tr>
<tr><td><b>Smile ID</b></td><td>Pièce d'identité et selfie, par API. Côte d'Ivoire : deux bases officielles, plus de 10 millions d'identités. Sénégal : document et selfie.</td><td>Niveau 1. À confirmer : tarif.</td></tr>
<tr><td><b>Burkina Faso</b></td><td>Code QR sur le casier judiciaire informatisé.</td><td>Lire le code au lieu de juger la photo.</td></tr></table>
<p>C'est le point le plus important de cette étude. Une IA qui lit la photo d'un diplôme dit s'il paraît vrai. L'école dit s'il <b>est</b> vrai. Pour un tiers de confiance, c'est toute la différence.</p>
<h2 style="break-before:page;margin-top:0">4. Elite Job comparé à ces pratiques</h2>
<table><tr><th>Pratique</th><th style="width:33%">Chez nous</th><th style="width:36%">Décision</th></tr>
<tr><td>Agents spécialisés et superviseur</td><td>Oui</td><td>Garder</td></tr>
<tr><td>L'IA lit, le code décide de la note</td><td>Prévu pour le matching (T4)</td><td>Confirmé</td></tr>
<tr><td>Doute de l'IA : second modèle, sinon « en attente »</td><td>Oui</td><td>Garder</td></tr>
<tr><td>Consigne « ignorer les ordres contenus dans un document »</td><td><b>Absente de toutes les lectures de certification</b> : pièce d'identité, CV, diplôme, attestation, casier</td><td>L'ajouter partout, avec un test (lot 1)</td></tr>
<tr><td>Détection du texte invisible dans un CV</td><td>Non</td><td>À coder dans T2</td></tr>
<tr><td>Jeu de dossiers rejoué à chaque changement d'IA</td><td>Non</td><td>50 dossiers fictifs, stabilité mesurée (lot 3)</td></tr>
<tr><td>Vérification à la source</td><td>IFU des entreprises seulement</td><td>L'étendre aux candidats (lot 3)</td></tr>
<tr><td>Humain sur les refus définitifs</td><td>Non : 100 % IA, sans réexamen (décision du 20/12)</td><td>Décision de Patrick, voir ci-dessous</td></tr>
<tr><td>Accès à un dossier voisin en changeant un numéro</td><td>Contrôles présents, pas encore vérifiés route par route</td><td>Test automatique sur toutes les routes (lot 1)</td></tr></table>
<div style="break-inside:avoid"><h2>5. À décider par Patrick</h2>
<ol><li><b>Recours humain sur un rejet définitif.</b> LinkedIn laisse la décision finale à une personne. Chez nous, une IA peut rejeter un casier pour toujours, sans réexamen. Recommandation : garder la décision automatique, mais permettre une demande de réexamen par votre équipe.</li>
<li><b>Budget des vérifications à la source.</b> Verifdiploma et Smile ID sont payants. Recommandation : demander un devis à chacun, puis comparer au prix de vos paliers.</li></ol></div>
<h2>6. Limites de cette étude</h2>
<p>Les entreprises décrivent elles-mêmes leur architecture et publient rarement leurs résultats. Le site emploi.ci n'a pas pu être consulté. Aucun de ces services n'a été testé.</p>
<h2>7. Sources</h2><ol style="font-size:9pt">'''
S=["zenml.io/llmops-database/building-an-enterprise-grade-ai-agent-for-recruiting-at-scale (LinkedIn Hiring Assistant)","engineering.linkedin.com/architecture/brief-history-scaling-linkedin","eightfold.ai/engineering-blog/ai-powered-talent-matching-the-tech-behind-smarter-and-fairer-hiring","research.contrary.com/company/mercor","techcrunch.com/2026/03/31/mercor-says-it-was-hit-by-cyberattack-tied-to-compromise-of-open-source-litellm-project","ian.sh/mcdonalds ; bleepingcomputer.com (McHire, 11 juillet 2025)","pinggy.io/blog/hackerrank_open_source_ats_inconsistent_scoring","medium.com/gem-software/reaching-the-limits-of-full-text-search-on-postgres-189643be6006","news.ycombinator.com/item?id=33203370","checkr.com/trust-and-security","osiris.sn : la plateforme e-justice s'étend à l'ensemble des juridictions (30 juin 2026) ; Burkina Faso, le e-casier judiciaire","verifdiploma.com (API ; partenariat INP-HB, novembre 2023) ; wes.org (15 octobre 2025)","usesmileid.com/countries/cote-d-ivoire ; usesmileid.com/countries/senegal"]
c+=''.join(f'<li>{s}</li>' for s in S)+'</ol>'
h=f'<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Elite Job – Étude des plateformes de recrutement pilotées par l’IA</title>{css}</head><body><div class="tete"><h1>Les plateformes de recrutement pilotées par l’IA</h1><p>Elite Job · Étude d’architecture · 25 décembre 2026</p></div>{c}</body></html>'
open('/home/claude/t1/etude.html','w').write(h)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome'); g=b.new_page(); g.goto('file:///home/claude/t1/etude.html')
    g.pdf(path='/home/claude/elitejob/docs/etudes/EliteJob_Etude_Plateformes_IA.pdf',prefer_css_page_size=True,print_background=True,display_header_footer=True,header_template='<span></span>',tagged=True,footer_template='<div style="font:8pt Inter;color:#4a5a69;width:100%;padding:0 18mm;display:flex;justify-content:space-between"><span>Elite Job · Étude d’architecture · Confidentiel</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>'); b.close()
