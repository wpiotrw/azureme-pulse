# Tabela zgłoszeń w „Stanie usług” (zgłoszenie, rodzaj, tytuł, liczba tenantów), filtry „Z utrudnieniem” i „Z poradą Microsoft”, tabela zasięgu, ramka utrudnienia i ramka porad na „Przeglądzie”, widok zgłoszenia w układzie Microsoft. Dane: live35.json (3 tenanty, 3 incydenty, utrudnienie Intune w 2 z 3 tenantów), live34.json (te same dane bez pola att).
import os,subprocess,time,json
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8801"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]
def need(c,msg):
    if not c: fails.append(msg)
JS="""(function(){var t=function(e){return e?e.innerText.replace(/\\s+/g,' ').trim():''},vis=function(e){return !!e&&!e.hidden&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().height>0};
 var rows=Array.prototype.map.call(document.querySelectorAll('#rows-real>.sr'),function(r){return {n:t(r.querySelector('.n')),adv:r.classList.contains('has-adv'),att:r.classList.contains('has-att'),ok:r.classList.contains('s-ok'),vd:t(r.querySelector('.vd')),vis:vis(r),
   iss:Array.prototype.map.call(r.querySelectorAll('.sv-t tbody tr'),function(x){return [t(x.children[0]),t(x.children[1]),t(x.children[3])]}),w:r.querySelector('.sv-t')?Math.round(r.querySelector('.sv-t').getBoundingClientRect().right):0}});
 var btn=Array.prototype.map.call(document.querySelectorAll('#f-us button'),function(b){return t(b)});
 return {rows:rows,btn:btn,vw:innerWidth,over:document.documentElement.scrollWidth-innerWidth,old:/kolejne otwarte/.test(document.getElementById('rows-real').innerText),head:t(document.querySelector('.sv-t thead'))}})()"""
JH="""(function(){var t=function(e){return e?e.innerText.replace(/\\s+/g,' ').trim():''},vis=function(e){return !!e&&!e.hidden&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().height>0};
 var r=document.getElementById('hl-reach'),a=document.getElementById('hl-adv');return {rv:vis(r),rt:t(r),rr:r.querySelectorAll('.hr-t tbody tr').length,rw:(r.querySelector('.hr-t')||r).scrollWidth,bw:(r.querySelector('.hgt')||r).clientWidth+1,av:vis(a),at:t(a),over:document.documentElement.scrollWidth-innerWidth,ar:Math.round(a.getBoundingClientRect().right),vw:innerWidth}})()"""
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    LIVE={"v":open(DATA+"/live35.json").read()}
    def mk(vp,lang='pl',theme='dark',hash='#/uslugi',**kw):
        pg=b.new_page(viewport=vp,**kw); pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else LIVE['v'],headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','%s');localStorage.setItem('pulse-theme','%s')}catch(e){}"%(lang,theme)); pg.goto("http://localhost:8801/index.html"+hash); pg.wait_for_timeout(2800); return pg
    PH=dict(device_scale_factor=2,has_touch=True,is_mobile=True)
    # komputer, tabela usług
    pg=mk({"width":1280,"height":900}); r=pg.evaluate(JS); by={x['n']:x for x in r['rows']}
    print('przyciski',r['btn'],'| nagłówek',r['head']); print('Intune',by.get('Microsoft Intune')); print('M365',by.get('Microsoft 365 suite'))
    it=by.get('Microsoft Intune') or {}; m=by.get('Microsoft 365 suite') or {}
    need(it.get('att') and it.get('vd')=='Utrudnienie w działaniu usługi' and it.get('iss')==[['IT1596419','Utrudnienie','2 / 3']],'Intune: brak wiersza utrudnienia IT1596419 z zasięgiem 2 / 3')
    need(not m.get('adv') and not m.get('ok') and [x[0] for x in m.get('iss',[])]==['MO1596765','MO1588495','MO1594722','MO1557494'] and [x[1] for x in m.get('iss',[])]==['Incydent','Incydent','Porada','Porada'],'Microsoft 365 suite: zła lista albo kolejność zgłoszeń')
    need(not r['old'],'pozostał tekst „kolejne otwarte zgłoszenia”'); need(r['head']=='Zgłoszenie Rodzaj Tytuł w brzmieniu Microsoft Wykryto w tenantach','zły nagłówek tabeli zgłoszeń')
    nb=sum(1 for x in r['rows'] if not x['ok']); na=sum(1 for x in r['rows'] if x['adv']); nu=sum(1 for x in r['rows'] if x['att']); no=len(r['rows'])-nb-na-nu
    need([x.replace(' ','') for x in r['btn']]==['Wszystkie%d'%len(r['rows']),'Zproblemami%d'%nb,'Zutrudnieniem%d'%nu,'ZporadąMicrosoft%d'%na,'Bezproblemówiporad%d'%no],'filtr: złe liczby %s (%d/%d/%d/%d)'%(r['btn'],nb,nu,na,no)); need(na>=1 and nb>=2 and nu==1,'za mało usług z poradą, utrudnieniem albo problemem')
    need(r['rows'][nb]['n']=='Microsoft Intune','usługa z utrudnieniem nie jest zaraz po usługach z problemami')
    pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=OUT+"/V30_komp.png",full_page=True)
    pg.evaluate("document.querySelectorAll('#f-us button')[2].click()"); pg.wait_for_timeout(300); r2=pg.evaluate(JS); need(all(x['vis']==x['att'] for x in r2['rows']),'filtr „Z utrudnieniem” pokazuje złe wiersze'); pg.evaluate("document.querySelectorAll('#f-us button')[3].click()"); pg.wait_for_timeout(300); r2=pg.evaluate(JS); need(all(x['vis']==x['adv'] for x in r2['rows']),'filtr „Z poradą Microsoft” pokazuje złe wiersze'); pg.screenshot(path=OUT+"/V30_komp_porady.png",full_page=True); pg.close()
    pg=mk({"width":1280,"height":900},theme='light'); pg.screenshot(path=OUT+"/V30_komp_jasny.png",full_page=True); pg.close()
    # telefon
    pg=mk({"width":390,"height":844},**PH); r=pg.evaluate(JS); need(r['over']<=0 and all(x['w']<=390 for x in r['rows']),'telefon: tabela zgłoszeń wychodzi poza ekran'); pg.screenshot(path=OUT+"/V30_tel.png",full_page=True); pg.close()
    # angielski
    pg=mk({"width":1280,"height":900},lang='en'); r=pg.evaluate(JS); by={x['n']:x for x in r['rows']}; print('en',r['btn'],r['head'],by.get('Microsoft Intune'))
    need(r['head']=="Issue Type Title in Microsoft's wording Detected in tenants" and by['Microsoft Intune']['vd']=='Service impairment' and by['Microsoft Intune']['iss'][0][1]=='Impairment' and r['btn'][2].startswith('With an impairment') and r['btn'][3].startswith('With a Microsoft advisory'),'angielski: tabela zgłoszeń albo filtr nieprzetłumaczone'); pg.close()
    # Przegląd
    pg=mk({"width":1280,"height":900},hash=''); h=pg.evaluate(JH); print('przegląd',json.dumps(h,ensure_ascii=False))
    need(h['rv'] and h['rr']==3 and 'MO1596765' in h['rt'] and '3 / 3' in h['rt'],'Przegląd: brak tabeli zasięgu z 3 incydentami'); need('Aktualizacja Microsoft' in h['rt'] and h['rw']<=h['bw'] and len(__import__('re').findall(r'\d{1,2}:\d{2}',h['rt']))==3,'Przegląd: tabela zasięgu bez dat aktualizacji Microsoft'); need(h['av'] and 'Microsoft Purview' in h['at'] and 'Microsoft Intune' not in h['at'] and h['at'].startswith('Otwarte porady Microsoft (problemy o ograniczonym zasięgu) 7 '),'Przegląd: ramka porad nie pokazuje 7 zwykłych porad')
    x=pg.evaluate("(function(){var e=document.getElementById('hl-att'),b=document.querySelectorAll('#sbar .sc.q-att');return {v:!e.hidden&&e.getBoundingClientRect().height>0,t:e.innerText.replace(/\\s+/g,' ').trim(),n:e.querySelectorAll('.hratt').length,bar:b.length?b[0].innerText.replace(/\\s+/g,' ').trim():'',p:(document.querySelector('#brief details[data-k=p-att] h3')||{}).textContent||''}})()"); print('utrudnienie',json.dumps(x,ensure_ascii=False))
    need(x['v'] and x['n']==1 and 'Utrudnienie w działaniu usługi' in x['t'] and 'ocena portalu' in x['t'] and 'IT1596419' in x['t'] and '2 / 3 – Tenant 1, Tenant MP' in x['t'] and 'porada (advisory), stan: Obniżenie wydajności usługi' in x['t'],'Przegląd: zła ramka utrudnienia')
    need(x['bar']=='1 utrudnienie' and x['p']=='Utrudnienia w działaniu usług','Przegląd: brak kafelka paska albo sekcji utrudnień')
    pg.evaluate("document.querySelector('#hl-att [data-iss]').click()"); pg.wait_for_timeout(600)
    dl=pg.evaluate("(function(){var d=document.getElementById('dlg');return {open:!!d.open,t:d.innerText.replace(/\\s+/g,' ').trim(),h:Array.prototype.map.call(d.querySelectorAll('.idm .ibx h4'),function(x){return x.innerText.replace(/\\s+/g,' ').trim()}),side:Array.prototype.map.call(d.querySelectorAll('.ids dt'),function(x){return x.firstChild.textContent.trim()}),old:d.querySelectorAll('.upl li.old').length,cols:getComputedStyle(d.querySelector('.idg')).gridTemplateColumns.split(' ').length}})()"); print('okno',json.dumps({k:v for k,v in dl.items() if k!='t'},ensure_ascii=False))
    need(dl['open'] and dl['h']==['Więcej informacji More info','Zakres wpływu Scope of impact','Przyczyna źródłowa Root cause','Wpływ na użytkowników User impact','Aktualizacje Updates'],'okno zgłoszenia: złe sekcje %s'%dl['h'])
    need(dl['side']==['Identyfikator zgłoszenia','Usługa','Stan','Początek','Rodzaj zgłoszenia','Ocena portalu','Wykryto w tenantach'] and dl['old']==2 and dl['cols']==2 and 'Endpoint Privilege Management' in dl['t'] and 'below expected thresholds' in dl['t'],'okno zgłoszenia: zły panel boczny, historia albo treść')
    pg.screenshot(path=OUT+"/V30_okno.png"); pg.evaluate("(function(){var d=document.getElementById('dlg');if(d.close)d.close()})()")
    pg.screenshot(path=OUT+"/V30_przeglad.png"); pg.evaluate("document.getElementById('hl-adv-a').click()"); pg.wait_for_timeout(900); r3=pg.evaluate(JS)
    need(any(x['vis'] for x in r3['rows']) and all(x['vis']==x['adv'] for x in r3['rows']),'Przegląd: odnośnik porad nie otwiera tabeli z filtrem porad'); pg.close()
    pg=mk({"width":390,"height":844},hash='',**PH); h=pg.evaluate(JH); need(h['rw']<=h['bw'],'telefon: tabela zasięgu szersza niż ramka (%s > %s)'%(h['rw'],h['bw'])); need(h['over']<=0 and h['ar']<=390 and h['rv'] and h['av'],'telefon: ramki pod nagłówkiem wychodzą poza ekran albo są ukryte'); pg.screenshot(path=OUT+"/V30_przeglad_tel.png"); pg.close()
    pg=mk({"width":390,"height":844},hash='',lang='en',**PH); h=pg.evaluate(JH); print('en przegląd',h['rt'],'|',h['at']); need('Open Microsoft advisories (issues with limited impact)' in h['at'] and 'Tenants' in h['rt'] and 'Microsoft update' in h['rt'],'angielski: ramki Przeglądu nieprzetłumaczone')
    xe=pg.evaluate("document.getElementById('hl-att').innerText.replace(/\\s+/g,' ').trim()"); print('en utrudnienie',xe); need('Service impairment' in xe and 'portal assessment' in xe and 'advisory, status: Service degradation' in xe and 'Issue details' in xe,'angielski: ramka utrudnienia nieprzetłumaczona'); pg.close()
    # dane bez pola att: brak ramki, kafelka i sekcji utrudnień, Intune jako porada
    LIVE['v']=open(DATA+"/live34.json").read(); pg=mk({"width":1280,"height":900},hash=''); z=pg.evaluate("(function(){return {a:document.getElementById('hl-att').hidden,b:document.querySelectorAll('#sbar .sc.q-att').length,p:document.querySelectorAll('#brief details[data-k=p-att]').length}})()"); need(z['a'] and z['b']==0 and z['p']==0,'dane bez att: widoczne elementy utrudnienia'); pg.close()
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
