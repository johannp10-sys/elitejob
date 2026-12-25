import pg from 'pg'; import {readdirSync,readFileSync} from 'node:fs';
const o={host:'/tmp',port:5544,user:'postgres'}; const a=new pg.Client(o); await a.connect(); await a.query('drop database if exists ej'); await a.query('create database ej'); await a.end();
const pool=new pg.Pool({...o,database:'ej',max:20}); const q=(s,p)=>pool.query(s,p).then(r=>r.rows);
await q(`do $$ begin create role anon; create role authenticated; create role service_role bypassrls; exception when duplicate_object then null; end $$`);
const d=new URL('../../../supabase/migrations/',import.meta.url).pathname; let n=0; for(const f of readdirSync(d).sort()){ try{await q(readFileSync(d+f,'utf8'));n++;}catch(e){console.log('ECHEC',f,e.message);process.exit(1);} }
console.log('migrations rejouées sur PostgreSQL', (await q('show server_version'))[0].server_version, ':', n);
const lancer=(k,f)=>Promise.all(Array.from({length:k},(_, i)=>f(i).then(v=>v,e=>'refus: '+e.message)));
const compter=r=>r.reduce((m,x)=>(m[x]=(m[x]??0)+1,m),{});
await q(`insert into agregateurs (code,nom,mode,actif) values ('agg','T','reel',true)`); await q(`insert into agregateurs_pays (agregateur,pays) select 'agg',code from pays`);
const ent=async()=>(await q(`insert into entreprises (nom,tariff_country,consentement_non_remboursement) values ('E','SN',true) returning id`))[0].id;
// 1. IFU
const es=[]; for(let i=0;i<20;i++) es.push(await ent());
console.log('IFU, 20 certifications en même temps :',compter(await lancer(20,i=>q(`update entreprises set certifiee=true, ifu=$2 where id=$1`,[es[i],i%2?'12-34 5a':'12345A']).then(()=>'certifiée'))));
// 2. page de paiement
const c=(await q(`select fn_creer_commande(null,$1,'[{"produit":"abonnement_bronze"}]') v`,[es[0]]))[0].v;
console.log('Page de paiement, 20 clics en même temps :',compter(await lancer(20,()=>q('select fn_reserver_ouverture_paiement($1) v',[c]).then(r=>r[0].v))));
// 3. double encaissement notifie 20 fois
for(const j of ['A','B']) await q('select fn_enregistrer_ouverture_paiement($1,$2,$3)',[c,j,'https://x/'+j]);
const k=(await q('select * from commandes where id=$1',[c]))[0];
await lancer(20,i=>q(`select fn_confirmer_paiement('agg',$1,'reussi',$2,'XOF','wave',$3)`,[k.reference_paiement,k.montant_total,i%2?'A':'B']));
console.log('2 pages réglées, 20 notifications en même temps : abonnements',(await q('select count(*)::int n from abonnements_recruteurs'))[0].n,', anomalies',(await q('select nature,count(*)::int n from anomalies_paiement group by 1')),', avoirs',(await q('select montant from avoirs')).map(x=>x.montant));
// 3 bis. point 34 : deux commandes distinctes du même service
for (const produit of ['certif_entreprise','abonnement_bronze']) {
  const e=await ent(); const lignes=JSON.stringify([{produit}]);
  const cs=[]; for(let i=0;i<2;i++) cs.push((await q('select fn_creer_commande(null,$1,$2) v',[e,lignes]))[0].v);
  console.log(produit+', 2 commandes, 20 ouvertures en même temps :',compter(await lancer(20,i=>q('select fn_reserver_ouverture_paiement($1) v',[cs[i%2]]).then(r=>r[0].v))));
  const ks=[]; for(const x of cs){ await q('select fn_enregistrer_ouverture_paiement($1,$2,$3)',[x,'P'+x,'https://x/'+x]); ks.push((await q('select * from commandes where id=$1',[x]))[0]); }
  const r=compter(await lancer(20,i=>q(`select fn_confirmer_paiement('agg',$1,'reussi',$2,'XOF','wave',$3) v`,[ks[i%2].reference_paiement,ks[i%2].montant_total,'P'+cs[i%2]]).then(r=>r[0].v)));
  console.log(produit+', 2 commandes réglées, 20 confirmations en même temps :',r,', services',(await q('select count(*)::int n from fournitures_service where entreprise_id=$1',[e]))[0].n,', anomalies',(await q('select a.nature,count(*)::int n from anomalies_paiement a join commandes c on c.id=a.commande_id where c.entreprise_id=$1 group by 1',[e])),', avoirs',(await q('select montant from avoirs where entreprise_id=$1',[e])).map(x=>x.montant));
  const m=compter(await lancer(20,i=>i%2?q('select fn_creer_commande(null,$1,$2) v',[e,JSON.stringify([{produit:'abonnement_bronze'}])]).then(()=>'commande'):q(`select fn_confirmer_paiement('agg',$1,'reussi',$2,'XOF','wave',$3) v`,[ks[i%4/2].reference_paiement,ks[i%4/2].montant_total,'P'+cs[i%4/2]]).then(()=>'confirmation')));
  console.log(produit+', commandes et confirmations mêlées :',m);
}
const u=(await q(`select fn_creer_super_admin('f@t.local','F') v`))[0].v;
// 3 quater. avoir déjà utilisé ailleurs, 20 confirmations de l'ancienne page en même temps (DT-065)
{
  const e=await ent(); await q(`select fn_admin_emettre_avoir($1,null,$2,3000,'Avoir de test')`,[u,e]);
  const cs=[]; for(const produit of ['certif_entreprise','abonnement_bronze']) cs.push((await q('select fn_creer_commande(null,$1,$2) v',[e,JSON.stringify([{produit}])]))[0].v);
  const [k0,k1]=[(await q('select * from commandes where id=$1',[cs[0]]))[0],(await q('select * from commandes where id=$1',[cs[1]]))[0]];
  await q(`select fn_confirmer_paiement('agg',$1,'reussi',$2,'XOF','wave')`,[k1.reference_paiement,k1.montant_total]);
  await lancer(20,()=>q(`select fn_confirmer_paiement('agg',$1,'reussi',$2,'XOF','wave')`,[k0.reference_paiement,k0.montant_total]));
  console.log('Avoir déjà utilisé, 20 confirmations en même temps : services',(await q('select count(*)::int n from fournitures_service where entreprise_id=$1',[e]))[0].n,', avoirs',(await q('select montant,origine from avoirs where entreprise_id=$1 order by numero',[e])),', reçu',k0.montant_total,', certification payée',(await q('select fn_certification_entreprise_payee($1) v',[e]))[0].v);
  const f=await ent(); await q(`select fn_admin_emettre_avoir($1,null,$2,3000,'Avoir de test')`,[u,f]);
  for(const produit of ['certif_entreprise','abonnement_bronze']) await q('select fn_creer_commande(null,$1,$2)',[f,JSON.stringify([{produit}])]);
  const ds2=await q('select * from commandes where entreprise_id=$1 order by created_at',[f]);
  await lancer(20,i=>q(`select fn_confirmer_paiement('agg',$1,'reussi',$2,'XOF','wave')`,[ds2[i%2].reference_paiement,ds2[i%2].montant_total]));
  console.log('Même avoir réservé par 2 commandes payées en même temps (20 confirmations) : services',(await q('select count(*)::int n from fournitures_service where entreprise_id=$1',[f]))[0].n,', solde de l\'avoir de départ',(await q(`select fn_solde_avoir(id) v from avoirs where entreprise_id=$1 and origine='geste_commercial'`,[f]))[0].v,', avoirs rendus',(await q(`select count(*)::int n from avoirs where entreprise_id=$1 and origine='avoir_deja_utilise'`,[f]))[0].n);
  const es2=[]; for(let i=0;i<20;i++) es2.push(await ent());
  console.log('RCCM, 20 certifications en même temps :',compter(await lancer(20,i=>q(`update entreprises set certifiee=true, rccm=$2 where id=$1`,[es2[i],i%2?'NE-NIM-01-2021-B12-01617':'NE NIM 01 2021 B12 01617']).then(()=>'certifiée'))));
}
// 3 ter. point 36 : changement de nom et réponse de l'IA au même instant, 50 fois
{
  const etats=[]; const eR=await ent();
  for(let i=0;i<50;i++){
    const r=(await q(`insert into comptes_recruteurs (entreprise_id,email,nom,prenoms) values ($1,$2,'Diop','Awa') returning id`,[eR,`r${i}@t.local`]))[0].id;
    const v=(await q(`select fn_commencer_identite_recruteur($1,'Diop','Awa') v`,[r]))[0].v;
    await Promise.all([q('select fn_enregistrer_identite_recruteur($1,true,$2)',[r,v]),q(`update comptes_recruteurs set nom='Ndiaye' where id=$1`,[r])]);
    etats.push((await q('select identite_verifiee v from comptes_recruteurs where id=$1',[r]))[0].v);
  }
  console.log('Nom changé pendant la réponse, identité encore validée (attendu : jamais) :',compter(etats));
}
// 4. console
console.log('Console, 200 essais en même temps, autorisés :',compter(await lancer(200,()=>q('select fn_console_totp_essai($1) v',[u]).then(r=>r[0].v))));
await pool.end();
