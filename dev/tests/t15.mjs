// Lista tenantów: znaczniki konfiguracji, dziennik zmian (dodany, usunięty, zmieniony), jedna wiadomość na zmianę, brak danych wrażliwych.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { trackTenants, cfgOf, snapRows, LOG_DAYS } from '../../probes/tenantcfg.mjs';
import { publicLabel } from '../../probes/health.mjs';
import * as N from '../../probes/notify.mjs';

const live = JSON.parse(readFileSync(new URL('./data/live25.json', import.meta.url), 'utf8'));
const T = Date.parse(live.generated);
const clone = (x) => JSON.parse(JSON.stringify(x));
const ID3 = '4d550000-aaaa-bbbb-cccc-000000000003'; const APP3 = '99990000-aaaa-bbbb-cccc-000000000003'; const BOX3 = 'skrzynka.testowa@contoso.example';
// Sekret odtworzony z danych testowych: etykiety muszą odpowiadać wpisom health.
const base = live.health.map((h, k) => ({ label: h.label.replace(/\s*\(.*$/, ''), tenantId: `${h.label.match(/\((.{4})/)[1]}0000-0000-0000-0000-00000000000${k}`, clientId: `aaaa000${k}-0000-0000-0000-000000000000`, mailboxUser: `adm${k}@contoso.example` }));
for (const t of base) assert.ok(live.health.some((h) => h.label === publicLabel(t)), t.label);
const third = { label: 'Tenant MP', tenantId: ID3, clientId: APP3, mailboxUser: BOX3, mailboxScoped: true, country: 'PL', regionScope: 'EU', dataLocation: '' };
const h3 = { label: publicLabel(third), fetched: live.generated, ok: true, services: [], issues: [], loc: { scope: 'EU', sn: 'Europa', cc: 'PL', data: '', da: [] } };

// 1. Znaczniki: skrzynka tak/nie, ograniczenie true/false/null.
assert.deepEqual(cfgOf(third), { mb: true, sc: true }); assert.deepEqual(cfgOf({ mailboxUser: '' }), { mb: false, sc: null }); assert.deepEqual(cfgOf({ mailboxUser: 'a@b.c', mailboxScoped: 'yes' }), { mb: true, sc: null });
// 2. Pierwszy przebieg po wdrożeniu: poprzednie dane nie mają cfg, więc nie ma zmian, ale znaczniki zostają dopisane.
{ const next = clone(live); const r = trackTenants(live, next, base, T); assert.equal(r.fresh.length, 0); assert.ok(next.health.every((h) => h.cfg && h.cfg.mb === true && h.cfg.sc === null && !h.cfg.since)); }
// 3. Dodany tenant: jeden wpis, data dodania, liczby było/jest; drugi przebieg niczego nie powtarza.
const prev = clone(live); trackTenants({}, prev, base, T - 300000);
const next = clone(prev); next.generated = new Date(T).toISOString(); next.health.push(clone(h3));
const r = trackTenants(prev, next, [...base, third], T); next.tenantLog = r.log;
{ assert.equal(r.fresh.length, 1); const c = r.fresh[0]; assert.deepEqual([c.kind, c.label, c.count, c.now.mb, c.now.sc, c.now.cc], ['added', 'Tenant MP (4d55…)', [2, 3], true, true, 'PL']);
  assert.equal(next.health[2].cfg.since, next.generated);
  const again = clone(next); again.generated = new Date(T + 300000).toISOString(); const r2 = trackTenants(next, again, [...base, third], T + 300000);
  assert.equal(r2.fresh.length, 0); assert.equal(r2.log.length, 1); assert.equal(again.health[2].cfg.since, next.generated, 'data dodania zostaje'); }
// 4. Dane publiczne nie zawierają identyfikatorów ani adresu skrzynki.
{ const s = JSON.stringify(next); for (const bad of [ID3, APP3, BOX3, 'contoso.example']) assert.ok(!s.includes(bad), bad); }
// 5. Wiadomość: jedno zdarzenie, tylko w przebiegu ze zmianą; treść: było, jest, dodany tenant, bez danych wrażliwych.
{ const ev = N.mailEvents(prev, next, {}, T).filter((e) => e.type === 'tenants'); assert.equal(ev.length, 1);
  const m = N.buildConfigMail(next, ev, T);
  assert.match(m.subject, /Konfiguracja portalu: dodano tenant Tenant MP \(4d55…\)/);
  for (const t of ['Stan poprzedni', 'Stan obecny', 'Dodany tenant', 'Kraj rejestracji', 'Sprawdzenie Exchange Online', 'Odczyt ustawień ograniczony do jednej skrzynki', 'Lista monitorowanych tenantów', 'nie jest alertem o stanie usług', 'Zmiana listy monitorowanych tenantów (dodano: 1).']) assert.ok(m.html.includes(t), t);
  for (const bad of [ID3, APP3, BOX3]) assert.ok(!m.html.includes(bad) && !m.subject.includes(bad), bad);
  if (process.env.MAIL_OUT) writeFileSync(process.env.MAIL_OUT, m.html);
  const later = clone(next); later.generated = new Date(T + 300000).toISOString(); later.tenantLog = trackTenants(next, later, [...base, third], T + 300000).log;
  assert.equal(N.mailEvents(next, later, {}, T + 300000).filter((e) => e.type === 'tenants').length, 0, 'wiadomość tylko raz'); }
// 6. Zmiana ustawień i usunięcie.
{ const a = clone(next); a.generated = new Date(T + 600000).toISOString(); const ch = trackTenants(next, a, [...base, { ...third, mailboxScoped: false }], T + 600000);
  assert.deepEqual([ch.fresh.length, ch.fresh[0].kind, ch.fresh[0].diff, ch.fresh[0].was.sc, ch.fresh[0].now.sc], [1, 'changed', ['sc'], true, false]);
  const b = clone(next); b.health.pop(); const rm = trackTenants(next, b, base, T + 600000); assert.deepEqual([rm.fresh.length, rm.fresh[0].kind, rm.fresh[0].label], [1, 'removed', 'Tenant MP (4d55…)']);
  const e = { type: 'tenants', sev: 'info', tc: [...ch.fresh, ...rm.fresh], before: ['A'], after: ['B'] }; const y = N.whyEvent(e);
  assert.ok(y.items.some((x) => x[0] === 'Zmienione ustawienia tenanta' && x[1].some((r) => r[1] === 'poprzednio: tak; obecnie: nie')) && y.items.some((x) => x[0] === 'Usunięty tenant')); }
// 7. Bez listy z sekretu (błąd konfiguracji) i przy pustym poprzednim odczycie nie powstają zmiany; stare wpisy wygasają.
{ const a = clone(next); assert.equal(trackTenants(prev, a, [], T).fresh.length, 0); assert.equal(trackTenants({}, clone(next), [...base, third], T).fresh.length, 0);
  const old = clone(next); const far = T + (LOG_DAYS + 1) * 86400000; assert.equal(trackTenants(old, clone(old), [...base, third], far).log.length, 0); }
// 8. Wysyłka: zmiana konfiguracji idzie osobną wiadomością tylko do administratorów; alert do wszystkich; nowy adresat dostaje powitanie.
{ const sent = []; const f = async (url, o) => { if (String(url).includes('sendMail')) { const b = JSON.parse(o.body); sent.push({ to: b.message.toRecipients.map((r) => r.emailAddress.address), subject: b.message.subject, html: b.message.body.content, att: b.message.attachments || [] }); return { status: 202 }; } return { ok: true, status: 200, json: async () => ({ value: 'x', access_token: 'x' }) }; };
  const saved = { n: process.env.PULSE_NOTIFY, t: process.env.PULSE_TENANTS, u: process.env.ACTIONS_ID_TOKEN_REQUEST_URL, k: process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN, gf: globalThis.fetch };
  globalThis.fetch = f; process.env.ACTIONS_ID_TOKEN_REQUEST_URL = 'https://example.invalid/t?x=1'; process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN = 'x';
  process.env.PULSE_TENANTS = JSON.stringify([...base, third]);
  const cfg = (to, admins) => { process.env.PULSE_NOTIFY = JSON.stringify(admins ? { to, admins, from: 'nadawca@contoso.example', tenant: base[0].label } : { to, from: 'nadawca@contoso.example', tenant: base[0].label }); };
  const P = clone(prev); P.notify = { lastDaily: new Date(T).toISOString().slice(0, 10) };
  // pierwszy przebieg z listą adresatów: tylko zapamiętanie, wiadomość o tenancie do administratora
  cfg(['a@x.example', 'b@x.example'], ['a@x.example']);
  const s1 = await N.notify(P, next, T, f);
  assert.equal(sent.length, 1, 'jedna wiadomość: konfiguracja'); assert.deepEqual(sent[0].to, ['a@x.example']); assert.match(sent[0].subject, /dodano tenant Tenant MP/); assert.ok(!sent[0].html.includes('Stan według źródeł'), 'wiadomość konfiguracyjna bez stanu usług');
  assert.equal(s1.rcp.length, 2); assert.ok(!JSON.stringify(s1).includes('x.example'), 'adres nie może trafić do stanu');
  // bez pola admins: nic nie wychodzi
  sent.length = 0; cfg(['a@x.example', 'b@x.example']); await N.notify(P, next, T, f); assert.equal(sent.length, 0, 'bez admins brak wiadomości konfiguracyjnej');
  // nowy adresat: powitanie do niego i wiadomość do administratora; drugi przebieg bez powtórki
  sent.length = 0; cfg(['a@x.example', 'b@x.example', 'nowy@y.example'], ['a@x.example']);
  const later = clone(next); later.generated = new Date(T + 300000).toISOString(); later.tenantLog = trackTenants(next, later, [...base, third], T + 300000).log; const N1 = clone(next); N1.notify = s1;
  const s2 = await N.notify(N1, later, T + 300000, f);
  assert.equal(sent.length, 2); const adm = sent.find((m) => m.to[0] === 'a@x.example'); const wel = sent.find((m) => m.to[0] === 'nowy@y.example');
  assert.ok(adm && /zmiana listy adresatów powiadomień \(dodano: 1, usunięto: 0\)/.test(adm.subject) && adm.html.includes('no…@y.example') && !adm.html.includes('nowy@y.example'));
  assert.ok(wel && wel.to.length === 1 && /pierwsza wiadomość/.test(wel.subject));
  assert.ok(!/href=|https?:|www\.|azureme\.pl|<a[\s>]|<img/i.test(wel.html), 'powitanie bez odnośników, obrazów i adresu portalu'); assert.ok(wel.html.includes('dopisał Cię') && wel.html.includes('Będziesz otrzymywać')); assert.ok(wel.html.includes('Witaj w AzureMe Pulse') && !wel.html.includes('Witaj w powiadomieniach') && wel.html.includes('Czym jest AzureMe Pulse') && (wel.html.match(/border-left:5px solid/g) || []).length === 3, 'powitanie: tytuł, opis portalu i trzy karty');
  if (process.env.MAIL_OUT) { writeFileSync(process.env.MAIL_OUT.replace('.html', '_adresaci.html'), adm.html); writeFileSync(process.env.MAIL_OUT.replace('.html', '_powitanie.html'), wel.html); }
  sent.length = 0; const L2 = clone(later); L2.notify = s2; const l3 = clone(later); l3.generated = new Date(T + 600000).toISOString(); await N.notify(L2, l3, T + 600000, f); assert.equal(sent.length, 0, 'bez powtórki');
  // usunięty adresat
  cfg(['a@x.example'], ['a@x.example']); await N.notify(L2, l3, T + 600000, f); assert.ok(sent.length === 1 && /dodano: 0, usunięto: 2/.test(sent[0].subject));
  // 9. Jedna wiadomość na adresata: nikt nie widzi cudzych adresów; powtórzony adres dostaje jedną wiadomość.
  { process.env.PULSE_SEND_PAUSE_MS = '0'; process.env.PULSE_RETRY_UNIT_MS = '0';
    const day = new Date(T).toISOString().slice(0, 10); const noon = Date.parse(day + 'T12:00:00Z');
    const D = () => { const d = clone(l3); d.notify = { lastDaily: '2000-01-01' }; return d; };
    const list = ['a@x.example', 'b@x.example', 'B@x.example', 'c@z.example'];
    sent.length = 0; cfg(list); const logs = []; const cl = console.log; console.log = (...a) => logs.push(a.join(' '));
    let st = await N.notify(D(), clone(l3), noon, f);
    assert.equal(sent.length, 3, 'trzy osobne wiadomości'); assert.ok(sent.every((m) => m.to.length === 1), 'jeden adres w polu Do');
    assert.deepEqual(sent.map((m) => m.to[0]).sort(), ['a@x.example', 'b@x.example', 'c@z.example']);
    assert.equal(new Set(sent.map((m) => m.subject)).size, 1, 'ten sam temat'); assert.equal(st.lastDaily, day);
    assert.ok(logs.some((l) => /osobnych wiadomości: 3 z 3/.test(l)) && !logs.join(' ').includes('.example'), 'dziennik bez adresów');
    // komunikat portalu (sprostowanie): raz do każdego adresata, tylko w swoim oknie czasu, bez odnośników
    { const W = Date.parse('2026-12-19T18:00:00Z'); const Dn = () => { const d = clone(l3); d.notify = { lastDaily: '2026-12-19' }; return d; };
      console.log = cl; sent.length = 0; const s9 = await N.notify(Dn(), clone(l3), W, f);
      assert.equal(sent.length, 3, 'sprostowanie do każdego adresata'); assert.ok(sent.every((m) => m.to.length === 1 && /Sprostowanie/.test(m.subject) && !/<a |href=|<img/.test(m.html) && /fałszywym alarmem/.test(m.html)));
      assert.ok(s9.notices && s9.notices['sprostowanie-2026-12-19-bgp'] > 0);
      sent.length = 0; const again = Dn(); again.notify = s9; await N.notify(again, clone(l3), W + 300000, f); assert.equal(sent.length, 0, 'sprostowanie nie wychodzi drugi raz');
      sent.length = 0; await N.notify(Dn(), clone(l3), Date.parse('2026-12-22T10:00:00Z'), f); assert.ok(!sent.some((m) => /Sprostowanie/.test(m.subject)), 'po terminie komunikat nie wychodzi');
      // próba nowego układu: tylko do administratorów, raz, z mapą jako obrazem osadzonym
      cfg(list, ['adm@x.example']); sent.length = 0; const s10 = await N.notify(Dn(), clone(l3), W, f); const smp = sent.filter((m) => /Próba nowego układu wiadomości/.test(m.subject));
      assert.equal(smp.length, 1, 'jedna próba układu'); assert.deepEqual(smp[0].to, ['adm@x.example']); assert.ok(s10.notices['proba-ukladu-2026-12-19'] > 0);
      assert.ok(smp[0].att.length >= 1 && smp[0].att.every((x) => x['@odata.type'] === '#microsoft.graph.fileAttachment' && x.isInline === true && x.contentType === 'image/png' && smp[0].html.includes(`cid:${x.contentId}`)), 'mapa jako załącznik osadzony');
      sent.length = 0; const ag = Dn(); ag.notify = s10; await N.notify(ag, clone(l3), W + 300000, f); assert.ok(!sent.some((m) => /Próba nowego układu/.test(m.subject)), 'próba nie wychodzi drugi raz'); cfg(list);
      const G = await import('../../probes/guard.mjs'); assert.deepEqual(G.lintMail(N.buildNotice(N.NOTICES[0], W), 0).filter((x) => x.id !== 'poczta-bez-liczb'), []);
      writeFileSync(process.env.MAIL_OUT_NOTICE || '/tmp/mail_notice.html', N.buildNotice(N.NOTICES[0], W).html);
      console.log = (...a) => logs.push(a.join(' ')); sent.length = 0; }
    // żądanie nie zawiera pól DW ani UDW
    let raw = null; const fr = async (url, o) => { if (String(url).includes('sendMail')) raw = JSON.parse(o.body); return f(url, o); }; globalThis.fetch = fr;
    await N.notify(D(), clone(l3), noon, fr); assert.ok(raw && !raw.message.ccRecipients && !raw.message.bccRecipients && raw.message.toRecipients.length === 1);
    // błąd dla jednego adresata nie zatrzymuje pozostałych; raport dobowy uznany za wysłany
    sent.length = 0; logs.length = 0; const f500 = async (url, o) => { if (String(url).includes('sendMail') && o.body.includes('b@x.example')) return { status: 500 }; return f(url, o); }; globalThis.fetch = f500;
    st = await N.notify(D(), clone(l3), noon, f500); assert.equal(sent.length, 2); assert.equal(st.lastDaily, day);
    assert.ok(logs.some((l) => /część wiadomości nie wyszła: 1 z 3 \(sendMail: HTTP 500\)/.test(l)) && logs.some((l) => /osobnych wiadomości: 2 z 3/.test(l)));
    // odpowiedź 429: jedno ponowienie
    sent.length = 0; let n429 = 0; const f429 = async (url, o) => { if (String(url).includes('sendMail') && o.body.includes('c@z.example') && !n429++) return { status: 429, headers: { get: () => '1' } }; return f(url, o); }; globalThis.fetch = f429;
    await N.notify(D(), clone(l3), noon, f429); assert.equal(sent.length, 3, 'ponowienie po 429'); assert.equal(n429, 2);
    // wszystkie wysyłki nieudane: błąd w dzienniku, raport nie jest oznaczony jako wysłany
    sent.length = 0; logs.length = 0; const f403 = async (url, o) => (String(url).includes('sendMail') ? { status: 403 } : f(url, o)); globalThis.fetch = f403;
    st = await N.notify(D(), clone(l3), noon, f403); assert.equal(st.lastDaily, '2000-01-01'); assert.ok(logs.some((l) => /błąd wysyłki: sendMail: HTTP 403/.test(l)));
    // długa lista: 40 adresów, 40 wiadomości
    sent.length = 0; globalThis.fetch = f; cfg(Array.from({ length: 40 }, (_, i) => `u${i}@x.example`)); await N.notify(D(), clone(l3), noon, f); assert.equal(sent.length, 40);
    console.log = cl; delete process.env.PULSE_SEND_PAUSE_MS; delete process.env.PULSE_RETRY_UNIT_MS; }
  for (const [k, v] of [['PULSE_NOTIFY', saved.n], ['PULSE_TENANTS', saved.t], ['ACTIONS_ID_TOKEN_REQUEST_URL', saved.u], ['ACTIONS_ID_TOKEN_REQUEST_TOKEN', saved.k]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  globalThis.fetch = saved.gf; }
assert.ok(snapRows({ cc: '', scope: '', data: '', mb: false, sc: null }).some((r) => r[1] === 'nie podano'));
// 9. Wiadomość konfiguracyjna nie używa zwrotów potocznych.
{ const ev = N.mailEvents(prev, next, {}, T).filter((e) => e.type === 'tenants'); const h = N.buildConfigMail(next, ev, T).html; for (const bad of ['>Było<', '>Jest<']) assert.ok(!h.includes(bad), bad); }
console.log('TENANT LIST TESTS PASSED');
