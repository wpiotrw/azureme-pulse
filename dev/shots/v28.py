# Zmiana listy tenantów: ramka na „Przeglądzie” przez 3 dni, konfiguracja w karcie tenanta i dziennik zmian w zakładce „Tenanty”. Dane: live29.json (tenant dodany godzinę wcześniej), live30.json (dodany 5 dni wcześniej), live25.json (bez dziennika).
import os,subprocess,time,json
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8798"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]
def need(c,msg):
    if not c: fails.append(msg)
JS="""(function(){function vis(e){return !!e&&!e.hidden&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().height>0}
 var b=document.getElementById('hl-ten'),g=document.getElementById('tz-chg'),br=b.getBoundingClientRect();
 return {bv:vis(b),bt:b.innerText.replace(/\\s+/g,' ').trim(),bright:Math.round(br.right),btop:Math.round(br.top),gv:vis(g),gt:g?g.innerText.replace(/\\s+/g,' ').trim():'',over:document.documentElement.scrollWidth-innerWidth,html:document.documentElement.innerHTML.indexOf('example.com')}})()"""
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    def mk(src,vp,lang='pl',theme='dark',hash='',**kw):
        live=open(DATA+"/"+src).read()
        pg=b.new_page(viewport=vp,**kw); pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else live,headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','%s');localStorage.setItem('pulse-theme','%s')}catch(e){}"%(lang,theme)); pg.goto("http://localhost:8798/index.html"+hash); pg.wait_for_timeout(2600); return pg
    PH=dict(device_scale_factor=2,has_touch=True,is_mobile=True)
    # telefon, „Przegląd”: ramka
    pg=mk("live29.json",{"width":390,"height":844},**PH); r=pg.evaluate(JS); print('telefon',json.dumps(r,ensure_ascii=False))
    need(r['bv'] and 'Zmiana listy monitorowanych tenantów' in r['bt'] and 'Dodany tenant' in r['bt'] and 'Tenant MP (4d55…)' in r['bt'],'telefon: brak ramki o dodanym tenancie')
    need(r['over']<=0 and r['bright']<=390,'telefon: ramka wychodzi poza ekran'); need(r['html']<0,'strona zawiera adres skrzynki')
    pg.screenshot(path=OUT+"/V28_tel.png"); pg.close()
    pg=mk("live29.json",{"width":390,"height":844},theme='light',**PH); pg.screenshot(path=OUT+"/V28_tel_jasny.png"); pg.close()
    pg=mk("live29.json",{"width":1280,"height":800}); r=pg.evaluate(JS); need(r['bv'],'komputer: brak ramki'); pg.screenshot(path=OUT+"/V28_komp.png"); pg.close()
    # po 3 dniach i bez dziennika: ramki nie ma
    pg=mk("live30.json",{"width":390,"height":844},**PH); r=pg.evaluate(JS); print('po 5 dniach',json.dumps(r,ensure_ascii=False)); need(not r['bv'],'po 5 dniach ramka nadal widoczna'); pg.close()
    pg=mk("live25.json",{"width":390,"height":844},**PH); r=pg.evaluate(JS); need(not r['bv'],'bez dziennika: ramka widoczna'); pg.close()
    # zakładka „Tenanty”: dziennik i karta
    for name,vp,kw,th in (("tel",{"width":390,"height":844},PH,'dark'),("komp",{"width":1280,"height":900},{},'light')):
        pg=mk("live29.json",vp,hash="#/tenanty",theme=th,**kw); r=pg.evaluate(JS); print('tenanty',name,json.dumps(r,ensure_ascii=False))
        need(r['gv'] and 'Zmiany listy tenantów z ostatnich 30 dni' in r['gt'] and 'Tenant MP (4d55…)' in r['gt'] and '2 → 3' in r['gt'] and 'odczyt ograniczony do jednej skrzynki: tak' in r['gt'],name+': dziennik zmian niepełny')
        need(r['over']<=0,name+': zakładka szersza niż ekran')
        card=pg.evaluate("""(function(){var e=[].slice.call(document.querySelectorAll('#tz-list [data-t]')).filter(function(x){return x.getAttribute('data-t').indexOf('Tenant MP')===0})[0];if(!e)return 'brak';(e.querySelector('summary,button,.rz-h')||e).click();return 'ok'})()""")
        pg.wait_for_timeout(500); t=pg.evaluate("document.getElementById('tz-list').innerText.replace(/\\s+/g,' ')")
        need(card=='ok' and 'Konfiguracja w portalu' in t and 'Sprawdzenie Exchange Online tak' in t.replace(':',''),name+': karta tenanta bez konfiguracji ('+card+')')
        pg.evaluate("document.getElementById('tz-chg').scrollIntoView({block:'center'})"); pg.wait_for_timeout(300); pg.screenshot(path=OUT+"/V28_tenanty_%s.png"%name); pg.close()
    # 30 dni: wpis sprzed 5 dni jest w dzienniku
    pg=mk("live30.json",{"width":390,"height":844},hash="#/tenanty",**PH); r=pg.evaluate(JS); need(r['gv'],'wpis sprzed 5 dni nie jest w dzienniku'); pg.close()
    # angielski
    pg=mk("live29.json",{"width":390,"height":844},lang='en',**PH); r=pg.evaluate(JS); print('en',json.dumps(r,ensure_ascii=False)); need('Change in the list of monitored tenants' in r['bt'] and 'Tenant added' in r['bt'],'angielski: ramka nieprzetłumaczona'); pg.close()
    pg=mk("live29.json",{"width":390,"height":844},lang='en',hash="#/tenanty",**PH); r=pg.evaluate(JS); need('Changes to the tenant list in the last 30 days' in r['gt'] and 'reading limited to one mailbox: yes' in r['gt'],'angielski: dziennik nieprzetłumaczony: '+r['gt'][:200]); pg.close()
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
