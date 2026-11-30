# Zakładka „Tenanty” (lista zwarta, kafelki, filtr, szczegóły po rozwinięciu) i tabela zasięgu w szczegółach incydentu. Dane: live25.json (2 tenanty), live26.json (10 tenantów). Wynik: FAILS [].
import os,subprocess,time,json
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8799"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]
def need(c,msg):
    if not c: fails.append(msg)
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    live=open(DATA+'/live25.json').read()
    for vp,nm,th,kw in [({"width":1280,"height":900},'d','dark',{}),({"width":390,"height":844},'m','light',{"has_touch":True,"is_mobile":True,"device_scale_factor":2})]:
        pg=b.new_page(viewport=vp,**kw); pg.on("pageerror",lambda e:errs.append(str(e))); pg.on("console",lambda m: errs.append(m.text[:160]) if 'Content Security Policy' in m.text else None)
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else live,headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','pl');localStorage.setItem('pulse-theme','%s')}catch(e){}"%th); pg.goto("http://localhost:8799/index.html#/tenanty"); pg.wait_for_timeout(2500)
        r=pg.evaluate("({k:[].map.call(document.querySelectorAll('#tz-k b'),function(e){return e.textContent}),pills:[].map.call(document.querySelectorAll('#tz-pills button'),function(e){return e.textContent}),rows:[].map.call(document.querySelectorAll('.tz-r>summary'),function(e){return e.innerText.replace(/\\n+/g,' | ')}),over:document.documentElement.scrollWidth-innerWidth,menu:!!document.getElementById('mi-tenanty'),hd:getComputedStyle(document.querySelector('.tz-hd')).display,rowH:Math.round(document.querySelector('.tz-r>summary').getBoundingClientRect().height)})"); print(nm,json.dumps(r,ensure_ascii=False)[:520])
        need(r['menu'] and len(r['rows'])==2,'%s: zakładka i dwa wiersze'%nm); need(r['k']==['2','2','1','1'],'%s: kafelki %s'%(nm,r['k'])); need(r['pills']==['Wszystkie2','Dotyczy lokalizacji1','Poza lokalizacją1'],'%s: filtr %s'%(nm,r['pills']))
        need('Tenant 2' in r['rows'][0] and ('dotyczy lokalizacji tenanta: 1' if nm=='d' else 'dotyczy: 1') in r['rows'][0] and ('Ameryka Północna' if nm=='d' else 'NA') in r['rows'][0],'%s: tenant z incydentem w lokalizacji ma być pierwszy: %s'%(nm,r['rows'][0])); need('Tenant 1' in r['rows'][1] and ('incydenty poza lokalizacją: 1' if nm=='d' else 'poza: 1') in r['rows'][1],'%s: wiersz tenanta 1: %s'%(nm,r['rows'][1]))
        need(r['over']<=0,'%s: strona wychodzi poza ekran'%nm); need(r['hd']=='grid','%s: nagłówek tabeli'%nm); need(44<=r['rowH']<=60,'%s: wysokość wiersza %s'%(nm,r['rowH']))
        pg.evaluate("document.querySelector('.tz-r>summary').click()"); pg.wait_for_timeout(400)
        c=pg.evaluate("(function(){var b=document.querySelector('.tz-r[open] .rz-b');return b?b.innerText.replace(/\\n+/g,' | '):null})()"); need(c and 'Ameryka Północna (NA)' in c and 'West Europe, Poland Central' in c and 'MO1574146' in c and 'dotyczy lokalizacji' in c,'%s: szczegóły tenanta: %s'%(nm,c)); need(pg.evaluate("document.documentElement.scrollWidth-innerWidth")<=0,'%s: szczegóły tenanta wychodzą poza ekran'%nm)
        pg.evaluate("document.querySelector('#tz-pills button[data-f=out]').click()"); pg.wait_for_timeout(300); need(pg.evaluate("document.querySelectorAll('.tz-r').length")==1,'%s: filtr nie zawęża listy'%nm); pg.evaluate("document.querySelector('#tz-pills button[data-f=all]').click()"); pg.wait_for_timeout(300)
        pg.fill('#tz-q','ameryka'); pg.wait_for_timeout(300); f=pg.evaluate("({n:document.querySelectorAll('.tz-r').length,t:document.getElementById('tz-n').textContent})"); need(f=={'n':1,'t':'Pokazano 1 z 2'},'%s: wyszukiwanie: %s'%(nm,f))
        pg.fill('#tz-q','zzz'); pg.wait_for_timeout(300); need('Żaden tenant nie pasuje' in pg.evaluate("document.getElementById('tz-list').textContent"),'%s: brak komunikatu o pustym wyniku'%nm); pg.fill('#tz-q',''); pg.wait_for_timeout(300)
        pg.screenshot(path=OUT+"/V24_%s.png"%nm,full_page=(nm=='m'))
        pg.evaluate("location.hash='#/incydenty'"); pg.wait_for_timeout(900); pg.evaluate("(function(){var e=document.querySelector('.ic2');if(e)e.open=true;})()"); pg.wait_for_timeout(600)
        z=pg.evaluate("(function(){var t=document.querySelector('.tz-t');return t?t.parentNode.innerText.replace(/\\n+/g,' | '):null})()")
        need(z and 'Obszar incydentu obejmuje lokalizację 1 z 2 tenantów; widoczny w 2 z 2.' in z and 'lokalizacja: Polska' in z and 'widoczny, obszar poza lokalizacją tenanta' in z and 'dotyczy lokalizacji tenanta' in z,'%s: tabela zasięgu w szczegółach incydentu: %s'%(nm,z))
        need(pg.evaluate("document.documentElement.scrollWidth-innerWidth")<=0,'%s: szczegóły incydentu wychodzą poza ekran'%nm)
        pg.evaluate("(function(){var t=document.querySelector('.tz-t');if(t){var y=t.getBoundingClientRect().top+scrollY-innerHeight/2;scrollTo(0,y);}})()"); pg.wait_for_timeout(400); pg.screenshot(path=OUT+"/V24_%s_zasieg.png"%nm)
    big=open(DATA+'/live26.json').read()
    for th in ['dark','light']:
        pg=b.new_page(viewport={"width":390,"height":844},device_scale_factor=2,has_touch=True,is_mobile=True); pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else big,headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','pl');localStorage.setItem('pulse-theme','%s')}catch(e){}"%th); pg.goto("http://localhost:8799/index.html#/tenanty"); pg.wait_for_timeout(2500)
        r=pg.evaluate("({n:document.querySelectorAll('.tz-r').length,h:Math.round(document.getElementById('tz-list').getBoundingClientRect().height),k:[].map.call(document.querySelectorAll('#tz-k b'),function(e){return e.textContent}),over:document.documentElement.scrollWidth-innerWidth})"); print('10 tenantów',th,r)
        need(r['n']==10 and r['h']<=10*56+44 and r['over']<=0,'10 tenantów: lista za wysoka albo za szeroka: %s'%r); need(r['k'][0]=='10' and r['k'][1]=='9','10 tenantów: kafelki %s'%r['k'])
        pg.fill('#tz-q','niemcy'); pg.wait_for_timeout(300); need(pg.evaluate("document.querySelectorAll('.tz-r').length")==1,'10 tenantów: wyszukiwanie po lokalizacji danych'); pg.fill('#tz-q',''); pg.wait_for_timeout(300)
        pg.evaluate("document.getElementById('tz-k').scrollIntoView()"); pg.wait_for_timeout(300); pg.locator('#tenanty').screenshot(path=OUT+"/V24_10_%s.png"%th)
        pg.evaluate("location.hash='#/'"); pg.wait_for_timeout(900); tl=pg.evaluate("(function(){var a=document.querySelector('a.row[href=\"#/tenanty\"]');return a?a.className+' | '+a.innerText.replace(/\\n+/g,' | '):null})()"); need(tl and 's-crit' in tl and '9 z 10 połączonych' in tl and 'Incydent w lokalizacji: 3; poza lokalizacją: 3' in tl,'kafelek „Tenanty” na Przeglądzie: %s'%tl)
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
