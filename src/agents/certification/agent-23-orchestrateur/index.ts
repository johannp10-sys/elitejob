import {
  getCandidat,
  commiterTariffCountrySiAbsent,
  recalculerPalierValide,
  lireDernieresDeclarationsCv,
  upsertCertificationNiveau,
  type TypePiece,
  getCertificationsNiveaux,
  creerCorrectionCv,
  getCorrectionCvOuverte,
  getCorrectionCv,
  setStatutCorrectionCv,
  corrigerCiviliteCandidat,
  deposerCvCertification,
  statutCvCertificationVersion,
  versionCvCourante,
  lireCvCertificationCourant,
  type StatutCvCertification,
} from '../../transversal/agent-21-supabase';
import { creerLecteurCvIA, type LecteurCv } from '../agent-1-identite';
import { verifierNiveau1, verifierNiveau1CvSeul, type ContexteNiveau1 } from '../agent-1-identite/niveau1';
import {
  creerLecteurPieceIdentiteIA,
  type DossierPieceIdentite,
  type LecteurPieceIdentite,
} from '../agent-1a-capture-identite';
import { verifierDiplome, DonneesCvPourDiplome, type VerificateurDiplome } from '../agent-2-diplomes';
import { verifierExperience, DonneesCvPourExperience, type VerificateurAttestation } from '../agent-3-experience';
import { verifierIntegrite, niveau4DefinitivementRejete, type VerificateurCasier } from '../agent-4-integrite';
import {
  creerVerificateurAttestationIA,
  creerVerificateurCasierIA,
  creerVerificateurDiplomeIA,
} from '../verificateurs-ia';
import {
  notifierSuspensionNiveau,
  notifierChoixCorrection,
  notifierCorrectionAppliquee,
  notifierRecapturePiece,
  notifierCorrectionCivilite,
  notifierRapportCv,
  notifierCvIllisible,
} from '../../communication/agent-16-notification';
import type { DocumentSoumis, ResultatVerificationNiveau } from '../types';
import type { DeclarationsDiplomes, DeclarationsExperiences } from '../declarations';
import { documentPourLecture } from '../documents';
import { analyserCv, type IssueAnalyseCv } from '../../analyse-cv/agent-8-analyse-cv';
import type { PalierCandidat } from '../../../shared/types';
import { verifierEtNoterPresenceEmployeur } from '../../verification/agent-5-presence-entreprise';


export interface UploadDocumentsInput {
  candidatId: string;
  // Tous les documents sont optionnels : un upload peut être partiel (par ex.
  // resoumission d'un seul document corrigé). Agent #23 n'appelle un agent
  // que si le document correspondant est fourni ; l'ordre d'appel reste fixe
  // (#1 -> #2 -> #3 -> #4) quand plusieurs le sont en même temps.
  // Capture guidée de la CNI (recto + verso) ou du passeport (DT-015) : la pièce n'est
  // plus « téléversée » en fichier. Lue par le sous-agent #1a (Capture d'identité).
  dossierPieceIdentite?: DossierPieceIdentite;
  // CV en PDF ou Word (upload). Le niveau 1 le confirme APRÈS une pièce conforme (DT-015).
  documentCv?: DocumentSoumis;
  documentDiplome?: DocumentSoumis;
  documentAttestationTravail?: DocumentSoumis;
  documentCasierJudiciaire?: DocumentSoumis;
  // Données CV (extraction Agent #8a, pas encore construit) — fournies par
  // l'appelant en attendant. Cf. observations envoyées pour l'Étape 1.
  donneesCvPourDiplome?: DonneesCvPourDiplome;
  donneesCvPourExperience?: DonneesCvPourExperience;
}

export interface ResultatOrchestrationCertification {
  resultats: ResultatVerificationNiveau[];
  palierValideActuel: PalierCandidat | null;
  // État du CV traité par cet envoi (A6) : reçu mais en attente de la pièce d'identité,
  // en attente de l'analyse IA, analysé, ou illisible. Absent si aucun CV n'est en jeu.
  cv?: { statut: StatutCvCertification };
}

// Lecteurs et vérificateurs, créés pour un candidat donné. Par défaut (étape 2, 17/12/2026) :
// les lectures réelles par le routeur IA de l'Agent #22 (une tâche par type de document).
// Sans la clause d'analyse IA acceptée (CGU), ou si l'IA ne peut pas conclure, le niveau
// reste `en_attente` : aucune image ne part, aucun candidat n'est pénalisé. Les tests
// injectent des lecteurs simulés.
export interface DependancesOrchestrateur {
  lecteurPieceIdentite?: (candidatId: string) => LecteurPieceIdentite; // #1a
  lecteurCv?: (candidatId: string) => LecteurCv; // #1 (texte extrait du PDF/Word)
  verificateurDiplome?: (candidatId: string) => VerificateurDiplome; // #2
  verificateurAttestation?: (candidatId: string) => VerificateurAttestation; // #3
  verificateurCasier?: (candidatId: string) => VerificateurCasier; // #4
  // Lecture du CV par l'Agent #8 (profil, score, déclarations du CV ; C2 et V2, DT-046).
  // `versionCv` : version du dépôt (contre-audit de la PR n° 10), à rendre à l'écriture du résultat.
  analyseCv?: (candidatId: string, document: DocumentSoumis, options?: { versionCv?: number }) => Promise<IssueAnalyseCv>;
  // Dernières déclarations du CV (C2) ; null si aucun CV n'a encore été lu.
  lireDeclarations?: typeof lireDernieresDeclarationsCv;
  // Pièce déjà déposée, relue quand le CV arrive après elle (C2), ou CV déposé avant une
  // pièce conforme, relu quand elle arrive (A1).
  relirePiece?: (chemin: string, type: TypePiece) => Promise<DocumentSoumis>;
  // CV déposés pour la certification et leur état (A1, A2, A6).
  // Contre-audit de la PR n° 10 : chaque dépôt a une version ; statut écrit seulement pour la
  // version du CV courant.
  cvCertification?: {
    deposer: typeof deposerCvCertification;
    statut: typeof statutCvCertificationVersion;
    lireCourant: typeof lireCvCertificationCourant;
    versionCourante?: typeof versionCvCourante;
  };
  // Présence de l'employeur (#5, DT-033), appelée après un niveau 3 validé ; null : jamais.
  presenceEmployeur?:
    | ((candidatId: string, cheminAttestation: string | null, employeur: { nom: string; pays: string | null }) => Promise<unknown>)
    | null;
}

const MOTIF_CV_NON_LU = /CV n'a pas encore été lu/;

// Niveau 1 en attente du CV après une pièce conforme : ces motifs ne sont écrits que par la
// confirmation du CV, qui suit toujours une pièce conforme (niveau1.ts).
const MOTIF_NIVEAU1_ATTEND_CV = /^(CV illisible|Lecture du CV indisponible|CV requis)/;

async function niveau1AttendLeCv(candidatId: string): Promise<boolean> {
  return (await getCertificationsNiveaux(candidatId)).some(
    (n) => n.niveau === 1 && n.statut === 'en_attente' && MOTIF_NIVEAU1_ATTEND_CV.test(n.motifBlocage ?? '')
  );
}

// A2 : les pièces des niveaux 2 et 3 ne se comparent qu'aux déclarations du CV courant (le
// dernier envoyé). Si ce CV n'a pas encore été lu (illisible, analyse en attente, pièce
// d'identité pas encore conforme), elles restent en attente, jamais comparées à un ancien CV.
async function declarationsDuCv(
  candidatId: string,
  lire: typeof lireDernieresDeclarationsCv,
  cheminCvCourant: string | null
): Promise<{ diplomes: DeclarationsDiplomes; experiences: DeclarationsExperiences }> {
  const d = await lire(candidatId);
  if (!d || (cheminCvCourant !== null && d.cheminCv !== cheminCvCourant)) {
    return { diplomes: { cvLu: false }, experiences: { cvLu: false } };
  }
  return { diplomes: { cvLu: true, diplomes: d.diplomes }, experiences: { cvLu: true, experiences: d.experiences } };
}

// Agent #23 — orchestrateur du pipeline de certification (#1 -> #2 -> #3 -> #4).
export async function traiterUploadDocuments(
  input: UploadDocumentsInput,
  dependances: DependancesOrchestrateur = {}
): Promise<ResultatOrchestrationCertification> {
  const candidat = await getCandidat(input.candidatId);
  const resultats: ResultatVerificationNiveau[] = [];
  const cvs = dependances.cvCertification ?? {
    deposer: deposerCvCertification,
    statut: statutCvCertificationVersion,
    lireCourant: lireCvCertificationCourant,
  };
  const relire = dependances.relirePiece ?? ((chemin: string, type: TypePiece) => documentPourLecture({ chemin, type }));

  // Un CV envoyé devient le CV courant (A2, A6).
  // Sa version suit le CV jusqu'à l'écriture du résultat : si un CV plus récent arrive pendant
  // l'analyse, ce résultat est refusé (contre-audit de la PR n° 10).
  let versionCv: number | undefined;
  if (input.documentCv?.chemin) {
    versionCv = await cvs.deposer(input.candidatId, input.documentCv.chemin);
  }
  // A1 : pièce d'identité envoyée seule, CV reçu plus tôt (en attente d'une pièce conforme) :
  // le CV courant est repris, pour la confirmation du niveau 1 puis l'analyse du CV.
  // Un CV déjà jugé illisible n'est pas relu : le candidat doit en envoyer un nouveau.
  let cvCourantAvant = input.documentCv ? null : await cvs.lireCourant(input.candidatId);
  if (input.dossierPieceIdentite && !input.documentCv && cvCourantAvant && cvCourantAvant.statut !== 'illisible') {
    input.documentCv = await relire(cvCourantAvant.cheminCv, 'cv');
    versionCv = cvCourantAvant.version;
  } else {
    cvCourantAvant = null;
  }

  let resultatNiveau1: ResultatVerificationNiveau | undefined;
  const contexteNiveau1: ContexteNiveau1 = {
    // Identité DÉCLARÉE à l'inscription (DT-015), lue en base.
    identiteInscrite: {
      civilite: candidat.civilite,
      nom: candidat.nom,
      prenoms: candidat.prenoms,
      dateNaissance: candidat.dateNaissance,
      lieuNaissance: candidat.lieuNaissance,
      nationalite: candidat.nationalite,
      genre: candidat.genre,
      nomEpoux: candidat.nomEpoux,
    },
    paysResidenceDeclare: candidat.paysResidenceDeclare,
    telephone: candidat.telephone,
    telephoneVerifie: candidat.telephoneVerifie,
    email: candidat.email,
    numeroWhatsapp: candidat.numeroWhatsapp,
  };
  const confirmationCv = input.documentCv
    ? { document: input.documentCv, lecteur: (dependances.lecteurCv ?? creerLecteurCvIA)(input.candidatId) }
    : undefined;

  if (input.dossierPieceIdentite) {
    const lecteur = (dependances.lecteurPieceIdentite ?? creerLecteurPieceIdentiteIA)(input.candidatId);
    resultatNiveau1 = await verifierNiveau1(input.dossierPieceIdentite, contexteNiveau1, lecteur, confirmationCv);
  } else if (
    confirmationCv &&
    ((await getCorrectionCvOuverte(input.candidatId, 1)) || (await niveau1AttendLeCv(input.candidatId)))
  ) {
    // Resoumission du seul CV : la pièce a déjà été jugée conforme (une correction de niveau 1
    // n'est ouverte, et un niveau 1 n'attend le CV, qu'après une pièce conforme).
    resultatNiveau1 = await verifierNiveau1CvSeul(contexteNiveau1, confirmationCv);
  }

  // Niveau 1 jugé avec un CV : si un CV plus récent a été déposé pendant cette lecture, ce
  // résultat repose sur un CV dépassé et n'est pas écrit (contre-audit de la PR n° 10).
  let cvDepasse = false;
  if (resultatNiveau1 && confirmationCv && versionCv !== undefined) {
    const courante = await (cvs.versionCourante ?? versionCvCourante)(input.candidatId);
    if (courante !== versionCv) {
      resultatNiveau1 = undefined;
      cvDepasse = true;
    }
  }

  if (resultatNiveau1) {
    // La pièce fait foi : civilité et nom de l'époux sont alignés dessus AVANT la validation
    // du niveau 1 (qui verrouille l'identité). Aucune incohérence, simple information.
    if (resultatNiveau1.correctionCivilite) {
      await corrigerCiviliteCandidat(input.candidatId, resultatNiveau1.correctionCivilite);
      await notifierCorrectionCivilite({ email: candidat.email, civilite: resultatNiveau1.correctionCivilite.civilite });
    }
    resultats.push(resultatNiveau1);
    await traiterResultatNiveau(input.candidatId, candidat.email, resultatNiveau1);
  }

  // A1 : dans un dossier de certification, aucune lecture IA du CV (ni par le niveau 1, ni par
  // l'Agent #8) tant que la pièce d'identité n'est pas conforme : conforme dans cet envoi
  // (le niveau 1 a pu passer à la confirmation du CV), ou niveau 1 déjà validé.
  const niveauxApresNiveau1 = await getCertificationsNiveaux(input.candidatId);
  const pieceConforme =
    resultatNiveau1?.pieceConforme === true || niveauxApresNiveau1.some((n) => n.niveau === 1 && n.statut === 'valide');

  // CV envoyé, pièce conforme : lecture par l'Agent #8 (V2 : profil et score pour la recherche
  // des recruteurs ; C2 : études et expériences déclarées, rattachées à cette version du CV).
  // Une lecture impossible (clause IA, panne) laisse les niveaux 2 et 3 « indéterminés ».
  let cvLuMaintenant = false;
  let statutCv: StatutCvCertification | undefined;
  if (input.documentCv && !cvDepasse) {
    if (!pieceConforme) {
      statutCv = 'en_attente_piece';
    } else if (cvCourantAvant?.statut === 'analyse') {
      statutCv = 'analyse'; // CV déjà lu par #8 : rien à relire
    } else {
      statutCv = 'en_attente_analyse';
      try {
        const issue = await (dependances.analyseCv ?? ((c, d, o) => analyserCv(c, d, { versionCv: o?.versionCv })))(
          input.candidatId, input.documentCv, { versionCv }
        );
        // Un CV sans emplacement dans l'espace privé n'a pas de déclarations rangées (A2) : il ne
        // déclenche pas la relecture des pièces des niveaux 2 et 3.
        cvLuMaintenant = issue.statut === 'ok' && Boolean(input.documentCv.chemin);
        statutCv = issue.statut === 'ok' ? 'analyse' : issue.statut === 'illisible' ? 'illisible' : 'en_attente_analyse';
        // Un CV plus récent a été déposé pendant l'analyse : ce CV n'est plus le courant, son
        // résultat et son statut ne sont pas écrits ; les pièces se comparent au CV courant.
        if (issue.statut === 'depassee') cvDepasse = true;
      } catch (erreur) {
        console.error('[#23] lecture du CV par #8 impossible', erreur instanceof Error ? erreur.name : typeof erreur);
      }
    }
    // Le niveau 1 a jugé le CV illisible : même état, même si #8 n'a pas pu conclure.
    if (resultatNiveau1?.cvIllisible && resultatNiveau1.pieceConforme && statutCv !== 'analyse') statutCv = 'illisible';
    if (input.documentCv.chemin && versionCv !== undefined && !cvDepasse) {
      if (!(await cvs.statut(input.candidatId, input.documentCv.chemin, versionCv, statutCv))) cvDepasse = true;
    }
    if (cvDepasse) {
      statutCv = undefined;
      cvLuMaintenant = false;
    }
  }
  const lireDeclarations = dependances.lireDeclarations ?? lireDernieresDeclarationsCv;
  const cvCourant = input.documentDiplome || input.documentAttestationTravail || cvLuMaintenant
    ? await cvs.lireCourant(input.candidatId)
    : null;
  const declarations =
    input.documentDiplome || input.documentAttestationTravail || cvLuMaintenant
      ? await declarationsDuCv(input.candidatId, lireDeclarations, cvCourant?.cheminCv ?? null)
      : null;

  // Pièce des niveaux 2 ou 3 déposée avant le CV : relue maintenant que le CV est lu.
  if (cvLuMaintenant && declarations) {
    const enAttenteDuCv = (await getCertificationsNiveaux(input.candidatId)).filter(
      (n) => (n.niveau === 2 || n.niveau === 3) && n.statut === 'en_attente' && n.documentUrl && MOTIF_CV_NON_LU.test(n.motifBlocage ?? '')
    );
    for (const n of enAttenteDuCv) {
      if (n.niveau === 2 && !input.documentDiplome) input.documentDiplome = await relire(n.documentUrl as string, 'diplome');
      if (n.niveau === 3 && !input.documentAttestationTravail) {
        input.documentAttestationTravail = await relire(n.documentUrl as string, 'attestation_travail');
      }
    }
  }

  let resultatNiveau3: ResultatVerificationNiveau | undefined;
  if (input.documentDiplome) {
    const resultatNiveau2 = await verifierDiplome(
      input.documentDiplome,
      input.donneesCvPourDiplome ?? { declarations: declarations?.diplomes ?? { cvLu: false } },
      (dependances.verificateurDiplome ?? creerVerificateurDiplomeIA)(input.candidatId)
    );
    resultats.push(resultatNiveau2);
    await traiterResultatNiveau(input.candidatId, candidat.email, resultatNiveau2, input.documentDiplome.chemin);
  }

  if (input.documentAttestationTravail) {
    resultatNiveau3 = await verifierExperience(
      input.documentAttestationTravail,
      input.donneesCvPourExperience ?? { declarations: declarations?.experiences ?? { cvLu: false } },
      (dependances.verificateurAttestation ?? creerVerificateurAttestationIA)(input.candidatId)
    );
    resultats.push(resultatNiveau3);
    await traiterResultatNiveau(input.candidatId, candidat.email, resultatNiveau3, input.documentAttestationTravail.chemin);

    // #5 (DT-033) : indicateur pour le recruteur, jamais une condition du niveau 3. Une panne
    // (recherche, IA, base) est notée au journal et n'arrête pas la certification.
    const presence = dependances.presenceEmployeur === undefined ? verifierEtNoterPresenceEmployeur : dependances.presenceEmployeur;
    if (presence && resultatNiveau3.statut === 'valide' && resultatNiveau3.employeurAttestation) {
      try {
        await presence(input.candidatId, input.documentAttestationTravail.chemin ?? null, resultatNiveau3.employeurAttestation);
      } catch (e) {
        console.error('[#23] présence de l’employeur non vérifiée :', e instanceof Error ? e.name : 'erreur');
      }
    }
  }

  if (input.documentCasierJudiciaire) {
    // DT-014, "jamais après" : un niveau 4 rejeté (mention au casier) n'est plus
    // jamais réexaminé, même si un nouveau casier est envoyé — aucun appel IA,
    // aucune réécriture du statut.
    const niveauxExistants = await getCertificationsNiveaux(input.candidatId);
    if (niveau4DefinitivementRejete(niveauxExistants)) {
      resultats.push({
        niveau: 4,
        statut: 'rejete',
        motifBlocage: 'Rejet définitif déjà prononcé : aucune resoumission possible',
      });
    } else {
      // Référence du croisement du casier (DT-014/DT-015) : l'identité déclarée à
      // l'inscription, valable seulement une fois confirmée par la pièce (niveau 1
      // validé). Sinon le niveau 4 reste `en_attente`.
      const niveau1Valide = niveauxExistants.some((n) => n.niveau === 1 && n.statut === 'valide');
      const resultatNiveau4 = await verifierIntegrite(
        input.documentCasierJudiciaire,
        niveau1Valide
          ? {
              nom: candidat.nom,
              prenoms: candidat.prenoms,
              dateNaissance: candidat.dateNaissance,
              lieuNaissance: candidat.lieuNaissance,
            }
          : null,
        (dependances.verificateurCasier ?? creerVerificateurCasierIA)(input.candidatId)
      );
      resultats.push(resultatNiveau4);
      await traiterResultatNiveau(input.candidatId, candidat.email, resultatNiveau4);
    }
  }

  // tariff_country : priorité 1 (#3, attestation) > priorité 2 (#1, repli).
  // #1 et #3 ne font que PROPOSER — #23 reste le seul module qui écrit,
  // et seulement si le champ est encore vide (immuable une fois posé).
  // Aucune modification d'Agent #1 : cette ligne est nouvelle, uniquement
  // dans #23, et #1 n'a aucune connaissance de l'existence de #3.
  const propositionRetenue =
    resultatNiveau3?.propositionTariffCountry ?? resultatNiveau1?.propositionTariffCountry;

  if (propositionRetenue && !candidat.tariffCountry) {
    await commiterTariffCountrySiAbsent(
      input.candidatId,
      propositionRetenue.pays,
      propositionRetenue.source
    );
  }

  // Basé sur l'état PERSISTÉ complet (pas seulement les niveaux traités dans
  // cet appel) : un upload partiel ne doit pas faire "oublier" un niveau
  // validé lors d'un appel précédent.
  // V1 (DT-046) : une seule règle, dans la base (plus haut niveau validé sans trou, plafonné
  // au palier payé), appliquée aussi à chaque paiement confirmé : l'ordre ne compte plus.
  const palierValideActuel = await recalculerPalierValide(input.candidatId);

  // TODO (hors scope) : si palierValideActuel < candidat.palierPaye, rapport
  // PDF détaillé des pièces manquantes (§3.2) — reste à construire.

  return { resultats, palierValideActuel, ...(statutCv ? { cv: { statut: statutCv } } : {}) };
}

// Traite un résultat de niveau individuel : persistance + notification.
// - valide : si une correction était ouverte pour ce niveau, la clôt et
//   confirme (étape 4 du flux de correction, commune aux voies gratuite et
//   payante).
// - suspendu + corrigible (uniquement #2/#3) : ouvre le flux de correction
//   (rapport + 2 options), sans dupliquer un rapport déjà envoyé.
// - suspendu, sinon : DT-006 seul, inchangé depuis l'Étape 1.
async function traiterResultatNiveau(
  candidatId: string,
  email: string,
  resultat: ResultatVerificationNiveau,
  cheminPiece?: string
): Promise<void> {
  await upsertCertificationNiveau(candidatId, {
    niveau: resultat.niveau,
    documentUrl: cheminPiece,
    statut: resultat.statut,
    motifBlocage: resultat.motifBlocage,
    suspenduJusquA: resultat.suspenduJusquA,
  });

  if (resultat.statut === 'valide') {
    if (resultat.niveau === 1 || resultat.niveau === 2 || resultat.niveau === 3) {
      const correctionOuverte = await getCorrectionCvOuverte(candidatId, resultat.niveau);
      if (correctionOuverte) {
        await setStatutCorrectionCv(correctionOuverte.id, 'corrige');
        await notifierCorrectionAppliquee({ email, niveau: resultat.niveau });
      }
    }
    // Niveau 1 validé avec des fautes au CV : rapport (non bloquant), correction proposée à 1 000 F.
    if (resultat.niveau === 1 && resultat.rapportCv && resultat.rapportCv.fautes.length > 0) {
      await notifierRapportCv({ email, ecarts: [], fautes: resultat.rapportCv.fautes });
    }
    return;
  }

  // CV illisible (niveau 1) : à renvoyer, sans suspension.
  if (resultat.statut === 'en_attente' && resultat.cvIllisible) {
    await notifierCvIllisible({ email, motif: resultat.motifBlocage ?? 'CV illisible' });
    return;
  }

  // Capture de pièce inexploitable (niveau 1) : le candidat doit la refaire, sans suspension.
  if (resultat.statut === 'en_attente' && resultat.recaptureDemandee) {
    await notifierRecapturePiece({ email, motif: resultat.motifBlocage ?? 'Capture inexploitable' });
    return;
  }

  if (resultat.statut !== 'suspendu') {
    return; // 'rejete' / 'en_attente' : rien de plus à ce stade
  }

  if (resultat.corrigible && resultat.niveau !== 4) {
    const dejaOuverte = await getCorrectionCvOuverte(candidatId, resultat.niveau);
    if (!dejaOuverte) {
      await creerCorrectionCv({
        candidatId,
        niveau: resultat.niveau,
        champCorrige: resultat.champCorrige,
        motif: resultat.motifBlocage,
      });
      if (resultat.niveau === 1 && resultat.rapportCv) {
        await notifierRapportCv({ email, ecarts: resultat.rapportCv.ecarts, fautes: resultat.rapportCv.fautes });
      } else if (resultat.niveau !== 1) {
        await notifierChoixCorrection({
          email,
          niveau: resultat.niveau,
          champCorrige: resultat.champCorrige ?? 'autre',
          motif: resultat.motifBlocage ?? 'Incohérence détectée',
        });
      }
    }
    return;
  }

  // DT-006 seul : document manquant/non authentique, incohérence d'identité,
  // ou tout niveau sans mécanisme de correction payante (#1/#4).
  if (resultat.suspenduJusquA) {
    await notifierSuspensionNiveau({
      email,
      niveau: resultat.niveau,
      motif: resultat.motifBlocage ?? 'Incohérence détectée',
      suspenduJusquA: resultat.suspenduJusquA,
    });
  }
}

// --- Flux de correction (Agent #2/#3 uniquement) --------------------------

// Étape 1 (choix gratuit) : le candidat corrigera et resoumettra lui-même via
// le point d'entrée normal (traiterUploadDocuments) — rien d'autre à faire
// ici que d'enregistrer le choix.
export async function choisirCorrectionGratuite(correctionId: string): Promise<void> {
  await setStatutCorrectionCv(correctionId, 'en_attente_candidat');
}

// Étape 1 (choix payant) : marque l'intention. La création de la transaction
// (produit 'correction_cv', montant lu dans grille_tarifaire) revient à
// Agent #17, pas encore construit — TODO à brancher.
export async function choisirCorrectionPayante(correctionId: string): Promise<void> {
  await setStatutCorrectionCv(correctionId, 'en_attente_paiement');
}

// Étapes 3-4 (voie payante) : représente ce qu'Agent #17 appellerait une fois
// le paiement confirmé. La "correction" (Agent #15, pas encore construit) est
// simulée ici par le document corrigé fourni par l'appelant — TODO : brancher
// la vraie correction automatique une fois #15 construit. Aucune attente
// supplémentaire côté candidat : la revérification est déclenchée
// immédiatement, via le pipeline normal.
export async function confirmerPaiementEtCorriger(
  correctionId: string,
  documentCorrige: DocumentSoumis,
  donneesCvCorrigees: DonneesCvPourDiplome & DonneesCvPourExperience,
  transactionId?: string,
  dependances: DependancesOrchestrateur = {}
): Promise<ResultatOrchestrationCertification> {
  const correction = await getCorrectionCv(correctionId);

  await setStatutCorrectionCv(correction.id, 'en_attente_correction', transactionId);

  // Niveau 1 : le CV corrigé est resoumis seul (la pièce est déjà confirmée). Le remplacement
  // automatique du nom, de l'email et du téléphone par ceux confirmés est le rôle de
  // l'Agent #15 (Rédaction), pas encore construit : le document corrigé vient de l'appelant.
  const inputRelance: UploadDocumentsInput =
    correction.niveau === 1
      ? { candidatId: correction.candidatId, documentCv: documentCorrige }
      : correction.niveau === 2
      ? {
          candidatId: correction.candidatId,
          documentDiplome: documentCorrige,
          donneesCvPourDiplome: donneesCvCorrigees,
        }
      : {
          candidatId: correction.candidatId,
          documentAttestationTravail: documentCorrige,
          donneesCvPourExperience: donneesCvCorrigees,
        };

  return traiterUploadDocuments(inputRelance, dependances);
}

// --- Calculs -----------------------------------------------------------

