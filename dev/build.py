"""Builds ../index.html from dev/src.html. Usage: python3 dev/build.py  (run from anywhere).
1. embeds the translation runtime with the dictionary (i18n/idx.txt keyed by i18n/tr_keys.json, plus i18n/hand.txt),
2. stamps the build, embeds the land outlines (dev/land.json), writes index.html,
3. writes the main script to dev/.out/p.js so that it can be checked with: node --check dev/.out/p.js
"""
import re, hashlib, datetime, json, os
D = os.path.dirname(os.path.abspath(__file__))
R = lambda p: open(os.path.join(D, p), encoding='utf-8').read()
s = R('src.html')
keys = json.loads(R('i18n/tr_keys.json')); T = {}
for l in R('i18n/idx.txt').split('\n'):
    if l.strip(): i, en = l.split('|', 1); T[keys[int(i)]] = en
for l in R('i18n/hand.txt').split('\n'):
    if l.strip(): pl, en = l.split('|', 1); T[pl] = en
T = {k: v for k, v in T.items() if k != v}
rt = R('i18n/runtime.js').replace('/*I18N*/{}', json.dumps(T, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/'))
a = '<script>(function(){\nvar EN=false;'; assert s.count(a) == 1
i = s.index(a); j = s.index('</script>', i); s = s[:i] + '<script>' + rt + s[j:]
h = int(hashlib.sha1(s.encode()).hexdigest()[:8], 16); v = ''
while len(v) < 4: v += '0123456789abcdefghijklmnopqrstuvwxyz'[h % 36]; h //= 36
t = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
assert s.count('/*BUILD*/null') == 1
s = s.replace('/*BUILD*/null', '{t:"%s",v:"%s"}' % (t, v))
assert s.count('/*LAND*/null') == 1
out = s.replace('/*LAND*/null', R('land.json'))
# Content Security Policy in a <meta> element (GitHub Pages cannot send response headers). Inline scripts are allowed by hash only,
# so the hashes are computed here, after the last change to any script. frame-ancestors does not work in <meta>; the first script hides a framed page.
import base64
scripts = re.findall(r'<script>(.*?)</script>', out, re.S)
assert len(scripts) == 5 and not re.search(r'<script[^>]+>|\son[a-z]+\s*=\s*["\']', out), 'inline handlers or new script tags need a CSP review'
H = ' '.join("'sha256-%s'" % base64.b64encode(hashlib.sha256(x.encode('utf-8')).digest()).decode() for x in scripts)
# Visit counter (GoatCounter, no cookies): the only external script. It is pinned to one released file by path in the policy and by
# subresource integrity in the tag, so a changed file does not run. The tag is inserted here, after the check above, not written in src.html.
GC_SRC = 'https://gc.zgo.at/count.v5.js'; GC_SRI = 'sha384-atnOLvQb9t+jTSipvd75X2yginT4PjVbqDdlJAmxMm+wYElFmeR6EmLP5bYeoRVQ'
GC_COUNT = 'https://azuremepulse.goatcounter.com/count'
assert out.count('<!--COUNTER-->') == 1
out = out.replace('<!--COUNTER-->', '<script data-goatcounter="%s" async src="%s" crossorigin="anonymous" integrity="%s"></script>' % (GC_COUNT, GC_SRC, GC_SRI))
CSP = ("default-src 'none'; script-src %s %s; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; "
       "img-src 'self' data:; connect-src 'self' https://raw.githubusercontent.com %s; base-uri 'none'; form-action 'none'") % (H, GC_SRC, GC_COUNT)
assert out.count('<!--CSP-->') == 1
out = out.replace('<!--CSP-->', '<meta http-equiv="Content-Security-Policy" content="%s">' % CSP)
# security.txt (RFC 9116): rewritten only when missing or when it expires in less than 200 days, so that builds do not churn the file.
wk = os.path.join(D, '..', '.well-known'); st = os.path.join(wk, 'security.txt'); now = datetime.datetime.now(datetime.timezone.utc)
m = re.search(r'Expires: (\S+)', open(st, encoding='utf-8').read()) if os.path.exists(st) else None
if not m or datetime.datetime.strptime(m.group(1), '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=datetime.timezone.utc) - now < datetime.timedelta(days=200):
    os.makedirs(wk, exist_ok=True)
    open(st, 'w', encoding='utf-8').write('Contact: https://www.linkedin.com/in/wpiotrw\nExpires: %s\nPreferred-Languages: pl, en\nCanonical: https://pulse.azureme.pl/.well-known/security.txt\n' % (now + datetime.timedelta(days=365)).strftime('%Y-%m-%dT00:00:00Z'))
open(os.path.join(D, '..', 'index.html'), 'w', encoding='utf-8').write(out)
os.makedirs(os.path.join(D, '.out'), exist_ok=True)
open(os.path.join(D, '.out', 'p.js'), 'w', encoding='utf-8').write(max(re.findall(r'<script>(.*?)</script>', out, re.S), key=len))
print('build', t, v, 'dictionary', len(T))
