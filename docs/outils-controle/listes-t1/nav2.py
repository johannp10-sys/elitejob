import json,urllib.request
from playwright.sync_api import sync_playwright
B='http://localhost:8123'
s=urllib.request.urlopen(B+'/recette/session?espace=console&email=fondateur@elitejob.test').read().decode()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    def ouvre():
        c=b.new_context(viewport={'width':1440,'height':900}); c.add_init_script("sessionStorage.setItem('elitejob-session-console',%s)"%json.dumps(s))
        g=c.new_page(); g.err=[]; g.on('pageerror',lambda e:g.err.append(e.message)); g.goto(B+'/console.html'); g.click('#onglet-referentiels'); g.wait_for_selector('#contenu table'); return g
    F='#contenu form.formulaire'
    def fiche(g,q,nom): g.fill('#contenu input[type=search]',q); g.click(f'button[aria-label="Modifier {nom}"]'); g.wait_for_selector(F)
    ok=lambda g:(g.locator('#message',has_text='enregistré').wait_for(), g.locator(F).wait_for(state='detached'))
    a=ouvre(); z=ouvre()
    fiche(a,'magasinier','Magasinier'); fiche(z,'magasinier','Magasinier')
    print('CITP',a.input_value(F+' input[inputmode=numeric]'))
    a.fill(F+' textarea',a.input_value(F+' textarea')+'\nPointeur'); a.click(F+' >> text=Enregistrer'); ok(a); print('A :',a.inner_text('#message'))
    z.click(F+' >> text=Enregistrer'); z.locator('#message',has_text='entre-temps').wait_for(); print('B :',z.inner_text('#message'))
    a.select_option('#contenu select','diplome'); fiche(a,'bfem','BFEM'); print('pays',a.locator(F+' select').nth(1).input_value(),'niveau',a.locator(F+' select').nth(0).input_value()); a.click(F+' >> text=Enregistrer'); ok(a); print(a.inner_text('#message'))
    a.fill('#contenu input[type=search]','bfem'); print(a.inner_text('#contenu tbody').replace('\t',' | '))
    a.select_option('#contenu select','metier'); a.click('#contenu >> text=Ajouter'); a.locator(F+' input').first.fill('Fiscaliste'); a.locator(F+' fieldset').nth(0).locator('input').first.check(); a.locator(F+' fieldset').nth(1).locator('input').first.check(); a.fill(F+' input[inputmode=numeric]','241'); a.click(F+' >> text=Enregistrer'); ok(a); print(a.inner_text('#message'))
    print('erreurs',a.err,z.err); b.close()
