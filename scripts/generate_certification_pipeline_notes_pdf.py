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
    ListFlowable,
    ListItem,
)

OUTPUT_PATH = "certification-pipeline-notes.pdf"

styles = getSampleStyleSheet()

title_style = ParagraphStyle(
    "TitleFR", parent=styles["Title"], fontSize=19, spaceAfter=4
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
warn = ParagraphStyle(
    "WarnFR", parent=styles["Normal"], fontSize=9, leading=13,
    textColor=colors.HexColor("#7a1f1f"), backColor=colors.HexColor("#fdeeee"),
    borderPadding=8, spaceAfter=6,
)
note = ParagraphStyle(
    "NoteFR", parent=styles["Normal"], fontSize=9, leading=13,
    textColor=colors.HexColor("#5a3d00"), backColor=colors.HexColor("#fff8e6"),
    borderPadding=8, spaceAfter=6,
)
status_style = ParagraphStyle(
    "StatusFR", parent=styles["Normal"], fontSize=9.5, leading=13,
    textColor=colors.HexColor("#0d3d00"), backColor=colors.HexColor("#edf7e6"),
    borderPadding=8, spaceAfter=6,
)

doc = SimpleDocTemplate(
    OUTPUT_PATH,
    pagesize=A4,
    leftMargin=2 * cm,
    rightMargin=2 * cm,
    topMargin=2 * cm,
    bottomMargin=2 * cm,
    title="Elite Job — Pipeline de certification, observations",
)

story = []

story.append(Paragraph(
    "Pipeline de certification — Temps 1 (Agent #23 + Agent #1)", title_style
))
story.append(Paragraph(
    "Observations de conception et points à trancher avant d'écrire du code. "
    "Rien n'a encore été implémenté à ce stade.",
    subtitle_style,
))

story.append(Paragraph(
    "État actuel : en attente de décision. Les trois questions de la section 4 "
    "ont été posées et volontairement laissées sans réponse — ce document sert "
    "de référence pour y revenir plus tard.",
    status_style,
))

# ---------------------------------------------------------------------------
story.append(Paragraph("1. Périmètre de cette étape", h2))
story.append(Paragraph(
    "Sur demande explicite : uniquement Agent #23 (orchestrateur) et Agent #1 (identité). "
    "Les Agents #2 (diplômes), #3 (expérience) et #4 (intégrité) seront traités dans un "
    "second temps, une fois la structure d'orchestration validée.",
    body,
))

# ---------------------------------------------------------------------------
story.append(Paragraph("2. Structure de dossiers proposée", h2))
tree = """/src/agents/certification/
  types.ts                    (types partagés du pipeline)
  agent-23-orchestrateur/
    index.ts                  (orchestrateur : upload groupé -> appel #1, puis #2-#4 plus tard)
  agent-1-identite/
    index.ts                  (point d'entrée public)
    etape0.ts                 (téléphone/email : SMS, lien, unicité)
    verification-cni.ts       (CNI + repli tarifaire)
    sms.ts / email.ts         (abstractions d'envoi, implémentation simulée)"""
story.append(Preformatted(tree, code))
story.append(Paragraph(
    "Cohérent avec DT-002 (monolithe modulaire) : pas d'appel HTTP entre agents, "
    "uniquement des imports TypeScript et des appels de fonction directs — même "
    "principe que l'échange déjà en place entre Agent #19 et Agent #21.",
    body,
))

# ---------------------------------------------------------------------------
story.append(Paragraph("3. Format d'échange Agent #23 ↔ Agent #1", h2))
story.append(Paragraph(
    "Agent #23 appelle verifierIdentite(candidatId, documentCni) sur Agent #1, qui renvoie "
    "un objet typé :",
    body,
))
iface = """interface ResultatVerificationNiveau {
  niveau: 1;
  statut: 'valide' | 'suspendu' | 'rejete' | 'en_attente';
  motifBlocage?: string;
  propositionTariffCountry?: { pays: PaysCode; source: 'n1_fallback' };
}"""
story.append(Preformatted(iface, code))

story.append(Paragraph("Point de conception découvert : propriété de l'écriture tariff_country", h3))
story.append(Paragraph(
    "Agent #1 ne doit <b>jamais</b> écrire tariff_country lui-même — il ne fait que le "
    "proposer. Raison concrète : la règle 3.3 de BACKEND_SPEC.md dit que la priorité 1 "
    "(attestation de travail, Agent #3) passe avant la priorité 2 (repli, Agent #1). Or le "
    "trigger fn_lock_tariff_country (migration Supabase) verrouille tariff_country dès la "
    "première écriture. Si Agent #1 écrivait directement sa proposition de repli, et "
    "qu'Agent #3 trouve ensuite une attestation valide, la base refuserait la correction — "
    "verrouillée trop tôt.",
    body,
))
story.append(Paragraph(
    "Décision adoptée : Agent #1 renvoie une proposition ; Agent #23 (via Agent #21) fait "
    "l'unique écriture, en arbitrant les priorités. Pour l'instant (Agent #3 n'existe pas "
    "encore), la proposition de repli d'Agent #1 est la seule disponible, donc #23 l'écrit "
    "directement — mais la fonction d'arbitrage sera déjà prête à recevoir une proposition "
    "\"attestation\" prioritaire quand #3 arrivera, sans retoucher #1.",
    body,
))

# ---------------------------------------------------------------------------
story.append(Paragraph("4. Trois points bloquants — décisions en attente", h2))

story.append(Paragraph("4.1 — Stockage du code SMS / token email", h3))
story.append(Paragraph(
    "Le code SMS (5 chiffres, expiration 120s) et le token de lien email doivent être "
    "stockés côté serveur pour être vérifiés. Aucune colonne prévue pour ça dans candidats.",
    body,
))
options_41 = [
    ["Option", "Description"],
    ["Nouvelle table dédiée (recommandé)",
     "Table verifications_contact (candidat_id, canal, code/token, expire_le, consomme, "
     "tentatives). Nécessaire pour Lambda (DT-003) : la mémoire d'un process ne survit pas "
     "entre invocations, donc l'état doit vivre en base. Requiert une petite migration "
     "Supabase avant de coder #1."],
    ["En mémoire pour l'instant",
     "Plus rapide à coder maintenant, mais cassera dès le passage à Lambda (chaque "
     "invocation démarre sans mémoire partagée) — à refaire plus tard obligatoirement."],
]

story.append(Paragraph("4.2 — Vérification CNI et dépendance à Agent #22 (DeepSeek)", h3))
story.append(Paragraph(
    "La vérification CNI d'Agent #1 est censée faire de l'OCR/analyse de document, ce qui "
    "passe normalement par Agent #22 — qui n'existe pas encore dans le projet.",
    body,
))
options_42 = [
    ["Option", "Description"],
    ["Bouchon simulé (recommandé)",
     "verifierCni() renvoie un résultat simulé/injectable (comme le SMS), avec un TODO "
     "explicite pour brancher Agent #22 quand il existera. Évite de construire #22 en "
     "avance de phase."],
    ["Implémenter aussi un mini Agent #22",
     "Sort du périmètre annoncé (#23 + #1 seulement) pour poser les bases de l'appel "
     "DeepSeek maintenant."],
]

story.append(Paragraph("4.3 — Suspension 72h : comportement à l'expiration", h3))
story.append(Paragraph(
    "La suspension de 72h en cas d'incohérence n'est documentée dans aucun des trois "
    "fichiers de référence (CLAUDE.md, BACKEND_SPEC.md, DECISIONS_TECHNIQUES.md) — c'est "
    "une règle introduite directement dans la demande. Reste à définir ce qui se passe "
    "automatiquement quand les 72h s'écoulent sans résolution.",
    body,
))
options_43 = [
    ["Option", "Description"],
    ["Rien d'automatique pour l'instant",
     "Le délai est stocké (ex. suspendu_jusqu_a) mais aucun job ne l'exploite encore — un "
     "agent futur (#16 notification ?) s'en chargera. Aucun agent planificateur/cron "
     "n'existe encore dans le projet."],
    ["Auto-rejet après 72h",
     "Si le candidat n'a pas resoumis de correction dans les 72h, le niveau passe "
     "automatiquement de suspendu à rejete. Nécessite un job planifié (cron Lambda) "
     "qu'on n'a pas encore."],
    ["Retour automatique en attente",
     "Après 72h, le niveau repasse en_attente pour ré-évaluation manuelle. Même besoin "
     "de job planifié."],
]


def build_options_table(rows):
    t = Table(rows, colWidths=[5.5 * cm, 11 * cm])
    t.setStyle(TableStyle([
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
    return t


story.append(build_options_table(options_41))
story.append(Spacer(1, 10))
story.append(build_options_table(options_42))
story.append(Spacer(1, 10))
story.append(build_options_table(options_43))

story.append(Paragraph(
    "Ces trois questions ont été posées et volontairement laissées sans réponse par "
    "vous — aucune décision n'a été prise, aucun code n'a été écrit en conséquence.",
    warn,
))

# ---------------------------------------------------------------------------
story.append(Paragraph("5. Envoi du SMS (Étape 0)", h2))
story.append(Paragraph(
    "Interface EnvoyeurSms (une seule méthode envoyer(telephone, message)), avec une seule "
    "implémentation prévue pour l'instant : simulée (log console, pas d'envoi réel). Tout "
    "le reste (génération du code à 5 chiffres, expiration 120s, vérification) est réel et "
    "testable — seul le \"dernier kilomètre\" réseau est un bouchon, remplaçable sans "
    "toucher à la logique métier.",
    body,
))
story.append(Paragraph("Recommandation fournisseur (à valider, pas tranchée)", h3))
story.append(ListFlowable(
    [
        ListItem(Paragraph(
            "Infobip ou Twilio : couverture large documentée, faciles à intégrer, mais la "
            "délivrabilité réelle vers les réseaux ouest-africains francophones (CI, SN, ML, "
            "BF, NE) doit être testée avec de vrais envois avant de trancher.",
            body,
        )),
        ListItem(Paragraph(
            "Éviter les intégrations directes par opérateur (Orange/MTN) pour l'instant — "
            "même logique que la recommandation CLAUDE.md sur les paiements : ça fragmente "
            "l'effort dès le départ (contrats séparés par pays).",
            body,
        )),
    ],
    bulletType="bullet",
))
story.append(Paragraph(
    "Ce n'est pas une décision technique tranchée par Claude Code — c'est un choix "
    "fournisseur/business qui revient à l'utilisateur, comme pour l'agrégateur de paiement.",
    note,
))

doc.build(story)
print(f"PDF genere : {OUTPUT_PATH}")
