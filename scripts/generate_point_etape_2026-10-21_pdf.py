from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

OUTPUT_PATH = "POINT_ETAPE_ET_SKILLS_2026-10-21.pdf"

styles = getSampleStyleSheet()
title = ParagraphStyle("T", parent=styles["Title"], fontSize=19, spaceAfter=4)
sub = ParagraphStyle("S", parent=styles["Normal"], fontSize=10, textColor=colors.grey, spaceAfter=14)
h2 = ParagraphStyle("H2", parent=styles["Heading2"], fontSize=13, spaceBefore=14, spaceAfter=6,
                    textColor=colors.HexColor("#1a1a2e"))
body = ParagraphStyle("B", parent=styles["Normal"], fontSize=9.5, leading=14, spaceAfter=5)
cell = ParagraphStyle("Cell", parent=styles["Normal"], fontSize=8.6, leading=11)
warn = ParagraphStyle("W", parent=styles["Normal"], fontSize=9, leading=13,
                      textColor=colors.HexColor("#5a3d00"), backColor=colors.HexColor("#fff8e6"),
                      borderPadding=8, spaceAfter=6)


def table(rows, widths):
    data = [[Paragraph(str(c), cell) for c in r] for r in rows]
    t = Table(data, colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1a1a2e")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cccccc")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f7f7fa")]),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5),
    ]))
    # En-tête en blanc
    for i in range(len(rows[0])):
        data[0][i] = Paragraph("<font color='white'><b>%s</b></font>" % rows[0][i], cell)
    return t


def P(text):
    return Paragraph(text, body)


story = []
story.append(Paragraph("Elite Job - Point d'étape et usage des skills", title))
story.append(Paragraph("21/10/2026 - état du code et de la base, décisions du fondateur, points ouverts", sub))

story.append(Paragraph("1. En résumé", h2))
story.append(P("Le travail de cette période est <b>écrit et testé en local</b> (143 tests verts, typecheck et lint sans erreur au dernier "
               "contrôle) mais <b>rien n'est sauvegardé ailleurs</b> : aucune des 5 nouvelles migrations n'est poussée dans "
               "Supabase, aucun commit n'a été fait depuis le commit initial, et le dépôt n'est pas sur GitHub."))
story.append(Paragraph("Risque principal : une panne du poste ferait perdre environ 49 fichiers modifiés ou nouveaux. "
                       "Un commit local est la première protection à prendre.", warn))

story.append(Paragraph("2. Ce qui est codé et testé", h2))
story.append(table([
    ["Domaine", "Contenu", "Fichier"],
    ["Grille tarifaire", "Grille officielle du 26/09/2026 : paliers candidats, services (CV, lettre, mail, pack complet, simulation d'entretien), "
     "Conseils RH et diagnostic CV gratuits, révélation de profil, 5 abonnements recruteurs dont Platinium (1 900 000 F, prix unique, accès API, "
     "analyse illimitée, 2 utilisateurs). Ancien Pack RH abandonné.", "migrations 20260926010000 et 20260926020000"],
    ["Analyse multi-CV", "Prix dégressif par tranche de volume (2 000 F à 800 F par CV, jusqu'à 500 CV), même prix dans les deux paliers.", "20260926020000"],
    ["Prix modifiables", "Aucun prix en dur ; tout est dans des tables. Chaque changement est tracé (ancien, nouveau, acteur, date) dans historique_prix. "
     "Cohérence vérifiée à la fin de la transaction.", "20260926020000"],
    ["Équipe de la plateforme", "Un seul super-administrateur (le fondateur) crée les comptes, affecte les droits, désactive. Droits vérifiés dans la base. "
     "Journal d'administration.", "20260926030000, agent-21 equipe-plateforme.ts"],
    ["Flux financier (lot 1)", "Transactions non modifiables, statuts définitifs et historisés ; pas de paiement confirmé, pas de service ; service offert par le "
     "super-administrateur avec motif obligatoire ; relevés et versements de l'agrégateur ; écarts de rapprochement ; état des paiements par service, pays, "
     "type d'utilisateur et statut.", "20260926040000"],
], [3.2 * cm, 10.6 * cm, 3.4 * cm]))

story.append(Paragraph("3. Ce qui n'est pas sauvegardé", h2))
story.append(table([
    ["Élément", "État", "Action"],
    ["Migrations dans Supabase", "5 migrations locales non poussées (au dernier contrôle, la base distante s'arrêtait au 25/09). "
     "Le jeton d'accès est refusé (« Invalid access token »).", "Renouveler le jeton soi-même, puis db push avec accord explicite"],
    ["Commit local", "Un seul commit (initial). Environ 49 fichiers modifiés ou nouveaux.", "Commit à faire"],
    ["GitHub", "Aucun dépôt distant. Le fondateur n'a pas tranché ; le crédit cloud de 100 $ expire le 5 novembre.", "Décision du fondateur"],
], [3.8 * cm, 9.0 * cm, 4.4 * cm]))

story.append(Paragraph("4. Décisions du fondateur (21/10/2026)", h2))
for t in [
    "Un seul administrateur (le fondateur), qui crée les autres utilisateurs et leur affecte les droits ; seule l'équipe de la plateforme est concernée pour l'instant.",
    "Les modifications de prix prennent effet immédiatement, partout ; rien n'est codé en dur.",
    "Un recruteur présent dans plusieurs pays prend un abonnement par pays (un RCCM par pays).",
    "Service offert sans paiement : possible, réservé au fondateur, motif obligatoire, compté à part.",
    "Tous les paiements passent par un agrégateur ; plusieurs agrégateurs possibles (pilote, puis extension à toute l'Afrique, par exemple le Nigeria). "
    "L'agrégateur n'est pas encore choisi : il doit d'abord voir la plateforme.",
    "Les frais de l'agrégateur (commission) seront saisis plus tard par le fondateur.",
    "L'administrateur doit pouvoir ajouter un pays.",
    "Finance dans la console : liste des clients d'un pays sur une période avec service, montant, date ; ce que chaque service rapporte ; ce que l'agrégateur doit remettre.",
]:
    story.append(P("- " + t))

story.append(Paragraph("5. À construire (lot 2 Finance, après relecture)", h2))
for t in [
    "Table des pays gérée par l'administrateur (devise, palier, état en préparation, ouvert, fermé), avec vérification avant ouverture. "
    "À remplacer : la colonne transactions.pays contient aujourd'hui une liste codée en dur (CI, SN, ML, BF, NE), contraire à la règle du projet.",
    "Agrégateurs multiples et barème de frais modifiable (vide au départ, versionné par date).",
    "Devise sur chaque transaction ; totaux par devise, jamais additionnés entre devises.",
    "Liste des paiements filtrable (service, pays, période, statut, type de client) ; ce que chaque service rapporte : brut, frais, net attendu, versé, écart, "
    "réel ou estimé ; nombre de CV analysés pour l'analyse multi-CV.",
    "Jeu de données fictives de démonstration pour l'agrégateur, en option.",
]:
    story.append(P("- " + t))

story.append(Paragraph("6. Points ouverts", h2))
story.append(table([
    ["Sujet", "Question"],
    ["Devise du Nigeria", "Grille de prix propre en naira, ou conversion depuis le XOF ?"],
    ["Double authentification", "Obligatoire pour l'équipe ? À brancher sur Supabase Auth."],
    ["Seuil de confirmation", "À partir de quelle variation de prix demander une confirmation renforcée ?"],
    ["Durée de conservation des journaux", "Combien de mois ? Les lois des 5 pays peuvent imposer des durées."],
    ["Utilisateurs inclus Bronze à Diamant", "Aucune limite appliquée pour l'instant ; seul Platinium en a 2."],
    ["Abonnement par pays et Platinium", "L'abonnement par pays s'applique-t-il aussi à Platinium ?"],
    ["Conception de l'API", "Clés, authentification, quotas : à concevoir."],
    ["Écran de la console", "La couche serveur est prête ; l'écran viendra avec l'interface."],
], [5.2 * cm, 12.0 * cm]))

story.append(Paragraph("7. Usage des skills et des agents", h2))
story.append(P("<b>Constat honnête :</b> sur cette période, aucun skill n'a été appelé via l'outil Skill. Le travail s'est fait avec les outils de base "
               "(lecture et écriture de fichiers, shell, tests npm, tsc, eslint) et les règles du projet (CLAUDE.md, DECISIONS_TECHNIQUES.md, QUESTIONS.md). "
               "Les relectures spécialisées n'avaient pas été lancées avant la demande du fondateur."))
story.append(P("Une section « Skills et agents à utiliser » a été ajoutée au CLAUDE.md du projet (section 10), pour que la règle s'applique à chaque session."))
story.append(table([
    ["Outil", "Quand", "Statut"],
    ["Agent ecc:database-reviewer", "Avant tout db push : sécurité RLS, triggers, ordre des migrations, performances", "Lancé le 21/10, rapport en attente"],
    ["Agent ecc:security-reviewer", "Après tout code touchant droits, paiements, données personnelles", "Bloqué par une protection de l'installation (pas de dépôt distant de référence) ; revue à faire autrement ou après réglage par le fondateur"],
    ["Agent ecc:typescript-reviewer", "Après chaque lot de TypeScript", "À lancer"],
    ["Skill ecc:plan", "Avant toute fonctionnalité de plus d'un fichier", "À appliquer au lot 2"],
    ["Skill ecc:tdd-workflow", "Test d'abord, puis le code", "Partiellement appliqué (tests écrits avec le code)"],
    ["Skills ecc:database-migrations, ecc:postgres-patterns", "Nouvelles migrations", "Recommandés"],
    ["Skill ecc:architecture-decision-records", "Consigner les décisions en DT-0xx", "Recommandé"],
    ["Skill ecc:verification-loop et commande /code-review", "Avant de déclarer un lot terminé", "Recommandés"],
    ["Agent ecc:opensource-sanitizer ou skill ecc:security-review", "Avant toute publication sur GitHub", "Recommandés"],
], [5.2 * cm, 6.6 * cm, 5.4 * cm]))
story.append(P("Les skills de pilotage du projet Placement d'Oumar (C:\\dev\\CLAUDE.md) ne s'appliquent pas à EliteJob."))

story.append(Paragraph("8. Prochaines étapes proposées", h2))
for i, t in enumerate([
    "Recevoir le rapport de la relecture SQL et traiter les constats bloquants.",
    "Faire la revue de sécurité (agent ou skill) et rapporter les constats.",
    "Commit local pour sauvegarder le travail.",
    "Renouveler le jeton Supabase (par le fondateur), puis pousser les migrations avec accord explicite.",
    "Construire le lot 2 Finance (pays, agrégateurs, barème de frais, devises, états de paiement).",
    "Décider pour GitHub avant le 5 novembre si le crédit cloud doit être utilisé.",
], 1):
    story.append(P("%d. %s" % (i, t)))

doc = SimpleDocTemplate(OUTPUT_PATH, pagesize=A4, leftMargin=1.8 * cm, rightMargin=1.8 * cm,
                        topMargin=1.8 * cm, bottomMargin=1.8 * cm,
                        title="Elite Job - Point d'étape et usage des skills", author="Elite Job")
doc.build(story)
print("OK", OUTPUT_PATH)
