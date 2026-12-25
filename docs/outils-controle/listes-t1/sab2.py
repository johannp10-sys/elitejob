import subprocess
R='/home/claude/elitejob/'; S='supabase/migrations/20261225020000_referentiels.sql'; C='supabase/migrations/20261225030000_referentiels_contenu.sql'; A='src/api/console.ts'
cas=[("fonctions ouvertes au public",S,"execute format('revoke execute on function %s from public', r.sig);","execute format('grant execute on function %s to public', r.sig);")]
ok=0
for nom,f,x,y in cas:
    t=open(R+f).read(); assert t.count(x)==1,(nom,t.count(x))
    open(R+f,'w').write(t.replace(x,y))
    try: r=subprocess.run('npx tsx --test src/test-support/referentiels.test.ts src/api/console.test.ts',shell=True,cwd=R,capture_output=True,text=True)
    finally: open(R+f,'w').write(t)
    ok+=r.returncode!=0; print('détecté ' if r.returncode else 'NON VU  ',nom)
print(ok,'/',len(cas))
