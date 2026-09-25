import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { mapCandidatPreFiltreRow, mapOffreRow } from '../agents/transversal/agent-21-supabase/offres';
import type { DependancesMatching } from '../agents/matching/agent-10-matching';
import type { ScoreurCompatibilite } from '../agents/matching/agent-10-matching/scoreur-ia';

// Base Postgres en mémoire (PGlite) qui rejoue les VRAIES migrations du
// projet (supabase/migrations/*.sql) : les tests exercent le vrai SQL, y
// compris la fonction de pré-filtrage, sans Docker ni base distante.
export async function creerBaseDeTest(): Promise<PGlite> {
  const db = new PGlite();
  const dossier = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url));

  const fichiers = readdirSync(dossier)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const fichier of fichiers) {
    await db.exec(readFileSync(join(dossier, fichier), 'utf8'));
  }

  return db;
}

export async function insererCandidat(
  db: PGlite,
  index: number,
  options: { palierPaye?: string; palierValide?: string } = {}
): Promise<string> {
  const suffixe = String(index).padStart(6, '0');
  const resultat = await db.query<{ id: string }>(
    `insert into candidats
       (nom, prenoms, date_naissance, lieu_naissance, nationalite, genre, statut_matrimonial,
        telephone, numero_whatsapp, email, palier_paye, palier_valide_actuel)
     values ('Test', 'Candidat', date '1990-01-01', 'Abidjan', 'CI', 'masculin', 'celibataire',
             $1, $1, $2, $3, $4) returning id`,
    [
      `+225${suffixe}`,
      `candidat${suffixe}@test.local`,
      options.palierPaye ?? null,
      options.palierValide ?? null,
    ]
  );
  return resultat.rows[0].id;
}

export interface ProfilTest {
  secteurs?: string[];
  typesContrat?: string[];
  localisations?: string[];
  paysCibles?: string[];
  competences?: string[];
  scoreProfil?: number;
}

export async function insererProfil(db: PGlite, candidatId: string, p: ProfilTest): Promise<void> {
  await db.query(
    `insert into profils_candidats
       (candidat_id, secteurs, types_contrat, localisations, pays_cibles, competences, score_profil)
     values ($1, $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7)`,
    [
      candidatId,
      p.secteurs ?? [],
      p.typesContrat ?? [],
      p.localisations ?? [],
      p.paysCibles ?? [],
      p.competences ?? [],
      p.scoreProfil ?? 50,
    ]
  );
}

export interface OffreTest {
  secteur: string;
  typeContrat: string;
  pays: string;
  localisation?: string | null;
  statut?: string;
  // Expression SQL (test uniquement), ex. "current_date - 1" ; null = aucune date limite.
  dateLimiteSql?: string | null;
  titre?: string;
  description?: string;
}

export async function insererOffre(db: PGlite, o: OffreTest): Promise<string> {
  const resultat = await db.query<{ id: string }>(
    `insert into offres
       (source, titre, secteur, type_contrat, pays, localisation, description, statut, date_limite_soumission)
     values ('agent_24', $1, $2, $3, $4, $5, $6, $7, ${o.dateLimiteSql ?? 'null'})
     returning id`,
    [
      o.titre ?? 'Offre de test',
      o.secteur,
      o.typeContrat,
      o.pays,
      o.localisation ?? null,
      o.description ?? 'Description de test',
      o.statut ?? 'active',
    ]
  );
  return resultat.rows[0].id;
}

// Dépendances du Matching branchées sur la base PGlite : le pré-filtre exécuté
// est la vraie fonction SQL prefiltrer_candidats_pour_offre.
export function dependancesMatchingPglite(
  db: PGlite,
  scoreur: ScoreurCompatibilite
): DependancesMatching {
  return {
    chargerOffre: async (offreId) => {
      const r = await db.query(
        `select id, source, entreprise_id, nom_entreprise_externe, titre, secteur, type_contrat,
                pays, localisation, description, statut, lien_externe,
                to_char(date_limite_soumission, 'YYYY-MM-DD') as date_limite_soumission
         from offres where id = $1`,
        [offreId]
      );
      return r.rows[0] ? mapOffreRow(r.rows[0] as Parameters<typeof mapOffreRow>[0]) : null;
    },
    prefiltrer: async (offreId, options) => {
      const r = await db.query(
        'select * from prefiltrer_candidats_pour_offre($1, $2, $3)',
        [offreId, options.visibleRecruteurUniquement ?? false, options.limite ?? 50]
      );
      return r.rows.map((row) => mapCandidatPreFiltreRow(row as Parameters<typeof mapCandidatPreFiltreRow>[0]));
    },
    scoreur,
  };
}
