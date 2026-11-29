# Menu boczne (ikony w kafelkach) i kafelek „tenantów połączonych” w pasku stanu: telefon, komputer, brak połączenia z tenantem.
import os,subprocess,time,json
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp"); SRC=os.environ.get("LIVE",DATA+"/live18.json")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8790"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]
ICON="""(function(){return Array.prototype.map.call(document.querySelectorAll('.side nav a .ib'),function(b){var s=b.querySelector('svg');if(!s)return 99;var x=b.getBoundingClientRect(),y=s.getBoundingClientRect();return Math.max(Math.abs((x.left+x.right)/2-(y.left+y.right)/2),Math.abs((x.top+x.bottom)/2-(y.top+y.bottom)/2),Math.abs(x.width-30),Math.abs(x.height-30));});})()"""
BAR="""(function(){var s=document.getElementById('sbar'),k=s.querySelector('.sk'),x=s.querySelector('.sx').getBoundingClientRect();return {over:document.documentElement.scrollWidth-innerWidth,barOver:s.scrollWidth-s.clientWidth,xRight:Math.round(innerWidth-x.right),sk:k?k.textContent.replace(/\\s+/g,' ').trim():null,cls:k?k.className:null,title:k?k.title:null};})()"""
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    def mk(vp,src,dsf=1,lang='pl',theme='dark',**kw):
        live=open(src).read()
        pg=b.new_page(viewport=vp,device_scale_factor=dsf,**kw); pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else live,headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','%s');localStorage.setItem('pulse-theme','%s')}catch(e){}"%(lang,theme)); pg.goto("http://localhost:8790/index.html"); pg.wait_for_timeout(2500)
        return pg
    def check(pg,tag,want=None):
        r=pg.evaluate(BAR); print(tag,json.dumps(r,ensure_ascii=False))
        if r['over']>0 or r['barOver']>0: fails.append(tag+': pasek lub strona wychodzi poza ekran')
        if want and (not r['sk'] or want not in r['sk']): fails.append(tag+': brak tekstu '+want)
    ph=dict(dsf=2,has_touch=True,is_mobile=True)
    pm=mk({"width":390,"height":844},SRC,**ph); check(pm,'telefon','tenantów połączonych'); pm.screenshot(path=OUT+"/V20_a.png")
    pm.evaluate("(document.getElementById('nav-btn')||document.querySelector('[aria-controls=\"side\"],.burger,#menu-btn')).click()"); pm.wait_for_timeout(700)
    d=pm.evaluate(ICON); print('ikony telefon',d)
    if not d or max(d)>1.5: fails.append('ikony menu na telefonie nie są wyśrodkowane w kafelkach')
    pm.screenshot(path=OUT+"/V20_b.png")
    pd=mk({"width":1280,"height":900},SRC); check(pd,'komputer','tenantów połączonych'); d=pd.evaluate(ICON); print('ikony komputer',d)
    if not d or max(d)>1.5: fails.append('ikony menu na komputerze nie są wyśrodkowane w kafelkach')
    pd.screenshot(path=OUT+"/V20_c.png")
    if os.environ.get("BROKEN"):
        px=mk({"width":390,"height":844},os.environ["BROKEN"],**ph); check(px,'telefon, brak połączenia'); r=px.evaluate(BAR)
        if 'q-crit' not in (r['cls'] or ''): fails.append('brak połączenia z tenantem nie daje koloru błędu')
        px.screenshot(path=OUT+"/V20_d.png")
        py=mk({"width":1280,"height":900},os.environ["BROKEN"]); check(py,'komputer, brak połączenia'); py.screenshot(path=OUT+"/V20_e.png",clip={"x":0,"y":0,"width":1280,"height":260})
    pe=mk({"width":390,"height":844},SRC,lang='en',**ph); check(pe,'telefon en','tenants connected'); pe.screenshot(path=OUT+"/V20_f.png",clip={"x":0,"y":0,"width":390,"height":420})
    pl=mk({"width":1024,"height":800},SRC,theme='light'); check(pl,'tablet 1024 jasny'); pl.screenshot(path=OUT+"/V20_g.png",clip={"x":0,"y":0,"width":1024,"height":260})
    # Pasek przy incydencie i kafelku publicznych stron: kafelki nie mogą być ściśnięte (wysokość) ani wychodzić poza pasek.
    for w in (1024,1280,1600):
        pw=mk({"width":w,"height":800},DATA+"/live18.json"); r=pw.evaluate("(function(){var s=document.getElementById('sbar'),m=s.querySelector('.sm');return [s.scrollWidth-s.clientWidth,Math.round(s.getBoundingClientRect().height),Math.round(m.getBoundingClientRect().width)]})()"); print('incydent',w,r)
        if r[0]>0 or r[1]>215 or r[2]<240: fails.append('pasek przy incydencie, szerokość %d: %s'%(w,r))
        pw.close()
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
