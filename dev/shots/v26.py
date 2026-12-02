# Szerokie ekrany: treść wypełnia okno (bez pustych pasów), płótno globusa mieści się w wysokości ekranu, tekstura lądów jest kwadratem, płótno mapy ma proporcje rysowanego wycinka. Dane: live21.json.
import os,subprocess,time,json
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp"); SRC=os.environ.get("LIVE",DATA+"/live21.json")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8796"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]
JS="""(function(){function b(s){var e=document.querySelector(s);if(!e)return null;var r=e.getBoundingClientRect();return [Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom)]}
 var c=document.querySelector('.globe canvas:not([hidden])'),r=c.getBoundingClientRect();
 return {side:b('.side'),stage:b('#stage'),globe:b('.hside>.globe')||b('.globe'),cw:Math.round(r.width),ch:Math.round(r.height),vw:innerWidth,vh:innerHeight,over:document.documentElement.scrollWidth-innerWidth};})()"""
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    live=open(SRC).read()
    def mk(vp,theme='dark',**kw):
        pg=b.new_page(viewport=vp,**kw); pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else live,headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','pl');localStorage.setItem('pulse-theme','%s')}catch(e){}"%theme); pg.goto("http://localhost:8796/index.html"); pg.wait_for_timeout(2600); return pg
    def need(c,msg):
        if not c: fails.append(msg)
    for w,h,lim in [(1920,1080,70),(2560,1440,70),(3440,1440,None)]:
        pg=mk({"width":w,"height":h}); r=pg.evaluate(JS); print(w,h,json.dumps(r))
        left=r['stage'][0]-r['side'][2]; right=w-r['stage'][2]
        if lim is not None: need(left<=lim and right<=lim,f'{w}: puste pasy po bokach ({left} i {right} px)')
        need(abs(left-right)<=60 or lim is None,f'{w}: treść niewyśrodkowana ({left} i {right} px)')
        need(r['over']<=0,f'{w}: strona wychodzi poza ekran'); need(abs(r['cw']-r['ch'])<=2,f'{w}: płótno globusa nie jest kwadratem')
        cb=pg.evaluate("Math.round(document.querySelector('.globe canvas:not([hidden])').getBoundingClientRect().bottom)"); need(cb<=h,f'{w}: płótno globusa nie mieści się w wysokości ekranu (dół {cb}, ekran {h})')
        need(r['cw']>=min(h-360,990),f'{w}: globus za mały ({r["cw"]} px przy ekranie {h} px)')
        g=pg.evaluate("window.pulseGlobe()"); need(g['tw']==g['th'] and g['tw']>0 and g['cw']==g['ch'],f'{w}: tekstura lądów globusa nie jest kwadratem ({g}) – lądy rozjadą się z konturami')
        pg.screenshot(path=f"{OUT}/V26_g{w}.png")
        pg.evaluate("document.getElementById('v-map').click()"); pg.wait_for_timeout(900); r=pg.evaluate(JS); print(' mapa',r['cw'],r['ch'])
        need(abs(r['cw']/r['ch']-2.07)<0.03,f'{w}: płótno mapy ma proporcje {r["cw"]/r["ch"]:.2f} zamiast 2.07'); need(r['over']<=0,f'{w}: mapa wychodzi poza ekran')
        pg.screenshot(path=f"{OUT}/V26_m{w}.png")
        if w==2560:
            for tab in ['regiony','tenanty','incydenty','telemetria']:
                pg.evaluate("location.hash='#/%s'"%tab); pg.wait_for_timeout(900); o=pg.evaluate("document.documentElement.scrollWidth-innerWidth"); need(o<=0,f'{tab}: strona wychodzi poza ekran'); pg.screenshot(path=f"{OUT}/V26_{tab}.png")
        pg.close()
    # telefon: mapa w dotychczasowym wycinku, bez pustego pasa
    pm=mk({"width":390,"height":844},theme='light',device_scale_factor=2,has_touch=True,is_mobile=True)
    pm.evaluate("document.getElementById('v-map').click()"); pm.wait_for_timeout(900); r=pm.evaluate(JS); print('telefon mapa',r['cw'],r['ch'])
    need(abs(r['cw']/r['ch']-1.81)<0.03,'telefon: płótno mapy ma złe proporcje'); need(r['over']<=0,'telefon: strona wychodzi poza ekran')
    pm.locator('.globe').screenshot(path=OUT+"/V26_tel_mapa.png")
    pm.evaluate("document.getElementById('v-globe').click()"); pm.wait_for_timeout(900); pm.locator('.globe').screenshot(path=OUT+"/V26_tel_globus.png")
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
