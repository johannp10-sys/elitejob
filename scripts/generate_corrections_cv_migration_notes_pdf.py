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

OUTPUT_PATH = "corrections-cv-migration-notes.pdf"

styles = getSampleStyleSheet()

title_style = ParagraphStyle("TitleFR", parent=styles["Title"], fontSize=19, spaceAfter=4)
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
body = ParagraphStyle("BodyFR", parent=styles["Normal"], fontSize=9.5, leading=14, spaceAfter=6)
code = ParagraphStyle(
    "CodeFR", parent=styles["Code"], fontSize=8, leading=10.5,
    backColor=colors.HexColor("#f4f4f8"), borderPadding=6,
)
warn = ParagraphStyle(
    "WarnFR", parent=styles["Normal"], fontSize=9, leading=13,
    textColor=colors.HexColor("#7a1f1f"), backColor=colors.HexColor("#fdeeee"),
    borderPadding=8, spaceAfter=6,
)
ok_style = ParagraphStyle(
    "OkFR", parent=styles["Normal"], fontSize=9, leading=13,
    textColor=colors.HexColor("#0d3d00"), backColor=colors.HexColor("#edf7e6"),
    borderPadding=8, spaceAfter=6,
)
status_style = ParagraphStyle(
    "StatusFR", parent=styles["Normal"], fontSize=9.5, leading=13,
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
    title="Elite Job — Migration corrections_cv, analyse",
)

story = []

story.append(Paragraph("Migration corrections_cv — analyse détaillée", title_style))
story.append(Paragraph(
    "Fichier : supabase/migrations/20260917010000_corrections_cv.sql — explication section par "
    "section avant db push, avec analyse ciblée du remplacement de grille_tarifaire_produit_check.",
    subtitle_style,
))

story.append(Paragraph(
    "État : en attente de décision. Un manque a été identifié (section 2) — la migration n'est "
    "pas encore poussée.",
    status_style,
))

# ---------------------------------------------------------------------------
story.append(Paragraph("1. Remplacement de grille_tarifaire_produit_check", h2))

story.append(Preformatted(
    "alter table grille_tarifaire drop constraint grille_tarifaire_produit_check;\n\n"
    "alter table grille_tarifaire add constraint grille_tarifaire_produit_check check (\n"
    "  produit in ('bronze', 'argent', 'or', 'diamant', 'certif_entreprise',\n"
    "              'abonnement_bas', 'abonnement_haut', 'correction_cv')\n"
    ");",
    code,
))

story.append(Paragraph("Ce que fait précisément cette contrainte", h3))
story.append(Paragraph(
    "Elle vérifie une seule chose : que la valeur écrite dans la colonne produit fait partie "
    "d'une liste fixe de mots autorisés. Elle ne compare aucun prix, ne regarde pas palier_pays, "
    "ne sait rien des autres lignes de la table. L'ancienne version listait 7 valeurs ; la "
    "nouvelle en liste 8 (ajout de 'correction_cv'). C'est tout ce que ce remplacement change.",
    body,
))

story.append(Paragraph("Ce qu'elle n'est PAS", h3))
story.append(Paragraph(
    "Ce n'est pas la contrainte qui vérifie la monotonie bronze &lt; argent &lt; or &lt; diamant "
    "&lt; certif_entreprise. Cette vérification vit dans un objet complètement différent : le "
    "trigger trg_grille_tarifaire_coherence (fonction fn_check_grille_coherence), créé dans la "
    "première migration (20260916000000_init_schema.sql). Il compare les prix entre eux pour un "
    "même palier_pays, à chaque insert/update — indépendamment de la contrainte produit_check. "
    "Le DROP+ADD CONSTRAINT ne touche ni ne recrée ce trigger ; il reste actif exactement comme "
    "avant.",
    body,
))
story.append(Paragraph(
    "Conclusion vérifiée : la monotonie bronze&lt;argent&lt;or&lt;diamant&lt;certif_entreprise "
    "n'est PAS affaiblie par ce changement.",
    ok_style,
))

story.append(Paragraph("Point de vigilance sur le nom de la contrainte", h3))
story.append(Paragraph(
    "grille_tarifaire_produit_check n'est pas un nom choisi manuellement — c'est la convention de "
    "nommage automatique de Postgres (&lt;table&gt;_&lt;colonne&gt;_check) pour une contrainte "
    "anonyme unique sur une colonne, posée inline dans le CREATE TABLE original. Ce nom n'a pas "
    "été vérifié directement en base (pas de requête information_schema lancée). Si le nom réel "
    "diffère, le DROP échouera proprement (Postgres refuse un DROP sur un nom inexistant — aucun "
    "risque de supprimer la mauvaise contrainte). En cas d'échec au push, l'erreur exacte sera "
    "montrée plutôt que de deviner un autre nom.",
    body,
))

# ---------------------------------------------------------------------------
story.append(Paragraph("2. Manque identifié : prix correction_cv entre les deux paliers pays", h2))
story.append(Paragraph(
    "Exigence formulée : correction_cv doit avoir le même prix dans palier_1 et palier_2.",
    body,
))
story.append(Paragraph(
    "Constat après vérification : rien dans cette migration ni dans la précédente n'impose cette "
    "règle. Le trigger de cohérence ne compare que des produits différents au sein d'un même "
    "palier_pays (bronze vs argent vs or... pour palier_1, séparément pour palier_2) — il ne "
    "compare jamais un même produit entre les deux paliers. La contrainte unique(produit, "
    "palier_pays) empêche seulement les doublons, pas les prix incohérents entre les deux lignes. "
    "Concrètement, rien n'empêcherait aujourd'hui d'insérer correction_cv à 1 000 F pour palier_1 "
    "et à 1 500 F pour palier_2.",
    body,
))
story.append(Paragraph(
    "Ce n'est pas un affaiblissement (cette règle n'a jamais existé, elle ne pouvait donc pas "
    "être affaiblie) — mais c'est un vrai manque par rapport à l'exigence actuelle.",
    warn,
))

story.append(Paragraph("Correctif proposé (extension de fn_check_grille_coherence)", h3))
story.append(Preformatted(
    "select prix into v_correction_p1 from grille_tarifaire\n"
    "  where palier_pays = 'palier_1' and produit = 'correction_cv';\n"
    "select prix into v_correction_p2 from grille_tarifaire\n"
    "  where palier_pays = 'palier_2' and produit = 'correction_cv';\n\n"
    "if v_correction_p1 is not null and v_correction_p2 is not null\n"
    "   and v_correction_p1 <> v_correction_p2 then\n"
    "  raise exception\n"
    "    'Incohérence grille : correction_cv doit avoir le même prix dans palier_1 (%) et palier_2 (%)',\n"
    "    v_correction_p1, v_correction_p2;\n"
    "end if;",
    code,
))
story.append(Paragraph(
    "Ajouté à la fin du corps existant de la fonction (avant `return new;`), avant toute autre "
    "modification de la table grille_tarifaire.",
    body,
))

# ---------------------------------------------------------------------------
story.append(Paragraph("3. Reste de la migration (rappel rapide)", h2))

rows = [
    ["Section", "Contenu"],
    ["Table corrections_cv",
     "id, candidat_id, niveau (2 ou 3), statut (5 valeurs traçant le flux de correction), "
     "champ_corrige (descriptif uniquement), motif, transaction_id (nullable, voie payante)."],
    ["Index idx_corrections_cv_candidat",
     "Accélère la recherche par (candidat_id, niveau) — même principe que les index déjà en place."],
    ["Trigger trg_corrections_cv_updated_at",
     "Réutilise fn_set_updated_at (déjà créée) — remplit updated_at automatiquement."],
    ["RLS activée, sans policy",
     "Même modèle que toutes les autres tables : accès réservé à la clé service_role (Agent #21)."],
]
tbl = Table(rows, colWidths=[5.5 * cm, 10.5 * cm])
tbl.setStyle(TableStyle([
    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1a1a2e")),
    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
    ("FONTSIZE", (0, 0), (-1, -1), 8.8),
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
    "Décision en attente : ajouter le correctif de la section 2 au fichier de migration avant "
    "db push, ou pousser tel quel et traiter ce manque séparément.",
    status_style,
))

doc.build(story)
print(f"PDF genere : {OUTPUT_PATH}")
