import { getSupabaseClient } from './client';
import type {
  Civilite,
  Genre,
  PalierCandidat,
  PaysCode,
  StatutMatrimonial,
  TariffSource,
} from '../../../shared/types';

export interface Candidat {
  id: string;
  // Identité DÉCLARÉE à l'inscription ; confirmée au niveau 1 par la CNI ou le passeport.
  civilite: Civilite;
  nom: string; // nom de famille ; nom de JEUNE FILLE pour une « Mme » (celui du casier)
  prenoms: string;
  dateNaissance: Date;
  lieuNaissance: string;
  nationalite: string;
  genre: Genre; // déduit de la civilité (colonne calculée)
  statutMatrimonial: StatutMatrimonial;
  // « Mme » uniquement : nom complet tel que saisi (« xx épse yyy ») et nom de famille
  // de l'époux confirmé par la candidate.
  nomComplet: string | null;
  nomEpoux: string | null;
  telephone: string;
  numeroWhatsapp: string;
  email: string;
  telephoneVerifie: boolean;
  emailVerifie: boolean;
  paysResidenceDeclare: PaysCode | null;
  tariffCountry: PaysCode | null;
  tariffSource: TariffSource | null;
  palierPaye: PalierCandidat | null;
  palierValideActuel: PalierCandidat | null;
}

// Le client Supabase n'est pas généré à partir du schéma (pas de
// `supabase gen types`) : sans les types de la base, l'inférence de
// `.select('col1, col2, ...')` de supabase-js échoue sur les requêtes
// multi-colonnes. `.returns<T>()` permet d'affirmer la forme réelle de la
// ligne sans dépendre de cette inférence.
interface CandidatRow {
  id: string;
  civilite: Civilite;
  nom: string;
  prenoms: string;
  date_naissance: string; // 'YYYY-MM-DD'
  lieu_naissance: string;
  nationalite: string;
  genre: Genre;
  statut_matrimonial: StatutMatrimonial;
  nom_complet: string | null;
  nom_epoux: string | null;
  telephone: string;
  numero_whatsapp: string;
  email: string;
  telephone_verifie: boolean;
  email_verifie: boolean;
  pays_residence_declare: PaysCode | null;
  tariff_country: PaysCode | null;
  tariff_source: TariffSource | null;
  palier_paye: PalierCandidat | null;
  palier_valide_actuel: PalierCandidat | null;
}

function mapCandidatRow(row: CandidatRow): Candidat {
  return {
    id: row.id,
    civilite: row.civilite,
    nom: row.nom,
    prenoms: row.prenoms,
    dateNaissance: new Date(`${row.date_naissance}T00:00:00Z`),
    lieuNaissance: row.lieu_naissance,
    nationalite: row.nationalite,
    genre: row.genre,
    statutMatrimonial: row.statut_matrimonial,
    nomComplet: row.nom_complet ?? null,
    nomEpoux: row.nom_epoux ?? null,
    telephone: row.telephone,
    numeroWhatsapp: row.numero_whatsapp,
    email: row.email,
    telephoneVerifie: row.telephone_verifie,
    emailVerifie: row.email_verifie,
    paysResidenceDeclare: row.pays_residence_declare ?? null,
    tariffCountry: row.tariff_country ?? null,
    tariffSource: row.tariff_source ?? null,
    palierPaye: row.palier_paye ?? null,
    palierValideActuel: row.palier_valide_actuel ?? null,
  };
}

export async function getCandidat(candidatId: string): Promise<Candidat> {
  const { data, error } = await getSupabaseClient()
    .from('candidats')
    .select(
      'id, civilite, nom, prenoms, date_naissance, lieu_naissance, nationalite, ' +
        'genre, statut_matrimonial, nom_complet, nom_epoux, ' +
        'telephone, numero_whatsapp, email, telephone_verifie, email_verifie, ' +
        'pays_residence_declare, tariff_country, tariff_source, ' +
        'palier_paye, palier_valide_actuel'
    )
    .eq('id', candidatId)
    .single()
    .returns<CandidatRow>();

  if (error) {
    throw error;
  }

  return mapCandidatRow(data);
}

export async function existsCandidatByTelephone(telephone: string): Promise<boolean> {
  const { count, error } = await getSupabaseClient()
    .from('candidats')
    .select('id', { count: 'exact', head: true })
    .eq('telephone', telephone);

  if (error) {
    throw error;
  }

  return (count ?? 0) > 0;
}

export async function existsCandidatByEmail(email: string): Promise<boolean> {
  const { count, error } = await getSupabaseClient()
    .from('candidats')
    .select('id', { count: 'exact', head: true })
    .eq('email', email);

  if (error) {
    throw error;
  }

  return (count ?? 0) > 0;
}

// Applique un changement de contact APRÈS vérification du nouveau contact. La base
// (trigger fn_appliquer_changement_contact) refuse si ce nouveau contact précis n'a
// pas été vérifié : l'ancien reste alors en place.
export async function appliquerChangementContact(
  candidatId: string,
  canal: 'telephone' | 'email' | 'whatsapp',
  nouveauContact: string
): Promise<void> {
  const colonne =
    canal === 'telephone' ? 'telephone' : canal === 'email' ? 'email' : 'numero_whatsapp';

  const { error } = await getSupabaseClient()
    .from('candidats')
    .update({ [colonne]: nouveauContact })
    .eq('id', candidatId);

  if (error) {
    throw error;
  }
}

// Aligne civilité / nom complet / nom de l'époux sur la pièce d'identité (avant validation N1).
export async function corrigerCiviliteCandidat(
  candidatId: string,
  c: { civilite: Civilite; nomComplet: string | null; nomEpoux: string | null }
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('candidats')
    .update({ civilite: c.civilite, nom_complet: c.nomComplet, nom_epoux: c.nomEpoux })
    .eq('id', candidatId);

  if (error) {
    throw error;
  }
}

export async function marquerTelephoneVerifie(candidatId: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('candidats')
    .update({ telephone_verifie: true })
    .eq('id', candidatId);

  if (error) {
    throw error;
  }
}

export async function marquerEmailVerifie(candidatId: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('candidats')
    .update({ email_verifie: true })
    .eq('id', candidatId);

  if (error) {
    throw error;
  }
}

// N'écrit que si tariff_country est encore vide. Sert de garde-fou en plus du
// trigger fn_lock_tariff_country (qui, lui, empêche toute modification une
// fois la valeur posée) : ici on évite même la tentative d'écriture si elle
// est superflue, plutôt que de compter sur l'erreur du trigger.
export async function commiterTariffCountrySiAbsent(
  candidatId: string,
  pays: PaysCode,
  source: TariffSource
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('candidats')
    .update({ tariff_country: pays, tariff_source: source })
    .eq('id', candidatId)
    .is('tariff_country', null);

  if (error) {
    throw error;
  }
}

// Palier validé : une seule règle, appliquée par la base (V1, audit du 19/12/2026, DT-046) —
// plus haut niveau validé sans trou, plafonné au palier payé. Recalculé aussi par la base à
// chaque niveau écrit et à chaque paiement confirmé ; cet appel rend la valeur à jour.
export async function recalculerPalierValide(candidatId: string): Promise<PalierCandidat | null> {
  const { data, error } = await getSupabaseClient().rpc('fn_recalculer_palier_valide', { p_candidat: candidatId });
  if (error) {
    throw error;
  }
  return (data as PalierCandidat | null) ?? null;
}
