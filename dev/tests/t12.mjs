// Strona stanu Azure (usługi w regionach): odczyt tabeli, odstępstwa, dziennik zmian, wiadomość; rejestr i historia regionów.
// Uwaga: Microsoft nie pokazywał odstępstwa w dniu pisania testu, więc komórka z ostrzeżeniem jest zbudowana według wzoru komórek „Good” i legendy strony.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseStatus, readStatusTable, byRegion, byService, MIN_INTERVAL_MIN } from '../../probes/azstatus.mjs';
import { REGIONS, META, HIST, probeRegions } from '../../probes/regions.mjs';
import * as N from '../../probes/notify.mjs';

const cell = (label, icon) => `<td class="status-cell"> <span class="icon status-icon icon-palette05" data-label="${label}"><svg aria-hidden="true" role="presentation"> <use xlink:href="#${icon}"></use> </svg></span> <span class="hide-text">${label}</span> </td>`;
const ZN = { americas: 'am', europe: 'eu', asia: 'ap', 'middle-east-africa': 'mea' };
function page(bad = {}, zones = Object.keys(ZN).concat('azure-china', 'azure-government')) {
  let h = '<table data-zone-name="current-impact"><tbody><tr class="current-incident"><td class="bg-green"><span>There are currently no active events.</span></td></tr></tbody></table>';
  for (const z of zones) {
    const cols = z === 'azure-china' ? ['China East', 'China North'] : z === 'azure-government' ? ['US Gov Virginia'] : REGIONS.filter((r) => r[5] === ZN[z]).map((r) => r[1]);
    h += `<table data-zone-name="${z}" class="table status-table"><thead><tr class="status-table-head"><th><span>Products and services</span></th><th><span>*Non-Regional <span class="icon status-icon" title="x"><svg><defs></defs></svg></span></span></th>${cols.map((c) => `<th><span>${c}</span></th>`).join('')}</tr></thead><tbody><tr class="status-category"><td colspan="18">Compute</td></tr>`;
    for (let s = 0; s < 90; s++) { const name = s === 0 ? 'Virtual Machines' : s === 1 ? 'Storage Accounts' : `Service ${s}`;
      h += `<tr><td> ${name} </td>${cell('Good', 'svg-check')}${cols.map((c) => { const b = bad[`${c}|${name}`]; return b ? cell(b[0], b[1]) : s % 7 === 3 ? cell('Not available', 'svg-health-unknown') : cell('Good', 'svg-check'); }).join('')}</tr>`; }
    h += '</tbody></table>';
  }
  return h;
}
// 1. Strona bez odstępstw: odczyt poprawny, zero pozycji, regiony chińskie odczytane, strefa rządowa pominięta.
{ const r = parseStatus(page());
  assert.equal(r.ok, true); assert.equal(r.items.length, 0); assert.ok(r.cells > 3000 && r.services === 90); assert.deepEqual(r.cn, ['China East', 'China North']); assert.equal(r.regions, REGIONS.length + 2); }
// 2. Odstępstwa: poziom z ikony, polska nazwa stanu, identyfikator regionu, grupowanie od najpoważniejszego.
const bad = { 'West Europe|Virtual Machines': ['Warning', 'svg-health-warning'], 'West Europe|Storage Accounts': ['Information', 'svg-health-information'], 'East US|Virtual Machines': ['Critical', 'svg-health-error'], 'China East|Storage Accounts': ['Warning', 'svg-health-warning'] };
const dev = parseStatus(page(bad));
{ assert.equal(dev.ok, true); assert.equal(dev.items.length, 4);
  const we = dev.items.find((i) => i.region === 'West Europe' && i.service === 'Virtual Machines');
  assert.deepEqual([we.id, we.zone, we.level, we.label, we.cat], ['westeurope', 'eu', 'warn', 'Ostrzeżenie', 'Compute']);
  const g = byRegion(dev); assert.deepEqual(g.map((x) => [x.region, x.worst, x.items.length]), [['East US', 'crit', 1], ['China East', 'warn', 1], ['West Europe', 'warn', 2]]);
  assert.equal(g.find((x) => x.region === 'China East').id, ''); }
// 3. Strona w nieznanym układzie albo ucięta: brak odczytu, nigdy „w normie”.
{ for (const h of ['<html><body>Access denied</body></html>', page({}, ['americas', 'europe']), page().slice(0, 4000)]) { const r = parseStatus(h); assert.equal(r.ok, false); assert.ok(/nieznany układ/.test(r.error)); assert.equal(r.items.length, 0); } }
// 4. Odczyt: nie częściej niż co MIN_INTERVAL_MIN; błąd zachowuje ostatni dobry odczyt z oznaczeniem.
{ const T = Date.parse('2026-11-30T18:00:00Z'); let calls = 0;
  const f = (body, status = 200) => async () => { calls += 1; return { status, text: async () => body }; };
  const a = await readStatusTable(null, T, f(page(bad))); assert.equal(a.ok, true); assert.equal(a.fetched, '2026-11-30T18:00:00.000Z');
  const b = await readStatusTable(a, T + 5 * 60000, f(page())); assert.equal(b, a); assert.equal(calls, 1);
  const c = await readStatusTable(a, T + (MIN_INTERVAL_MIN + 1) * 60000, f('x', 503)); assert.equal(c.ok, true); assert.equal(c.items.length, 4); assert.equal(c.lastError, 'kod 503'); assert.ok(c.lastTry > a.fetched);
  const d = await readStatusTable(null, T, f('x', 403)); assert.equal(d.ok, false); assert.equal(d.error, 'kod 403');
  const e = await readStatusTable(c, T + 40 * 60000, f(page())); assert.equal(e.items.length, 0); assert.ok(!e.lastError); }
// 5. Dziennik zmian i wiadomość: nowy region z ostrzeżeniem wysyła wiadomość, sama informacja nie; powrót do normy trafia do dziennika.
const live = JSON.parse(readFileSync(new URL('./data/live21.json', import.meta.url), 'utf8'));
{ const T = Date.parse(live.generated) + 60000;
  const p = JSON.parse(JSON.stringify(live)); p.azstatus = { ...parseStatus(page()), fetched: live.generated };
  const n = JSON.parse(JSON.stringify(live)); n.azstatus = { ...dev, fetched: live.generated };
  const log = N.diffEvents(p, n).filter((e) => e.kind === 'Strona stanu Azure'); assert.equal(log.length, 3); assert.ok(log.some((e) => e.sev === 'crit' && /^East US: odstępstwo, usługi: 1/.test(e.title)));
  assert.ok(N.diffEvents(n, p).filter((e) => e.kind === 'Strona stanu Azure').every((e) => e.sev === 'ok' && /ponownie w normie/.test(e.title)));
  const state = {}; const ev = N.mailEvents(p, n, state, T).filter((e) => e.type === 'az-status');
  assert.deepEqual(ev.map((e) => [e.az.region, e.sev]), [['East US', 'crit'], ['China East', 'warn'], ['West Europe', 'warn']]);
  assert.equal(N.mailEvents(p, n, state, T + 60000).filter((e) => e.type === 'az-status').length, 0, 'ponowna wiadomość w czasie karencji');
  const info = JSON.parse(JSON.stringify(p)); info.azstatus = { ...parseStatus(page({ 'UK South|Service 5': ['Information', 'svg-health-information'] })), fetched: live.generated };
  assert.equal(N.mailEvents(p, info, {}, T).filter((e) => e.type === 'az-status').length, 0);
  const stale = JSON.parse(JSON.stringify(n)); stale.azstatus.lastError = 'kod 503'; assert.equal(N.mailEvents(p, stale, {}, T).filter((e) => e.type === 'az-status').length, 0);
  const we = ev.filter((e) => e.az.region === 'West Europe'); const m = N.buildMail(n, we, null, T);
  assert.match(m.subject, /^\[AzureMe Pulse\] Azure \[West Europe\]: odstępstwo według strony stanu, usługi: 2$/);
  assert.ok(m.html.includes('Azure: odstępstwo według strony stanu') && m.html.includes('Strona stanu Azure pokazuje usługi w stanie innym niż „w normie”.'));
  assert.ok(m.html.includes('Azure, region West Europe</div>') && m.html.includes('Strona stanu Azure pokazuje'));
  assert.ok(m.html.includes('Geografie Azure') && m.html.includes('Kraje (według położenia regionów)') && m.html.includes('Holandia') && m.attachments.length >= 1, 'region, kraj i mapa w wiadomości o odstępstwie');
  const src = m.html.slice(m.html.indexOf('Stan według źródeł')); assert.ok(/Regiony z odstępstwem: 3/.test(src) && /Usługi z odstępstwem: 2/.test(src));
  const okMail = N.buildMail(p, [], '2026-11-30', T).html; assert.ok(/wszystkie usługi w normie \(usługi: 90, regiony: \d+\)/.test(okMail));
  const none = JSON.parse(JSON.stringify(live)); delete none.azstatus; const nm = N.buildMail(none, [], '2026-11-30', T).html; assert.ok(/usługi w regionach<\/div><\/td><td[^>]*><span[^>]*>brak odczytu/.test(nm));
  if (process.env.MAIL_OUT) writeFileSync(process.env.MAIL_OUT, m.html); }
// 6. Rejestr regionów: każdy region ma strefy i parę; historia czasu odpowiedzi rośnie do HIST pozycji, błąd zapisuje 0.
{ for (const r of REGIONS) assert.ok(Array.isArray(META[r[0]]) && typeof META[r[0]][0] === 'number', r[0]);
  let st = null; for (let k = 0; k < HIST + 5; k++) st = await probeRegions(st, async (id) => (id === 'westeurope' && k === HIST + 4 ? { ok: false, code: 0, ms: 9 } : { ok: true, code: 200, ms: 40 + (k % 5) }));
  const we = st.list.find((r) => r.id === 'westeurope'); const pl = st.list.find((r) => r.id === 'polandcentral');
  assert.equal(we.h.length, HIST); assert.equal(we.h[HIST - 1], 0); assert.equal(pl.h.length, HIST); assert.ok(pl.h.every((v) => v >= 40));
  assert.deepEqual([we.az, we.pair, pl.az, pl.pair], [3, 'North Europe', 3, '']); }
// 10. Szeroki incydent (układ strony z 13-12-2026): usługa powtórzona na górze tabeli liczy się raz, znak ‡ przed nazwą regionu jest pomijany,
//     komunikat Microsoft jest odczytany; wiele regionów naraz to jedno zdarzenie i jedna wiadomość, a kolejne regiony nie wysyłają następnych.
{ const T = Date.parse(live.generated) + 60000; const regs = REGIONS.filter((r) => r[5] === 'eu').map((r) => r[1]).slice(0, 9).concat(REGIONS.filter((r) => r[5] === 'am').map((r) => r[1]).slice(0, 5));
  const mk = (list) => { const b = {}; list.forEach((r, k) => { b[`${r}|Storage Accounts`] = ['Warning', 'svg-health-warning']; if (k % 2 === 0) b[`${r}|Virtual Machines`] = ['Warning', 'svg-health-warning']; }); return b; };
  const wide = (list, inc) => { let h = page(mk(list));
    // powtórzenie wiersza usługi przed pierwszą kategorią oraz znak ‡ w nagłówku jednego regionu
    h = h.replace(/(<table data-zone-name="europe"[\s\S]*?<tbody[^>]*>)([\s\S]*?)(<\/tbody>)/, (all, a, rows, c) => { const dup = (rows.match(/<tr><td> Storage Accounts <\/td>[\s\S]*?<\/tr>/) || [''])[0]; return a + dup.replace('<tr>', '<tr class="">') + rows + c; });
    h = h.replace(`<th><span>${list[0]}</span></th>`, `<th><span><span class="superscript">‡</span> ${list[0]}</span></th>`);
    const blk = inc === false ? '' : `<span class="icon status-icon " data-label="Warning"></span><div class="row incidents incidents-alignment bg-yellow"><meta name="Tracking ID" content="AB1C-DE2" /> <p class="incident-semibold"> Azure Storage experiencing issues across multiple regions </p><p><p><strong>Impact Statement</strong>: Starting at 18:00 UTC, multiple Azure services are experiencing issues.</p><p><strong>Current Status</strong>: ${inc && inc.status ? inc.status : 'We are investigating.'}</p></p><p> This message was last updated at ${inc && inc.at ? inc.at : '19:43'} UTC on 13 December 2026 </p></div><div id="status-content">`;
    return blk + h; };
  const w = parseStatus(wide(regs));
  assert.equal(w.ok, true); assert.deepEqual(w.incidents.map((x) => [x.id, x.title, x.sev, x.updated]), [['AB1C-DE2', 'Azure Storage experiencing issues across multiple regions', 'warn', '2026-12-13T19:43:00.000Z']]); assert.ok(/^Impact Statement ?: Starting at 18:00 UTC/.test(w.incidents[0].text)); assert.equal(w.banner, w.incidents[0].title);
  assert.deepEqual(w.incidents[0].parts, [{ h: 'Impact Statement', t: 'Starting at 18:00 UTC, multiple Azure services are experiencing issues.' }, { h: 'Current Status', t: 'We are investigating.' }]); assert.ok(!/last updated/.test(w.incidents[0].text));
  assert.equal(w.items.filter((i) => i.service === 'Storage Accounts').length, regs.length, 'usługa liczona raz na region'); assert.equal(w.total, w.items.length);
  assert.ok(w.items.some((i) => i.region === regs[0] && i.id), 'region ze znakiem ‡ rozpoznany'); assert.ok(!w.items.some((i) => /‡/.test(i.region)));
  assert.deepEqual(byService(w).map((x) => [x.service, x.regions]), [['Storage Accounts', 14], ['Virtual Machines', 7]]);
  const st = (h) => { const x = JSON.parse(JSON.stringify(live)); x.azstatus = { ...parseStatus(h), fetched: live.generated }; return x; };
  const p = st(page()); const more = REGIONS.filter((r) => r[5] === 'ap').map((r) => r[1]).slice(0, 6);
  // 10a. Bez komunikatu Microsoft nad tabelą: jedno zdarzenie i jedna wiadomość o wielu regionach, kolejne regiony w czasie karencji bez wiadomości.
  { const n = st(wide(regs, false)); assert.equal(n.azstatus.incidents.length, 0);
    const de = N.diffEvents(p, n).filter((e) => e.kind === 'Strona stanu Azure'); assert.equal(de.length, 1, 'jeden wpis w dzienniku zmian'); assert.ok(/^Odstępstwo w wielu regionach: 14$/.test(de[0].title) && /Storage Accounts \(regiony: 14\)/.test(de[0].text));
    assert.deepEqual(N.diffEvents(n, p).filter((e) => e.kind === 'Strona stanu Azure').map((e) => e.title), ['Usługi ponownie w normie, regiony: 14']);
    const state = {}; const ev = N.mailEvents(p, n, state, T).filter((e) => e.type === 'az-status'); assert.equal(ev.length, 1, 'jedna wiadomość dla wielu regionów'); assert.equal(ev[0].azw.regions.length, 14);
    assert.equal(N.buildMail(n, ev, null, T).subject, '[AzureMe Pulse] Azure: odstępstwo w 14 regionach według strony stanu, usługi: 2');
    const n2 = st(wide(regs.concat(more), false)); assert.equal(N.mailEvents(n, n2, state, T + 20 * 60000).filter((e) => e.type === 'az-status').length, 0, 'kolejne regiony bez wiadomości');
    const one = st(wide(regs.concat(more, ['South Africa North']), false)); assert.equal(N.mailEvents(n2, one, state, T + 40 * 60000).filter((e) => e.type === 'az-status').length, 0);
    const two = st(wide(regs.concat(more, ['South Africa North', 'UAE North']), false)); const late = N.mailEvents(one, two, state, T + 200 * 60000).filter((e) => e.type === 'az-status'); assert.equal(late.length, 1); assert.equal(late[0].az.region, 'UAE North'); }
  // 10b. Z komunikatem Microsoft: wiadomość dotyczy incydentu (tytuł, identyfikator, opis), a regiony są jego zasięgiem.
  { const n = st(wide(regs)); const az = (l) => l.filter((e) => /Azure/.test(e.kind || '') || /^az-/.test(e.type || ''));
    const de = az(N.diffEvents(p, n)); assert.deepEqual(de.map((e) => [e.kind, e.title]), [['Incydent Azure', 'AB1C-DE2: Azure Storage experiencing issues across multiple regions']], 'jeden wpis: incydent, bez wpisów o regionach'); assert.ok(/^Starting at 18:00 UTC/.test(de[0].text));
    const state = {}; const ev = az(N.mailEvents(p, n, state, T)); assert.deepEqual(ev.map((e) => [e.type, e.azi.kind]), [['az-incident', 'new']]); assert.equal(ev[0].azi.regions.length, 14); assert.equal(ev[0].azi.services.length, 2);
    const mail = N.buildMail(n, ev, null, T);
    assert.equal(mail.subject, '[AzureMe Pulse] Nowy incydent Azure AB1C-DE2: Azure Storage experiencing issues across multiple regions');
    assert.ok(/Microsoft opublikował incydent na stronie stanu Azure\./.test(mail.html) && !/liczba zmian/.test(mail.html) && !/odstępstwo według strony stanu/.test(mail.html), 'ramka powodu mówi o incydencie');
    assert.ok(/Microsoft: Impact Statement<\/td>/.test(mail.html) && /Microsoft: Current Status<\/td>/.test(mail.html) && /We are investigating\./.test(mail.html) && />AB1C-DE2</.test(mail.html) && /13-12-2026 20:43/.test(mail.html), 'opis Microsoft w częściach, czas aktualizacji');
    assert.ok(/Storage Accounts<\/span><\/td><td[^>]*><span[^>]*>14</.test(mail.html) && /regiony: 14, usługi: 2/.test(mail.html) && /status\/history/.test(mail.html));
    assert.ok(mail.attachments.length === 2 && /Mapa: Europa/.test(mail.html) && /Mapa: Ameryki/.test(mail.html) && /Kraje \(według położenia regionów\)/.test(mail.html) && /Stany Zjednoczone/.test(mail.html) && /Regiony z odstępstwem/.test(mail.html), 'mapy geografii, kraje i tabela regionów');
    if (process.env.MAIL_OUT) writeFileSync(process.env.MAIL_OUT.replace(/\.html$/, '') + '-wide.html', mail.html);
    // kolejne regiony i regiony wracające do normy: bez wiadomości i bez wpisów o regionach
    const n2 = st(wide(regs.concat(more))); assert.equal(az(N.mailEvents(n, n2, state, T + 10 * 60000)).length, 0, 'kolejne regiony bez wiadomości'); assert.equal(az(N.diffEvents(n, n2)).length, 0);
    const n3 = st(wide(regs.slice(0, 5))); assert.equal(az(N.mailEvents(n2, n3, state, T + 15 * 60000)).length, 0); assert.equal(az(N.diffEvents(n2, n3)).length, 0, 'regiony wracające do normy w czasie incydentu bez wpisów');
    // aktualizacja Microsoft: przed upływem odstępu bez wiadomości, po nim jedna z nową treścią
    const u1 = st(wide(regs, { at: '20:10', status: 'Mitigation is in progress.' })); assert.equal(az(N.mailEvents(n3, u1, state, T + 20 * 60000)).length, 0, 'aktualizacja przed upływem odstępu');
    assert.deepEqual(az(N.diffEvents(n3, u1)).map((e) => e.kind), ['Incydent Azure, aktualizacja Microsoft']);
    const up = az(N.mailEvents(u1, u1, state, T + 31 * 60000)); assert.deepEqual(up.map((e) => e.azi.kind), ['update']); assert.equal(up[0].azi.lastMailMin, 31);
    const um = N.buildMail(u1, up, null, T + 31 * 60000); assert.equal(um.subject, '[AzureMe Pulse] Aktualizacja incydentu Azure AB1C-DE2: Azure Storage experiencing issues across multiple regions'); assert.ok(/Microsoft zaktualizował opis incydentu/.test(um.html) && /Mitigation is in progress\./.test(um.html) && /Poprzednia wiadomość o tym incydencie/.test(um.html));
    assert.equal(az(N.mailEvents(u1, u1, state, T + 70 * 60000)).length, 0, 'bez zmiany treści bez wiadomości');
    // zdjęcie incydentu: jeden odczyt bez komunikatu to za mało, drugi wysyła wiadomość; potem pojedyncze regiony przez czas karencji bez wiadomości
    const g1 = st(wide(regs.slice(0, 4), false)); assert.equal(az(N.mailEvents(u1, g1, state, T + 80 * 60000)).length, 0, 'pierwszy odczyt bez komunikatu');
    const cl = az(N.mailEvents(g1, g1, state, T + 95 * 60000)); assert.deepEqual(cl.map((e) => [e.azi.kind, e.sev]), [['closed', 'ok']]); assert.equal(cl[0].azi.durationMin, 95);
    const cm = N.buildMail(g1, cl, null, T + 95 * 60000); assert.equal(cm.subject, '[AzureMe Pulse] Incydent Azure zdjęty ze strony stanu AB1C-DE2: Azure Storage experiencing issues across multiple regions');
    assert.ok(/Microsoft zdjął incydent ze strony stanu Azure\./.test(cm.html) && /1 godz\. 35 min/.test(cm.html) && /Ostatni komunikat Microsoft/.test(cm.html) && /Post Incident Review/.test(cm.html));
    if (process.env.MAIL_OUT) writeFileSync(process.env.MAIL_OUT.replace(/\.html$/, '') + '-closed.html', cm.html);
    assert.deepEqual(az(N.diffEvents(u1, g1)).map((e) => e.title), ['AB1C-DE2: Microsoft zdjął incydent ze strony stanu']);
    const g2 = st(wide(regs.slice(0, 4).concat(['UAE North']), false)); assert.equal(az(N.mailEvents(g1, g2, state, T + 120 * 60000)).length, 0, 'region po zdjęciu incydentu, w czasie karencji');
    assert.ok(!state.azinc && state.azIncEnd !== undefined); }
}
console.log('AZURE STATUS TABLE TESTS PASSED');
