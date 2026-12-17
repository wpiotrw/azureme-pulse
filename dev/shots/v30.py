# Tabela zgłoszeń w „Stanie usług” (zgłoszenie, rodzaj, tytuł, liczba tenantów), filtr „Z poradą Microsoft”, tabela zasięgu i ramka porad na „Przeglądzie”. Dane: live34.json (3 tenanty, 3 incydenty, porada Intune w 2 z 3 tenantów).
import os,subprocess,time,json
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8801"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]
def need(c,msg):
    if not c: fails.append(msg)
JS="""(function(){var t=function(e){return e?e.innerText.replace(/\\s+/g,' ').trim():''},vis=function(e){return !!e&&!e.hidden&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().height>0};
 var rows=Array.prototype.map.call(document.querySelectorAll('#rows-real>.sr'),function(r){return {n:t(r.querySelector('.n')),adv:r.classList.contains('has-adv'),ok:r.classList.contains('s-ok'),vd:t(r.querySelector('.vd')),vis:vis(r),
   iss:Array.prototype.map.call(r.querySelectorAll('.sv-t tbody tr'),function(x){return [t(x.children[0]),t(x.children[1]),t(x.children[3])]}),w:r.querySelector('.sv-t')?Math.round(r.querySelector('.sv-t').getBoundingClientRect().right):0}});
 var btn=Array.prototype.map.call(document.querySelectorAll('#f-us button'),function(b){return t(b)});
 return {rows:rows,btn:btn,vw:innerWidth,over:document.documentElement.scrollWidth-innerWidth,old:/kolejne otwarte/.test(document.getElementById('rows-real').innerText),head:t(document.querySelector('.sv-t thead'))}})()"""
JH="""(function(){var t=function(e){return e?e.innerText.replace(/\\s+/g,' ').trim():''},vis=function(e){return !!e&&!e.hidden&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().height>0};
 var r=document.getElementById('hl-reach'),a=document.getElementById('hl-adv');return {rv:vis(r),rt:t(r),rr:r.querySelectorAll('.hr-t tbody tr').length,av:vis(a),at:t(a),over:document.documentElement.scrollWidth-innerWidth,ar:Math.round(a.getBoundingClientRect().right),vw:innerWidth}})()"""
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    live=open(DATA+"/live34.json").read()
    def mk(vp,lang='pl',theme='dark',hash='#/uslugi',**kw):
        pg=b.new_page(viewport=vp,**kw); pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else live,headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','%s');localStorage.setItem('pulse-theme','%s')}catch(e){}"%(lang,theme)); pg.goto("http://localhost:8801/index.html"+hash); pg.wait_for_timeout(2800); return pg
    PH=dict(device_scale_factor=2,has_touch=True,is_mobile=True)
    # komputer, tabela usług
    pg=mk({"width":1280,"height":900}); r=pg.evaluate(JS); by={x['n']:x for x in r['rows']}
    print('przyciski',r['btn'],'| nagłówek',r['head']); print('Intune',by.get('Microsoft Intune')); print('M365',by.get('Microsoft 365 suite'))
    it=by.get('Microsoft Intune') or {}; m=by.get('Microsoft 365 suite') or {}
    need(it.get('adv') and it.get('vd')=='Porada Microsoft' and it.get('iss')==[['IT1596419','Porada','2 / 3']],'Intune: brak wiersza porady IT1596419 z zasięgiem 2 / 3')
    need(not m.get('adv') and not m.get('ok') and [x[0] for x in m.get('iss',[])]==['MO1596765','MO1588495','MO1594722','MO1557494'] and [x[1] for x in m.get('iss',[])]==['Incydent','Incydent','Porada','Porada'],'Microsoft 365 suite: zła lista albo kolejność zgłoszeń')
    need(not r['old'],'pozostał tekst „kolejne otwarte zgłoszenia”'); need(r['head']=='Zgłoszenie Rodzaj Tytuł w brzmieniu Microsoft Wykryto w tenantach','zły nagłówek tabeli zgłoszeń')
    nb=sum(1 for x in r['rows'] if not x['ok']); na=sum(1 for x in r['rows'] if x['adv']); no=len(r['rows'])-nb-na
    need(r['btn']==['Wszystkie%d'%len(r['rows']),'Z problemami%d'%nb,'Z poradą Microsoft%d'%na,'Bez problemów i porad%d'%no] or r['btn']==['Wszystkie %d'%len(r['rows']),'Z problemami %d'%nb,'Z poradą Microsoft %d'%na,'Bez problemów i porad %d'%no],'filtr: złe liczby %s (%d/%d/%d)'%(r['btn'],nb,na,no)); need(na>=1 and nb>=2,'za mało usług z poradą albo problemem')
    pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=OUT+"/V30_komp.png",full_page=True)
    pg.evaluate("document.querySelectorAll('#f-us button')[2].click()"); pg.wait_for_timeout(300); r2=pg.evaluate(JS); need(all(x['vis']==x['adv'] for x in r2['rows']),'filtr „Z poradą Microsoft” pokazuje złe wiersze'); pg.screenshot(path=OUT+"/V30_komp_porady.png",full_page=True); pg.close()
    pg=mk({"width":1280,"height":900},theme='light'); pg.screenshot(path=OUT+"/V30_komp_jasny.png",full_page=True); pg.close()
    # telefon
    pg=mk({"width":390,"height":844},**PH); r=pg.evaluate(JS); need(r['over']<=0 and all(x['w']<=390 for x in r['rows']),'telefon: tabela zgłoszeń wychodzi poza ekran'); pg.screenshot(path=OUT+"/V30_tel.png",full_page=True); pg.close()
    # angielski
    pg=mk({"width":1280,"height":900},lang='en'); r=pg.evaluate(JS); by={x['n']:x for x in r['rows']}; print('en',r['btn'],r['head'],by.get('Microsoft Intune'))
    need(r['head']=="Issue Type Title in Microsoft's wording Detected in tenants" and by['Microsoft Intune']['vd']=='Microsoft advisory' and by['Microsoft Intune']['iss'][0][1]=='Advisory' and r['btn'][2].startswith('With a Microsoft advisory'),'angielski: tabela zgłoszeń albo filtr nieprzetłumaczone'); pg.close()
    # Przegląd
    pg=mk({"width":1280,"height":900},hash=''); h=pg.evaluate(JH); print('przegląd',json.dumps(h,ensure_ascii=False))
    need(h['rv'] and h['rr']==3 and 'MO1596765' in h['rt'] and '3 / 3' in h['rt'],'Przegląd: brak tabeli zasięgu z 3 incydentami'); need(h['av'] and 'Microsoft Intune' in h['at'] and 'Otwarte porady Microsoft' in h['at'],'Przegląd: brak ramki porad')
    pg.screenshot(path=OUT+"/V30_przeglad.png"); pg.evaluate("document.getElementById('hl-adv-a').click()"); pg.wait_for_timeout(900); r3=pg.evaluate(JS)
    need(any(x['vis'] for x in r3['rows']) and all(x['vis']==x['adv'] for x in r3['rows']),'Przegląd: odnośnik porad nie otwiera tabeli z filtrem porad'); pg.close()
    pg=mk({"width":390,"height":844},hash='',**PH); h=pg.evaluate(JH); need(h['over']<=0 and h['ar']<=390 and h['rv'] and h['av'],'telefon: ramki pod nagłówkiem wychodzą poza ekran albo są ukryte'); pg.screenshot(path=OUT+"/V30_przeglad_tel.png"); pg.close()
    pg=mk({"width":390,"height":844},hash='',lang='en',**PH); h=pg.evaluate(JH); print('en przegląd',h['rt'],'|',h['at']); need('Open Microsoft advisories (issues with limited impact)' in h['at'] and 'Detected in tenants' in h['rt'],'angielski: ramki Przeglądu nieprzetłumaczone'); pg.close()
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
