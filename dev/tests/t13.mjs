// Lokalizacja tenantów i ocena zasięgu incydentu: region tożsamości, pole dataLocation, ocena dla każdego tenanta, tabela w wiadomości, regiony Azure.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { tenantLoc, tenantCountry, countryName, verdict, reach, locName, SCOPES } from '../../probes/tenantloc.mjs';
import { readTenantAzure, mergeAzure } from '../../probes/azurehealth.mjs';
import * as N from '../../probes/notify.mjs';

const T = Date.parse('2026-11-30T19:00:00Z');
const oidc = (scope, status = 200) => { const f = async (url) => { f.calls.push(url); return { status, json: async () => ({ tenant_region_scope: scope }) }; }; f.calls = []; return f; };
// 1. Region tożsamości z dokumentu konfiguracji logowania; odczyt raz na dobę; błąd zachowuje poprzednią wartość.
{ const f = oidc('EU'); const a = await tenantLoc({ tenantId: '11111111-2222-3333-4444-555555555555' }, null, T, f);
  assert.deepEqual([a.scope, a.sn, a.data, a.da.length], ['EU', 'Europa', '', 0]); assert.equal(f.calls.length, 1); assert.match(f.calls[0], /\/11111111-2222-3333-4444-555555555555\/v2\.0\/\.well-known\/openid-configuration$/);
  assert.ok(!JSON.stringify(a).includes('11111111'), 'identyfikator tenanta nie może trafić do danych');
  const g = oidc('NA'); const b = await tenantLoc({ tenantId: 'x' }, a, T + 3600000, g); assert.equal(b.scope, 'EU'); assert.equal(g.calls.length, 0);
  const c = await tenantLoc({ tenantId: 'x' }, a, T + 25 * 3600000, g); assert.equal(c.scope, 'NA'); assert.equal(c.sn, 'Ameryka Północna');
  const d = await tenantLoc({ tenantId: 'x' }, a, T + 25 * 3600000, oidc('', 500)); assert.equal(d.scope, 'EU');
  const e = await tenantLoc({ tenantId: 'x' }, null, T, oidc('ZZ')); assert.deepEqual([e.scope, e.sn, e.sb], ['ZZ', '', null]);
  for (const k of Object.keys(SCOPES)) assert.ok(SCOPES[k] && SCOPES[k].b.length === 4, k); }
// 2. Pole dataLocation: nazwa z tabeli obszarów ma pierwszeństwo przed regionem tożsamości; nazwa spoza tabeli zostaje jako tekst.
const pl = await tenantLoc({ tenantId: 'x', dataLocation: ' Poland ' }, null, T, oidc('EU'));
const eu = await tenantLoc({ tenantId: 'x', dataLocation: 'European Union' }, null, T, oidc('EU'));
const na = await tenantLoc({ tenantId: 'x' }, null, T, oidc('NA'));
{ assert.deepEqual([pl.data, locName(pl)], ['Poland', 'Polska']); assert.equal(locName(eu), 'Europa'); assert.equal(locName(na), 'Ameryka Północna');
  const odd = await tenantLoc({ tenantId: 'x', dataLocation: 'Atlantis' }, null, T, oidc('EU')); assert.deepEqual([odd.data, odd.da.length, locName(odd)], ['Atlantis', 0, 'Europa']); }
// 3. Ocena: pięć przypadków.
const US = [{ k: 'us', n: 'Stany Zjednoczone', b: [-125, 24.5, -67, 49.5] }]; const DE = [{ k: 'germany', n: 'Niemcy', b: [5.8, 47.6, 15.1, 55.1] }];
{ const i = { id: 'MO1', tenants: ['A (1111…)', 'B (2222…)'], geo: US };
  assert.equal(verdict(i, 'A (1111…)', pl), 'out'); assert.equal(verdict(i, 'B (2222…)', na), 'in'); assert.equal(verdict(i, 'C (3333…)', na), 'hidden');
  assert.equal(verdict({ ...i, geo: [] }, 'A (1111…)', pl), 'noarea'); assert.equal(verdict(i, 'A (1111…)', null), 'noloc');
  assert.equal(verdict({ ...i, geo: DE }, 'A (1111…)', pl), 'out', 'Niemcy nie obejmują Polski'); assert.equal(verdict({ ...i, geo: DE }, 'A (1111…)', eu), 'in');
  const r = reach(i, [{ label: 'A (1111…)', loc: pl }, { label: 'B (2222…)', loc: na }, { label: 'C (3333…)', loc: eu }, { label: 'konfiguracja' }]);
  assert.deepEqual(r.map((x) => [x.v, x.c, x.where]), [['out', 'warn', 'Polska'], ['in', 'crit', 'Ameryka Północna'], ['hidden', 'mute', 'Europa']]); }
// 4. Wiadomość: tabela zasięgu z wierszem na tenant i podsumowaniem; bez lokalizacji tenantów ocena „lokalizacja nieznana”.
{ const live = JSON.parse(readFileSync(new URL('./data/live25.json', import.meta.url), 'utf8')); const now = Date.parse(live.generated) + 60000;
  const prev = JSON.parse(JSON.stringify(live)); for (const h of prev.health) h.issues = h.issues.filter((i) => i.id !== 'MO1574146');
  const ev = N.mailEvents(prev, live, {}, now).filter((e) => e.issue && e.issue.id === 'MO1574146'); assert.equal(ev.length, 1);
  const m = N.buildMail(live, ev, null, now).html;
  assert.ok(m.includes('Obszar incydentu obejmuje lokalizację 1 z 2 tenantów; widoczny w 2 z 2.'));
  assert.ok(/widoczny, obszar poza lokalizacją tenanta[\s\S]{0,300}lokalizacja: Polska/.test(m) && /dotyczy lokalizacji tenanta[\s\S]{0,300}lokalizacja: Ameryka Północna/.test(m));
  assert.ok(m.includes('Zasięg w monitorowanych tenantach') && m.includes('Region według Microsoft') && m.includes('Mapa obszaru zgłoszenia'));
  const bare = JSON.parse(JSON.stringify(live)); for (const h of bare.health) delete h.loc; const m2 = N.buildMail(bare, ev, null, now).html; assert.ok(m2.includes('widoczny, lokalizacja tenanta nieznana'));
  if (process.env.MAIL_OUT) writeFileSync(process.env.MAIL_OUT, m); }
// 5. Regiony Azure z Azure Resource Graph: tylko nazwy regionów, bez identyfikatorów subskrypcji; błąd zapytania nie psuje odczytu zdarzeń.
{ const mk = (graph) => async (url, o = {}) => { const j = (b, s = 200) => ({ ok: s < 300, status: s, json: async () => b });
    if (/oauth2/.test(url)) return j({ access_token: 'x' }); if (/\/subscriptions\?/.test(url)) return j({ value: [{ subscriptionId: 'aaaaaaaa-0000-0000-0000-000000000001', state: 'Enabled' }] });
    if (/ResourceHealth\/events/.test(url)) return j({ value: [] }); if (/ResourceGraph/.test(url)) { assert.equal(o.method, 'POST'); return graph(j); } return j({}, 404); };
  const a = await readTenantAzure({ label: 'A', tenantId: 't', clientId: 'c' }, 'as', mk((j) => j({ data: [{ location: 'westeurope', n: 12 }, { location: 'PolandCentral', n: 3 }, { location: 'global', n: 2 }] })));
  assert.deepEqual([a.ok, a.subs, a.regions], [true, 1, ['westeurope', 'polandcentral']]);
  const b = await readTenantAzure({ label: 'B', tenantId: 't', clientId: 'c' }, 'as', mk((j) => j({}, 403))); assert.equal(b.ok, true); assert.equal(b.regions, undefined);
  const m = mergeAzure([a, b]); assert.deepEqual(m.tenants.map((t) => t.regions), [['westeurope', 'polandcentral'], undefined]); assert.ok(!JSON.stringify(m).includes('aaaaaaaa')); }
// 6. Kraj rejestracji: odczyt z Microsoft Graph raz na dobę, błąd zachowuje poprzednią wartość, pola „country” i „regionScope” z konfiguracji jako zapas.
{ const org = (cc, status = 200) => { const f = async (url, o) => { f.calls.push([url, o.headers.authorization]); return { status, json: async () => ({ value: [{ countryLetterCode: cc }] }) }; }; f.calls = []; return f; };
  const base = await tenantLoc({ tenantId: 'x' }, null, T, oidc('EU')); assert.equal(base.cc, undefined);
  const f = org('pl'); const a = await tenantCountry(base, 'tok', T, f); assert.deepEqual([a.cc, a.scope, a.sn], ['PL', 'EU', 'Europa']); assert.equal(a.cat, new Date(T).toISOString());
  assert.equal(f.calls[0][0], 'https://graph.microsoft.com/v1.0/organization?$select=countryLetterCode'); assert.equal(f.calls[0][1], 'Bearer tok');
  const g = org('DE'); const b = await tenantCountry(a, 'tok', T + 3600000, g); assert.equal(b.cc, 'PL'); assert.equal(g.calls.length, 0, 'w ciągu doby bez ponownego odczytu');
  const c = await tenantCountry(a, 'tok', T + 25 * 3600000, g); assert.equal(c.cc, 'DE');
  const d = await tenantCountry(a, 'tok', T + 25 * 3600000, org('', 403)); assert.deepEqual([d.cc, d.cat], ['PL', a.cat]);
  const e = await tenantCountry(base, 'tok', T, org('Polska')); assert.equal(e.cc, undefined, 'wartość inna niż dwie litery jest odrzucana');
  // następny przebieg: kraj i czas odczytu przechodzą przez tenantLoc
  const n = await tenantLoc({ tenantId: 'x' }, a, T + 3600000, oidc('EU')); assert.deepEqual([n.cc, n.cat], ['PL', a.cat]);
  // zapas z konfiguracji: używany, dopóki nie ma odczytu; odczyt z Graph go zastępuje
  const k = await tenantLoc({ tenantId: 'x', country: 'pl', regionScope: 'eu' }, null, T, oidc('', 500)); assert.deepEqual([k.cc, k.scope, k.sn, k.cat], ['PL', 'EU', 'Europa', undefined]);
  const k2 = await tenantCountry(k, 'tok', T, org('SE')); assert.equal(k2.cc, 'SE');
  const k3 = await tenantLoc({ tenantId: 'x', country: 'Polska', regionScope: 'NA' }, null, T, oidc('EU')); assert.deepEqual([k3.cc, k3.scope], [undefined, 'EU'], 'odczyt ma pierwszeństwo przed konfiguracją');
  assert.deepEqual([countryName('PL'), countryName('DE'), countryName(''), countryName('PL', 'en')], ['Polska', 'Niemcy', '', 'Poland']);
  const r = reach({ id: 'MO1', tenants: ['A'], geo: [] }, [{ label: 'A', loc: a }, { label: 'B', loc: base }]); assert.deepEqual(r.map((x) => x.country), ['Polska', '']);
  const live = JSON.parse(readFileSync(new URL('./data/live25.json', import.meta.url), 'utf8')); const now = Date.parse(live.generated) + 60000;
  const prev = JSON.parse(JSON.stringify(live)); for (const h of prev.health) h.issues = h.issues.filter((i) => i.id !== 'MO1574146');
  const ev = N.mailEvents(prev, live, {}, now).filter((x) => x.issue && x.issue.id === 'MO1574146'); const m = N.buildMail(live, ev, null, now).html;
  assert.ok(m.includes('lokalizacja: Polska; kraj rejestracji: Polska') && m.includes('kraj rejestracji: Stany Zjednoczone')); }
console.log('TENANT LOCATION TESTS PASSED');
