# Polityka CSP ze znacznika <meta>: żaden widok portalu nie może zgłaszać naruszeń; strona osadzona w ramce ma być ukryta.
import os,subprocess,time,json,re
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA=ROOT+"/dev/tests/data"; OUT=os.environ.get("SHOTS","/tmp"); SRC=os.environ.get("LIVE",DATA+"/live18.json")
from playwright.sync_api import sync_playwright
srv=subprocess.Popen(["python3","-m","http.server","8793"],cwd=ROOT,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
errs=[]; fails=[]; viol=[]
VIEWS=["home","incydenty","sygnaly","uslugi","regiony","pomiary","telemetria","microsoft","model","slownik"]
HOOK="window.__v=[];document.addEventListener('securitypolicyviolation',function(e){window.__v.push(e.violatedDirective+' '+(e.blockedURI||'')+' '+(e.sourceFile||'')+':'+e.lineNumber)});"
try:
  html=open(ROOT+"/index.html",encoding="utf-8").read()
  m=re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"]+)">',html)
  if not m: fails.append('brak znacznika CSP')
  else:
    c=m.group(1); print('CSP dyrektywy:',[d.strip().split(' ')[0] for d in c.split(';')])
    if "'unsafe-inline'" in c.split('script-src')[1].split(';')[0] or "'unsafe-eval'" in c: fails.append('script-src dopuszcza unsafe-inline albo unsafe-eval')
    if html.index(m.group(0))>html.index('<script>'): fails.append('znacznik CSP jest za pierwszym skryptem')
  if not os.path.exists(ROOT+"/.well-known/security.txt"): fails.append('brak .well-known/security.txt')
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
    live=open(SRC).read()
    def mk(vp,lang='pl',theme='dark',**kw):
        pg=b.new_page(viewport=vp,**kw); pg.on("pageerror",lambda e:errs.append(str(e)))
        pg.on("console",lambda msg: viol.append(msg.text[:200]) if ('Content Security Policy' in msg.text or 'Refused to' in msg.text) else None)
        pg.route("https://raw.githubusercontent.com/**",lambda r:r.fulfill(status=200,content_type="text/plain",body=open(DATA+'/cases_demo.json').read() if 'cases.json' in r.request.url else live,headers={"access-control-allow-origin":"*"}))
        pg.route("https://fonts.googleapis.com/**",lambda r:r.fulfill(status=200,content_type="text/css",body="@font-face{font-family:'IBM Plex Sans';src:url(https://fonts.gstatic.com/x.woff2)}"))
        pg.route("https://fonts.gstatic.com/**",lambda r:r.fulfill(status=200,content_type="font/woff2",body=b""))
        pg.add_init_script(HOOK+"try{localStorage.setItem('pulse-lang','%s');localStorage.setItem('pulse-theme','%s')}catch(e){}"%(lang,theme)); return pg
    for vp,kw,lang,theme in (({"width":390,"height":844},dict(has_touch=True,is_mobile=True),'pl','dark'),({"width":1280,"height":900},{},'en','light')):
        pg=mk(vp,lang,theme,**kw); pg.goto("http://localhost:8793/index.html"); pg.wait_for_timeout(2500)
        if not pg.evaluate("!!document.getElementById('sbar').innerHTML&&getComputedStyle(document.documentElement).display!=='none'"): fails.append('portal się nie narysował')
        for v in VIEWS:
            pg.evaluate("location.hash='#/%s'"%v); pg.wait_for_timeout(700)
            for sel in ("details summary",".tsr button","[data-open]",".ic2 summary"):
                try:
                    e=pg.query_selector(sel)
                    if e and e.is_visible(): e.click(timeout=800); pg.wait_for_timeout(150)
                except Exception: pass
        got=pg.evaluate("window.__v"); print(vp['width'],lang,'naruszenia:',got)
        if got: fails.append('naruszenia CSP: %s'%got[:3])
        pg.close()
    # Kontrola testu: skrypt spoza listy skrótów musi zostać zablokowany.
    pg=mk({"width":800,"height":600}); pg.goto("http://localhost:8793/index.html"); pg.wait_for_timeout(1200)
    blocked=pg.evaluate("(function(){var s=document.createElement('script');s.textContent='window.__x=1';document.head.appendChild(s);return window.__x!==1})()")
    ext=pg.evaluate("fetch('https://example.com/').then(function(){return false},function(){return true})")
    print('skrypt spoza listy zablokowany:',blocked,'| połączenie z obcym adresem zablokowane:',ext)
    if not blocked or not ext: fails.append('polityka nie blokuje obcego skryptu albo połączenia')
    pg.close(); viol.clear()
    # Strona w ramce: ma być ukryta.
    fr=b.new_page(viewport={"width":800,"height":600}); fr.set_content('<iframe id="f" src="http://localhost:8793/index.html" style="width:780px;height:560px"></iframe>'); fr.wait_for_timeout(2500)
    f=[x for x in fr.frames if 'index.html' in x.url]
    hid=f[0].evaluate("getComputedStyle(document.documentElement).display") if f else 'ramka opuszczona'
    print('w ramce:',hid, '| adres strony nadrzędnej:',fr.url[:40])
    if f and hid!='none': fails.append('strona w ramce jest widoczna')
    b.close()
finally: srv.kill()
print('ERRORS',errs); print('CONSOLE',viol[:5]); print('FAILS',fails)
