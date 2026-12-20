import type { PGlite } from '@electric-sql/pglite';

// Client « Supabase » de test branché sur la base PGlite : `rpc` (appel d'une fonction SQL par ses
// paramètres nommés), et les lectures et mises à jour simples que l'Agent #21 fait encore
// directement sur une table (select, insert, update avec eq, neq, is null, order, limit, single). Sert à rejouer les vraies routes
// de l'API sur la vraie base locale (démonstration de bout en bout de l'audit du 19/12/2026).
// Toute autre méthode (storage, insert…) lève une erreur explicite : le test dit alors ce qui manque.

interface FonctionSql {
  noms: string[];
  types: string[];
  renvoieEnsemble: boolean;
  typeRetour: string;
  composite: boolean;
}

/** Lecture ou mise à jour directe d'une table, exécutée quand on l'attend (`await`). */
export interface RequeteTablePglite {
  select(colonnes: string, options?: { count?: 'exact'; head?: boolean }): RequeteTablePglite;
  insert(valeurs: Record<string, unknown>): RequeteTablePglite;
  upsert(valeurs: Record<string, unknown>, options?: { onConflict?: string }): RequeteTablePglite;
  in(colonne: string, valeurs: unknown[]): RequeteTablePglite;
  limit(n: number): RequeteTablePglite;
  single(): RequeteTablePglite;
  maybeSingle(): RequeteTablePglite;
  update(valeurs: Record<string, unknown>): RequeteTablePglite;
  eq(colonne: string, valeur: unknown): RequeteTablePglite;
  neq(colonne: string, valeur: unknown): RequeteTablePglite;
  gte(colonne: string, valeur: unknown): RequeteTablePglite;
  is(colonne: string, valeur: null): RequeteTablePglite;
  order(colonne: string, options?: { ascending?: boolean }): RequeteTablePglite;
  returns(): RequeteTablePglite;
  then<R>(ok: (r: { data: unknown; error: { message: string } | null; count?: number }) => R, ko?: (e: unknown) => R): Promise<R>;
}

const IDENTIFIANT = /^[a-z_][a-z0-9_]*$/;

function verifier(nom: string): string {
  if (nom === '*') return nom;
  if (!IDENTIFIANT.test(nom)) throw new Error(`Nom SQL refusé : ${nom}`);
  return nom;
}

// Comme PostgREST : une colonne `date` arrive en « AAAA-MM-JJ », un horodatage en texte ISO.
function commePostgrest(r: { rows: Record<string, unknown>[]; fields: { name: string; dataTypeID: number }[] }): Record<string, unknown>[] {
  const dates = r.fields.filter((f) => f.dataTypeID === 1082).map((f) => f.name);
  const horodatages = r.fields.filter((f) => f.dataTypeID === 1114 || f.dataTypeID === 1184).map((f) => f.name);
  if (dates.length === 0 && horodatages.length === 0) return r.rows;
  return r.rows.map((ligne) => {
    const copie = { ...ligne };
    for (const n of dates) if (copie[n] instanceof Date) copie[n] = (copie[n] as Date).toISOString().slice(0, 10);
    for (const n of horodatages) if (copie[n] instanceof Date) copie[n] = (copie[n] as Date).toISOString();
    return copie;
  });
}

// « alias:colonne » (renommage de PostgREST) ou « colonne ».
function colonneSelect(c: string): string {
  const [alias, colonne] = c.includes(':') ? c.split(':').map((x) => x.trim()) : [null, c];
  if (alias !== null && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) throw new Error(`Nom SQL refusé : ${alias}`);
  return alias ? `${verifier(colonne)} as "${alias}"` : verifier(colonne);
}

function requeteTable(db: PGlite, table: string, appels: string[]): RequeteTablePglite {
  let colonnes: string[] | null = null;
  let compter = false;
  let valeurs: Record<string, unknown> | null = null;
  let insertion: Record<string, unknown> | null = null;
  let conflit: string[] | null = null;
  let limite: number | null = null;
  let une: 'single' | 'maybe' | null = null;
  const conditions: { colonne: string; operateur: '=' | '<>' | '>=' | 'is null' | 'in'; valeur: unknown }[] = [];
  const tris: string[] = [];
  const executer = async (): Promise<{ data: unknown; error: { message: string } | null; count?: number }> => {
    try {
      const params: unknown[] = [];
      const valeur = (v: unknown) => {
        params.push(v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v);
        return `$${params.length}`;
      };
      const where = () => conditions.length === 0 ? '' : ` where ${conditions.map((c) => c.operateur === 'is null'
        ? `${verifier(c.colonne)} is null`
        : c.operateur === 'in'
          ? `${verifier(c.colonne)} = any(${valeur(c.valeur)})`
          : `${verifier(c.colonne)} ${c.operateur} ${valeur(c.valeur)}`).join(' and ')}`;
      let sql: string;
      if (insertion) {
        const cles = Object.keys(insertion).map(verifier);
        sql = `insert into ${verifier(table)} (${cles.join(', ')}) values (${cles.map((c) => valeur(insertion![c])).join(', ')})`;
        if (conflit) {
          const autres = cles.filter((c) => !conflit!.includes(c));
          sql += ` on conflict (${conflit.map(verifier).join(', ')}) do ${autres.length === 0 ? 'nothing'
            : `update set ${autres.map((c) => `${c} = excluded.${c}`).join(', ')}`}`;
        }
      } else if (valeurs) {
        if (conditions.length === 0) throw new Error('Client de test : mise à jour sans condition refusée');
        sql = `update ${verifier(table)} set ${Object.keys(valeurs).map((c) => `${verifier(c)} = ${valeur(valeurs![c])}`).join(', ')}`;
        sql += where();
      } else if (colonnes) {
        sql = compter
          ? `select count(*)::int as n from ${verifier(table)}`
          : `select ${colonnes.map(colonneSelect).join(', ')} from ${verifier(table)}`;
        sql += where();
        if (!compter && tris.length > 0) sql += ` order by ${tris.join(', ')}`;
        if (!compter && limite !== null) sql += ` limit ${Number(limite)}`;
      } else {
        throw new Error('Client de test : select, insert ou update attendu');
      }
      appels.push(`${insertion ? 'insert' : valeurs ? 'update' : 'select'} ${table}`);
      const brut = await db.query<Record<string, unknown>>(sql, params);
      const r = { ...brut, rows: commePostgrest(brut) };
      if (compter) return { data: null, error: null, count: Number(r.rows[0].n) };
      if (insertion || valeurs) return { data: null, error: null };
      if (une === 'single') {
        return r.rows.length === 1 ? { data: r.rows[0], error: null } : { data: null, error: { message: 'Aucune ligne ou plusieurs lignes' } };
      }
      if (une === 'maybe') return { data: r.rows[0] ?? null, error: null };
      return { data: r.rows, error: null };
    } catch (e) {
      return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
    }
  };
  const requete: RequeteTablePglite = {
    select(c, options) {
      colonnes = c.split(',').map((x) => x.trim()).filter(Boolean);
      compter = options?.head === true && options.count === 'exact';
      return requete;
    },
    insert(v) { insertion = v; return requete; },
    upsert(v, options) {
      insertion = v;
      conflit = (options?.onConflict ?? 'id').split(',').map((x) => x.trim());
      return requete;
    },
    in(colonne, v) { conditions.push({ colonne, operateur: 'in', valeur: v }); return requete; },
    update(v) { valeurs = v; return requete; },
    eq(colonne, v) { conditions.push({ colonne, operateur: '=', valeur: v }); return requete; },
    neq(colonne, v) { conditions.push({ colonne, operateur: '<>', valeur: v }); return requete; },
    gte(colonne, v) { conditions.push({ colonne, operateur: '>=', valeur: v }); return requete; },
    is(colonne) { conditions.push({ colonne, operateur: 'is null', valeur: null }); return requete; },
    order(colonne, options) { tris.push(`${verifier(colonne)} ${options?.ascending === false ? 'desc' : 'asc'}`); return requete; },
    limit(n) { limite = n; return requete; },
    single() { une = 'single'; return requete; },
    maybeSingle() { une = 'maybe'; return requete; },
    returns() { return requete; },
    then(ok, ko) { return executer().then(ok, ko); },
  };
  return new Proxy(requete, {
    get(cible, nom) {
      if (typeof nom === 'symbol') return undefined;
      if (nom in cible) return cible[nom as keyof RequeteTablePglite];
      throw new Error(`Client de test : ${String(nom)}() n'est pas servi sur une table`);
    },
  });
}

export interface ClientRpcPglite {
  rpc(fonction: string, params?: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }>;
  from(table: string): RequeteTablePglite;
  appels: string[];
}

async function decrire(db: PGlite, fonction: string, cles: string[]): Promise<FonctionSql> {
  const r = await db.query<{
    noms: string[] | null; types: string[]; renvoie_ensemble: boolean; type_retour: string; composite: boolean;
  }>(
    `select coalesce(p.proargnames, '{}') as noms,
            array(select format_type(t, null) from unnest(p.proargtypes) as t) as types,
            p.proretset as renvoie_ensemble, format_type(p.prorettype, null) as type_retour,
            (rt.typtype = 'c') as composite
       from pg_proc p join pg_type rt on rt.oid = p.prorettype
      where p.proname = $1 and p.pronamespace = 'public'::regnamespace`,
    [fonction]
  );
  const candidate = r.rows.find((f) => cles.every((c) => (f.noms ?? []).includes(c)));
  if (!candidate) throw new Error(`Fonction SQL ${fonction}(${cles.join(', ')}) introuvable`);
  return {
    noms: candidate.noms ?? [],
    types: candidate.types,
    renvoieEnsemble: candidate.renvoie_ensemble,
    typeRetour: candidate.type_retour,
    composite: candidate.composite,
  };
}

export function clientRpcPglite(db: PGlite): ClientRpcPglite {
  const appels: string[] = [];
  const client: ClientRpcPglite = {
    appels,
    from: (table) => requeteTable(db, table, appels),
    async rpc(fonction, params = {}) {
      appels.push(fonction);
      try {
        const cles = Object.keys(params).filter((c) => params[c] !== undefined);
        const f = await decrire(db, fonction, cles);
        const valeurs = cles.map((c) => {
          const v = params[c];
          const type = f.types[f.noms.indexOf(c)] ?? '';
          // Comme PostgREST : un paramètre json/jsonb reçoit le JSON de l'objet ou du tableau.
          if (v !== null && typeof v === 'object' && (type === 'jsonb' || type === 'json')) return JSON.stringify(v);
          return v;
        });
        verifier(fonction);
        cles.forEach(verifier);
        const args = cles.map((c, i) => `${c} => $${i + 1}::${f.types[f.noms.indexOf(c)]}`).join(', ');
        if (f.renvoieEnsemble || f.composite) {
          const lignes = (await db.query(`select * from ${fonction}(${args})`, valeurs)).rows;
          return { data: f.renvoieEnsemble ? lignes : (lignes[0] ?? null), error: null };
        }
        const ligne = (await db.query<{ v: unknown }>(`select ${fonction}(${args}) as v`, valeurs)).rows[0];
        return { data: f.typeRetour === 'void' ? null : ligne.v, error: null };
      } catch (e) {
        return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
      }
    },
  };
  return new Proxy(client, {
    get(cible, nom) {
      if (typeof nom === 'symbol') return undefined;
      if (nom in cible) return cible[nom as keyof ClientRpcPglite];
      if (nom === 'then') return undefined;
      throw new Error(`Client de test : ${String(nom)} n'est pas servi (seuls rpc et from() le sont)`);
    },
  });
}
