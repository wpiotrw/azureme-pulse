# Zakładka „Tenanty” i tabela zasięgu w szczegółach incydentu: lokalizacja tenantów, ocena dla każdego tenanta. Dane: live25.json. Wynik: FAILS [].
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
        r=pg.evaluate("({sum:document.getElementById('tz-sum').textContent,cls:document.getElementById('tz-sum').className,rows:[].map.call(document.querySelectorAll('.tz-r'),function(e){return e.innerText.replace(/\\n+/g,' | ')}),over:document.documentElement.scrollWidth-innerWidth,menu:!!document.getElementById('mi-tenanty'),hd:getComputedStyle(document.querySelector('.tz-hd')).display})"); print(nm,json.dumps(r,ensure_ascii=False)[:420])
        need(r['menu'] and len(r['rows'])==2,'%s: zakładka i dwa wiersze'%nm); need('Incydenty obejmujące lokalizację tenantów: 1' in r['sum'] and 'q-crit' in r['cls'],'%s: podsumowanie'%nm)
        need('Europa' in r['rows'][0] and 'Polska' in r['rows'][0] and 'widoczne, obszar poza lokalizacją: 1' in r['rows'][0] and 'brak subskrypcji' in r['rows'][0],'%s: wiersz tenanta 1: %s'%(nm,r['rows'][0]))
        need('Ameryka Północna' in r['rows'][1] and 'nie podano' in r['rows'][1] and 'West Europe, Poland Central' in r['rows'][1] and 'dotyczy lokalizacji tenanta: 1' in r['rows'][1] and 'odstępstwa Azure w regionach tenanta: 2' in r['rows'][1],'%s: wiersz tenanta 2: %s'%(nm,r['rows'][1]))
        need(r['over']<=0,'%s: strona wychodzi poza ekran'%nm); need(r['hd']==('grid' if nm=='d' else 'none'),'%s: nagłówek tabeli'%nm)
        pg.screenshot(path=OUT+"/V24_%s.png"%nm,full_page=(nm=='m'))
        pg.evaluate("location.hash='#/incydenty'"); pg.wait_for_timeout(900); pg.evaluate("(function(){var e=document.querySelector('.ic2');if(e)e.open=true;})()"); pg.wait_for_timeout(600)
        z=pg.evaluate("(function(){var t=document.querySelector('.tz-t');return t?t.parentNode.innerText.replace(/\\n+/g,' | '):null})()")
        need(z and 'Obszar incydentu obejmuje lokalizację 1 z 2 tenantów; widoczny w 2 z 2.' in z and 'lokalizacja: Polska' in z and 'widoczny, obszar poza lokalizacją tenanta' in z and 'dotyczy lokalizacji tenanta' in z,'%s: tabela zasięgu w szczegółach incydentu: %s'%(nm,z))
        need(pg.evaluate("document.documentElement.scrollWidth-innerWidth")<=0,'%s: szczegóły incydentu wychodzą poza ekran'%nm)
        pg.evaluate("(function(){var t=document.querySelector('.tz-t');if(t){var y=t.getBoundingClientRect().top+scrollY-innerHeight/2;scrollTo(0,y);}})()"); pg.wait_for_timeout(400); pg.screenshot(path=OUT+"/V24_%s_zasieg.png"%nm)
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
