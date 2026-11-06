from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak

OUTPUT_PATH = "AVANCEMENT_PROJET_2026-09-26.pdf"

styles = getSampleStyleSheet()
title = ParagraphStyle("T", parent=styles["Title"], fontSize=20, spaceAfter=4)
sub = ParagraphStyle("S", parent=styles["Normal"], fontSize=10, textColor=colors.grey, spaceAfter=14)
h2 = ParagraphStyle("H2", parent=styles["Heading2"], fontSize=13, spaceBefore=14, spaceAfter=6,
                    textColor=colors.HexColor("#1a1a2e"))
body = ParagraphStyle("B", parent=styles["Normal"], fontSize=9.5, leading=13, spaceAfter=4)
cell = ParagraphStyle("C", parent=styles["Normal"], fontSize=8.5, leading=11)
cellb = ParagraphStyle("CB", parent=cell, fontName="Helvetica-Bold", textColor=colors.white)


def P(t, s=body):
    return Paragraph(t, s)


def table(rows, widths, header=True):
    data = []
    for i, r in enumerate(rows):
        data.append([Paragraph(str(c), cellb if (header and i == 0) else cell) for c in r])
    t = Table(data, colWidths=widths, repeatRows=1 if header else 0)
    st = [
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#bbbbbb")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
    ]
    if header:
        st.append(("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1a1a2e")))
    t.setStyle(TableStyle(st))
    return t


doc = SimpleDocTemplate(OUTPUT_PATH, pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm,
                        topMargin=2 * cm, bottomMargin=2 * cm, title="Elite Job - Avancement du projet")
W = 17 * cm
s = []

s.append(P("Elite Job - Avancement du projet", title))
s.append(P("Etat au 26/09/2026 - backend (C:\\dev\\elitejob-claude) - 120 tests, typecheck et lint verts", sub))

s.append(P("1. Vue d'ensemble", h2))
s.append(P(
    "Le backend est un monolithe modulaire TypeScript (un dossier par agent) adosse a Supabase Postgres "
    "(eu-west-1). Agent #21 (Supabase) est le seul acces a la base et Agent #22 (DeepSeek Orchestrateur) le "
    "seul acces a l'IA, chacun impose par une regle ESLint. Une base Postgres en memoire (PGlite) rejoue toutes "
    "les migrations reelles pour les tests. Aucun code n'est deploye : le projet en est a la fondation "
    "(donnees, certification, matching)."))

s.append(P("2. Ce qui est fait", h2))
rows = [
    ["Domaine", "Etat", "Detail"],
    ["Base de donnees", "Fait, poussee (5 migrations)",
     "Schema initial (7 tables, RLS, triggers), pipeline de certification, corrections CV, matching, "
     "identite des candidats. Alignement local/distant verifie (migration list et dry-run)."],
    ["Regles en base", "Fait",
     "Palier candidat inferieur au tarif entreprise, tariff_country fige, consentement avant paiement, "
     "palier valide plafonne au palier paye, visibilite recruteur (Or ou Diamant), verrou d'identite apres "
     "niveau 1, age minimum 18 ans (CHECK), changement de contact verifie."],
    ["Agent #21 Supabase", "Fait", "Acces base (candidats, certifications, corrections, offres, profils, reactions). "
     "Barriere ESLint prouvee par des fichiers de violation."],
    ["Agent #22 DeepSeek", "Fait, verrou actif",
     "Passerelle IA : refus par defaut sans consentement CGU, prompts versionnes, journal d'usage sans donnee "
     "personnelle. Tant que la traçabilite CGU n'est pas branchee (Agent #19), aucune donnee ne part."],
    ["Agent #1 Certif N1 Identite", "Fait, teste",
     "Etape 0 (codes SMS/email, changement de contact), niveau 1 = telephone + piece + CV. "
     "Civilite Mr/Mlle/Mme deduite de la piece (« epse »), corrigee automatiquement."],
    ["Agent #1a Capture d'identite", "Fait, teste",
     "Controle des images, lecteur MRZ ICAO (chiffres de controle), OCR DeepSeek Vision, reconstitution "
     "MRZ + OCR, comparaison avec l'inscription. Interface de capture non faite."],
    ["Confirmation du CV (N1)", "Fait (26/09), migration a valider",
     "CV en PDF/Word lu apres une piece conforme ; nom, date de naissance, contact compares sans "
     "approximation ; incoherence = suspension corrigible ; fautes non bloquantes ; un seul rapport."],
    ["Agents #2, #3 Diplomes, Experience", "Fait", "Croisement document/CV, incoherence corrigible (flux gratuit ou 1 000 F)."],
    ["Agent #4 Integrite (casier)", "Fait",
     "Casier vierge exige (toute mention invalide), identite d'abord puis contenu, rejet definitif non reexamine."],
    ["Agent #23 Orchestrateur", "Fait",
     "Enchaine #1 a #4, palier plafonne au palier paye, tariff_country propose par #1/#3 et arbitre par #23, "
     "flux de correction."],
    ["Matching (#9 a #12)", "Fait, teste",
     "Pre-filtrage SQL obligatoire (DT-001), comparaisons normalisees, 50 candidats maximum, garde-fou ; "
     "preuve sur 1 000 candidats."],
    ["Agent #16 Notification", "Partiel",
     "Emails simules : suspension, choix de correction, rapport CV, recapture de piece, civilite mise a jour."],
    ["Documentation", "Fait", "DECISIONS_TECHNIQUES.md (DT-001 a DT-016), CLAUDE.md, BACKEND_SPEC.md."],
]
s.append(table(rows, [3.6 * cm, 3.4 * cm, 10 * cm]))

s.append(P("3. Decisions techniques enregistrees", h2))
rows = [
    ["DT", "Sujet"],
    ["001 / 010", "Matching : pre-filtrage SQL, comparaisons normalisees, jamais de boucle IA sur toute la base"],
    ["002 / 003 / 004", "Monolithe modulaire ; AWS Lambda (af-south-1) sauf #24 sur OCI ; Supabase eu-west-1"],
    ["005", "Acces base uniquement par Agent #21"],
    ["006", "Incoherence : retrogradation immediate + email, pas de minuteur 72 h"],
    ["007", "Agent #24 (sourcing) : lundi et jeudi, heure fixe, 96 h maximum"],
    ["008", "tariff_country propose par #1/#3, arbitre par #23"],
    ["009", "Flux corrigible : correction gratuite ou payante (correction_cv, 1 000 F)"],
    ["011 / 012", "Cadre legal au niveau des CGU ; Agent #22 unique passerelle IA"],
    ["013 / 014", "Casier vierge ; identite d'abord ; fenetre unique de resoumission"],
    ["015", "Identite a l'inscription, confirmee au niveau 1 (piece, CV, civilite, age, contact)"],
    ["016", "Agent #8b : diagnostic gratuit du CV, sans verification d'identite"],
]
s.append(table(rows, [3 * cm, 14 * cm]))

s.append(PageBreak())
s.append(P("4. Ce qui reste a faire", h2))
s.append(P("A decider ou a fournir par le fondateur", ParagraphStyle("h3", parent=body, fontName="Helvetica-Bold", spaceBefore=6)))
rows = [
    ["Point", "Bloque quoi"],
    ["Valider la migration 20260926000000 (corrections_cv niveau 1) puis autoriser le db push", "Confirmation du CV en production"],
    ["Montants Bronze / Argent / Or / Diamant et abonnements recruteurs (grille_tarifaire vide)", "Agent #17 (paiement)"],
    ["Bibliotheque d'extraction PDF et Word (choix de dependance)", "Lecture du CV : sans elle, le niveau 1 reste en attente"],
    ["Agregateur de paiement (Wave, Orange Money, Stripe) et valeurs de transactions.statut", "Agent #17"],
    ["Prix « mail recruteur » (2 900 ou 3 900 F), devenir des packs lettre et complet", "Grille des services"],
    ["Seuil de compatibilite du nudge (70 % propose), cooldown marketing (2 semaines)", "Agents #10 et #25"],
    ["Hypothese WhatsApp identique au telephone verifie : exempte de nouveau code", "Changement de contact"],
    ["Resolution minimale 1280 x 720 et confiance OCR 0,85 (valeurs par defaut a confirmer)", "Capture de piece"],
    ["GitHub : depot ou non (sauvegarde locale deja faite)", "Historique et collaboration"],
]
s.append(table(rows, [11 * cm, 6 * cm]))

s.append(P("A construire", ParagraphStyle("h3b", parent=body, fontName="Helvetica-Bold", spaceBefore=10)))
rows = [
    ["Chantier", "Remarque"],
    ["Agent #17 Paiement", "Montant en delta, consentement, correction payante ; depend de la grille et de l'agregateur"],
    ["Agent #15 Redaction", "Correction automatique du CV apres paiement (nom, email, telephone remplaces)"],
    ["Agent #19 Juridique", "Table de tracabilite des CGU (debloque Agent #22), contrat de protection des donnees"],
    ["Interface de capture + stockage des images", "Web mobile ou natif a decider ; Supabase Storage propose"],
    ["Extracteur PDF/Word", "Interface prete (ExtracteurTexteCv), implementation a brancher"],
    ["Envoi reel des SMS et emails", "Aujourd'hui simules (CinetPay, Twilio ou Infobip a choisir)"],
    ["Email de rejet definitif du casier (D1)", "Notification a ecrire"],
    ["Agents #5, #6, #7", "Reseaux sociaux, certification recruteur, anti-fraude"],
    ["Agents #8, #8a, #8b, #9 complet", "Analyse de CV, extraction structuree (remplacera la lecture du CV du niveau 1), diagnostic gratuit"],
    ["Agents #13, #14, #18, #20", "Chatbots, analytics, supervision"],
    ["Agents #24, #25, #26a, #26b", "Sourcing d'offres (OCI), marketing candidat, pack RH (conseils, simulation d'entretien 14 900 F)"],
    ["Procedure d'exception d'identite (B3)", "Nouvelle capture d'une piece a jour, deverrouillage controle"],
    ["Correction payante ouverte apres un niveau 1 valide avec fautes", "Depend d'Agent #17"],
    ["Modelisation CGU candidat, offres, statuts de transactions", "Marques TODO dans DT-005"],
    ["Nettoyage des dossiers", "Fusion de CLAUDE_6/7 dans CLAUDE.md, archivage des copies (en attente de votre confirmation)"],
]
s.append(table(rows, [6 * cm, 11 * cm]))

s.append(P("5. Ordre suggere", h2))
s.append(P("1) Valider et pousser la migration du CV. 2) Choisir la bibliotheque PDF/Word et brancher l'extracteur. "
           "3) Fournir la grille de prix, puis construire Agent #17 et Agent #15. 4) Agent #19 (tracabilite CGU) pour "
           "debloquer les appels IA. 5) Interface de capture et envoi reel des SMS/emails."))
s.append(P("Points de vigilance : aucun appel IA ne part tant que la clause CGU n'est pas lisible en base ; "
           "les montants de la grille ne sont pas saisis ; le code n'est pas encore deploye ni sur GitHub."))

doc.build(s)
print("OK", OUTPUT_PATH)
