# Zakładka „Regiony Azure”: kafelki, ramka odstępstw, wybór geografii, mapa z numerami, lista i karta regionu; globus i mapa świata z konturami lądów.
# Dane: live22.json (odstępstwa), live23.json (bez odstępstw), live24.json (stary format danych, brak odczytu strony stanu). Katalog zrzutów: SHOTS. Wynik: FAILS [].
import os,subprocess,time,json
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8797"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]
def need(c,msg):
    if not c: fails.append(msg)
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    def mk(vp,src="live22.json",dsf=1,lang='pl',theme='dark',view='regiony',**kw):
        live=open(DATA+'/'+src).read()
        pg=b.new_page(viewport=vp,device_scale_factor=dsf,**kw); pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.on("console",lambda m: errs.append(m.text[:160]) if 'Content Security Policy' in m.text else None)
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else live,headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','%s');localStorage.setItem('pulse-theme','%s')}catch(e){}"%(lang,theme)); pg.goto("http://localhost:8797/index.html#/"+view); pg.wait_for_timeout(2200)
        return pg
    Q="""(function(){var k=[].map.call(document.querySelectorAll('#rz-k b'),function(e){return e.textContent}),dv=document.getElementById('rz-dev'),rows=document.querySelectorAll('#rz-list details.rz-r'),c=document.getElementById('rz-map');
      var x=c.getContext('2d'),px=0;try{var im=x.getImageData(0,0,c.width,c.height).data,seen={};for(var i=0;i<im.length;i+=4*97){seen[im[i]+','+im[i+1]+','+im[i+2]]=1;}px=Object.keys(seen).length;}catch(e){}
      return {k:k,dev:dv.className,devN:dv.querySelectorAll('li').length,devT:dv.querySelector('h3').textContent,rows:rows.length,first:rows[0]?rows[0].querySelector('.rz-nm').textContent:null,firstQ:rows[0]?rows[0].className:null,pills:[].map.call(document.querySelectorAll('#rz-pills button'),function(e){return e.textContent}),mapH:c.clientHeight,mapColors:px,over:document.documentElement.scrollWidth-innerWidth,hd:getComputedStyle(document.querySelector('.rz-hd')||document.body).display}})()"""
    # komputer, tryb ciemny, odstępstwa
    pd=mk({"width":1280,"height":1000}); r=pd.evaluate(Q); print('komputer',json.dumps(r,ensure_ascii=False))
    need(r['k']==['49','49','2','4'],'kafelki: %s'%r['k']); need('q-crit' in r['dev'] and r['devN']==4,'ramka odstępstw'); need(r['rows']==15 and r['first']=='West Europe' and 'q-warn' in r['firstQ'],'lista Europy: region z odstępstwem ma być pierwszy')
    need(len(r['pills'])==5 and r['pills'][0]=='Europa15' and r['pills'][4]=='Chiny5','wybór geografii: %s'%r['pills']); need(r['mapH']>250 and r['mapColors']>20,'mapa geografii pusta'); need(r['over']<=0,'komputer: strona wychodzi poza ekran'); need(r['hd']=='grid','komputer: brak nagłówka tabeli')
    pd.screenshot(path=OUT+"/V23_a.png")
    pd.evaluate("document.querySelector('#rz-list details[data-id=westeurope] summary').click()"); pd.wait_for_timeout(700)
    c=pd.evaluate("(function(){var e=document.querySelector('#rz-list details[data-id=westeurope]'),b=e.querySelector('.rz-b');return {open:e.open,h4:[].map.call(b.querySelectorAll('h4'),function(x){return x.firstChild.textContent.trim()}),kv:[].map.call(b.querySelectorAll('.rz-kv dd'),function(x){return x.textContent}),li:b.querySelectorAll('.rz-dl li').length,chart:!!b.querySelector('.rz-ch canvas, .rz-ch svg'),ch:b.querySelector('.rz-ch').innerHTML.length}})()"); print('karta',json.dumps(c,ensure_ascii=False))
    need(c['open'] and len(c['h4'])==5,'karta regionu: 5 części'); need(c['kv']==['Amsterdam','3','North Europe','westeurope'],'karta: parametry %s'%c['kv']); need(c['li']==2,'karta: 2 usługi z odstępstwem'); need(c['ch']>500,'karta: brak wykresu')
    pd.evaluate("document.querySelector('#rz-list details[data-id=westeurope]').scrollIntoView()"); pd.wait_for_timeout(300); pd.screenshot(path=OUT+"/V23_b.png")
    # kliknięcie znacznika na mapie otwiera wiersz
    hit=pd.evaluate("(function(){var c=document.getElementById('rz-map');c.scrollIntoView({block:'center'});var r=c.getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
    pd.evaluate("document.querySelectorAll('#rz-list details[open]').forEach(function(e){e.open=false})"); pd.wait_for_timeout(300)
    opened=pd.evaluate("""(function(){var c=document.getElementById('rz-map'),r=c.getBoundingClientRect(),n=0;for(var y=8;y<r.height&&!n;y+=9)for(var x=8;x<r.width;x+=9){c.dispatchEvent(new MouseEvent('click',{clientX:r.left+x,clientY:r.top+y,bubbles:true}));n=document.querySelectorAll('#rz-list details[open]').length;if(n)break;}return n})()"""); need(opened==1,'kliknięcie znacznika nie otwiera wiersza')
    for g,n,first in [('am',14,'East US'),('ap',16,None),('mea',4,None)]:
        pd.evaluate("document.querySelector('#rz-pills button[data-g=%s]').click()"%g); pd.wait_for_timeout(500); r=pd.evaluate(Q); need(r['rows']==n and (first is None or r['first']==first) and r['mapH']>250,'geografia %s: %s'%(g,json.dumps(r,ensure_ascii=False)[:200]))
        pd.evaluate("document.getElementById('rz-pills').scrollIntoView()"); pd.wait_for_timeout(200); pd.screenshot(path=OUT+"/V23_%s.png"%g)
    pd.evaluate("document.querySelector('#rz-pills button[data-g=cn]').click()"); pd.wait_for_timeout(400)
    cn=pd.evaluate("(function(){return {rows:document.querySelectorAll('#rz-list details.rz-r').length,map:document.getElementById('rz-mapc').hidden,bad:document.querySelectorAll('#rz-list details.q-warn').length}})()"); need(cn=={'rows':5,'map':True,'bad':1},'Chiny: %s'%cn); pd.screenshot(path=OUT+"/V23_cn.png")
    pd.reload(); pd.wait_for_timeout(2000); need(pd.evaluate("document.querySelector('#rz-pills button[aria-pressed=true]').getAttribute('data-g')")=='cn','wybór geografii nie jest zapamiętany')
    # przegląd: kafelek regionów ostrzega o odstępstwach
    ph=mk({"width":1280,"height":900},view=''); tl=ph.evaluate("(function(){var a=document.querySelector('a.row[href=\"#/regiony\"]');return a?a.className+' | '+a.textContent:null})()"); print('przegląd',tl); need(tl and 's-crit' in tl and 'Odstępstwa według strony stanu Azure: 3' in tl,'kafelek „Regiony Azure” na Przeglądzie')
    ph.evaluate("document.getElementById('globe').scrollIntoView({block:'center'})"); ph.wait_for_timeout(500); ph.locator('.globe').screenshot(path=OUT+"/V23_globe.png")
    gl=ph.evaluate("(function(){var c=document.getElementById('globe'),x=c.getContext('2d'),d=x.getImageData(0,0,c.width,c.height).data,s={};for(var i=0;i<d.length;i+=4*53)s[(d[i]>>4)+','+(d[i+1]>>4)+','+(d[i+2]>>4)]=1;return Object.keys(s).length})()"); need(gl>25,'globus: brak lądów (%s)'%gl)
    ph.evaluate("document.getElementById('v-map').click()"); ph.wait_for_timeout(900); ph.locator('.globe').screenshot(path=OUT+"/V23_map.png")
    # bez odstępstw i stary format danych
    p2=mk({"width":1280,"height":900},src="live23.json"); r=p2.evaluate(Q); need(r['k']==['49','49','0','0'] and 'q-ok' in r['dev'] and 'wszystkie usługi w normie' in r['devT'] and r['devN']==0,'stan bez odstępstw: %s'%json.dumps(r,ensure_ascii=False)[:200]); p2.screenshot(path=OUT+"/V23_ok.png")
    p3=mk({"width":1280,"height":900},src="live24.json"); r=p3.evaluate(Q); need(r['k'][2]=='–' and 'q-mute' in r['dev'] and 'brak odczytu' in r['devT'] and r['rows']==15,'brak odczytu strony stanu: %s'%json.dumps(r,ensure_ascii=False)[:200])
    p3.evaluate("document.querySelector('#rz-list details summary').click()"); p3.wait_for_timeout(400); need('Wykres pojawi się' in p3.evaluate("document.querySelector('#rz-list details[open] .rz-ch').textContent"),'stary format: brak informacji o wykresie')
    # telefon, motyw jasny i ciemny
    for th in ['light','dark']:
        pm=mk({"width":390,"height":844},dsf=2,theme=th,has_touch=True,is_mobile=True); r=pm.evaluate(Q); print('telefon',th,json.dumps(r,ensure_ascii=False)[:260])
        need(r['over']<=0,'telefon %s: strona wychodzi poza ekran (%s)'%(th,r['over'])); need(r['hd']=='none' and r['rows']==15 and r['mapH']>250,'telefon %s: lista albo mapa'%th)
        small=pm.evaluate("(function(){var n=0;document.querySelectorAll('#rz-pills button, #rz-list summary').forEach(function(e){if(e.getBoundingClientRect().height<43.5)n++});return n})()"); need(small==0,'telefon: elementy dotykowe niższe niż 44 px: %s'%small)
        pm.screenshot(path=OUT+"/V23_m_%s.png"%th,full_page=True)
        pm.evaluate("document.querySelector('#rz-list details[data-id=westeurope] summary').click()"); pm.wait_for_timeout(700); need(pm.evaluate("document.documentElement.scrollWidth-innerWidth")<=0,'telefon %s: karta regionu wychodzi poza ekran'%th)
        pm.evaluate("document.querySelector('#rz-list details[data-id=westeurope]').scrollIntoView()"); pm.wait_for_timeout(300); pm.screenshot(path=OUT+"/V23_mc_%s.png"%th)
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
