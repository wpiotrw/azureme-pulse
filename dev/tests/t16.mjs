// Strażnik: reguły wykrywające błędy portalu w danych przebiegu i w zbudowanej wiadomości.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkData, lintMail, runGuard, LIMITS } from '../../probes/guard.mjs';
import * as N from '../../probes/notify.mjs';

const live = JSON.parse(readFileSync(new URL('./data/live30.json', import.meta.url), 'utf8'));
const T = Date.parse(live.generated) + 60000;
const base = () => { const d = JSON.parse(JSON.stringify(live)); for (const o of [d.public, d.azure, d.azureHealth, d.regions, d.signals?.bgp, d.signals?.atlas]) if (o && o.fetched) o.fetched = live.generated; return d; };
const ids = (d, p = {}) => checkData(p, d, T).map((x) => x.id);

// 1. Dane poprawne: bez uwag.
assert.deepEqual(ids(base()), []);
assert.deepEqual(runGuard({}, base(), T), { at: new Date(T).toISOString(), items: [] });

// 2. Sytuacja z 13-12-2026: powtórzona usługa, znak ‡ w nazwie regionu, lista ucięta, seria identycznych zdarzeń.
{ const d = base(); const it = (region, service) => ({ zone: 'eu', region, id: '', service, cat: '', level: 'warn', label: 'Ostrzeżenie', raw: 'Warning' });
  d.azstatus = { ok: true, fetched: live.generated, total: 412, items: [it('West Europe', 'Storage Accounts'), it('West Europe', 'Storage Accounts'), it('‡ Sweden South', 'Storage Accounts')] };
  d.events = Array.from({ length: 60 }, () => ({ t: d.generated, sev: 'warn', kind: 'Strona stanu Azure', title: 'Non-Regional: odstępstwo, usługi: 1', text: '' })).concat(d.events || []);
  const got = ids(d); for (const id of ['azstatus-powtorzenia', 'azstatus-nazwy', 'azstatus-limit', 'zdarzenia-seria', 'zdarzenia-powtorzenia']) assert.ok(got.includes(id), id); }

// 3. Dane publiczne z pełnym identyfikatorem albo adresem: poziom krytyczny, a opis nie powtarza wartości.
{ const d = base(); d.health[0].label = 'Tenant 8c6eb1d0-1111-2222-3333-444455556666'; d.events.unshift({ t: '2026-01-01T00:00:00Z', sev: 'info', kind: 'x', title: 'jan.kowalski@example.org', text: '' });
  const g = checkData({}, d, T).find((x) => x.id === 'dane-identyfikatory'); assert.ok(g && g.sev === 'crit'); assert.ok(!/8c6eb1d0|kowalski/.test(JSON.stringify(checkData({}, d, T))), 'opis bez wartości');
  const ok = base(); ok.services[0].what = 'adres pulse@outlook.com w opisie sondy'; assert.ok(!ids(ok).includes('dane-identyfikatory')); }

// 4. Pozostałe reguły danych.
{ let d = base(); delete d.regions; assert.ok(ids(d).includes('dane-struktura'));
  d = base(); d.events.unshift({ t: '2026-01-01T00:00:00Z', sev: 'info', kind: 'x', title: 'wynik undefined', text: 'NaN ms' }); assert.ok(ids(d).includes('dane-tekst'));
  d = base(); d.public.fetched = new Date(T - (LIMITS.staleSourceMin + 5) * 60000).toISOString(); assert.ok(ids(d).includes('zrodla-nieczytane'));
  d = base(); d.azstatus = { ...d.azstatus, lastError: 'kod 503', fetched: new Date(T - 200 * 60000).toISOString() }; assert.ok(ids(d).includes('azstatus-brak-odczytu'));
  d = base(); d.azstatus = { ...d.azstatus, lastError: 'kod 503', fetched: new Date(T - 20 * 60000).toISOString() }; assert.ok(!ids(d).includes('azstatus-brak-odczytu'));
  d = base(); d.services.forEach((s) => { s.last = { ...(s.last || {}), ok: false }; }); assert.ok(ids(d).includes('sondy-wszystkie'));
  d = base(); d.health.forEach((t) => { t.ok = false; }); assert.ok(!ids(d, base()).includes('tenanty-brak-odczytu')); assert.ok(ids(d, d).includes('tenanty-brak-odczytu'));
  d = base(); d.notify = { ...(d.notify || {}), sendError: 'HTTP 403' }; assert.ok(ids(d).includes('poczta-blad'));
  d = base(); d.notify = { ...(d.notify || {}), guard: [{ id: 'poczta-temat', sev: 'warn', text: 'x' }] }; assert.ok(ids(d).includes('poczta-temat'));
  d = base(); d.visits = { days: [], countries: [], err: 'HTTP 401', tried: new Date(T).toISOString(), errSince: new Date(T - 1500 * 60000).toISOString() }; assert.ok(ids(d).includes('odwiedziny-brak-odczytu'));
  d = base(); d.visits = { days: [], countries: [], err: 'HTTP 404 (dni)', tried: new Date(T).toISOString(), errSince: new Date(T - 5 * 60000).toISOString() }; assert.ok(!ids(d).includes('odwiedziny-brak-odczytu'), 'pierwszy błąd nie zakłada zgłoszenia');
  d = base(); d.visits = { at: new Date(T - 90 * 60000).toISOString(), days: [], countries: [], err: 'HTTP 500' }; assert.ok(!ids(d).includes('odwiedziny-brak-odczytu'));
  d = base(); d.visits = { at: new Date(T - 30 * 60000).toISOString(), days: [['2026-12-13', 5]], total: 5, countries: [{ cc: 'PL', name: 'Poland', n: 5, w: 5, p: 0 }], countriesAll: 1, rest: 0 }; assert.deepEqual(ids(d), ids(base()));
  d = base(); d.samples = null; const r = runGuard({}, d, T); assert.ok(r.items.length >= 1); }

// 5. Wiadomość: raport z danych testowych przechodzi; wiadomość z 13-12-2026 nie.
{ const m = N.buildMail(base(), [], '2026-12-13', T); assert.deepEqual(lintMail(m, 0), []);
  const bad = { subject: '[AzureMe Pulse] Azure [‡ Qatar Central]: odstępstwo według strony stanu, usługi: 2 (+59)', html: `<div>${'treść '.repeat(80)}<p>Usługi z odstępstwem</p><p>Storage Accounts (Ostrzeżenie), Storage Accounts (Ostrzeżenie)</p></div>` };
  assert.deepEqual(lintMail(bad, 60).map((x) => x.id), ['poczta-temat', 'poczta-liczba-zmian', 'poczta-powtorzenia']);
  assert.ok(lintMail({ subject: 'x', html: `<p>${'a '.repeat(200)} wynik undefined, kontakt jan.kowalski@example.org</p>` }, 1).map((x) => x.id).join(',') === 'poczta-tekst,poczta-identyfikatory');
  assert.deepEqual(lintMail({ subject: '', html: '<p>krótko</p>' }, 0).map((x) => x.id), ['poczta-pusta']);
  assert.ok(lintMail({ subject: 'x', html: 'y'.repeat(LIMITS.mailBytes + 10) }, 0).some((x) => x.id === 'poczta-rozmiar')); }

// Sygnał sprzeczny z liczbami (zdarzenie z 19-12-2026: RIPEstat podał 0 prefiksów przy 325 z 325 kolektorów) i wiadomość bez liczb.
{
  const hist = []; for (let k = 0; k < 20; k += 1) hist.push([1000 + k * 15, 1260, 100]);
  const mk = (bgp) => { const d = base(); d.signals = { ...(d.signals || {}), bgp }; return ids(d); };
  assert.ok(mk({ ok: true, v4: { seen: 325, total: 325, prefixes: 0 }, hist: hist.concat([[1300, 0, 100]]), state: 'crit' }).includes('sygnal-sprzeczny'), 'zero prefiksów przy pełnej widoczności');
  assert.ok(mk({ ok: true, v4: { seen: 325, total: 325, prefixes: 0 }, hist: hist.concat([[1300, 0, 100]]), state: 'crit' }).includes('sygnal-historia'));
  assert.ok(mk({ ok: true, v4: { seen: 325, total: 325, prefixes: 1255 }, hist, state: 'crit' }).includes('sygnal-sprzeczny'), 'ocena bez pokrycia w liczbach');
  assert.ok(!mk({ ok: true, v4: { seen: 325, total: 325, prefixes: 400 }, hist, state: 'crit' }).some((x) => x.startsWith('sygnal-')), 'prawdziwy spadek prefiksów');
  assert.ok(!mk({ ok: true, v4: { seen: 40, total: 325, prefixes: 0 }, hist, state: 'crit' }).some((x) => x.startsWith('sygnal-')), 'prawdziwa utrata widoczności');
  assert.ok(!mk({ ok: true, v4: { seen: 325, total: 325, prefixes: null }, pfxMissing: true, hist, state: 'ok' }).some((x) => x.startsWith('sygnal-')), 'brak wartości obsłużony przez sondę');
  const filler = 'Treść wiadomości o stanie usług. '.repeat(12);
  assert.deepEqual(lintMail({ subject: 'x', html: `<p>Sygnał zewnętrzny: duże odchylenie. ${filler}</p>` }, 1).map((x) => x.id), ['poczta-bez-liczb']);
  // Region i kraje w wiadomości o zdarzeniu, mapa w raporcie dobowym, obraz osadzony bez załącznika.
  assert.deepEqual(lintMail({ subject: 'x', html: `<p>Stan według źródeł w chwili wysyłki. ${filler}</p>` }, 1).map((x) => x.id), ['poczta-bez-regionu']);
  assert.deepEqual(lintMail({ subject: 'x', html: `<p>Region według Microsoft: Europa. Stan według źródeł w chwili wysyłki. ${filler}</p>` }, 1), []);
  assert.deepEqual(lintMail({ subject: 'x', html: `<p>Stan według źródeł w chwili raportu. ${filler}</p>` }, 0).map((x) => x.id), ['poczta-bez-mapy']);
  assert.deepEqual(lintMail({ subject: 'x', html: `<p>Stan według źródeł w chwili raportu. Mapa stanu. <img src="cid:mapa-1"> ${filler}</p>`, attachments: [{ contentId: 'mapa-1' }] }, 0), []);
  assert.deepEqual(lintMail({ subject: 'x', html: `<p>Region według Microsoft. Stan według źródeł w chwili wysyłki. <img src="cid:mapa-2"> ${filler}</p>`, attachments: [] }, 1).map((x) => x.id), ['poczta-obraz']);
  assert.deepEqual(lintMail({ subject: 'x', html: `<p>Sygnał zewnętrzny: duże odchylenie. Stan obecny 1. Stan zwykły 2. Reguła. Gdzie w portalu. ${filler}</p>` }, 1), []);
}
console.log('GUARD TESTS PASSED');
