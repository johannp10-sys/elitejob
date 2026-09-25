from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    Preformatted,
    Table,
    TableStyle,
)

OUTPUT_PATH = "backend-structure-recap.pdf"

styles = getSampleStyleSheet()

title_style = ParagraphStyle(
    "TitleFR", parent=styles["Title"], fontSize=20, spaceAfter=6
)
subtitle_style = ParagraphStyle(
    "SubtitleFR", parent=styles["Normal"], fontSize=10, textColor=colors.grey, spaceAfter=18
)
h2 = ParagraphStyle(
    "H2FR", parent=styles["Heading2"], fontSize=13, spaceBefore=16, spaceAfter=8,
    textColor=colors.HexColor("#1a1a2e"),
)
h3 = ParagraphStyle(
    "H3FR", parent=styles["Heading3"], fontSize=11, spaceBefore=10, spaceAfter=4,
    textColor=colors.HexColor("#333"),
)
body = ParagraphStyle(
    "BodyFR", parent=styles["Normal"], fontSize=9.5, leading=14, spaceAfter=6,
)
code = ParagraphStyle(
    "CodeFR", parent=styles["Code"], fontSize=8.5, leading=11,
    backColor=colors.HexColor("#f4f4f8"), borderPadding=6,
)
note = ParagraphStyle(
    "NoteFR", parent=styles["Normal"], fontSize=9, leading=13,
    textColor=colors.HexColor("#5a3d00"), backColor=colors.HexColor("#fff8e6"),
    borderPadding=8, spaceAfter=6,
)

doc = SimpleDocTemplate(
    OUTPUT_PATH,
    pagesize=A4,
    leftMargin=2 * cm,
    rightMargin=2 * cm,
    topMargin=2 * cm,
    bottomMargin=2 * cm,
    title="Elite Job — Structure Backend",
)

story = []

story.append(Paragraph("Elite Job — Structure backend (Étape 2)", title_style))
story.append(Paragraph(
    "Mise en place de /src/agents/ : Agent #21 (accès Supabase) et Agent #19 (squelette consentements) "
    "— suite du schéma Supabase de l'Étape 1.",
    subtitle_style,
))

story.append(Paragraph("1. Langage retenu : Node.js + TypeScript", h2))
story.append(Paragraph(
    "Trois raisons : (1) le client officiel Supabase (<b>@supabase/supabase-js</b>) est plus mûr que "
    "son équivalent Python ; (2) TypeScript reproduit les contraintes CHECK de la migration SQL sous forme "
    "de types littéraux, bloquant les fautes de frappe (ex. \"bronse\") à la compilation ; "
    "(3) cohérent avec le déploiement Lambda prévu par DT-003 (démarrage plus léger que Python).",
    body,
))

story.append(Paragraph("2. Arborescence créée", h2))
tree = """C:\\dev\\elitejob-claude\\
├── package.json
├── tsconfig.json
├── .env.example
├── .gitignore
└── src/
    ├── shared/
    │   └── types.ts
    └── agents/
        └── transversal/
            ├── agent-21-supabase/
            │   ├── client.ts        (connexion Supabase, clé service_role)
            │   ├── repository.ts    (requêtes typées : consentements)
            │   └── index.ts         (seul point d'entrée public)
            └── agent-19-consentements/
                └── index.ts         (squelette consentement non-remboursement)"""
story.append(Preformatted(tree, code))

story.append(Paragraph("3. Rôle de chaque fichier", h2))

story.append(Paragraph("src/shared/types.ts", h3))
story.append(Paragraph(
    "Types partagés miroir des domaines CHECK de la migration Supabase : PalierCandidat, PaysCode, "
    "TariffSource, NiveauSeniorite, StatutCertificationNiveau, TypeStructureEntreprise, IfuStatut, "
    "PalierPays, ProduitGrilleTarifaire, TypeTransaction, TypeReaction, StatutFiltreCommentaire. "
    "Source unique pour éviter que deux agents divergent sur l'orthographe d'une valeur.",
    body,
))

story.append(Paragraph("src/agents/transversal/agent-21-supabase/client.ts", h3))
story.append(Paragraph(
    "Crée et mémorise (singleton) le client Supabase à partir de SUPABASE_URL et "
    "SUPABASE_SERVICE_ROLE_KEY (variables d'environnement). Lève une erreur explicite si l'une "
    "des deux est absente. C'est le seul fichier du projet censé importer @supabase/supabase-js.",
    body,
))

story.append(Paragraph("src/agents/transversal/agent-21-supabase/repository.ts", h3))
story.append(Paragraph(
    "Requêtes typées exposées par Agent #21 — pour l'instant, uniquement lire/écrire le consentement "
    "non-remboursement sur candidats et entreprises (4 fonctions). Volontairement restreint à ce dont "
    "Agent #19 a besoin aujourd'hui ; pas de CRUD générique anticipé sur les 7 tables.",
    body,
))

story.append(Paragraph("src/agents/transversal/agent-21-supabase/index.ts", h3))
story.append(Paragraph(
    "Barrel : ré-exporte client.ts et repository.ts. Convention du projet : tout autre agent importe "
    "depuis ce fichier (\"../agent-21-supabase\"), jamais depuis client.ts ou repository.ts directement.",
    body,
))

story.append(Paragraph("src/agents/transversal/agent-19-consentements/index.ts", h3))
story.append(Paragraph(
    "Squelette Agent #19, scopé au consentement non-remboursement (CLAUDE.md, règle #2). Expose "
    "verifierConsentementNonRemboursement() et capturerConsentementNonRemboursement(), qui passent "
    "systématiquement par Agent #21 — aucun accès direct à Supabase dans ce module.",
    body,
))

story.append(Paragraph("4. Points d'architecture à retenir", h2))

points = [
    ["Règle", "Traduction dans le code"],
    ["Agent #21 seul point de passage vers la base",
     "Discipline de code (imports), pas encore une barrière technique dure — "
     "envisageable via une règle de lint quand il y aura plus d'agents."],
    ["Non-remboursement universel (candidat + entreprise)",
     "repository.ts expose les 4 fonctions symétriques pour les deux entités."],
    ["Pas d'invention au-delà du schéma existant",
     "CGU candidat / contrat protection recruteur non modélisés en base → TODO explicite "
     "dans agent-19, plutôt qu'une colonne improvisée."],
]
tbl = Table(points, colWidths=[6.5 * cm, 10 * cm])
tbl.setStyle(TableStyle([
    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1a1a2e")),
    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
    ("FONTSIZE", (0, 0), (-1, -1), 9),
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cccccc")),
    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f7f7fa")]),
    ("TOPPADDING", (0, 0), (-1, -1), 6),
    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ("LEFTPADDING", (0, 0), (-1, -1), 6),
    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
]))
story.append(tbl)

story.append(Spacer(1, 10))
story.append(Paragraph(
    "État : brouillon non exécuté. package.json / tsconfig.json créés mais npm install et la "
    "vérification de compilation (npm run typecheck) n'ont pas encore été lancés — en attente de "
    "validation.",
    note,
))

doc.build(story)
print(f"PDF généré : {OUTPUT_PATH}")
