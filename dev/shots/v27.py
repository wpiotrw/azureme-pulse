# Zasięg incydentu w tenantach na „Przeglądzie”: ramka pod nagłówkiem i wiersz w kafelku paska na telefonie. Dane: live28.json (incydent w 1 z 2 tenantów), live27.json (we wszystkich), te same dane z zamkniętymi zgłoszeniami (bez incydentu).
import os,subprocess,time,json
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8797"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]
def need(c,msg):
    if not c: fails.append(msg)
JS="""(function(){var r=document.getElementById('hl-reach'),s=document.querySelector('#sbar .sm small.srch'),h=document.querySelector('.hero h1,#hl')||document.body;
 function vis(e){return !!e&&!e.hidden&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().height>0}
 var rr=r.getBoundingClientRect();return {rv:vis(r),rt:r.innerText.replace(/\\s+/g,' ').trim(),rtop:Math.round(rr.top),rright:Math.round(rr.right),sv:vis(s),st:s?s.innerText.trim():'',vw:innerWidth,over:document.documentElement.scrollWidth-innerWidth}})()"""
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    def mk(src,vp,lang='pl',theme='dark',closed=False,**kw):
        live=open(DATA+"/"+src).read()
        if closed:
            d=json.loads(live)
            for h in d["health"]:
                for i in h.get("issues",[]): i["resolved"]=True
            live=json.dumps(d)
        pg=b.new_page(viewport=vp,**kw); pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else live,headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','%s');localStorage.setItem('pulse-theme','%s')}catch(e){}"%(lang,theme)); pg.goto("http://localhost:8797/index.html"); pg.wait_for_timeout(2600); return pg
    PH=dict(device_scale_factor=2,has_touch=True,is_mobile=True)
    # telefon, incydent w 1 z 2 tenantów
    pg=mk("live28.json",{"width":390,"height":844},**PH); r=pg.evaluate(JS); print('telefon 1 z 2',json.dumps(r,ensure_ascii=False))
    need(r['rv'] and 'wykryto w 1 z 2 tenantów' in r['rt'] and 'Tenant 1' in r['rt'] and 'Tenant 2' not in r['rt'],'telefon: ramka zasięgu pod nagłówkiem nie pokazuje „1 z 2” i nazwy tenanta')
    need('(' not in r['rt'],'telefon: ramka zasięgu zawiera fragment identyfikatora tenanta')
    need(r['sv'] and r['st']=='wykryto w 1 z 2 tenantów','telefon: kafelek paska bez wiersza zasięgu'); need(r['rtop']<844*1.6,'telefon: ramka zasięgu za nisko'); need(r['over']<=0 and r['rright']<=390,'telefon: ramka wychodzi poza ekran')
    pg.screenshot(path=OUT+"/V27_tel.png"); pg.close()
    pg=mk("live28.json",{"width":390,"height":844},theme='light',**PH); pg.screenshot(path=OUT+"/V27_tel_jasny.png"); pg.close()
    # komputer
    pg=mk("live28.json",{"width":1280,"height":800}); r=pg.evaluate(JS); print('komputer 1 z 2',json.dumps(r,ensure_ascii=False))
    need(r['rv'] and 'wykryto w 1 z 2 tenantów' in r['rt'],'komputer: brak ramki zasięgu'); need(not r['sv'],'komputer: wiersz telefonu widoczny w kafelku (powtórzenie)')
    pg.screenshot(path=OUT+"/V27_komp.png"); pg.close()
    # angielski
    pg=mk("live28.json",{"width":390,"height":844},lang='en',**PH); r=pg.evaluate(JS); print('en',json.dumps(r,ensure_ascii=False))
    need('detected in 1 of 2 tenants' in r['rt'] and 'Reach in monitored tenants' in r['rt'],'angielski: ramka zasięgu nieprzetłumaczona'); need(r['st']=='detected in 1 of 2 tenants','angielski: wiersz kafelka nieprzetłumaczony'); pg.close()
    # incydent we wszystkich tenantach
    pg=mk("live27.json",{"width":390,"height":844},**PH); r=pg.evaluate(JS); print('wszystkie',json.dumps(r,ensure_ascii=False))
    need(r['rv'] and 'wykryto we wszystkich tenantach (2)' in r['rt'] and 'Tenant 1' not in r['rt'],'wszystkie tenanty: zła treść ramki'); pg.close()
    # bez incydentu
    pg=mk("live28.json",{"width":390,"height":844},closed=True,**PH); r=pg.evaluate(JS); print('bez incydentu',json.dumps(r,ensure_ascii=False)); need(not r['rv'] and not r['sv'],'bez incydentu: ramka zasięgu widoczna'); pg.close()
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
