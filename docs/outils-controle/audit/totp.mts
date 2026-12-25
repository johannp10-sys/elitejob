process.env.ELITEJOB_SECRET_JETONS='x'.repeat(40);
const {traiterRequeteConsole}=await import('/home/claude/elitejob/src/api/console.ts');
const {signerJeton}=await import('/home/claude/elitejob/src/shared/jetons.ts');
const {chiffrerCleTotp,nouvelleCleTotp,codeTotp,pasCourant}=await import('/home/claude/elitejob/src/shared/totp.ts');
const id='11111111-1111-4111-8111-111111111111', cle=nouvelleCleTotp(), s=chiffrerCleTotp(cle);
const base:any={lireTotpConsole:async()=>({active:true,secretChiffre:s}),accepterTotpConsole:async()=>true,lireProfilConsole:async()=>({id})};
const now=new Date(); const j=signerJeton(id,'console-etape',new Date(+now+600000));
const essai=async(code:string)=>(await traiterRequeteConsole(new Request('https://x/api/console/authentifier',{method:'POST',headers:{authorization:'Bearer '+j},body:JSON.stringify({code})}),{base,maintenant:()=>now})).status;
const bon=codeTotp(cle,pasCourant(now)); let c:Record<number,number>={}; const t=Date.now();
for(let i=0;i<5000;i++){const k=String(i).padStart(6,'0'); if(k===bon)continue; const r=await essai(k); c[r]=(c[r]??0)+1;}
console.log('5000 essais faux ->',c,(Date.now()-t)+'ms ; puis bon code ->',await essai(bon));
