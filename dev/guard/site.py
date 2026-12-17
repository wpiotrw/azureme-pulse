"""AzureMe Pulse: strażnik strony. Otwiera portal w przeglądarce i szuka błędów widocznych dla użytkownika.

Użycie: python3 dev/guard/site.py [adres]   (domyślnie https://pulse.azureme.pl/)
Zmienna LIVE wskazuje plik danych podstawiany zamiast danych z sieci (test lokalny).
Wynik: wiersze „id<TAB>poziom<TAB>opis”; brak wierszy oznacza brak uwag. Opis zawiera tylko nazwę widoku i liczby.
"""
import json, os, re, sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "https://pulse.azureme.pl/"
LIVE = os.environ.get("LIVE", "")
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome")
VIEWS = ["", "incydenty", "sygnaly", "uslugi", "regiony", "tenanty", "pomiary", "telemetria", "odwiedziny", "microsoft", "model", "slownik"]
JUNK = re.compile(r"\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date")
# Wpis słownika tłumaczeń widoczny w tekście strony: „polski tekst|English text”.
LEAK = re.compile(r"[a-ząćęłńóśźż]\|[A-Za-z]")
out = []


def add(i, sev, text):
    if not any(o[0] == i for o in out):
        out.append((i, sev, text))


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
    for lang in ("pl", "en"):
        errs, cons = [], []
        pg = b.new_page(viewport={"width": 1366, "height": 850})
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: cons.append(m.text) if m.type == "error" else None)
        # Adres zasobu z odpowiedzią 404 trafia tylko do dziennika kontroli (ścieżka bez parametrów).
        pg.on("response", lambda r: sys.stderr.write("404: %s\n" % r.url.split("?")[0][:160]) if r.status == 404 and os.environ.get("VERBOSE") else None)
        got = {}
        def keep(r, got=got):
            # Dane, które strona sama pobrała: potrzebne do porównania strony z danymi.
            if "status.json" in r.url and r.status == 200 and "t" not in got:
                try:
                    got["t"] = r.text()
                except Exception:
                    pass
        pg.on("response", keep)
        if LIVE:
            body = open(LIVE, encoding="utf-8").read()
            got["t"] = body
            pg.route("https://raw.githubusercontent.com/**", lambda r: r.fulfill(status=200, content_type="text/plain", body=body if "status.json" in r.request.url else '{"schema":1,"cases":[]}', headers={"access-control-allow-origin": "*"}))
        pg.add_init_script("try{localStorage.setItem('pulse-lang','%s')}catch(e){};window.__csp=0;document.addEventListener('securitypolicyviolation',function(){window.__csp++});window.__f=0;(function l(){window.__f++;requestAnimationFrame(l)})();" % lang)
        try:
            pg.goto(URL, wait_until="load", timeout=45000)
        except Exception:
            add("strona-nie-otwiera-sie", "crit", "portal nie otworzył się w 45 sekund")
            pg.close()
            continue
        pg.wait_for_timeout(5000)
        f0 = pg.evaluate("window.__f")
        pg.wait_for_timeout(2000)
        fps = (pg.evaluate("window.__f") - f0) / 2
        if fps < 8:
            add("strona-wolna", "warn", "strona główna rysuje mniej niż 8 klatek na sekundę (%.0f) w przeglądarce testowej" % fps)
        filled = pg.evaluate("(()=>{const c=document.getElementById('globe');if(!c||!c.width)return -1;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=40)if(d[i])n++;return n})()")
        if filled == -1 or filled < 500:
            add("strona-globus", "warn", "płótno globusa jest puste albo go nie ma")
        if not pg.evaluate("!!(document.body.innerText||'').match(/\\d{1,2}:\\d{2}/)"):
            add("strona-bez-danych", "crit", "strona główna nie pokazuje żadnej godziny: dane prawdopodobnie się nie wczytały")
        for v in VIEWS:
            pg.evaluate("h=>{location.hash='#/'+h}", v)
            pg.wait_for_timeout(700)
            t = pg.evaluate("document.body.innerText||''")
            name = v or "przeglad"
            if len(t) < 300:
                add("strona-pusty-widok", "crit", "widok „%s” (%s) jest prawie pusty" % (name, lang))
            n = len(JUNK.findall(t))
            if n:
                add("strona-tekst", "warn", "widok „%s” (%s) pokazuje „undefined”, „NaN” albo podobne wartości: %d" % (name, lang, n))
            n = len(LEAK.findall(t))
            if n:
                add("strona-slownik", "warn", "widok „%s” (%s) pokazuje surowy wpis słownika tłumaczeń: %d" % (name, lang, n))
        # Zgodność strony z danymi: każde otwarte zgłoszenie Microsoft z danych musi być widoczne w tabeli „Stan usług”,
        # a każde utrudnienie w działaniu usługi (najwyżej 3) w ramce na „Przeglądzie”. Chroni przed sytuacją, w której
        # portal ma zgłoszenie w danych, a użytkownik go nie widzi.
        if lang == "pl":
            pg.evaluate("location.hash='#/uslugi'")
            pg.wait_for_timeout(700)
            c = None
            try:
                d = json.loads(got.get("t") or "null")
                H = [h for h in (d or {}).get("health", []) if h and h.get("ok")]
                svc = {x.get("name") for h in H for x in h.get("services", [])}
                opened, att = set(), []
                for h in H:
                    for i in h.get("issues", []):
                        if i.get("resolved") or i.get("service") not in svc:
                            continue
                        opened.add(i["id"])
                        if i.get("att") and str(i.get("classification", "")).lower() != "incident" and i["id"] not in att:
                            att.append(i["id"])
                if H:
                    shown = set(pg.evaluate("Array.from(document.querySelectorAll('#rows-real .sv-id')).map(e=>e.textContent.trim())"))
                    pg.evaluate("location.hash='#/'")
                    pg.wait_for_timeout(700)
                    fr = pg.evaluate("(document.getElementById('hl-att')||{}).textContent||''")
                    c = {"open": len(opened), "miss": len([x for x in opened if x not in shown]), "att": len(att), "attMiss": len([x for x in att if x not in fr]) if len(att) <= 3 else 0}
            except Exception as e:
                sys.stderr.write("zgodność z danymi: nie udało się porównać (%s)\n" % type(e).__name__)
            if os.environ.get("VERBOSE"):
                sys.stderr.write("zgodność z danymi: %s\n" % c)
            if c and c["miss"]:
                add("strona-zgloszenie-niewidoczne", "crit", "w tabeli „Stan usług” brakuje otwartych zgłoszeń Microsoft z danych: %d z %d" % (c["miss"], c["open"]))
            if c and c["attMiss"]:
                add("strona-utrudnienie-niewidoczne", "crit", "na „Przeglądzie” brakuje ramki utrudnienia w działaniu usługi: %d z %d" % (c["attMiss"], min(c["att"], 3)))
        if errs:
            add("strona-blad-skryptu", "crit", "błędy skryptu na stronie (%s): %d" % (lang, len(errs)))
        if len(cons) > 0:
            add("strona-konsola", "warn", "błędy w konsoli przeglądarki (%s): %d" % (lang, len(cons)))
        if pg.evaluate("window.__csp") > 0:
            add("strona-csp", "warn", "naruszenia polityki CSP (%s): %d" % (lang, pg.evaluate("window.__csp")))
        if os.environ.get("VERBOSE"):
            sys.stderr.write("%s: klatki %.0f, globus %s, błędy %s, konsola %s\n" % (lang, fps, filled, [e[:160] for e in errs[:2]], [c[:160] for c in cons[:3]]))
        pg.close()
    b.close()
for o in out:
    print("\t".join(o))
