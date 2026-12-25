import { creerBaseDeTest, insererCandidat } from '/home/claude/elitejob/src/test-support/base-de-test.ts';
import { AgregateurPayDunya } from '/home/claude/elitejob/src/agents/transversal/agent-17-paiement/adaptateur-paydunya.ts';
import { ouvrirPaiement, recevoirNotification } from '/home/claude/elitejob/src/agents/transversal/agent-17-paiement/index.ts';
import { createHash } from 'node:crypto';
(async()=>{
const db:any = await creerBaseDeTest();
const un=async(s:string,p:any[]=[])=>(await db.query(s,p)).rows[0]?.v;
const admin=await un(`select fn_creer_super_admin('f@t.local','F') as v`);
const version=await un(`select fn_admin_publier_version_cgu($1,'recruteur',null,'1.0',$2,true,null::timestamptz) as v`,[admin,'a'.repeat(64)]);
await db.query(`insert into agregateurs (code,nom,mode,actif) values ('paydunya','P','reel',true) on conflict (code) do update set actif=true, mode='reel'`);
await db.query(`insert into agregateurs_pays (agregateur,pays) select 'paydunya',code from pays where etat='ouvert' on conflict do nothing`);
const rec=(email:string)=>un(`select fn_creer_compte_recruteur($1::jsonb,$2::jsonb,$3::uuid,'10.0.0.1'::inet,'t') as v`,[JSON.stringify({nom:'Batir SA',pays:'SN'}),JSON.stringify({email,nom:'O',prenoms:'A'}),version]);
const e=await rec('a@x.sn');
const cmd=(p:string)=>un(`select fn_creer_commande(null,$1,$2::jsonb,null) as v`,[e.entrepriseId,JSON.stringify([{produit:p}])]);
const lire=async(id:string)=>{const c=(await db.query('select * from commandes where id=$1',[id])).rows[0];return {commandeId:id,referencePaiement:c.reference_paiement,devise:c.devise,montantTotal:Number(c.montant_total),montantAvoir:0,statut:c.statut,agregateur:c.agregateur,lignes:[{produit:'x',montant:Number(c.montant_total),montantAvoir:0}]} as any;};
// PayDunya fictif : chaque ouverture crée une facture distincte
let n=0; const fact:Record<string,any>={};
const f:any=async(u:string,i:any)=>{ if(u.endsWith('/create')){const b=JSON.parse(i.body);const t='tok'+(++n);fact[t]={montant:b.invoice.total_amount,ref:b.custom_data.reference};return new Response(JSON.stringify({response_code:'00',response_text:'https://paydunya.com/checkout/'+t,token:t}));}
 const t=u.split('/').pop()!;return new Response(JSON.stringify({response_code:'00',status:fact[t].st??'pending',invoice:{total_amount:fact[t].montant},custom_data:{reference:fact[t].ref}}));};
const pd=new AgregateurPayDunya({cleMaitre:'m',clePrivee:'p',jeton:'j',mode:'test',urlPublique:'https://e.x',urlApi:'https://a.x'},f);
const deps:any={agregateurs:{paydunya:pd},depot:{creerCommande:null,lireCommande:lire,enregistrerOuverture:(c:string,j:string,u:string)=>db.query('select fn_enregistrer_ouverture_paiement($1,$2,$3)',[c,j,u]),derniereOuverture:(c:string)=>un('select fn_derniere_ouverture_paiement($1) as v',[c]),reserverOuverture:(c:string)=>un('select fn_reserver_ouverture_paiement($1) as v',[c]),libererOuverture:(c:string)=>db.query('select fn_liberer_ouverture_paiement($1)',[c]),confirmerPaiement:(i:any)=>un('select fn_confirmer_paiement($1,$2,$3,$4,$5,$6) as v',[i.agregateur,i.reference,i.statut,i.montant,i.devise,i.moyenPaiement??null])}};
const id=await cmd('abonnement_platinium'); const fa=await lire(id);
const u1=await ouvrirPaiement(deps,fa), u2=await ouvrirPaiement(deps,fa);
const notif=(t:string)=>recevoirNotification(deps,'paydunya',JSON.stringify({data:{hash:createHash('sha512').update('m').digest('hex'),invoice:{token:t},custom_data:{reference:fa.referencePaiement}}}),{'content-type':'application/json'});
console.log('1) deux pages ouvertes', u1.urlPaiement,u2.urlPaiement,'montant',fa.montantTotal);
console.log('   notif 1',await notif('tok1'),'| notif 2 (second débit)',await notif('tok2'));
console.log('   anomalies',await un('select count(*)::int as v from anomalies_paiement'),'avoirs',await un('select count(*)::int as v from avoirs'),'abonnements',await un('select count(*)::int as v from abonnements_recruteurs'));
// 2) entreprise jamais certifiée
const cand=await insererCandidat(db,9001);
await db.query(`update candidats set consentement_non_remboursement=true,pays_residence_declare='SN',palier_paye='or' where id=$1`,[cand]);
await db.query(`insert into certifications_niveaux (candidat_id,niveau,statut) values ($1,1,'valide'),($1,2,'valide'),($1,3,'valide')`,[cand]);
console.log('2) certifiee =',await un('select certifiee as v from entreprises where id=$1',[e.entrepriseId]));
const r=await un('select fn_reveler_profil_quota($1,$2) as v',[e.entrepriseId,cand]).catch((x:any)=>'REFUS '+x.message); console.log('   révélation ->',r);
console.log('   identité vue ->',JSON.stringify((await un('select fn_espace_recruteur($1) as v',[e.recruteurId])).revelations.map((x:any)=>Object.keys(x))));
// 3) même IFU pour deux comptes
const e2=await rec('b@x.sn');
for(const x of [e,e2]) await db.query(`update entreprises set certifiee=true, ifu='SN123456789', ifu_statut='actif' where id=$1`,[x.entrepriseId]).then(()=>console.log('3) IFU SN123456789 accepté pour',x.entrepriseId.slice(0,8)),(q:any)=>console.log('3) refus',q.message));
await db.close();
})();
