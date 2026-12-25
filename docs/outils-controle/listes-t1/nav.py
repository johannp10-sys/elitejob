import json,urllib.request
from playwright.sync_api import sync_playwright
B='http://localhost:8123'
s=urllib.request.urlopen(B+'/recette/session?espace=console&email=fondateur@elitejob.test').read().decode()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    for l,h in [(1440,900),(768,1024),(390,844),(320,720)]:
        c=b.new_context(viewport={'width':l,'height':h}); c.add_init_script("sessionStorage.setItem('elitejob-session-console',%s)"%json.dumps(s))
        g=c.new_page(); err=[]; g.on('pageerror',lambda e:err.append(e.message)); g.on('console',lambda m:err.append(m.text) if m.type=='error' else None)
        g.goto(B+'/console.html'); g.click('#onglet-referentiels'); g.wait_for_selector('#contenu table')
        n=g.inner_text('#contenu [role=status]')
        deb=g.evaluate('document.documentElement.scrollWidth-innerWidth')
        g.fill('#contenu input[type=search]','accountant'); r=g.locator('#contenu tbody tr').count(); t=g.inner_text('#contenu tbody tr >> nth=0')
        g.fill('#contenu input[type=search]','juriste'); g.click('button[aria-label="Modifier Juriste"]'); g.wait_for_selector('form h3')
        deb2=g.evaluate('document.documentElement.scrollWidth-innerWidth')
        g.locator('#contenu form.formulaire').evaluate("e=>document.querySelector('header').style.position='static'"); g.locator('#contenu form.formulaire').screenshot(path=f'fiche{l}.png')
        print(l,n,'debord',deb,deb2,'accountant',r,t.replace('\n',' ')[:110],err)
        if l==1440:
            v=lambda:g.evaluate("[...document.querySelectorAll('#contenu fieldset:first-of-type .ligne')].map(x=>[...x.querySelectorAll('input')].map(i=>i.type=='checkbox'?i.checked:i.value))")
            print(v()[:3])
            g.locator('#contenu fieldset .ligne').nth(1).locator('input').nth(2).check()
            g.click('form >> text=Enregistrer'); g.locator('#message',has_text='enregistré').wait_for(); print(g.inner_text('#message')); g.locator('#contenu form.formulaire').wait_for(state='detached')
            g.fill('#contenu input[type=search]','juriste'); print(g.inner_text('#contenu tbody tr:has-text("Conseiller juridique")'))
            g.click('text=Ajouter'); 
            f=g.locator('#contenu form.formulaire'); f.locator('input').first.fill('Accountant'); f.locator('fieldset .case input').first.check(); f.locator('fieldset >> nth=1').locator('input').first.check(); f.locator('text=Enregistrer').click()
            g.locator('#message',has_text='désigne').wait_for(); print(g.inner_text('#message'))
            g.fill('#contenu input[type=search]',''); g.screenshot(path='liste1440.png')
            for k in ['diplome','competence','cadre','permis']:
                g.select_option('#contenu select',k); print(k,g.inner_text('#contenu [role=status]'))
        if l==390: g.click('text=Annuler'); g.fill('#contenu input[type=search]',''); g.screenshot(path='liste390.png')
        c.close()
    b.close()
