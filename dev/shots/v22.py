# Obszar geograficzny incydentu: etykieta na karcie, pasek stanu, ramka „Zasięg”, zaznaczenie na globie i mapie. Dane: live21.json.
import os,subprocess,time,json
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp"); SRC=os.environ.get("LIVE",DATA+"/live21.json")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8794"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]
NAME="Stany Zjednoczone – część północna"
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    def mk(vp,src=SRC,dsf=1,lang='pl',theme='dark',**kw):
        live=open(src).read()
        pg=b.new_page(viewport=vp,device_scale_factor=dsf,**kw); pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.on("console",lambda m: errs.append(m.text[:160]) if 'Content Security Policy' in m.text else None)
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else live,headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','%s');localStorage.setItem('pulse-theme','%s')}catch(e){}"%(lang,theme)); pg.goto("http://localhost:8794/index.html"); pg.wait_for_timeout(2600)
        return pg
    def need(c,msg):
        if not c: fails.append(msg)
    # komputer: karta, pasek, stan globu, maska
    pd=mk({"width":1440,"height":1000})
    r=pd.evaluate("""(function(){var c=document.querySelector('.ic2 .gx'),s=document.getElementById('sbar'),g=document.getElementById('globe-state');
      return {chip:c?c.textContent:null,bar:s.querySelector('.sm').textContent.replace(/\\s+/g,' '),gs:g?g.textContent:null,mask:pulseGeo.regional?pulseGeo.inside.length:-1,sites:pulseGeo.sites,boxes:pulseGeo.boxes.length,inside:pulseGeo.inside,key:!document.getElementById('k-geo').hidden,over:document.documentElement.scrollWidth-innerWidth};})()""")
    print('komputer',json.dumps(r,ensure_ascii=False))
    need(r['chip'] and NAME in r['chip'],'brak etykiety obszaru na karcie'); need(NAME in r['bar'],'brak obszaru w pasku stanu'); need(r['gs'] and NAME in r['gs'],'brak obszaru w opisie stanu globu')
    need(r['boxes']==1 and 0<r['mask']<r['sites'],'maska obszaru jest pusta albo obejmuje wszystko'); need(r['key'],'brak pozycji legendy'); need(r['over']<=0,'strona wychodzi poza ekran')
    bx=pd.evaluate("(function(){var r=document.getElementById('globe').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()"); pd.mouse.move(bx[0],bx[1]); pd.mouse.down(); pd.mouse.move(bx[0]+150,bx[1]+30,steps=8); pd.mouse.up(); pd.wait_for_timeout(700); pd.screenshot(path=OUT+"/V22_a.png")
    pd.evaluate("document.querySelector('.ic2').open=true"); pd.wait_for_timeout(500)
    z=pd.evaluate("(function(){var e=document.querySelector('.ic2 .tn.gz');return e?e.textContent:null})()"); need(z and NAME in z,'brak obszaru w ramce Zasięg')
    pd.evaluate("document.querySelector('.ic2').scrollIntoView()"); pd.wait_for_timeout(300); pd.screenshot(path=OUT+"/V22_b.png")
    pd.evaluate("document.getElementById('v-map').click()"); pd.wait_for_timeout(900); pd.evaluate("document.getElementById('hside').scrollIntoView()"); pd.wait_for_timeout(300); pd.screenshot(path=OUT+"/V22_c.png")
    # telefon, motyw jasny
    pm=mk({"width":390,"height":844},dsf=2,theme='light',has_touch=True,is_mobile=True)
    r=pm.evaluate("(function(){var c=document.querySelector('.ic2 .gx');return {chip:c?c.textContent:null,over:document.documentElement.scrollWidth-innerWidth}})()"); print('telefon',json.dumps(r,ensure_ascii=False))
    need(r['chip'] and NAME in r['chip'],'telefon: brak etykiety obszaru'); need(r['over']<=0,'telefon: strona wychodzi poza ekran')
    hg=pm.evaluate("(function(){var e=document.getElementById('hl-geo'),r=e.getBoundingClientRect();return {t:e.hidden?null:e.textContent,top:Math.round(r.top)}})()"); print('telefon, pod nagłówkiem',hg)
    need(hg['t'] and NAME in hg['t'] and hg['top']<844,'telefon: obszar pod nagłówkiem niewidoczny na pierwszym ekranie')
    bm=pm.evaluate("(function(){var e=document.querySelector('#sbar .sm .sg');if(!e)return null;var r=e.getBoundingClientRect();return {t:e.textContent,h:Math.round(r.height),fs:parseFloat(getComputedStyle(document.querySelector('#hl-geo .hgn')).fontSize)}})()"); print('telefon, pasek',bm)
    need(bm and NAME in bm['t'] and bm['h']>0,'telefon: brak obszaru w pasku stanu'); need(bm and bm['fs']>=19,'obszar pod nagłówkiem ma za mały tekst')
    pm.screenshot(path=OUT+"/V22_d.png"); pm.evaluate("document.querySelector('.ic2').scrollIntoView()"); pm.wait_for_timeout(300); pm.screenshot(path=OUT+"/V22_e.png")
    # wersja angielska
    pe=mk({"width":1440,"height":1000},lang='en')
    r=pe.evaluate("(function(){var c=document.querySelector('.ic2 .gx'),g=document.getElementById('globe-state');return {chip:c?c.textContent:null,gs:g.textContent,bar:document.querySelector('#sbar .sm').textContent.replace(/\\s+/g,' '),key:document.getElementById('k-geo').textContent}})()"); print('en',json.dumps(r,ensure_ascii=False))
    need(r['chip'] and 'United States – northern part' in r['chip'] and 'area' in r['chip'],'en: etykieta nieprzetłumaczona'); need('United States – northern part' in r['gs'] and 'Obszar' not in r['gs'],'en: opis stanu globu nieprzetłumaczony'); need('obszar' not in r['bar'],'en: pasek nieprzetłumaczony'); hl=pe.evaluate("document.getElementById('hl-geo').textContent"); need('Area named by Microsoft' in hl and 'United States – northern part' in hl,'en: ramka pod nagłówkiem nieprzetłumaczona: '+hl)
    # dane bez obszaru: karta bez etykiety, globus w kolorze stanu w całości
    pn=mk({"width":1280,"height":900},src=DATA+"/live18.json")
    r=pn.evaluate("(function(){return {chip:!!document.querySelector('.ic2 .gx'),mask:pulseGeo.regional?1:null,boxes:pulseGeo.boxes.length,key:!document.getElementById('k-geo').hidden}})()"); print('bez obszaru',r)
    need(not r['chip'] and r['mask'] is None and r['boxes']==0 and not r['key'],'dane bez obszaru: pojawił się obszar'); need('Obszar: Microsoft nie wskazał' in pn.evaluate("(function(){var e=document.getElementById('hl-geo');return e.hidden?'':e.textContent})()"),'dane bez obszaru: pod nagłówkiem ma być ramka „Obszar: Microsoft nie wskazał”')
    pn.evaluate("document.querySelector('.ic2').open=true"); pn.wait_for_timeout(300)
    need(pn.evaluate("document.querySelector('.ic2').textContent.indexOf('Microsoft nie wskazał obszaru')>0"),'dane bez obszaru: brak informacji w ramce Zasięg')
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
