import pg from 'pg'; import {readdirSync,readFileSync} from 'node:fs';
const o={host:'/tmp',port:5544,user:'postgres'}; const a=new pg.Client(o); await a.connect(); await a.query('create database ej'); await a.end();
const pool=new pg.Pool({...o,database:'ej',max:20}); const q=(s,p)=>pool.query(s,p).then(r=>r.rows);
await q(`create role anon; create role authenticated; create role service_role bypassrls`);
const d='/home/claude/elitejob/supabase/migrations/'; let n=0; for(const f of readdirSync(d).sort()){ await q(readFileSync(d+f,'utf8')); n++; }
console.log('PostgreSQL',(await q('show server_version'))[0].server_version,': migrations rejouées',n);
const u=(await q(`select fn_creer_super_admin('f@t.local','F') v`))[0].v;
const compter=r=>r.reduce((m,x)=>(m[x]=(m[x]??0)+1,m),{});
const add=(nom,syn)=>q(`select fn_admin_enregistrer_terme($1,'competence',null,$2,$3,true) v`,[u,nom,syn]).then(()=>'ajoutée',e=>'refusée : '+e.message.replace(/\d+/g,'N').slice(0,70));
console.log('20 fiches différentes, même synonyme, en même temps :',compter(await Promise.all(Array.from({length:20},(_,i)=>add('Outil '+i,['Outil commun'])))));
console.log('20 fois la même fiche en même temps :',compter(await Promise.all(Array.from({length:20},()=>add('Même outil',[])))));
console.log('noms en base pour ces fiches :',(await q(`select count(*)::int n from referentiel_termes_noms where nom in ('Outil commun','Même outil')`))[0].n);
const anon=await q(`select relname from pg_class where relname like 'referentiel%' and relkind='r' and (has_table_privilege('anon',oid,'select') and not relrowsecurity)`); console.log('tables ouvertes au public :',anon.length);
const fn=await q(`select proname from pg_proc where proname ~ '^fn_(normaliser_terme|terme|diplome_reconnu|rang_diplome|ajouter_nom|admin_lire_ref|admin_enregistrer_terme)' and (has_function_privilege('anon',oid,'execute') or has_function_privilege('authenticated',oid,'execute'))`); console.log('fonctions ouvertes au public :',fn.length);
const s=await q(`select count(*)::int n from pg_proc where proname in ('fn_admin_lire_referentiels','fn_admin_enregistrer_terme','fn_terme_reconnu') and has_function_privilege('service_role',oid,'execute')`); console.log('fonctions utilisables par le serveur :',s[0].n,'sur 3');
const x=await q(`explain analyze select fn_admin_lire_referentiels('${u}')`); console.log('lecture de toutes les listes :',x.at(-1)['QUERY PLAN']);
// clés étrangères sans index sur les nouvelles tables
const fk=await q(`select conrelid::regclass t, conname from pg_constraint c where contype='f' and conrelid::regclass::text like 'referentiel_%' and not exists (select 1 from pg_index i where i.indrelid=c.conrelid and c.conkey <@ (i.indkey::int2[])[0:cardinality(c.conkey)] )`); console.log('clés étrangères sans index complet :',fk.map(f=>f.conname));
await pool.end();
