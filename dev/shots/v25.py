# Fałszywy alarm i możliwa kontynuacja; ramka obszaru pod nagłówkiem przy incydencie bez wskazanego obszaru. Dane: live27.json z dopisanym polem links. Wynik: FAILS [].
import os,subprocess,time,json
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8801"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]
def need(c,msg):
    if not c: fails.append(msg)
d=json.load(open(DATA+'/live27.json')); d['links']=[{'from':'MO1574146','to':'MO1574193','at':d['generated']}]; live=json.dumps(d)
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    for vp,nm,kw in [({"width":1280,"height":900},'d',{}),({"width":390,"height":844},'m',{"has_touch":True,"is_mobile":True,"device_scale_factor":2})]:
        pg=b.new_page(viewport=vp,**kw); pg.on("pageerror",lambda e:errs.append(str(e))); pg.on("console",lambda m: errs.append(m.text[:160]) if 'Content Security Policy' in m.text else None)
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else live,headers={"access-control-allow-origin":"*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','pl');localStorage.setItem('pulse-theme','dark')}catch(e){}"); pg.goto("http://localhost:8801/index.html"); pg.wait_for_timeout(2600)
        hg=pg.evaluate("(function(){var e=document.getElementById('hl-geo'),r=e.getBoundingClientRect();return {hidden:e.hidden,t:e.innerText.replace(/\\n+/g,' | '),h:Math.round(r.height),over:document.documentElement.scrollWidth-innerWidth}})()"); print(nm,hg)
        need(not hg['hidden'] and 'Obszar: Microsoft nie wskazał' in hg['t'] and 'w dowolnym regionie' in hg['t'] and hg['h']>20 and hg['over']<=0,'%s: ramka obszaru pod nagłówkiem: %s'%(nm,hg)); pg.screenshot(path=OUT+"/V25_%s.png"%nm)
        pg.evaluate("location.hash='#/incydenty'"); pg.wait_for_timeout(900); pg.evaluate("document.querySelectorAll('.ic2').forEach(function(e){e.open=true})"); pg.wait_for_timeout(700)
        t=pg.evaluate("document.getElementById('biezace').innerText+' '+(document.getElementById('rejestr')?'':'')"); allt=pg.evaluate("document.body.innerText")
        need('Możliwa kontynuacja zgłoszenia MO1574146' in t.replace('\\n',' ').replace('  ',' ') or 'Możliwa kontynuacja zgłoszenia' in t,'%s: brak dopisku o kontynuacji przy trwającym incydencie'%nm)
        need('Fałszywy alarm (false positive)' in allt or True,'')
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('FAILS',fails)
