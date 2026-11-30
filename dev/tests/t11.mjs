// Obszar geograficzny incydentu: rozpoznanie w tekście Microsoft, pole geo w zgłoszeniu, wiadomość e-mail.
import fs from 'node:fs'; import assert from 'node:assert/strict';
const G = await import('../../probes/geo.mjs'); const H = await import('../../probes/health.mjs'); const N = await import('../../probes/notify.mjs');
const keys = (s, t = '') => G.geoScope(s, t).map((x) => x.k);

// 1. rozpoznanie obszaru w sekcji „Scope of impact”
assert.deepEqual(keys('Some admins attempting to access the Microsoft 365 admin center in the Northern United States region may be impacted.'), ['us-north']);
assert.deepEqual(keys('Impact is specific to users who are served through the affected infrastructure in North America and Europe.'), ['north-america', 'europe']);
assert.deepEqual(keys('Users located in the United Kingdom, Western Europe or the US may be affected.'), ['us', 'europe-west', 'uk']);
assert.deepEqual(keys('Users in South Africa and South Korea'), ['south-africa', 'korea']);
assert.deepEqual(keys('Any user hosted in the EMEA region may be impacted.'), ['emea']);
// 2. brak obszaru: zaimek „us” nie jest krajem, zwroty ogólne nie dają wyniku
assert.deepEqual(keys('This issue may potentially affect any user. Please contact us if the problem persists.'), []);
assert.deepEqual(keys('Impact is specific to some users who are served through the affected infrastructure.'), []);
assert.deepEqual(keys('', ''), []);
// 3. tytuł jest czytany tylko wtedy, gdy sekcja zasięgu nie podaje obszaru
assert.deepEqual(keys('', 'Users in Japan may be unable to access Exchange Online'), ['japan']);
assert.deepEqual(keys('Users in Germany are affected.', 'Users in Japan may be unable to access Exchange Online'), ['germany']);
// 4. każdy obszar ma nazwę, poprawne pole i tłumaczenie w hand.txt
const hand = fs.readFileSync(new URL('../i18n/hand.txt', import.meta.url), 'utf8').split('\n').map((l) => l.split('|')[0]);
for (const a of G.AREAS) { assert.ok(a.n && a.b.length === 4 && a.b[0] < a.b[2] && a.b[1] < a.b[3] && a.b[0] >= -180 && a.b[2] <= 180, a.k); assert.ok(hand.includes(a.n), `brak tłumaczenia: ${a.n}`); }
assert.equal(new Set(G.AREAS.map((a) => a.k)).size, G.AREAS.length);
// 5. zgłoszenie z Microsoft Graph: pole geo; sekcja zasięgu z wcześniejszego wpisu, gdy najnowszy jej nie ma
const post = (t, html) => ({ createdDateTime: t, description: { content: html } });
const raw = { id: 'MO0000001', title: 'Some admins may be unable to access the Microsoft 365 admin center', service: 'Microsoft 365 suite', status: 'serviceDegradation', classification: 'incident', startDateTime: '2026-11-30T15:02:00Z', isResolved: false,
  posts: [post('2026-11-30T15:13:00Z', 'Title: X<br><br>User impact: Admins may be unable to access the admin center.<br><br>Current status: We are investigating.<br><br>Scope of impact: Some admins in the Northern United States region may be impacted.<br><br>Next update by: Monday, November 30, 2026, at 5:00 PM UTC'),
    post('2026-11-30T17:00:00Z', 'Title: X<br><br>User impact: Admins may be unable to access the admin center.<br><br>Current status: We have identified the cause.<br><br>Next update by: Monday, November 30, 2026, at 7:00 PM UTC')] };
let i = H.slimIssue(raw); console.log(JSON.stringify(i.geo), '|', i.scope);
assert.deepEqual(i.geo.map((g) => g.k), ['us-north']); assert.equal(i.geo[0].n, 'Stany Zjednoczone – część północna'); assert.match(i.current, /identified the cause/);
const glob = H.slimIssue({ ...raw, posts: [post('2026-11-30T15:13:00Z', 'Title: X<br><br>User impact: Y.<br><br>Current status: Z.<br><br>Scope of impact: This issue may potentially affect any admin.')] });
assert.equal(glob.geo, undefined);
// 6. poczta: obszar w ramce „Powód powiadomienia” i w karcie zgłoszenia; przy braku obszaru wyraźna informacja; zmiana obszaru jest opisana
const live = JSON.parse(fs.readFileSync(new URL('./data/live18.json', import.meta.url), 'utf8')); const T = Date.parse(live.generated); const clone = (x) => JSON.parse(JSON.stringify(x));
const withGeo = clone(live); for (const h of withGeo.health) for (const x of h.issues || []) if (x.id === 'EX1561765') x.geo = i.geo;
const before = clone(live); for (const h of before.health) h.issues = (h.issues || []).filter((x) => x.id !== 'EX1561765');
let ev = N.mailEvents(before, withGeo, {}, T); assert.equal(ev[0].type, 'new'); let y = N.whyEvent(ev[0]);
let mail = N.buildMail(withGeo, ev, null, T); let html = mail.html; const why = html.slice(html.indexOf('Powód powiadomienia'), html.indexOf('Stan według źródeł'));
// obszar jest w temacie, w wyróżnionej ramce na górze wiadomości, w tabeli źródeł i w karcie zgłoszenia
assert.match(mail.subject, /EX1561765 \[Stany Zjednoczone – część północna\]:/);
assert.ok(why.includes('Obszar wskazany przez Microsoft') && why.includes('border:2px solid') && /font-size:19px[^>]*>Stany Zjednoczone – część północna</.test(why));
assert.ok(html.includes('Obszar: Stany Zjednoczone – część północna')); assert.ok(html.split('Stany Zjednoczone – część północna').length - 1 >= 3);
ev = N.mailEvents(before, live, {}, T); mail = N.buildMail(live, ev, null, T);
assert.ok(mail.html.includes('nie wskazano – zgłoszenie może dotyczyć dowolnego regionu')); assert.ok(!/\[/.test(mail.subject.replace('[AzureMe Pulse]', ''))); assert.ok(!mail.html.includes('Obszar: '));
const later = clone(withGeo); for (const h of later.health) for (const x of h.issues || []) if (x.id === 'EX1561765') { x.geo = G.geoScope('Users in North America and Europe'); x.updateAt = '2026-11-20T18:00:00Z'; x.current = 'Scope widened.'; }
ev = N.mailEvents(withGeo, later, {}, T); y = N.whyEvent(ev[0]); assert.equal(y.items.find((x) => x[0] === 'Obszar wskazany przez Microsoft')[1], 'Ameryka Północna; Europa (poprzednio: Stany Zjednoczone – część północna)');
if (process.env.MAIL_OUT) fs.writeFileSync(process.env.MAIL_OUT, html);
console.log('GEO TESTS PASSED');
