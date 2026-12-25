import { PGlite } from '/home/claude/elitejob/node_modules/@electric-sql/pglite/dist/index.js';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const db = new PGlite();
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`);
const d='/home/claude/elitejob/supabase/migrations/';
for (const f of readdirSync(d).sort()) { try { await db.exec(readFileSync(d+f,'utf8')); } catch(e){ console.log('ECHEC',f,(e as Error).message); process.exit(1);} }
const q=async(s:string)=>(await db.query(s)).rows;
console.log('tables', await q(`select count(*)::int n, count(*) filter (where not relrowsecurity)::int sans_rls from pg_class c join pg_namespace n on n.oid=c.relnamespace where relkind='r' and nspname in ('public','juridique')`));
console.log('sans RLS', await q(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where relkind='r' and nspname in ('public','juridique') and not relrowsecurity`));
console.log('fonctions exec anon', await q(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where nspname in ('public','juridique') and has_function_privilege('anon',p.oid,'execute') and not exists(select 1 from pg_depend x where x.objid=p.oid and deptype='e')`));
console.log('tables anon', await q(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where relkind in('r','v') and nspname='public' and has_table_privilege('anon',c.oid,'select,insert,update,delete')`));
console.log('sans search_path', await q(`select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where nspname='public' and prolang<>(select oid from pg_language where lanname='c') and (proconfig is null or not exists(select 1 from unnest(proconfig) c where c like 'search_path%'))`));
console.log('secdef', await q(`select proname from pg_proc where prosecdef`));
console.log('FK sans index', await q(`select conrelid::regclass::text t, a.attname c from pg_constraint k join pg_attribute a on a.attrelid=k.conrelid and a.attnum=k.conkey[1] where contype='f' and not exists(select 1 from pg_index i where i.indrelid=k.conrelid and i.indkey[0]=k.conkey[1])`));
const o:any=(await q(`select json_build_object(
'cons',(select json_object_agg(n.nspname||'.'||k.conrelid::regclass::text||'.'||conname, md5(pg_get_constraintdef(k.oid))) from pg_constraint k join pg_namespace n on n.oid=k.connamespace where nspname in('public','juridique') and contype in('p','u','f','c')),
'trig',(select json_object_agg(c.relname||'.'||tgname, md5(pg_get_triggerdef(t.oid))) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where nspname in('public','juridique') and not tgisinternal),
'idx',(select json_object_agg(schemaname||'.'||indexname, md5(indexdef)) from pg_indexes where schemaname in('public','juridique'))) j`))[0];
writeFileSync('loc_d.json',JSON.stringify(o.j));
