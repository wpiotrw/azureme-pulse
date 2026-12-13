# Zakładka „Odwiedziny”: kafelki, wykres dzienny z linią trendu, tabela krajów, stan początkowy i błąd odczytu, telefon, tłumaczenie.
# Dane: live31.json (30 dni, 8 krajów i „pozostałe”), live32.json (pierwszy dzień licznika, nieudany odczyt), live30.json (brak pola visits).
import os,subprocess,time,json
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8799"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]
def need(c,msg):
    if not c: fails.append(msg)
JS="""(function(){function vis(e){return !!e&&!e.hidden&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().height>0}
 var s=document.getElementById('odwiedziny'),q=function(x){return s.querySelector(x)},qa=function(x){return Array.from(s.querySelectorAll(x))};
 var tw=q('.vz-tw'),nav=Array.from(document.querySelectorAll('a[href="#/odwiedziny"]')).filter(vis);
 return {shown:vis(s),none:vis(q('#vz-none')),box:vis(q('#vz-box')),k:qa('#vz-k b').map(function(b){return b.textContent}),kl:qa('#vz-k span').map(function(b){return b.textContent}),
  pts:qa('.vz-pt').length,ln:!!q('.vz-ln'),tr:!!q('.vz-tr'),lt:vis(q('#vz-lt')),tn:vis(q('#vz-tn')),rows:qa('#vz-tb tr').map(function(r){return Array.from(r.cells).filter(vis).map(function(c){var k=c.cloneNode(true);Array.from(k.querySelectorAll('.vz-fl,.vz-cc')).forEach(function(e){e.remove()});return k.textContent.trim()})}),
  fl:qa('#vz-tb .vz-fl').length,cc:qa('#vz-tb .vz-cc').length,flt:qa('#vz-tb .vz-fl,#vz-tb .vz-cc').slice(0,2).map(function(e){return e.textContent}),th:qa('.vz-t th').filter(vis).map(function(c){return c.innerText.trim()}),at:q('#vz-at').innerText.trim(),warn:q('#vz-at').classList.contains('q-warn'),h2:q('h2').innerText,
  nav:nav.length?nav[0].innerText.replace(/[0-9\\/\\s]+$/,'').trim():'',bdg:(document.getElementById('bdg-odwiedziny')||{}).textContent||'',msb:(document.getElementById('bdg-microsoft')||{}).textContent||'',kc:qa('#vz-k b').map(function(b){return getComputedStyle(b).color}),over:document.documentElement.scrollWidth-innerWidth,tover:tw?tw.scrollWidth-tw.clientWidth:0,
  svgw:q('.vz-svg')?Math.round(q('.vz-svg').getBoundingClientRect().width):0,miss:window.__i18nMiss?Array.from(window.__i18nMiss):[]}})()"""
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    def mk(src,vp,lang='pl',theme='dark',**kw):
        live=open(DATA+"/"+src).read()
        pg=b.new_page(viewport=vp,**kw); pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else live,headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','%s');localStorage.setItem('pulse-theme','%s');window.__i18nMiss=new Set()}catch(e){}"%(lang,theme))
        pg.goto("http://localhost:8799/index.html#/odwiedziny"); pg.wait_for_timeout(2600); return pg
    PH=dict(device_scale_factor=2,has_touch=True,is_mobile=True)
    # komputer, pełne dane
    pg=mk("live31.json",{"width":1280,"height":900}); r=pg.evaluate(JS); print('komputer',json.dumps({k:r[k] for k in r if k not in('rows','miss')},ensure_ascii=False)); print(' wiersze',r['rows'][:2],r['rows'][-1]); need(len(set(r['kc']))>=5,'komputer: kafelki w jednym kolorze %s'%r['kc'])
    need(r['shown'] and r['box'] and not r['none'],'komputer: zakładka nie pokazuje danych'); need(r['k']==['1480','24','132','86','301','31'] and r['bdg']=='1480' and r['msb']!='','komputer: złe liczby w kafelkach %s'%r['k'])
    need(r['ln'] and r['tr'] and r['lt'] and not r['tn'] and r['pts']==26,'komputer: wykres bez linii, trendu albo punktów (%s)'%r['pts'])
    need(len(r['rows'])==9 and r['rows'][0][:3]==['1','Polska','212'] and r['rows'][0][-1]=='wzrost' and r['rows'][1][-1]=='spadek' and r['rows'][2][-1]=='bez zmian','komputer: tabela krajów %s'%r['rows'][:3])
    need(r['rows'][5][1]=='kraj nieustalony' and r['rows'][-1][1]=='Pozostałe kraje' and r['rows'][-1][2]=='20','komputer: wiersz nieustalonego kraju albo pozostałych')
    need(r['rows'][0][3]=='66%' and r['rows'][7][3]=='<1%','komputer: udział %s %s'%(r['rows'][0][3],r['rows'][7][3])); need(len(r['th'])==7,'komputer: liczba kolumn'); print(' flagi',r['fl'],'znaczki z kodem',r['cc'],r['flt']); need(r['fl']+r['cc']==7 and (r['fl']==0 or r['cc']==0),'komputer: flaga albo znaczek kraju przy każdym rozpoznanym kraju (%s, %s)'%(r['fl'],r['cc']))
    need('Ostatni odczyt:' in r['at'] and 'Licznik działa od:' in r['at'] and not r['warn'],'komputer: wiersz odczytu „%s”'%r['at']); need(r['nav']=='Odwiedziny','komputer: brak pozycji w menu'); need(r['over']<=0,'komputer: strona szersza niż ekran')
    pg.screenshot(path=OUT+"/V29_komp.png",full_page=True); pg.close()
    pg=mk("live31.json",{"width":1280,"height":900},theme='light'); pg.screenshot(path=OUT+"/V29_komp_jasny.png",full_page=True); pg.close()
    # telefon
    pg=mk("live31.json",{"width":390,"height":844},**PH); r=pg.evaluate(JS); print('telefon',json.dumps({k:r[k] for k in ('th','over','tover','svgw')},ensure_ascii=False))
    need(r['over']<=0 and r['tover']<=0,'telefon: tabela albo strona wychodzi poza ekran (%s, %s)'%(r['over'],r['tover'])); need(len(r['th'])==5 and 'Poprzednie 7 dni' not in r['th'],'telefon: kolumny %s'%r['th']); need(r['svgw']>300,'telefon: wykres za wąski')
    pg.screenshot(path=OUT+"/V29_tel.png",full_page=True); pg.close()
    pg=mk("live31.json",{"width":390,"height":844},theme='light',**PH); pg.screenshot(path=OUT+"/V29_tel_jasny.png",full_page=True); pg.close()
    # angielski
    pg=mk("live31.json",{"width":1280,"height":900},lang='en'); r=pg.evaluate(JS); print('en',r['h2'],r['kl'],r['th'],r['rows'][0],r['miss'][:6])
    need(r['h2']=='Portal visits' and r['kl'][0]=='visits since counting began' and r['kl'][1]=='visits today' and r['th'][2]=='Visits, 30 days' and r['rows'][0][1]=='Poland' and r['rows'][0][-1]=='increase' and r['nav']=='Visits','angielski: nieprzetłumaczone teksty')
    need(not [m for m in r['miss'] if 'Wiśniewski' not in m],'angielski: brak tłumaczeń %s'%r['miss'][:4]); pg.close()
    # pierwszy dzień licznika i nieudany odczyt
    pg=mk("live32.json",{"width":390,"height":844},**PH); r=pg.evaluate(JS); print('pierwszy dzień',r['k'],r['pts'],r['tr'],r['tn'],r['at'])
    need(r['k']==['2','2','2','0','2','2'] and r['pts']==1 and not r['tr'] and not r['lt'] and r['tn'],'pierwszy dzień: wykres albo kafelki'); need(r['warn'] and 'nie powiódł się' in r['at'],'nieudany odczyt: brak ostrzeżenia'); need(len(r['rows'])==2,'pierwszy dzień: tabela')
    pg.screenshot(path=OUT+"/V29_tel_start.png",full_page=True); pg.close()
    # brak pola visits
    pg=mk("live30.json",{"width":1280,"height":900}); r=pg.evaluate(JS); print('bez danych',r['none'],r['box']); need(r['shown'] and r['none'] and not r['box'],'bez danych: brak komunikatu'); pg.close()
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
