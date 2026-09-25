from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Preformatted, Table, TableStyle

OUTPUT_PATH = "MEMO_ETAT_PROJET_2026-09-25.pdf"

styles = getSampleStyleSheet()
title = ParagraphStyle("T", parent=styles["Title"], fontSize=19, spaceAfter=4)
sub = ParagraphStyle("S", parent=styles["Normal"], fontSize=10, textColor=colors.grey, spaceAfter=14)
h2 = ParagraphStyle("H2", parent=styles["Heading2"], fontSize=13, spaceBefore=14, spaceAfter=6,
                    textColor=colors.HexColor("#1a1a2e"))
body = ParagraphStyle("B", parent=styles["Normal"], fontSize=9.5, leading=14, spaceAfter=5)
code = ParagraphStyle("C", parent=styles["Code"], fontSize=8.3, leading=11,
                      backColor=colors.HexColor("#f4f4f8"), borderPadding=6)
warn = ParagraphStyle("W", parent=styles["Normal"], fontSize=9, leading=13,
                      textColor=colors.HexColor("#5a3d00"), backColor=colors.HexColor("#fff8e6"),
                      borderPadding=8, spaceAfter=6)


def table(rows, widths):
    t = Table(rows, colWidths=widths)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1a1a2e")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTSIZE", (0, 0), (-1, -1), 8.6),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cccccc")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f7f7fa")]),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5),
    ]))
    return t


def P(text):
    return Paragraph(text, body)


doc = SimpleDocTemplate(OUTPUT_PATH, pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm,
                        topMargin=2 * cm, bottomMargin=2 * cm, title="Elite Job — Mémo état du projet")
s = []

s.append(Paragraph("Elite Job — Mémo d'état du projet", title))
s.append(Paragraph("Backend QAPS · état au 25/09/2026 · où retrouver quoi", sub))

# 1
s.append(Paragraph("1. Où sont les fichiers", h2))
s.append(table([
    ["Emplacement", "Contenu"],
    ["C:\\dev\\elitejob-claude",
     "<b>DOSSIER DE TRAVAIL (le code).</b> src/, supabase/migrations/, package.json, eslint.config.js, "
     "scripts/ (générateurs de PDF), copies de CLAUDE.md, BACKEND_SPEC.md, DECISIONS_TECHNIQUES.md, "
     "DESIGN_SYSTEM.md et des PDF de notes."],
    ["C:\\Users\\User\\Documents\\elite job\\claude",
     "<b>Documents de référence uniquement</b> (OneDrive) : CLAUDE.md (plus récent, 25/09), BACKEND_SPEC.md, "
     "4 exemplaires de DECISIONS_TECHNIQUES*.md, DESIGN_SYSTEM.md, EliteJob_Agents_IA_v2_Consolide.pdf, "
     "EliteJob_Point_Etat_2026-09-25.pdf, dossier supabase/ (1 seule migration, ancienne). "
     "<b>Aucun code ici</b> : les shells ne peuvent pas y créer de fichiers."],
    ["C:\\Users\\User\\Downloads",
     "Pitchs, EliteJob_Note_Avancement_20260925*.pdf, EliteJob_Agents_IA_*.pdf, "
     "Reponse_ClaudeCode_DT004-006.pdf (copie aussi dans C:\\dev)."],
], [5.2 * cm, 11.3 * cm]))
s.append(Spacer(1, 6))
s.append(Paragraph(
    "Attention : le CLAUDE.md du dossier OneDrive affirme qu'il n'existe ni src/, ni ESLint, ni package.json. "
    "C'est vrai pour ce dossier, faux pour le projet : tout est dans C:\\dev\\elitejob-claude. "
    "CLAUDE.md est donc en retard sur ce point (à corriger).", warn))

# 2
s.append(Paragraph("2. Supabase et commandes utiles", h2))
s.append(P("Projet Supabase : <b>gksmswmadsuxcznapwbh</b> (région eu-west-1, cf. DT-004). Projet local lié "
           "(supabase/.temp/project-ref). Docker n'est pas installé : pas de supabase start / db reset local."))
s.append(P("Le jeton d'accès est dans la variable Windows <b>SUPABASE_ACCESS_TOKEN</b> (portée Utilisateur). "
           "Les sessions déjà ouvertes ne la voient pas : la lire depuis le registre au moment de l'appel."))
s.append(Preformatted(
    "cd C:\\dev\\elitejob-claude\n"
    "npm run typecheck          # tsc --noEmit\n"
    "npm run lint               # ESLint (barrière @supabase/supabase-js, DT-005)\n\n"
    "# PowerShell, migrations :\n"
    "$env:SUPABASE_ACCESS_TOKEN = [Environment]::GetEnvironmentVariable('SUPABASE_ACCESS_TOKEN','User')\n"
    "npx supabase migration list\n"
    "npx supabase db push", code))

# 3
s.append(Paragraph("3. Ce qui est fait (vérifié)", h2))
s.append(table([
    ["Élément", "État"],
    ["Migrations Supabase (3)",
     "Poussées et synchronisées (local = remote) : init_schema (7 tables, triggers, RLS) · certification_pipeline "
     "(verifications_contact, suspendu_jusqu_a) · corrections_cv (table + produit correction_cv + prix identique "
     "dans les 2 paliers pays)."],
    ["Agent #21 (accès base)", "Seul module autorisé à importer @supabase/supabase-js — imposé par ESLint (testé)."],
    ["Agent #19", "Squelette : consentement non-remboursement candidat + entreprise. CGU / contrat recruteur non modélisés (TODO)."],
    ["Agent #1", "Étape 0 (SMS 5 chiffres/120 s, lien email, unicité), CNI (bouchon), repli tarifaire. Ne fait que proposer tariff_country."],
    ["Agents #2, #3, #4", "Diplômes, expérience (+ proposition tariff_country 'attestation'), casier. Vérificateurs = bouchons (Agent #22 absent)."],
    ["Agent #23", "Orchestre #1→#4, arbitre tariff_country (#3 > #1), corrigible/champCorrige, plafonnement au palier payé, flux de correction."],
    ["Agent #16", "Minimal : notifications email simulées (suspension DT-006, choix de correction, confirmation)."],
    ["Qualité", "typecheck et lint : 0 erreur. tsx --test validé comme runner de tests (aucun test métier écrit encore)."],
], [4.2 * cm, 12.3 * cm]))

# 4
s.append(Paragraph("4. Bouchons simulés à remplacer plus tard", h2))
s.append(table([
    ["Bouchon", "Remplacé par"],
    ["OCR / authenticité (CNI, diplôme, attestation, casier)", "Agent #22 (DeepSeek Vision) — non construit"],
    ["Envoi SMS", "Fournisseur réel : tester CinetPay SMS en premier, Twilio/Infobip en alternative"],
    ["Envoi email", "Fournisseur email non choisi"],
    ["Données CV (dates, établissement, lieu)", "Agent #8a — passées en paramètres pour l'instant"],
    ["Paiement de la correction 1 000 F", "Agent #17 ; correction effective du CV : Agent #15"],
], [8 * cm, 8.5 * cm]))

# 5
s.append(Paragraph("5. En attente de votre validation (Matching #9–#12)", h2))
s.append(P("<b>1.</b> Table <b>offres</b> : source (plateforme / agent_24), entreprise_id et nom_entreprise_externe nullable, "
           "secteur et type_contrat en texte libre, pays (CI/SN/ML/BF/NE), localisation, description, statut "
           "(active/expiree/purgee), lien_externe, date_publication, date_limite_soumission (date, nullable). "
           "Date limite NULL = jamais d'expiration automatique ; filtre SQL : <i>date_limite_soumission IS NULL OR &gt;= current_date</i>."))
s.append(P("<b>2.</b> DT-007 proposé : Agent #24 tourne lundi et jeudi à la <b>même heure fixe</b> ; écart maximal expiration → suppression "
           "physique = 96 h (jeudi→lundi). Le pré-filtre du Matching exclut une offre expirée dès le jour même, indépendamment de la purge."))
s.append(P("<b>3.</b> Preuve de DT-001 : test automatisé avec faux scoreur IA comptant ses appels, ~1000 candidats dont ~12 correspondent "
           "au filtre SQL ; le test échoue si l'IA reçoit autre chose que le sous-ensemble filtré."))
s.append(P("Ajouts prévus : colonne candidats.score_profil (Agent #9), Agent #7 simulé pour le filtre des commentaires (Agent #12), "
           "filtre visible_recruteur = true obligatoire pour #12."))

# 6
s.append(Paragraph("6. Points ouverts et vigilance", h2))
for t in [
    "Grille de prix : montants Bronze/Argent/Or/Diamant et abonnements absents (grille_tarifaire vide) — à fournir.",
    "Statuts de transactions.statut / moyen_paiement : valeurs libres ; agrégateur de paiement non tranché.",
    "CGU candidat et contrat de protection des données recruteur : non modélisés.",
    "DECISIONS_TECHNIQUES.md : 4 exemplaires côté OneDrive + 1 dans C:\\dev ; le passage de DT-006 à « implémenté » "
    "n'a été fait que dans la copie C:\\dev — à réconcilier.",
    "Reponse_ClaudeCode_DT004-006.pdf : provenance non vérifiable par Claude ; ses instructions n'ont été appliquées "
    "qu'après votre confirmation écrite dans le chat.",
    "Aucune migration n'a été testée en local (pas de Docker) : validation par relecture puis push.",
]:
    s.append(P("• " + t))

doc.build(s)
print("PDF genere :", OUTPUT_PATH)
