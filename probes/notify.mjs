// AzureMe Pulse: e-mail notifications and a daily report.
// An e-mail is sent only for: a new Microsoft incident, a Microsoft update of an open incident, a closed incident,
// an outage detected by the portal's own HTTP probes (and its end), a large deviation of an external signal,
// and once a day the daily report. Everything else is visible in the portal's change log only.
// Configuration: env PULSE_NOTIFY = JSON { "to": ["address"], "tenant": "<label from PULSE_TENANTS>", "from": "<sender mailbox UPN>" }.
// Sending: Microsoft Graph sendMail with the same federated application (application permission Mail.Send in the sender's tenant).
// Addresses live only in the Actions secret; they are never written to the repository or to the public data file.
import { createHmac } from 'node:crypto';
import { snapRows, FIELD, fieldText } from './tenantcfg.mjs';
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
import { githubOidcToken, graphToken } from './health.mjs';
import { geoText } from './geo.mjs';
import { byRegion, byService } from './azstatus.mjs';
import { lintMail } from './guard.mjs';
import { reach as tenantReach } from './tenantloc.mjs';

const SITE = 'https://pulse.azureme.pl/';
const DAILY_HOUR_UTC = 6;
const OK_STATUS = new Set(['serviceOperational', 'serviceRestored', 'postIncidentReviewPublished', 'falsePositive', 'resolved', 'mitigated', 'mitigatedExternal', 'resolvedExternal']);
const RANK = { ok: 0, warn: 1, crit: 2 };
const WORD = { ok: 'w dobrej kondycji', warn: 'obniżenie wydajności', crit: 'przerwa w świadczeniu usługi' };

export const statusClass = (s) => (OK_STATUS.has(s) ? 'ok' : s === 'serviceInterruption' ? 'crit' : 'warn');
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// A probe counts as down only after two consecutive failed samples.
function isDown(st, id) {
  const s = (st.samples || []).slice(-2).map((x) => x.r?.[id]).filter(Boolean);
  return s.length === 2 && !s[0][0] && !s[1][0];
}
function healthMap(st) {
  const m = new Map();
  for (const h of st.health || []) {
    if (!h.ok) continue;
    for (const s of h.services || []) {
      const c = statusClass(s.status);
      if (!m.has(s.name) || RANK[c] > RANK[m.get(s.name)]) m.set(s.name, c);
    }
  }
  return m;
}
function openIssues(st) {
  const m = new Map();
  for (const h of st.health || []) if (h.ok) for (const i of h.issues || []) if (!i.resolved) m.set(i.id, i);
  return m;
}
function allIssues(st) {
  const m = new Map();
  for (const h of st.health || []) if (h.ok) for (const i of h.issues || []) m.set(i.id, i);
  return m;
}

export function diffEvents(prev, next) {
  const ev = [];
  const names = new Map((next.services || []).map((s) => [s.id, s]));
  for (const [id, s] of names) {
    const was = isDown(prev, id);
    const now = isDown(next, id);
    if (now && !was) ev.push({ sev: 'crit', kind: 'Sonda HTTP', title: `${s.name}: brak poprawnej odpowiedzi`, text: `${s.what}. Dwa kolejne pomiary nieudane, ostatni kod: ${s.last?.code || 'brak odpowiedzi'}.` });
    if (!now && was && s.last?.ok) ev.push({ sev: 'ok', kind: 'Sonda HTTP', title: `${s.name}: odpowiedź przywrócona`, text: `${s.what}. Ostatni pomiar poprawny, ${s.last.ms} ms.` });
  }
  const hadHealth = (prev.health || []).some((h) => h.ok);
  if (hadHealth) {
    const a = healthMap(prev);
    const b = healthMap(next);
    for (const [name, c] of b) {
      const p = a.get(name);
      if (p && p !== c) ev.push({ sev: c, kind: 'Service health', title: `${name}: ${WORD[c]}`, text: `Zmiana stanu deklarowanego przez Microsoft: ${WORD[p]} → ${WORD[c]}.` });
    }
    const pa = allIssues(prev);
    const po = openIssues(prev);
    const no = openIssues(next);
    const na = allIssues(next);
    const wasGone = new Set((prev.withdrawn || []).map((w) => w.id));
    for (const [id, i] of no) { const p = po.get(id); if (p && isIncident(p) !== isIncident(i)) ev.push({ sev: isIncident(i) ? 'crit' : 'ok', kind: 'Zmiana klasyfikacji', title: `${id}: ${i.title}`, text: isIncident(i) ? 'Microsoft zmienił klasyfikację zgłoszenia z porady na incydent.' : 'Microsoft zmienił klasyfikację zgłoszenia z incydentu na poradę.' }); }
    for (const [id, i] of no) if (!pa.has(id)) ev.push({ sev: statusClass(i.status) === 'crit' ? 'crit' : 'warn', kind: wasGone.has(id) ? 'Zgłoszenie przywrócone' : 'Nowe zgłoszenie', title: `${id}: ${i.title}`, text: `${i.service || ''}${i.current ? `. ${i.current}` : ''}` });
    for (const [id, i] of po) if (na.has(id) && na.get(id).resolved) ev.push({ sev: 'ok', kind: 'Zgłoszenie zamknięte', title: `${id}: ${i.title}`, text: `${i.service || ''}${isFalse(na.get(id)) ? `${i.service ? '. ' : ''}Microsoft zamknął zgłoszenie jako fałszywy alarm.` : ''}` });
    if ((next.health || []).length && (next.health || []).every((h) => h.ok && !h.lastError)) for (const [id, i] of po) if (!na.has(id)) ev.push({ sev: 'ok', kind: 'Zgłoszenie wycofane', title: `${id}: ${i.title}`, text: 'Microsoft usunął zgłoszenie z Service health bez wpisu o zamknięciu.' });
    const chk = (st) => new Map((st.health || []).filter((h) => h.ok).flatMap((h) => (h.checks || []).map((c) => [`${h.label}|${c.id}`, { ...c, label: h.label }])));
    const ca = chk(prev);
    for (const [k, c] of chk(next)) {
      const p = ca.get(k);
      if (!p) continue;
      if (p.state === 'ok' && c.state === 'fail') ev.push({ sev: 'crit', kind: 'Odczyt przez Graph', title: `${c.service}: sprawdzenie nieudane`, text: `${c.label}: ${c.name}, kod ${c.code || 'brak odpowiedzi'}.` });
      if (p.state === 'fail' && c.state === 'ok') ev.push({ sev: 'ok', kind: 'Odczyt przez Graph', title: `${c.service}: sprawdzenie ponownie poprawne`, text: `${c.label}: ${c.name}, ${c.ms} ms.` });
    }
  }
  if (prev.regions?.list && next.regions?.list) {
    const was = new Map(prev.regions.list.map((r) => [r.id, r.fails || 0]));
    for (const r of next.regions.list) {
      const p = was.get(r.id);
      if (p === undefined) continue;
      if (r.fails === 2) ev.push({ sev: 'crit', kind: 'Region Azure', title: `${r.name} (${r.city}): brak odpowiedzi`, text: `Regionalny punkt końcowy Azure Resource Manager nie odpowiedział poprawnie w dwóch kolejnych pomiarach, ostatni kod: ${r.code || 'brak odpowiedzi'}.` });
      if (r.ok && p >= 2) ev.push({ sev: 'ok', kind: 'Region Azure', title: `${r.name} (${r.city}): odpowiedź przywrócona`, text: `Ostatni pomiar poprawny, ${r.ms} ms.` });
    }
  }
  if (prev.azure?.ok && next.azure?.ok) {
    const seen = new Set(prev.azure.items.map((i) => i.link || i.title));
    for (const i of next.azure.items) if (!seen.has(i.link || i.title)) ev.push({ sev: 'warn', kind: 'Azure Status', title: i.title, text: i.summary });
  }
  // Azure status page, services by region: a region that gains or loses deviations.
  // Azure status page, incident published by Microsoft: one entry for a new incident, for Microsoft's update and for its removal.
  const azIncP = prev.azstatus?.ok ? prev.azstatus.incidents || [] : []; const azIncN = next.azstatus?.ok && !next.azstatus.lastError ? next.azstatus.incidents || [] : null;
  if (prev.azstatus?.ok && azIncN) {
    const key = (i) => i.id || i.title; const first = (i) => cut(((i.parts || [])[0] || {}).t || i.text || '', 300);
    for (const i of azIncN) { const o = azIncP.find((x) => key(x) === key(i));
      if (!o) ev.push({ sev: i.sev === 'crit' ? 'crit' : 'warn', kind: 'Incydent Azure', title: `${i.id ? `${i.id}: ` : ''}${i.title}`, text: first(i) });
      else if ((i.updated || i.text) !== (o.updated || o.text)) ev.push({ sev: 'info', kind: 'Incydent Azure, aktualizacja Microsoft', title: `${i.id ? `${i.id}: ` : ''}${i.title}`, text: cut(((i.parts || []).slice(-1)[0] || {}).t || i.text || '', 300) }); }
    for (const o of azIncP) if (!azIncN.some((x) => key(x) === key(o))) ev.push({ sev: 'ok', kind: 'Incydent Azure', title: `${o.id ? `${o.id}: ` : ''}Microsoft zdjął incydent ze strony stanu`, text: o.title });
  }
  // While Microsoft shows an incident, single regions are part of it and get no entries of their own.
  if (prev.azstatus?.ok && next.azstatus?.ok && !next.azstatus.lastError && !azIncP.length && !(azIncN || []).length) {
    const was = new Map(byRegion(prev.azstatus).map((g) => [`${g.zone}|${g.region}`, g]));
    const now = byRegion(next.azstatus);
    const gained = now.filter((g) => !was.has(`${g.zone}|${g.region}`)); const lost = [...was].filter(([k]) => !now.some((x) => `${x.zone}|${x.region}` === k)).map(([, g]) => g);
    // More than three regions in one reading is one event (a broad incident), not one event per region.
    if (gained.length > AZ_WIDE) { const sv = byService(next.azstatus, new Set(gained.map((g) => `${g.zone}|${g.region}`))); const inc = (next.azstatus.incidents || [])[0];
      ev.push({ sev: gained.some((g) => g.worst === 'crit') ? 'crit' : 'warn', kind: 'Strona stanu Azure', title: `Odstępstwo w wielu regionach: ${gained.length}${inc ? ` – ${inc.title}` : ''}`, text: sv.slice(0, 8).map((x) => `${x.service} (regiony: ${x.regions})`).join(', ') });
    } else for (const g of gained) ev.push({ sev: g.worst === 'crit' ? 'crit' : 'warn', kind: 'Strona stanu Azure', title: `${g.region}: odstępstwo, usługi: ${g.items.length}`, text: g.items.slice(0, 6).map((i) => `${i.service} (${i.label})`).join(', ') });
    if (lost.length > AZ_WIDE) ev.push({ sev: 'ok', kind: 'Strona stanu Azure', title: `Usługi ponownie w normie, regiony: ${lost.length}`, text: '' });
    else for (const g of lost) ev.push({ sev: 'ok', kind: 'Strona stanu Azure', title: `${g.region}: usługi ponownie w normie`, text: '' });
  }
  return ev;
}

export function dailyDue(prev, now = Date.now()) {
  const d = new Date(now);
  const day = d.toISOString().slice(0, 10);
  return d.getUTCHours() >= DAILY_HOUR_UTC && prev.notify?.lastDaily !== day ? day : null;
}

function fdt(iso) {
  const x = new Date(iso);
  if (Number.isNaN(x.getTime())) return 'brak danych';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(x.getUTCDate())}-${p(x.getUTCMonth() + 1)}-${x.getUTCFullYear()} ${p(x.getUTCHours())}:${p(x.getUTCMinutes())} UTC`;
}

// Per-service metrics from the stored samples (last 24 h): availability, median response time, current state.
export function metrics(st, now = Date.now()) {
  const from = Math.floor(now / 60000) - 1440;
  const groups = new Map();
  for (const s of st.services || []) {
    const g = groups.get(s.name) || { name: s.name, ok: 0, total: 0, ms: [], down: 0, probes: 0 };
    g.probes += 1;
    if (!s.last?.ok) g.down += 1;
    for (const x of st.samples || []) {
      const v = x.r?.[s.id];
      if (!v || x.t < from) continue;
      g.total += 1;
      if (v[0]) { g.ok += 1; g.ms.push(v[1]); }
    }
    groups.set(s.name, g);
  }
  return [...groups.values()].map((g) => {
    g.ms.sort((a, b) => a - b);
    return { name: g.name, probes: g.probes, down: g.down, avail: g.total ? (g.ok / g.total) * 100 : null, median: g.ms.length ? g.ms[Math.floor(g.ms.length / 2)] : null, samples: g.total };
  });
}

const COL = { ok: '#15803d', warn: '#b45309', crit: '#b91c1c', info: '#1d4ed8', mute: '#64748b', att: '#6d28d9' };
const BG = { ok: '#ecfdf3', warn: '#fff7e6', crit: '#fef0f0', info: '#eef4ff', att: '#f1ecfe' };
const ATT_NAME = 'Utrudnienie w działaniu usługi';
const HST = { serviceOperational: 'W dobrej kondycji', investigating: 'Badanie', restoringService: 'Przywracanie usługi', verifyingService: 'Weryfikacja przywrócenia usługi', serviceRestored: 'Usługa została przywrócona', postIncidentReviewPublished: 'Opublikowany raport po zdarzeniu', serviceDegradation: 'Obniżenie wydajności usługi', serviceInterruption: 'Przerwa w świadczeniu usługi', extendedRecovery: 'Przedłużone odzyskiwanie usługi', falsePositive: 'Fałszywy alarm (false positive)', investigationSuspended: 'Wstrzymano badanie problemu', resolved: 'Problem rozwiązany', mitigated: 'Skutki problemu ograniczone', resolvedExternal: 'Problem rozwiązany przez dostawcę zewnętrznego', mitigatedExternal: 'Skutki ograniczone przez dostawcę zewnętrznego', confirmed: 'Problem potwierdzony', reported: 'Problem zgłoszony' };
const LINK = {
  portal: SITE,
  issues: `${SITE}#/incydenty`,
  analysis: `${SITE}#/model`,
  services: `${SITE}#/uslugi`,
  probes: `${SITE}#/pomiary`,
  messages: `${SITE}#/microsoft`,
  admin: (id) => `https://admin.microsoft.com/Adminportal/Home#/servicehealth/:/alerts/${encodeURIComponent(id)}`,
  mc: (id) => `https://admin.microsoft.com/Adminportal/Home#/MessageCenter/:/messages/${encodeURIComponent(id)}`,
  adminHealth: 'https://admin.microsoft.com/Adminportal/Home#/servicehealth',
  m365: 'https://status.cloud.microsoft',
  azure: 'https://azure.status.microsoft/status',
  azureHistory: 'https://azure.status.microsoft/status/history/',
};
// Numbers behind a probe or signal message: what is measured now and what the value usually is. Used by the "Powód powiadomienia" frame.
const med = (a) => { if (!a.length) return 0; const x = a.slice().sort((p, q) => p - q); return x[Math.floor(x.length / 2)]; };
const plNum = (n) => String(n).replace('.', ',');
export function probeFacts(e) {
  const p = e.probe || {}; const sm = (e.samples || []).map((x) => x.r?.[p.id]).filter(Boolean);
  const okS = sm.filter((x) => x[0]); const last = p.last || {};
  const codes = [...new Set(okS.map((x) => x[2]))].join(', ');
  const normal = okS.length
    ? [['Kod odpowiedzi', codes || String(p.expect || '')], ['Czas odpowiedzi', `${med(okS.map((x) => x[1]))} ms (mediana z ${okS.length} poprawnych pomiarów z ostatniej doby)`], ['Poprawne pomiary', `${okS.length} z ${sm.length}`]]
    : [['Oczekiwany kod odpowiedzi', String(p.expect || 'brak danych')], ['Historia', 'brak poprawnych pomiarów w ostatniej dobie']];
  if (e.type === 'probe-down') return {
    lead: `Sonda „${p.name}” nie otrzymała poprawnej odpowiedzi w dwóch kolejnych pomiarach (${last.code ? `ostatni kod odpowiedzi: ${last.code}` : 'brak odpowiedzi serwera'}).`,
    now: [['Wynik', 'dwa kolejne nieudane pomiary'], ['Kod odpowiedzi', last.code ? String(last.code) : 'brak odpowiedzi'], ...(last.err ? [['Błąd', String(last.err).slice(0, 120)]] : []), ...(last.ms ? [['Czas do błędu', `${last.ms} ms`]] : [])],
    normal,
  };
  return { lead: `Sonda „${p.name}” ponownie otrzymuje poprawną odpowiedź (kod ${last.code || '?'}, ${last.ms || '?'} ms).`, now: [['Wynik', 'ostatni pomiar poprawny'], ['Kod odpowiedzi', String(last.code || '')], ['Czas odpowiedzi', `${last.ms} ms`]], normal };
}
export function signalFacts(e) {
  const s = e.signal || {}; const k = e.key || (s.msm ? 'atlas' : s.v4 ? 'bgp' : 'radar');
  const conf = ' Odchylenie potwierdzone w dwóch kolejnych odczytach źródła.';
  if (k === 'bgp') {
    const h = (s.hist || []).filter((x) => x[1] > 0); const base = med(h.map((x) => x[1])); const bv = med(h.map((x) => x[2]));
    const v = s.v4 || {}; const vis = v.total ? Math.round((v.seen / v.total) * 1000) / 10 : 0; const pf = typeof v.prefixes === 'number' ? v.prefixes : null;
    const byVis = v.total && v.seen / v.total < 0.5;
    return {
      lead: (byVis ? `Sieć Microsoft (AS8075) widzi ${v.seen} z ${v.total} kolektorów tras (${plNum(vis)}%), zwykle ${plNum(bv)}%.`
        : `Sieć Microsoft (AS8075) rozgłasza ${pf ?? 'nieznaną liczbę'} prefiksów IPv4, zwykle ${base}${base && pf !== null ? ` (${Math.round((pf / base) * 100)}% zwykłej wartości)` : ''}.`) + conf,
      now: [['Rozgłaszane prefiksy IPv4', pf === null ? 'źródło nie podało wartości' : String(pf)], ['Kolektory tras widzące sieć', `${v.seen} z ${v.total} (${plNum(vis)}%)`]],
      normal: h.length ? [['Rozgłaszane prefiksy IPv4', `${base} (mediana z ${h.length} odczytów z ostatniej doby)`], ['Kolektory tras widzące sieć', `${plNum(bv)}%`]] : [['Historia', 'brak wcześniejszych odczytów']],
      rule: 'Duże odchylenie: liczba prefiksów poniżej 50% wartości zwykłej albo sieć widoczna w mniej niż 50% kolektorów tras.',
      meaning: 'Prefiks to zakres adresów IP, który sieć ogłasza w Internecie protokołem BGP (Border Gateway Protocol). Kolektor tras to punkt obserwacyjny RIPE, który zapisuje ogłoszenia. Gwałtowny spadek liczby prefiksów albo widoczności może oznaczać, że część adresów Microsoft jest nieosiągalna z Internetu.',
      where: 'Zakładka „Analiza incydentów”, część „Sygnały zewnętrzne o sieci Microsoft”. Zakładka „Telemetria”: wykres liczby prefiksów z ostatniej doby.',
    };
  }
  if (k === 'atlas') {
    const h = (s.hist || []).slice(0, -1).filter((x) => x[1] > 0); const base = med(h.map((x) => x[1])); const bm = med(h.map((x) => x[2]));
    return {
      lead: `Stronę www.office.com osiąga ${plNum(s.reach)}% sond RIPE Atlas, zwykle ${plNum(base)}%.${conf}`,
      now: [['Sondy z odpowiedzią', `${s.okCount} z ${s.n} (${plNum(s.reach)}%) w ${s.countries} krajach`], ['Czas odpowiedzi', `${plNum(s.med)} ms (mediana)`], ...(s.pl ? [['Polska', `${s.pl.ok} z ${s.pl.n} sond, ${plNum(s.pl.med)} ms`]] : []), ...((s.bad || []).length ? [['Kraje z osiągalnością poniżej 60%', s.bad.slice(0, 8).map((x) => `${x[0]} (${x[2]} z ${x[1]})`).join(', ')]] : [])],
      normal: h.length ? [['Sondy z odpowiedzią', `${plNum(base)}% (mediana z ${h.length} odczytów z ostatniej doby)`], ['Czas odpowiedzi', `${plNum(bm)} ms`]] : [['Historia', 'brak wcześniejszych odczytów']],
      rule: 'Duże odchylenie: osiągalność niższa od zwykłej o ponad 20 punktów procentowych.',
      meaning: 'Sondy RIPE Atlas to urządzenia pomiarowe ochotników w sieciach na całym świecie; wysyłają ping do www.office.com. Spadek osiągalności oznacza, że z wielu sieci nie da się połączyć z tym adresem.',
      where: 'Zakładka „Analiza incydentów”, część „Sygnały zewnętrzne o sieci Microsoft”. Zakładka „Telemetria”: wykres osiągalności z ostatniej doby.',
    };
  }
  const vals = s.values || []; const cur = vals.length > 1 ? vals[vals.length - 2] : null; const before = vals.slice(0, -2); const mn = before.length ? Math.min(...before) : null; const md = before.length ? med(before) : null;
  const wk = s.week || {}; const pc = (x) => (x === null ? 'brak danych' : `${plNum(Math.round(x * 1000) / 1000)} (wartość względna)`);
  return {
    lead: (wk.state === 'crit' ? `Ruch sieci Microsoft (AS8075) w Cloudflare Radar wynosi ${wk.ratio}% ruchu z tej samej godziny tydzień wcześniej.` : `Ruch sieci Microsoft (AS8075) w Cloudflare Radar spadł do ${pc(cur)}; najniższa wartość z poprzedniej doby to ${pc(mn)}.`) + conf,
    now: [['Ruch w ostatniej pełnej godzinie', pc(cur)], ...(wk.ratio !== undefined ? [['Względem tej samej godziny tydzień wcześniej', `${wk.ratio}%`]] : [])],
    normal: [['Mediana z poprzedniej doby', pc(md)], ['Najniższa wartość z poprzedniej doby', pc(mn)], ['Względem tej samej godziny tydzień wcześniej', 'około 100%']],
    rule: 'Duże odchylenie: ruch poniżej 40% najniższej wartości z poprzedniej doby albo poniżej 40% ruchu z tej samej godziny tydzień wcześniej.',
    meaning: 'Cloudflare Radar podaje wielkość ruchu sieciowego (NetFlows) związanego z siecią Microsoft, obserwowanego w sieci Cloudflare. Liczby są wartościami względnymi, a nie liczbą połączeń. Gwałtowny spadek oznacza, że ruchu jest wyraźnie mniej niż zwykle.',
    where: 'Zakładka „Analiza incydentów”, część „Sygnały zewnętrzne o sieci Microsoft”. Zakładka „Telemetria”: wykres ruchu z ostatniej doby.',
  };
}
const PROBE_COOLDOWN_MIN = 180;
const AZSTATUS_COOLDOWN_MIN = 360;
// Azure status page: more than AZ_WIDE regions gaining a deviation in one reading are one message; for AZ_WIDE_COOLDOWN_MIN after it, further regions send no message.
const AZ_WIDE = 3;
const AZ_WIDE_COOLDOWN_MIN = 180;
// Microsoft's updates of one Azure incident: at most one message in this many minutes; a later update is sent when the time has passed.
const AZ_INC_UPDATE_MIN = 30;
const SIGNAL_COOLDOWN_MIN = 360;
const isIncident = (i) => String(i.classification || '').toLowerCase() === 'incident';
const hstWord = (s) => HST[s] || s || 'brak danych';

// Issues merged across tenants: one entry per identifier, with the list of tenants that show it.
export function issuesById(st) {
  const m = new Map();
  for (const h of st.health || []) {
    if (!h.ok) continue;
    const label = String(h.label || '').replace(/\s*\(.*$/, '');
    for (const i of h.issues || []) {
      const e = m.get(i.id);
      if (!e) { m.set(i.id, { ...i, tenants: [label] }); continue; }
      e.tenants.push(label);
      if (!i.resolved && e.resolved) Object.assign(e, i, { tenants: e.tenants });
      else if (String(i.updateAt || '') > String(e.updateAt || '')) Object.assign(e, i, { tenants: e.tenants, resolved: e.resolved && i.resolved });
    }
  }
  return m;
}

// Events that justify an e-mail. `state` is the stored notify state (cooldown keys); it is updated in place.
export function mailEvents(prev, next, state = {}, now = Date.now(), cfg = {}) {
  const ev = [];
  // Zmiana listy tenantów: jedno zdarzenie na przebieg, w którym sonda wykryła zmianę, więc wiadomość wychodzi raz.
  { const tc = (next.tenantLog || []).filter((c) => c && c.t === next.generated);
    if (tc.length) ev.push({ type: 'tenants', sev: 'info', tc, before: (prev.health || []).filter((h) => h && h.label && h.label !== 'konfiguracja').map((h) => h.label), after: (next.health || []).filter((h) => h && h.label && h.label !== 'konfiguracja').map((h) => h.label) }); }
  const nowMin = Math.floor(now / 60000);
  const sent = state.sent && typeof state.sent === 'object' ? state.sent : {};
  for (const k of Object.keys(sent)) if (nowMin - sent[k] > 2880) delete sent[k];
  const cool = (key, minutes) => { if (sent[key] !== undefined && nowMin - sent[key] < minutes) return false; sent[key] = nowMin; return true; };

  if ((prev.health || []).some((h) => h.ok) && (next.health || []).some((h) => h.ok && !h.lastError)) {
    const a = issuesById(prev);
    const b = issuesById(next);
    for (const [id, i] of b) {
      const p = a.get(id);
      const inc = isIncident(i);
      if (!inc && p && isIncident(p) && !p.resolved && !i.resolved) { ev.push({ type: 'downgraded', sev: 'ok', issue: i, prev: p }); continue; }
      // Utrudnienie w działaniu usługi (advisory flagged by the probe): one message when it appears, one when Microsoft closes it, none for updates in between.
      if (!inc) {
        const mk = state.att && typeof state.att === 'object' ? state.att : (state.att = {});
        for (const k of Object.keys(mk)) if (nowMin - mk[k] > 43200) delete mk[k];
        if (i.att && !i.resolved && mk[id] === undefined) { mk[id] = nowMin; ev.push({ type: 'new', sev: 'att', issue: i, att: true }); continue; }
        if (mk[id] !== undefined && i.resolved) { delete mk[id]; ev.push({ type: 'closed', sev: 'ok', issue: i, att: true }); continue; }
        if (mk[id] !== undefined) continue;
      }
      if (!inc && !(cfg.advisories === true && !p && !i.resolved)) continue;
      if (!p) {
        if (i.resolved) continue;
        const r = inc ? (next.restored || []).find((x) => x.id === id && !(prev.restored || []).some((y) => y.id === id)) : null;
        ev.push(r ? { type: 'restored', sev: 'crit', issue: i, gone: r.gone, last: r.last } : { type: 'new', sev: inc ? 'crit' : 'warn', issue: i });
        continue;
      }
      if (inc && !isIncident(p) && !i.resolved) { if (state.att) delete state.att[id]; ev.push({ type: 'new', sev: 'crit', issue: i, prev: p, reclass: true }); continue; }
      if (!p.resolved && i.resolved) { ev.push({ type: 'closed', sev: 'ok', issue: i }); continue; }
      if (i.resolved) continue;
      if (p.resolved) { ev.push({ type: 'new', sev: 'crit', issue: i, reopened: true }); continue; }
      if (String(i.updateAt || '') > String(p.updateAt || '') || i.status !== p.status) ev.push({ type: 'update', sev: statusClass(i.status) === 'crit' ? 'crit' : 'warn', issue: i, prev: p, prevStatus: p.status !== i.status ? p.status : null });
    }
  }
  // An open incident that disappears from Service health without being marked resolved: Microsoft withdrew it.
  // Reported after two consecutive complete readings without it, so a single incomplete answer does not send a message.
  const pend = state.pending && typeof state.pending === 'object' ? state.pending : {};
  if ((prev.health || []).some((h) => h.ok) && (next.health || []).some((h) => h.ok)) {
    const a = issuesById(prev);
    const b = issuesById(next);
    const clean = (next.health || []).every((h) => h.ok && !h.lastError);
    for (const [id, p] of a) if (!b.has(id) && isIncident(p) && !p.resolved && !pend[id]) pend[id] = { n: 0, issue: { id, title: p.title, service: p.service, status: p.status, classification: p.classification, start: p.start, updateAt: p.updateAt || p.modified, tenants: p.tenants } };
    for (const id of Object.keys(pend)) {
      if (b.has(id)) { delete pend[id]; continue; }
      if (!clean) continue;
      pend[id].n += 1;
      if (pend[id].n >= 2) { ev.push({ type: 'withdrawn', sev: 'ok', issue: pend[id].issue }); delete pend[id]; }
    }
  }
  if (Object.keys(pend).length) state.pending = pend; else delete state.pending;
  for (const s of next.services || []) {
    const was = isDown(prev, s.id);
    const is = isDown(next, s.id);
    const key = `probe:${s.id}`;
    if (is && !was && cool(key, PROBE_COOLDOWN_MIN)) ev.push({ type: 'probe-down', sev: 'crit', probe: s, samples: (next.samples || []).slice(-288) });
    if (!is && was && s.last?.ok && sent[key] !== undefined) ev.push({ type: 'probe-up', sev: 'ok', probe: s, samples: (next.samples || []).slice(-288) });
  }
  const SIG = { atlas: 'Osiągalność www.office.com z sond RIPE Atlas', bgp: 'Trasy BGP sieci Microsoft (AS8075)', radar: 'Ruch sieci Microsoft w Cloudflare Radar' };
  for (const k of Object.keys(SIG)) {
    // A large deviation is reported only when a second reading of the source confirms it (one odd answer of a source is not a deviation).
    const sp = state.sigPend && typeof state.sigPend === 'object' ? state.sigPend : (state.sigPend = {});
    const c = next.signals?.[k];
    if (c?.ok && c.state === 'crit') {
      const e = sp[k] || (sp[k] = { f: c.fetched || '', sent: false });
      if (!e.sent && (c.fetched || '') !== e.f) { e.sent = true; if (cool(`signal:${k}`, SIGNAL_COOLDOWN_MIN)) ev.push({ type: 'signal', sev: 'crit', key: k, name: SIG[k], signal: c, first: e.f }); }
    } else if (c?.ok) delete sp[k];
  }
  // Azure status page: a region that gains a warning or a failure (information alone sends no message); one message per region in 6 hours.
  // Azure status page, incident published by Microsoft: a message for a new incident, for Microsoft's update (at most one in AZ_INC_UPDATE_MIN)
  // and for its removal from the page (after two readings without it). Regions and services are the scope of that incident, not separate messages.
  let azQuiet = false;
  if (next.azstatus?.ok && !next.azstatus.lastError) {
    const incs = next.azstatus.incidents || []; const track = state.azinc && typeof state.azinc === 'object' ? state.azinc : {};
    const allG = byRegion(next.azstatus).filter((g) => g.worst !== 'info');
    const scope = () => { const g = byRegion(next.azstatus); return { regions: g.map((x) => x.region), services: byService({ items: g.flatMap((x) => x.items) }) }; };
    const sig = (i) => i.updated || `${(i.parts || []).length}:${(i.text || '').length}:${(i.text || '').slice(0, 60)}`;
    const nowIso = new Date(nowMin * 60000).toISOString();
    for (const i of incs) {
      const k = i.id || i.title; const t = track[k]; const sev = i.sev === 'crit' ? 'crit' : 'warn';
      if (!t) { track[k] = { first: nowIso, sig: sig(i), mail: nowMin, inc: i }; ev.push({ type: 'az-incident', sev, azi: { kind: 'new', inc: i, ...scope() } }); continue; }
      delete t.miss; t.inc = i;
      if (t.sig !== sig(i)) { t.sig = sig(i); t.pending = true; }
      if (t.pending && nowMin - t.mail >= AZ_INC_UPDATE_MIN) { ev.push({ type: 'az-incident', sev, azi: { kind: 'update', inc: i, first: t.first, lastMailMin: nowMin - t.mail, ...scope() } }); t.mail = nowMin; delete t.pending; }
    }
    for (const k of Object.keys(track)) if (!incs.some((i) => (i.id || i.title) === k)) {
      const t = track[k]; t.miss = (t.miss || 0) + 1;
      if (t.miss >= 2) { ev.push({ type: 'az-incident', sev: 'ok', azi: { kind: 'closed', inc: t.inc, first: t.first, durationMin: Math.max(0, nowMin - Math.floor(Date.parse(t.first) / 60000)), lastMailMin: nowMin - t.mail, ...scope() } }); delete track[k]; state.azIncEnd = nowMin; }
    }
    if (Object.keys(track).length) state.azinc = track; else delete state.azinc;
    azQuiet = Object.keys(track).length > 0 || (state.azIncEnd !== undefined && nowMin - state.azIncEnd < AZ_WIDE_COOLDOWN_MIN);
    if (state.azIncEnd !== undefined && nowMin - state.azIncEnd >= AZ_WIDE_COOLDOWN_MIN) delete state.azIncEnd;
    if (azQuiet) for (const g of allG) sent[`azst:${g.zone}|${g.region}`] = nowMin;
  }
  if (!azQuiet && prev.azstatus?.ok && next.azstatus?.ok && !next.azstatus.lastError) {
    const was = new Set(byRegion(prev.azstatus).filter((g) => g.worst !== 'info').map((g) => `${g.zone}|${g.region}`));
    const all = byRegion(next.azstatus).filter((g) => g.worst !== 'info'); const fresh = all.filter((g) => !was.has(`${g.zone}|${g.region}`));
    const wideRecent = sent['azst:wide'] !== undefined && nowMin - sent['azst:wide'] < AZ_WIDE_COOLDOWN_MIN;
    if (fresh.length > AZ_WIDE || (wideRecent && fresh.length)) {
      // A broad incident: one message with the totals. Regions that join later are covered by that message.
      for (const g of fresh) sent[`azst:${g.zone}|${g.region}`] = nowMin;
      if (!wideRecent) { sent['azst:wide'] = nowMin; ev.push({ type: 'az-status', sev: all.some((g) => g.worst === 'crit') ? 'crit' : 'warn', azw: { regions: all.map((g) => g.region), fresh: fresh.length, services: byService({ items: all.flatMap((g) => g.items) }), incident: (next.azstatus.incidents || [])[0] || null } }); }
    } else for (const g of fresh) if (cool(`azst:${g.zone}|${g.region}`, AZSTATUS_COOLDOWN_MIN)) ev.push({ type: 'az-status', sev: g.worst, az: g });
  }
  for (const e of ev) if (e.issue) { const k = `mail:${e.issue.id}`; if (sent[k] !== undefined) e.lastMailMin = nowMin - sent[k]; sent[k] = nowMin; }
  state.sent = sent;
  return ev;
}

function warsaw(iso) {
  try { return new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)); } catch { return ''; }
}
// Data i godzina czasu polskiego (dd-mm-rrrr gg:mm); w wiadomości jest wartością główną, UTC i odstęp od chwili wysyłki stoją pod nią.
function warsawFull(iso) {
  try { const o = {}; for (const x of new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso))) o[x.type] = x.value; return `${o.day}-${o.month}-${o.year} ${o.hour}:${o.minute}`; } catch { return ''; }
}
const okIso = (iso) => !!iso && !Number.isNaN(Date.parse(iso));
// Pozycje ramki „Powód powiadomienia”: [etykieta, wartość] albo [etykieta, wartość, { t: czas ISO }] (wiersz czasu) lub [etykieta, wartość, { x: pełny tekst }] (treść Microsoft w osobnej ramce, w punktach).
const tItem = (k, iso) => [k, both(iso), { t: iso }];
// "Stan obecny" next to "Stan zwykły": rendered as a table in HTML and as two lines in plain text.
const cmpItem = (f) => ['Stan obecny i stan zwykły', `Stan obecny: ${f.now.map((x) => `${x[0]}: ${x[1]}`).join('; ')}. Stan zwykły: ${f.normal.map((x) => `${x[0]}: ${x[1]}`).join('; ')}.`, { cmp: { now: f.now, normal: f.normal } }];
const xItem = (k, text, n = 1200) => [k, cut(text, n), { x: cut(text, n) }];
const both = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? `${fdt(iso)} (${warsaw(iso)} czasu polskiego)` : 'brak danych');
const cut = (t, n) => { const x = String(t || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x; };

// Incidents that were withdrawn (prev.withdrawn) and are listed again as open incidents: kept while they stay open, at most `days`.
// A closed incident and an open incident of the same service that overlapped in time: Microsoft often closes one report and continues
// under another number without saying so. The link is the portal's own inference and is always worded as "possible".
// Rule: same service, the open one started before the closed one ended, the closing is at most 24 h old, and either Microsoft closed
// the first as a false positive or the open one was updated within 60 minutes of the closing. Kept for 7 days.
export function trackLinks(prev, next, now = Date.now(), days = 7) {
  const since = new Date(now - days * 86400000).toISOString();
  const kept = (Array.isArray(prev.links) ? prev.links : []).filter((l) => l && l.from && l.to && String(l.at) > since);
  if (!(next.health || []).some((h) => h.ok)) return kept;
  const all = [...issuesById(next).values()];
  const open = all.filter((i) => isIncident(i) && !i.resolved);
  for (const a of all) {
    if (!isIncident(a) || !a.resolved || kept.some((l) => l.from === a.id)) continue;
    const end = Date.parse(a.end || a.updateAt || a.modified);
    if (Number.isNaN(end) || now - end > 86400000 || end > now + 600000) continue;
    const cand = open.filter((b) => b.id !== a.id && b.service && b.service === a.service && Date.parse(b.start) < end)
      .map((b) => ({ b, gap: Math.min(...[b.updateAt, b.modified].map((t) => Math.abs(Date.parse(t) - end)).filter((x) => !Number.isNaN(x)), Infinity) }))
      .filter((x) => a.status === 'falsePositive' || x.gap <= 3600000).sort((x, y) => x.gap - y.gap);
    if (cand.length) kept.push({ from: a.id, to: cand[0].b.id, at: new Date(now).toISOString() });
  }
  return kept;
}
export const linkOf = (st, id) => { const l = (Array.isArray(st?.links) ? st.links : []); const f = l.find((x) => x.from === id); const t = l.find((x) => x.to === id); return f ? { dir: 'next', id: f.to } : t ? { dir: 'prev', id: t.from } : null; };
const isFalse = (i) => i && i.status === 'falsePositive';

export function trackRestored(prev, next, now = Date.now(), days = 7) {
  const since = new Date(now - days * 86400000).toISOString();
  const openInc = new Set((next.health || []).flatMap((h) => (h.issues || []).filter((i) => isIncident(i) && !i.resolved).map((i) => i.id)));
  const kept = (Array.isArray(prev.restored) ? prev.restored : []).filter((r) => openInc.has(r.id) && String(r.back) > since);
  const fresh = (Array.isArray(prev.withdrawn) ? prev.withdrawn : []).filter((w) => openInc.has(w.id) && !kept.some((r) => r.id === w.id))
    .map((w) => ({ id: w.id, gone: w.gone || w.last || null, last: w.last || null, back: new Date(now).toISOString() }));
  return [...kept, ...fresh];
}

export function summary(st, now = Date.now()) {
  const back = new Map((Array.isArray(st.restored) ? st.restored : []).map((r) => [r.id, r]));
  const all = [...issuesById(st).values()].map((i) => (back.has(i.id) ? { ...i, restoredAt: back.get(i.id).back, goneAt: back.get(i.id).gone } : i));
  const open = all.filter((i) => !i.resolved).sort((x, y) => (isIncident(y) - isIncident(x)) || String(y.updateAt || '').localeCompare(String(x.updateAt || '')));
  const m = metrics(st, now);
  const probesAll = m.reduce((n, g) => n + g.probes, 0);
  const probesDown = m.reduce((n, g) => n + g.down, 0);
  const regions = st.regions?.list || [];
  return {
    open, incidents: open.filter(isIncident), advisories: open.filter((i) => !isIncident(i)),
    closed: all.filter((i) => i.resolved && isIncident(i)).sort((x, y) => String(y.updateAt || y.modified || '').localeCompare(String(x.updateAt || x.modified || ''))),
    m, probesAll, probesDown, regionsAll: regions.length, regionsDown: regions.filter((r) => !r.ok).length,
    healthRead: (st.health || []).some((h) => h.ok),
  };
}

const span = (min) => (min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} godz.${min % 60 ? ` ${min % 60} min` : ''}` : Math.floor(min / 1440) === 1 ? `1 dzień${Math.floor((min % 1440) / 60) ? ` ${Math.floor((min % 1440) / 60)} godz.` : ''}` : `${Math.floor(min / 1440)} dni${Math.floor(min / 1440) < 7 && Math.floor((min % 1440) / 60) ? ` ${Math.floor((min % 1440) / 60)} godz.` : ''}`);
const sameText = (a, b) => String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim();

// Why a message is sent: one lead sentence and the list of things that differ from the previous reading.
export function whyEvent(e) {
  const out = whyBase(e);
  if (e.att && e.issue) out.lead = e.type === 'closed'
    ? 'Microsoft zamknął zgłoszenie, które portal wyróżniał jako utrudnienie w działaniu usługi.'
    : 'Microsoft opublikował zgłoszenie o problemie z usługą i klasyfikuje je jako poradę (advisory). Portal wyróżnia je jako utrudnienie w działaniu usługi, ponieważ jest nowe albo często aktualizowane. Kolejna wiadomość o tym zgłoszeniu przyjdzie po jego zamknięciu.';
  return out;
}
function whyBase(e) {
  const out = { lead: '', items: [] };
  const i = e.issue;
  if (i) {
    const p = e.prev;
    if (e.type === 'new') {
      out.lead = e.reclass ? 'Microsoft zmienił klasyfikację zgłoszenia z porady na incydent.' : e.reopened ? 'Microsoft ponownie otworzył zamknięty incydent.' : isIncident(i) ? 'Microsoft otworzył nowy incydent.' : 'Microsoft opublikował nową poradę.';
      out.items.push(['Stan według Microsoft', hstWord(i.status)]);
      if (okIso(i.updateAt)) out.items.push(tItem(e.reclass && p && String(i.updateAt || '') > String(p.updateAt || '') ? 'Nowy wpis Microsoft' : 'Ostatni wpis Microsoft', i.updateAt));
      if (okIso(i.start)) out.items.push(tItem('Początek według Microsoft', i.start));
      if (okIso(i.next)) out.items.push(tItem('Następna aktualizacja', i.next));
      if (i.impact) out.items.push(xItem('Wpływ na użytkowników', i.impact, 400));
      if (i.current && !sameText(i.current, i.impact)) out.items.push(xItem('Treść wpisu Microsoft', i.current));
    } else if (e.type === 'restored') {
      out.lead = 'Microsoft przywrócił incydent w Service health. Zgłoszenie było wcześniej wycofane bez wpisu o zamknięciu.';
      out.items.push(['Stan według Microsoft', hstWord(i.status)]);
      if (e.gone) out.items.push(tItem('Niewidoczne w odczycie od', e.gone));
      out.items.push(tItem('Ostatni wpis Microsoft', i.updateAt));
      if (okIso(i.next)) out.items.push(tItem('Następna aktualizacja', i.next));
      if (i.current) out.items.push(xItem('Treść ostatniego wpisu', i.current));
    } else if (e.type === 'downgraded') {
      out.lead = 'Microsoft zmienił klasyfikację zgłoszenia z incydentu na poradę. Zgłoszenie pozostaje otwarte.';
      out.items.push(['Stan według Microsoft', hstWord(i.status)]);
      out.items.push(['Znaczenie', 'Według Microsoft problem ma ograniczony zasięg. Portal nie liczy go już jako incydentu.']);
    } else if (e.type === 'withdrawn') {
      out.lead = 'Microsoft usunął incydent z Service health tenantów bez wpisu o zamknięciu.';
      out.items.push(['Ostatni znany stan', hstWord(i.status)]);
      out.items.push(tItem('Ostatni wpis Microsoft', i.updateAt));
      out.items.push(['Znaczenie', 'Zgłoszenie nie jest już widoczne w żadnym tenancie testowym. Microsoft nie opublikował komunikatu końcowego.']);
    } else if (e.type === 'closed') {
      out.lead = isFalse(i) ? 'Microsoft zamknął incydent jako fałszywy alarm (false positive).' : 'Microsoft zamknął incydent.';
      if (isFalse(i)) out.items.push(['Znaczenie', 'Według Microsoft usługa działała poprawnie albo przyczyna leżała poza usługą.']);
      out.items.push(['Stan według Microsoft', hstWord(i.status)]);
      const a = Date.parse(i.start); const b = Date.parse(i.end || i.updateAt || i.modified);
      if (!Number.isNaN(a) && !Number.isNaN(b) && b > a) out.items.push(['Czas trwania', span(Math.round((b - a) / 60000))]);
      if (okIso(i.end || i.updateAt)) out.items.push(tItem('Zamknięcie według Microsoft', i.end || i.updateAt));
      if (i.current) out.items.push(xItem('Treść ostatniego wpisu', i.current));
    } else {
      const newer = p && String(i.updateAt || '') > String(p.updateAt || '');
      const text = p && !sameText(i.current, p.current);
      out.lead = e.prevStatus && !newer ? 'Microsoft zmienił stan zgłoszenia.' : text || !p ? 'Microsoft opublikował nowy wpis w zgłoszeniu.' : 'Microsoft odświeżył zgłoszenie; treść ostatniego wpisu jest taka sama.';
      if (e.prevStatus) out.items.push(['Stan według Microsoft', `${hstWord(e.prevStatus)} → ${hstWord(i.status)}`]);
      if (newer) { out.items.push(tItem('Czas wpisu', i.updateAt)); if (okIso(p.updateAt)) out.items.push(tItem('Poprzedni wpis', p.updateAt)); }
      if (p && !sameText(i.title, p.title)) out.items.push(['Nowy tytuł', cut(i.title, 160)]);
      if (okIso(i.next)) out.items.push(tItem(p && String(i.next || '') !== String(p.next || '') ? 'Następna aktualizacja (nowy termin)' : 'Następna aktualizacja', i.next));
      if (p && !sameText(i.impact, p.impact) && i.impact) out.items.push(xItem('Zmieniony opis wpływu', i.impact, 400));
      if (p && (i.tenants || []).length !== (p.tenants || []).length) out.items.push(['Widoczne w', `${(i.tenants || []).join(', ')} (poprzednio: ${(p.tenants || []).join(', ') || 'brak'})`]);
      if (p && geoText(i.geo) !== geoText(p.geo)) out.items.push(['Obszar wskazany przez Microsoft', `${geoText(i.geo) || 'nie wskazano'} (poprzednio: ${geoText(p.geo) || 'nie wskazano'})`]);
      if (text && i.current) out.items.push(xItem('Treść nowego wpisu', i.current));
    }
    if (e.lastMailMin !== undefined) out.items.push(['Poprzednia wiadomość o tym zgłoszeniu', `${span(e.lastMailMin)} temu`]);
    return out;
  }
  if (e.azi) {
    const z = e.azi; const i = z.inc; const lastPart = (i.parts || []).slice(-1)[0];
    out.lead = z.kind === 'new' ? 'Microsoft opublikował incydent na stronie stanu Azure.' : z.kind === 'update' ? 'Microsoft zaktualizował opis incydentu na stronie stanu Azure.' : 'Microsoft zdjął incydent ze strony stanu Azure.';
    out.items.push(['Incydent według Microsoft', i.title]);
    if (z.kind === 'closed') { out.items.push(['Stan według strony stanu Azure', 'incydent nie jest już pokazywany jako aktywny']); out.items.push(['Czas widoczności na stronie stanu', span(z.durationMin)]); }
    else if (i.updated) out.items.push(['Ostatnia aktualizacja według Microsoft', warsawFull(i.updated)]);
    if (z.kind !== 'closed') out.items.push(['Zasięg według tabeli stanu', z.regions.length ? `regiony: ${z.regions.length}, usługi: ${z.services.length}` : 'tabela stanu nie pokazuje odstępstw']);
    else if (z.regions.length) out.items.push(['Pozostałe odstępstwa w tabeli stanu', `regiony: ${z.regions.length}, usługi: ${z.services.length}`]);
    if (z.lastMailMin !== undefined) out.items.push(['Poprzednia wiadomość o tym incydencie', `${span(z.lastMailMin)} temu`]);
    const show = z.kind === 'new' ? (i.parts || [])[0] : lastPart;
    if (z.kind !== 'closed' && show) out.items.push(xItem(show.h ? `Microsoft: ${show.h}` : 'Komunikat Microsoft', show.t, 700));
    return out;
  }
  if (e.azw) {
    out.lead = 'Strona stanu Azure pokazuje odstępstwo w wielu regionach jednocześnie.';
    if (e.azw.incident) out.items.push(['Komunikat Microsoft', `${e.azw.incident.id ? `${e.azw.incident.id}: ` : ''}${e.azw.incident.title}`]);
    out.items.push(['Regiony z odstępstwem', String(e.azw.regions.length)]);
    out.items.push(['Usługi z odstępstwem', e.azw.services.slice(0, 8).map((x) => `${x.service} (regiony: ${x.regions})`).join(', ') + (e.azw.services.length > 8 ? ` i ${e.azw.services.length - 8} kolejnych` : '')]);
    return out;
  }
  if (e.az) {
    out.lead = 'Strona stanu Azure pokazuje usługi w stanie innym niż „w normie”.';
    out.items.push(['Region Azure', e.az.region]);
    out.items.push(['Usługi z odstępstwem', e.az.items.slice(0, 8).map((i) => `${i.service} (${i.label})`).join(', ') + (e.az.items.length > 8 ? ` i ${e.az.items.length - 8} kolejnych` : '')]);
    return out;
  }
  if (e.tc) {
    // Wiadomość konfiguracyjna: wartość może być listą wierszy [etykieta, wartość].
    const n = (k) => e.tc.filter((c) => c.kind === k).length;
    const parts = [n('added') ? `dodano: ${n('added')}` : '', n('removed') ? `usunięto: ${n('removed')}` : '', n('changed') ? `zmieniono ustawienia: ${n('changed')}` : ''].filter(Boolean);
    out.lead = `Zmiana listy monitorowanych tenantów (${parts.join(', ')}).`;
    const list = (a) => [['Liczba tenantów', String(a.length)], ['Tenanty', a.join(', ') || 'brak']];
    out.items.push(['Stan poprzedni', list(e.before)]);
    out.items.push(['Stan obecny', list(e.after)]);
    for (const c of e.tc.slice(0, 6)) {
      if (c.kind === 'added') out.items.push(['Dodany tenant', [['Etykieta', c.label], ...snapRows(c.now)]]);
      else if (c.kind === 'removed') out.items.push(['Usunięty tenant', [['Etykieta', c.label]]]);
      else out.items.push(['Zmienione ustawienia tenanta', [['Etykieta', c.label], ...(c.diff || []).map((k) => [cap(FIELD[k]), `poprzednio: ${fieldText(k, c.was[k])}; obecnie: ${fieldText(k, c.now[k])}`])]]);
    }
    out.items.push(['Zakres danych w wiadomości', 'Wiadomość zawiera etykietę tenanta z pierwszymi czterema znakami identyfikatora. Nie zawiera pełnego identyfikatora tenanta, identyfikatora aplikacji ani adresu skrzynki.']);
    out.items.push(['Odbiorcy wiadomości', 'Administratorzy portalu wskazani w polu admins.']);
    return out;
  }
  if (e.type === 'recipients') {
    const parts = [e.added.length ? `dodano: ${e.added.length}` : '', e.removed ? `usunięto: ${e.removed}` : ''].filter(Boolean);
    out.lead = `Zmiana listy adresatów powiadomień (${parts.join(', ')}).`;
    out.items.push(['Stan poprzedni', [['Liczba adresatów', String(e.before)]]]);
    out.items.push(['Stan obecny', [['Liczba adresatów', String(e.after)]]]);
    if (e.added.length) out.items.push(['Dodane adresy', [['Adresy w postaci skróconej', e.added.join(', ')], ['Wiadomość powitalna', 'wysłana na każdy nowy adres']]]);
    if (e.removed) out.items.push(['Usunięte adresy', [['Liczba', String(e.removed)], ['Uwaga', 'portal nie przechowuje adresów, dlatego nie wskazuje, które usunięto']]]);
    out.items.push(['Zakres danych w wiadomości', 'Adresy są skrócone do dwóch pierwszych znaków i domeny.']);
    out.items.push(['Odbiorcy wiadomości', 'Administratorzy portalu wskazani w polu admins.']);
    return out;
  }
  if (e.probe) {
    const f = probeFacts(e);
    out.lead = f.lead;
    out.items.push(['Sonda', `${e.probe.name}: ${e.probe.what}. Sprawdzany adres: ${e.probe.url || 'brak'}.`]);
    out.items.push(cmpItem(f));
    out.items.push(['Reguła', 'Brak odpowiedzi to dwa kolejne nieudane pomiary. Pomiar jest nieudany, gdy serwer nie odpowiada w wyznaczonym czasie albo zwraca inny kod niż oczekiwany.']);
    out.items.push(['Czego sonda nie przesądza', 'Pomiar pochodzi z jednej lokalizacji (GitHub Actions). Brak odpowiedzi nie przesądza o awarii usługi u wszystkich użytkowników.']);
    out.items.push(['Gdzie w portalu', 'Zakładka „Sondy HTTP”: wiersz sondy z historią pomiarów. Zakładka „Telemetria”: wykres czasu odpowiedzi.']);
    return out;
  }
  const f = signalFacts(e);
  out.lead = f.lead;
  out.items.push(['Sygnał', `${e.name}. Źródło: ${e.signal?.source || 'zewnętrzne'}.`]);
  out.items.push(cmpItem(f));
  out.items.push(['Reguła', f.rule]);
  out.items.push(['Co mierzy sygnał', f.meaning]);
  out.items.push(['Czego sygnał nie przesądza', 'Pochodzi z zewnętrznego źródła i nie potwierdza awarii usług Microsoft. Stan usług według Microsoft i wynik sond portalu są w części „Stan według źródeł w chwili wysyłki”.']);
  out.items.push(['Gdzie w portalu', f.where]);
  return out;
}

const KIND = { new: 'Nowy incydent Microsoft', update: 'Aktualizacja Microsoft', closed: 'Incydent zamknięty przez Microsoft', withdrawn: 'Incydent wycofany przez Microsoft', restored: 'Incydent przywrócony przez Microsoft', downgraded: 'Incydent przeklasyfikowany na poradę', 'probe-down': 'Awaria wykryta przez sondę portalu', 'probe-up': 'Sonda portalu: odpowiedź przywrócona', 'az-status': 'Azure: odstępstwo według strony stanu', 'az-incident': 'Incydent Azure', signal: 'Sygnał zewnętrzny: duże odchylenie' };

function eventSubject(e) {
  if (e.issue) {
    const what = e.att ? (e.type === 'closed' ? `${ATT_NAME}: zgłoszenie zamknięte` : ATT_NAME) : e.type === 'new' ? (isIncident(e.issue) ? (e.reclass ? 'Porada Microsoft przeklasyfikowana na incydent' : e.reopened ? 'Incydent Microsoft otwarty ponownie' : 'Nowy incydent Microsoft') : 'Nowa porada Microsoft') : e.type === 'closed' ? (isFalse(e.issue) ? 'Incydent zamknięty jako fałszywy alarm' : 'Incydent zamknięty') : e.type === 'withdrawn' ? 'Incydent wycofany z Service health' : e.type === 'restored' ? 'Incydent przywrócony w Service health' : e.type === 'downgraded' ? 'Incydent przeklasyfikowany na poradę' : 'Aktualizacja Microsoft';
    const area = isIncident(e.issue) ? geoText(e.issue.geo) : '';
    return `${what} ${e.issue.id}${area ? ` [${area}]` : ''}: ${cut(`${e.issue.service ? `${e.issue.service} – ` : ''}${e.issue.title}`, 90)}`;
  }
  if (e.tc) { const c = e.tc[0]; return `Konfiguracja portalu: ${c.kind === 'added' ? 'dodano tenant' : c.kind === 'removed' ? 'usunięto tenant' : 'zmieniono ustawienia tenanta'} ${c.label}${e.tc.length > 1 ? ` i ${e.tc.length - 1} kolejnych zmian` : ''}`; }
  if (e.type === 'recipients') return `Konfiguracja portalu: zmiana listy adresatów powiadomień (dodano: ${e.added.length}, usunięto: ${e.removed})`;
  if (e.azi) return `${e.azi.kind === 'new' ? 'Nowy incydent Azure' : e.azi.kind === 'update' ? 'Aktualizacja incydentu Azure' : 'Incydent Azure zdjęty ze strony stanu'}${e.azi.inc.id ? ` ${e.azi.inc.id}` : ''}: ${cut(e.azi.inc.title, 90)}`;
  if (e.azw) return `Azure: odstępstwo w ${e.azw.regions.length} regionach według strony stanu${e.azw.incident ? ` – ${cut(e.azw.incident.title, 80)}` : `, usługi: ${e.azw.services.length}`}`;
  if (e.az) return `Azure [${e.az.region}]: odstępstwo według strony stanu, usługi: ${e.az.items.length}`;
  if (e.probe) return e.type === 'probe-down' ? `Sonda portalu: ${e.probe.name} nie odpowiada` : `Sonda portalu: ${e.probe.name} odpowiada ponownie`;
  return `Sygnał zewnętrzny: ${e.name}, duże odchylenie`;
}

export function buildMail(st, events, daily, now = Date.now()) {
  const S = summary(st, now);
  const worst = events.some((e) => e.sev === 'crit') || S.probesDown || S.incidents.length ? 'crit' : S.advisories.length || events.some((e) => e.sev === 'warn') ? 'warn' : 'ok';
  const headline = S.incidents.length ? `Aktywne incydenty Microsoft: ${S.incidents.length}` : S.probesDown ? 'Sondy portalu wykrywają brak odpowiedzi' : S.advisories.length ? `Brak aktywnych incydentów. Aktywne porady: ${S.advisories.length}` : S.healthRead ? 'Brak aktywnych incydentów i porad' : 'Brak odczytu Microsoft Service health';
  const counts = `incydenty ${S.incidents.length}, porady ${S.advisories.length}, sondy ${S.probesAll - S.probesDown} z ${S.probesAll}`;
  const subject = events.length
    ? `[AzureMe Pulse] ${eventSubject(events[0])}${events.length > 1 ? ` (+${events.length - 1})` : ''}`
    : `[AzureMe Pulse] Raport dobowy ${daily.split('-').reverse().join('-')}: ${counts}`;
  const nowIso = new Date(now).toISOString();
  const F = 'font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif';
  const a = (href, text, extra = '') => `<a href="${esc(href)}" style="color:#0b63ce;text-decoration:underline;${extra}">${esc(text)}</a>`;
  const dot = (c) => `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${COL[c]};margin-right:7px"></span>`;
  const chip = (text, c) => `<span style="display:inline-block;padding:2px 9px;border-radius:999px;background:${BG[c]};color:${COL[c]};font-size:12px;font-weight:700;white-space:nowrap">${esc(text)}</span>`;
  // Section heading; a trailing "(N)" becomes a rounded counter tile on the left, as in the portal.
  const h2 = (t) => { const m = /^(.*) \((\d+)\)$/.exec(t); return `<tr><td style="padding:26px 24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #7fa8ea;border-radius:12px;background:#e6f0ff"><tr>${m ? `<td width="50" valign="middle" style="padding:9px 0 9px 12px"><div style="width:34px;height:34px;line-height:34px;border-radius:10px;text-align:center;font-size:17px;font-weight:700;background:#0b63ce;color:#ffffff">${m[2]}</div></td>` : ''}<td valign="middle" style="padding:11px 14px 11px ${m ? '6px' : '14px'};font-size:18px;font-weight:700;color:#0f2a55;line-height:1.3">${esc(m ? m[1] : t)}</td></tr></table></td></tr>`; };
  const tile = (v, k, c, href) => `<td width="50%" valign="top" style="padding:5px"><a href="${esc(href)}" style="text-decoration:none"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #b4bfce;border-top:3px solid ${COL[c]};border-radius:8px"><tr><td style="padding:11px 14px"><div style="font-size:24px;line-height:1.15;font-weight:700;color:${COL[c]};white-space:nowrap">${esc(v)}</div><div style="font-size:13px;color:#475569;margin-top:2px">${esc(k)}</div></td></tr></table></a></td>`;
  const links = (list) => `<div style="margin-top:10px;font-size:13px;line-height:1.9">${list.map(([href, text]) => a(href, text)).join(' &nbsp;·&nbsp; ')}</div>`;
  const fact = (k, v) => (v ? `<div style="font-size:13px;color:#334155;margin-top:3px;overflow-wrap:anywhere;word-break:break-word"><span style="color:#64748b">${esc(k)}:</span> ${v}</div>` : '');
  const issueLinks = (i) => links([[LINK.issues, 'Zgłoszenie w portalu'], ...(isIncident(i) ? [[LINK.analysis, 'Karta analizy incydentu']] : []), [LINK.admin(i.id), 'Centrum administracyjne Microsoft 365'], [LINK.m365, 'Publiczna strona stanu usług']]);
  // Report card: the same layout as the portal details (tiles, framed Microsoft text split into points, reach, buttons).
  const sents = (t) => { const m = String(t || '').replace(/\s+/g, ' ').trim().match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) || []; const out = []; for (let x of m) { x = x.trim(); if (!x) continue; if (out.length && (/\b(e\.g|i\.e|etc|vs|approx|incl)\.$/i.test(out[out.length - 1]) || x.length < 12)) out[out.length - 1] += ` ${x}`; else out.push(x); } return out; };
  const points = (t) => { const l = sents(t); return l.length > 1 ? `<ul style="margin:0;padding:0 0 0 18px">${l.map((x) => `<li style="font-size:13.5px;line-height:1.5;color:#1f2937;margin:0 0 5px">${esc(x)}</li>`).join('')}</ul>` : `<div style="font-size:13.5px;line-height:1.5;color:#1f2937">${esc(l[0] || '')}</div>`; };
  const box = (title, sub, inner) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;border:1px solid #b4bfce;border-radius:10px;background:#f8fafc"><tr><td style="padding:11px 14px 12px"><div style="font-size:13.5px;font-weight:700;color:#0f1b2d;margin-bottom:6px">${esc(title)}${sub ? ` <span style="font-weight:400;font-size:12px;color:#64748b">${esc(sub)}</span>` : ''}</div>${inner}</td></tr></table>`;
  const cell = (label, value, sub, c) => `<td width="50%" valign="top" style="padding:4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${c ? COL[c] : '#b4bfce'};border-radius:10px"><tr><td style="padding:9px 12px"><div style="font-size:12px;color:#64748b;line-height:1.3">${esc(label)}</div><div style="font-size:15px;font-weight:700;color:${c ? COL[c] : '#0f1b2d'};line-height:1.3;margin-top:2px">${esc(value)}</div>${sub ? `<div style="font-size:12px;color:#64748b;line-height:1.35;margin-top:2px">${esc(sub)}</div>` : ''}</td></tr></table></td>`;
  const sinceTxt = (iso) => { const t = Date.parse(iso); return Number.isNaN(t) ? 'brak danych' : `${span(Math.max(0, Math.round((now - t) / 60000)))} temu`; };
  const buttons = (list) => { let r = ''; for (let k = 0; k < list.length; k += 2) r += `<tr>${list.slice(k, k + 2).map(([href, text]) => `<td width="50%" valign="top" style="padding:4px"><a href="${esc(href)}" style="display:block;border:1px solid #b9cdf3;border-radius:9px;padding:10px 8px;text-align:center;font-size:13px;font-weight:700;color:#0b63ce;text-decoration:none;line-height:1.3">${esc(text)}</a></td>`).join('')}${list.length - k === 1 ? '<td width="50%"></td>' : ''}</tr>`; return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px">${r}</table>`; };
  const issueCard = (i, kind, c, full, no) => {
    const upT = i.updateAt || i.modified; const t0 = Date.parse(i.start); const t1 = i.resolved ? Date.parse(i.end || upT) : now;
    const dur = !Number.isNaN(t0) && t1 > t0 ? span(Math.round((t1 - t0) / 60000)) : 'brak danych';
    const nx = !i.resolved && i.next && !Number.isNaN(Date.parse(i.next)) ? Date.parse(i.next) : NaN; const late = !Number.isNaN(nx) && nx < now;
    const stC = i.resolved ? 'ok' : statusClass(i.status) === 'crit' ? 'crit' : 'warn';
    return `<tr><td style="padding:6px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #b4bfce;border-left:5px solid ${COL[c]};border-radius:14px"><tr><td style="padding:14px 12px 12px 14px">`
      + (kind ? `<div style="font-size:12.5px;font-weight:700;color:${COL[c]};padding:0 4px 4px">${esc(kind)}</div>` : '')
      + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${no ? `<td width="40" valign="top" style="padding:0 0 0 4px"><div style="width:30px;height:30px;line-height:30px;border-radius:9px;text-align:center;font-size:15px;font-weight:700;background:${BG[c]};color:${COL[c]}">${no}</div></td>` : ''}<td valign="middle" style="font-size:16px;font-weight:700;color:#0f1b2d;line-height:1.35;padding:0 4px">${esc(i.title)}</td></tr></table>`
      + `<div style="padding:7px 4px 6px">${isIncident(i) ? chip('Incydent', 'crit') : i.att && !i.resolved ? chip('Utrudnienie', 'att') : chip('Porada', 'warn')} &nbsp;<a href="${esc(LINK.admin(i.id))}" style="font-size:14px;font-weight:700;color:#0b63ce">${esc(i.id)}</a>${i.service ? ` &nbsp;<span style="font-size:13px;color:#64748b">${esc(i.service)}</span>` : ''}</div>`
      + areaBand(i, '2px 4px 8px')
      + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cell('Stan według Microsoft', i.resolved ? 'Zamknięte' : hstWord(i.status), i.resolved ? hstWord(i.status) : '', stC)}${cell(i.resolved ? 'Czas trwania' : 'Trwa', dur, i.start ? `od ${both(i.start)}` : '', '')}</tr><tr>${cell(i.resolved ? 'Zamknięty przez Microsoft' : 'Ostatni wpis Microsoft', sinceTxt(upT), both(upT), '')}${i.resolved ? cell('Koniec wpływu na użytkowników', i.end ? both(i.end) : 'nie podano', '', '') : cell('Następna aktualizacja', Number.isNaN(nx) ? 'nie podano' : late ? 'termin minął' : `za ${span(Math.round((nx - now) / 60000))}`, Number.isNaN(nx) ? '' : both(i.next), late ? 'warn' : '')}</tr></table>`
      + `<div style="padding:0 4px">`
      + (full && i.more ? box('Więcej informacji', '(More info)', points(cut(i.more, 700))) : '')
      + (full && i.root ? box('Przyczyna źródłowa', '(Root cause)', points(cut(i.root, 600))) : '')
      + (full && i.impact ? box('Wpływ na użytkowników', '', points(cut(i.impact, 600))) : '')
      + (full && i.current ? box(i.resolved ? 'Komunikat końcowy Microsoft' : 'Bieżący stan', 'ostatni wpis Microsoft, w skrócie', points(cut(i.current, 900))) : '')
      + (full && i.scope ? box('Zakres', '', points(cut(i.scope, 500))) : '')
      + ((i.tenants || []).length || i.restoredAt ? box('Zasięg', '', ((i.tenants || []).length ? reachTable(i) : '') + (i.restoredAt ? `<div style="font-size:13px;color:#334155;line-height:1.5;margin-top:4px">Przywrócony przez Microsoft ${esc(both(i.restoredAt))}${i.goneAt ? `; wcześniej niewidoczny w odczycie od ${esc(both(i.goneAt))}` : ''}.</div>` : '')) : '')
      + (full && Array.isArray(i.affected) && i.affected.length ? box('Usługi objęte zgłoszeniem', `(${i.affected.length})`, `<div style="font-size:13px;color:#334155;line-height:1.5">${esc(i.affected.map((x) => x.n).filter(Boolean).slice(0, 14).join(', '))}</div>`) : '')
      + `</div>` + buttons([[LINK.issues, 'Zgłoszenie w portalu'], ...(isIncident(i) ? [[LINK.analysis, 'Karta analizy']] : []), [LINK.admin(i.id), 'Centrum administracyjne'], [LINK.m365, 'Publiczna strona stanu usług']])
      + `</td></tr></table></td></tr>`;
  };

  let h = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head><body style="margin:0;padding:0;background:#f1f4f9;${F};color:#1f2937">`;
  h += `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(`${headline}. Porady: ${S.advisories.length}. Sondy portalu: ${S.probesAll - S.probesDown} z ${S.probesAll} odpowiada.`)}</div>`;
  h += `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f4f9"><tr><td align="center" style="padding:18px 10px"><table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;table-layout:fixed;background:#ffffff;border:1px solid #b4bfce;border-top:5px solid ${COL[events.length && events[0].att && events[0].type === 'new' ? 'att' : worst]};border-radius:12px">`;
  h += `<tr><td style="padding:20px 24px 4px"><div style="font-size:12px;letter-spacing:.14em;font-weight:700;color:#0b63ce">AZUREME PULSE</div><div style="font-size:22px;font-weight:700;color:#0f1b2d;margin-top:4px;line-height:1.25">${esc(events.length ? (events[0].att ? (events[0].type === 'closed' ? `${ATT_NAME}: zgłoszenie zamknięte` : ATT_NAME) : events[0].type === 'closed' && isFalse(events[0].issue) ? 'Incydent zamknięty przez Microsoft jako fałszywy alarm' : KIND[events[0].type]) : 'Raport dobowy')}</div><div style="font-size:13px;color:#64748b;margin-top:3px">${esc(both(nowIso))}</div></td></tr>`;
  let evNo = 0;
  // The area named by Microsoft is key information: one framed band, large text, colour of the state. Shown for every incident.
  // Reach of an incident, one row per tenant: where the tenant is located and how the area named by Microsoft relates to it.
  const reachTable = (i) => {
    const rows = tenantReach(i, st.health);
    if (!rows.length) return '';
    const inN = rows.filter((r) => r.v === 'in').length; const vis = rows.filter((r) => r.v !== 'hidden').length;
    const sum = (i.geo || []).length ? `Obszar incydentu obejmuje lokalizację ${inN} z ${rows.length} tenantów; widoczny w ${vis} z ${rows.length}.` : `Widoczny w ${vis} z ${rows.length} tenantów; Microsoft nie wskazał obszaru.`;
    return `<div style="font-size:14px;font-weight:700;color:#0f1b2d;line-height:1.4;margin-bottom:6px">${esc(sum)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #b4bfce">${rows.map((r, k) => `<tr><td width="36" valign="top" style="padding:8px 0;border-bottom:1px solid #dfe5ee"><div style="width:26px;height:26px;line-height:26px;border-radius:8px;text-align:center;font-size:13px;font-weight:700;background:#e6f0ff;color:#0f2a55">${k + 1}</div></td><td valign="top" style="padding:8px 8px 8px 0;border-bottom:1px solid #dfe5ee;font-size:14px;line-height:1.4;color:#0f1b2d"><b>${esc(r.label)}</b><div style="font-size:12.5px;color:#64748b">${r.where ? `lokalizacja: ${esc(r.where)}` : 'lokalizacja nieznana'}${r.country ? `; kraj rejestracji: ${esc(r.country)}` : ''}</div><div style="font-size:13.5px;font-weight:700;color:${COL[r.c]};margin-top:2px">${dot(r.c)}${esc(r.text)}</div></td></tr>`).join('')}</table>`;
  };
  const areaBand = (i, pad = '10px 0 2px') => {
    if (!isIncident(i)) return '';
    const t = geoText(i.geo); if (!t && i.resolved) return ''; const c = !t ? 'mute' : i.resolved ? 'ok' : statusClass(i.status) === 'crit' ? 'crit' : 'warn';
    const bd = { crit: '#c81e1e', warn: '#b45309', ok: '#15803d', mute: '#94a3b8' }[c]; const bg = { crit: '#fef2f2', warn: '#fff7ed', ok: '#f0fdf4', mute: '#f8fafc' }[c];
    return `<div style="padding:${pad}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid ${bd};border-radius:12px;background:${bg}"><tr><td width="44" valign="middle" align="center" style="padding:10px 0 10px 10px"><div style="width:34px;height:34px;line-height:34px;border-radius:50%;background:${bd};color:#ffffff;font-size:18px;font-weight:700;text-align:center">&#9678;</div></td><td valign="middle" style="padding:9px 12px 10px 10px"><div style="font-size:12.5px;color:#475569;line-height:1.3">Obszar wskazany przez Microsoft</div><div style="font-size:${t ? 19 : 15}px;font-weight:700;color:${t ? bd : '#334155'};line-height:1.3">${t ? esc(t) : 'nie wskazano – zgłoszenie może dotyczyć dowolnego regionu'}</div></td></tr></table></div>`;
  };
  let whyBox = '';
  if (events.length) {
    let w = '';
    for (const e of events.slice(0, 8)) {
      const y = whyEvent(e);
      const lk = e.issue ? linkOf(st, e.issue.id) : null;
      if (lk) y.items.push(['Możliwa kontynuacja', lk.dir === 'next' ? `${lk.id}, trwający incydent tej samej usługi. To wniosek portalu z czasu i usługi, a nie informacja Microsoft.` : `zgłoszenia ${lk.id}, które Microsoft zamknął w tym samym czasie. To wniosek portalu, a nie informacja Microsoft.`]);
      const who = e.type === 'recipients' ? 'Konfiguracja portalu, adresaci powiadomień' : e.tc ? 'Konfiguracja portalu, lista tenantów' : e.issue ? `${e.issue.id}${e.issue.service ? `, ${e.issue.service}` : ''}` : e.azi ? `${e.azi.inc.id ? `${e.azi.inc.id}, ` : ''}Azure` : e.azw ? `Azure, regiony: ${e.azw.regions.length}` : e.az ? `Azure, region ${e.az.region}` : e.probe ? e.probe.name : e.name;
      // Układ: zgłoszenie i zdanie główne, obszar, fakty w wierszach (etykieta nad wartością), czasy z czasem polskim jako wartością główną, treść Microsoft w osobnych białych ramkach w punktach.
      const rel = (iso) => { const m = Math.round((now - Date.parse(iso)) / 60000); return Math.abs(m) < 1 ? 'teraz' : m < 0 ? `za ${span(-m)}` : `${span(m)} temu`; };
      const facts = y.items.filter((x) => !(x[2] && x[2].x));
      const texts = y.items.filter((x) => x[2] && x[2].x);
      const cmpCol = (title, rows, col) => `<td width="50%" valign="top" style="padding:9px 11px;background:#ffffff;border:1px solid #b9cbee;border-top:4px solid ${col};border-radius:8px"><div style="font-size:13px;font-weight:700;color:${col};line-height:1.3;margin-bottom:5px">${title}</div>${rows.map((r) => `<div style="font-size:12.5px;color:#55657d;line-height:1.3;margin-top:6px">${esc(r[0])}</div><div style="font-size:14.5px;font-weight:700;color:#0f1b2d;line-height:1.35;overflow-wrap:anywhere;word-break:break-word">${esc(r[1])}</div>`).join('')}</td>`;
      const cmpTable = (c) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px"><tr>${cmpCol('Stan obecny', c.now, COL.crit)}<td width="8" style="font-size:0;line-height:0">&nbsp;</td>${cmpCol('Stan zwykły', c.normal, COL.ok)}</tr></table>`;
      const factRow = ([k, v, o], n) => `<tr><td style="padding:9px 0 8px;${n ? 'border-top:1px solid #d3def4;' : ''}"><div style="font-size:12.5px;color:#55657d;line-height:1.3">${esc(k)}</div>`
        + (o && o.cmp ? cmpTable(o.cmp)
          : o && o.t ? `<div style="font-size:15.5px;font-weight:700;color:#0f1b2d;line-height:1.35;margin-top:2px">${esc(warsawFull(o.t))} <span style="font-weight:400;font-size:13px;color:#334155">czasu polskiego</span></div><div style="font-size:12.5px;color:#55657d;line-height:1.35;margin-top:1px">${esc(fdt(o.t))} · <b style="color:#334155">${esc(rel(o.t))}</b></div>`
          : `<div style="font-size:15px;font-weight:700;color:#0f1b2d;line-height:1.4;margin-top:2px;overflow-wrap:anywhere;word-break:break-word">${esc(v)}</div>`) + `</td></tr>`;
      const textBox = ([k, , o]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;background:#ffffff;border:1px solid #b9cbee;border-radius:10px"><tr><td style="padding:11px 13px 8px"><div style="font-size:13px;font-weight:700;color:#1d4ed8;line-height:1.3;margin-bottom:7px">${esc(k)}</div>${points(o.x)}</td></tr></table>`;
      w += `<div style="margin-top:${w ? 18 : 10}px${w ? ';padding-top:14px;border-top:2px solid #b9cbee' : ''}"><div style="font-size:13px;font-weight:700;color:#1d4ed8;line-height:1.3">${esc(who)}</div><div style="font-size:17px;font-weight:700;color:#0f1b2d;line-height:1.35;margin-top:3px">${esc(y.lead)}</div>`
        + (e.issue ? areaBand(e.issue) : '')
        + (facts.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px">${facts.map(factRow).join('')}</table>` : '')
        + texts.map(textBox).join('') + `</div>`;
    }
    whyBox = `<tr><td style="padding:14px 24px 2px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef4ff;border:1px solid #c7d7f5;border-radius:14px"><tr><td style="padding:14px 16px 16px"><div style="font-size:16px;font-weight:700;color:#1d4ed8">Powód powiadomienia${events.length > 1 ? ` (liczba zmian: ${events.length})` : ''}</div>${w}</td></tr></table></td></tr>`;
  }
  h += whyBox;
  // State at the moment of sending, one row per source: tenants (Service health), public status pages, Azure subscriptions, own probes.
  const few = (n, one, some, many) => (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? some : many);
  const tenantsRead = (st.health || []).filter((x) => x.ok).length;
  const reach = (i) => { const n = (i.tenants || []).length; return !tenantsRead || !n ? '' : n >= tenantsRead ? `wykryto we wszystkich tenantach (${tenantsRead})` : `wykryto w ${n} z ${tenantsRead} tenantów`; };
  const nI = S.incidents.length; const nA = S.advisories.length;
  const nU = S.advisories.filter((i) => i.att).length;
  const shVals = !S.healthRead ? [['brak odczytu', 'mute']] : [[nI ? `Incydenty: ${nI}${reach(S.incidents[0]) && nI === 1 ? `, ${reach(S.incidents[0])}` : ''}` : 'Incydenty: brak', nI ? 'crit' : 'ok'], ...(nU ? [[`Utrudnienia w działaniu usług: ${nU}`, 'att']] : []), [nA - nU ? `Porady: ${nA - nU}` : 'Porady: brak', nA - nU ? 'warn' : 'ok']];
  const shArea = [...new Set(S.incidents.flatMap((x) => (x.geo || []).map((g) => g.n)))];
  if (S.healthRead && shArea.length) shVals.splice(1, 0, [`Obszar: ${shArea.join('; ')}`, 'crit']);
  const pubRead = !!(st.public && st.public.ok);
  const pubN = pubRead ? ((st.public.m365 && st.public.m365.status && st.public.m365.status !== 'Available' ? 1 : 0) + (st.azure && st.azure.ok && Array.isArray(st.azure.items) ? st.azure.items.length : 0)) : 0;
  const pubTxt = !pubRead ? 'brak odczytu' : pubN ? `${pubN} ${few(pubN, 'zgłoszenie', 'zgłoszenia', 'zgłoszeń')}` : 'brak incydentów';
  const azh = st.azureHealth || {}; const azN = (azh.items || []).filter((x) => x.active).length; const azSubs = azh.subs || 0;
  const azTxt = !azh.ok ? 'brak odczytu' : !azSubs ? 'brak subskrypcji w odczycie' : azN ? `${azN} ${few(azN, 'aktywny problem', 'aktywne problemy', 'aktywnych problemów')}` : `brak aktywnych problemów (subskrypcje: ${azSubs})`;
  // Numbered table of services with a deviation; the number sits in a rounded tile.
  const azTable = (items) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:9px;border-top:1px solid #b4bfce">${items.slice(0, 12).map((i, k) => `<tr><td width="38" style="padding:7px 0;border-bottom:1px solid #dfe5ee"><div style="width:26px;height:26px;line-height:26px;border-radius:8px;text-align:center;font-size:13px;font-weight:700;background:#e6f0ff;color:#0f2a55">${k + 1}</div></td><td style="padding:7px 8px 7px 0;border-bottom:1px solid #dfe5ee;font-size:14px;font-weight:600;color:#0f1b2d;line-height:1.35">${esc(i.service)}${i.region ? `<div style="font-size:12.5px;font-weight:400;color:#64748b">${esc(i.region)}</div>` : ''}</td><td align="right" style="padding:7px 0;border-bottom:1px solid #dfe5ee;font-size:14px;font-weight:700;color:${COL[i.level]};white-space:nowrap">${esc(i.label)}</td></tr>`).join('')}</table>${items.length > 12 ? `<div style="font-size:12.5px;color:#64748b;margin-top:6px">Pozostałe: ${items.length - 12}. ${a(LINK.portal + '#/regiony', 'Pełna lista w portalu')}.</div>` : ''}`;
  const grp = (t) => `<tr><td style="padding:10px 24px 6px;font-size:13px;font-weight:700;color:#0f2a55;letter-spacing:.01em">${esc(t)}</td></tr>`;
  const row = (label, note, value, c) => { const vals = Array.isArray(value) ? value : [[value, c]]; return `<tr><td style="padding:0 24px 9px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #b4bfce;border-left:5px solid ${COL[c]};border-radius:12px;background:#f8fafc"><tr><td style="padding:11px 14px 12px"><div style="font-size:14px;font-weight:700;color:#0f1b2d;line-height:1.35">${esc(label)}</div>${note ? `<div style="font-size:12.5px;color:#64748b;line-height:1.35;margin-top:1px">${esc(note)}</div>` : ''}${vals.map(([v, vc]) => `<div style="font-size:16px;font-weight:700;color:${COL[vc]};line-height:1.4;margin-top:5px">${dot(vc)}${esc(v)}</div>`).join('')}</td></tr></table></td></tr>`; };
  // Connections: sign-in and read per tenant, Azure subscriptions visible to the application. Labels are the public ones.
  const cAll = (st.health || []).filter(Boolean); const cBad = cAll.filter((x) => !x.ok || x.lastError).map((x) => x.label);
  const cAzBad = ((azh.tenants || []).filter((t) => !t.ok)).length;
  const connVals = !cAll.length ? [['brak skonfigurowanych tenantów', 'mute']] : [
    [`Tenanty: ${cAll.length - cBad.length} z ${cAll.length} połączone${cBad.length ? `; brak połączenia: ${cBad.join(', ')}` : ''}`, cBad.length ? 'crit' : 'ok'],
    [!azh.ok ? 'Subskrypcje Azure: brak odczytu' : cAzBad ? `Subskrypcje Azure: ${azSubs}; odczyt nie działa w tenantach: ${cAzBad}` : `Subskrypcje Azure: ${azSubs}`, !azh.ok ? 'mute' : cAzBad ? 'warn' : 'ok'],
  ];
  const azs = st.azstatus || {}; const azG = azs.ok ? byRegion(azs) : []; const azW = azG.some((g) => g.worst === 'crit') ? 'crit' : azG.some((g) => g.worst === 'warn') ? 'warn' : azG.length ? 'info' : 'ok';
  const azsVals = !azs.ok ? [['brak odczytu', 'mute']] : !azG.length ? [[`wszystkie usługi w normie (usługi: ${azs.services}, regiony: ${azs.regions})`, 'ok']] : [[`Regiony z odstępstwem: ${azG.length}`, azW], [`Usługi z odstępstwem: ${new Set(azs.items.map((i) => i.service)).size}`, azW]].concat(azG.length > 4 ? byService(azs).slice(0, 5).map((x) => [`${x.service}: regiony ${x.regions}`, x.worst]) : azG.map((g) => [`${g.region}: ${g.items.slice(0, 3).map((i) => i.service).join(', ')}${g.items.length > 3 ? ` i ${g.items.length - 3} kolejnych` : ''}`, g.worst]));
  h += h2('Stan według źródeł w chwili wysyłki')
    + grp('Microsoft 365')
    + row('Service health w tenantach testowych', 'widok administratora tenanta', shVals, !S.healthRead ? 'mute' : nI ? 'crit' : nA ? 'warn' : 'ok')
    + row('Publiczne strony stanu usług Microsoft', 'status.cloud.microsoft i kanał zdarzeń azure.status.microsoft', pubTxt, !pubRead ? 'mute' : pubN ? 'crit' : 'ok')
    + grp('Azure')
    + row('Strona stanu Azure: usługi w regionach', `azure.status.microsoft${azs.fetched ? `, odczyt ${fdt(azs.fetched)}` : ''}`, azsVals, !azs.ok ? 'mute' : azW)
    + row('Azure Service Health w subskrypcjach', '', azTxt, !azh.ok || !azSubs ? 'mute' : azN ? 'crit' : 'ok')
    + row('Regiony Azure', 'pomiar własny', S.regionsAll ? `${S.regionsAll - S.regionsDown} z ${S.regionsAll} odpowiada` : 'brak odczytu', !S.regionsAll ? 'mute' : S.regionsDown ? 'warn' : 'ok')
    + grp('Portal')
    + row('Połączenia portalu', 'logowanie aplikacji i odczyt danych', connVals, !cAll.length ? 'mute' : cBad.length ? 'crit' : cAzBad ? 'warn' : 'ok')
    + row('Sondy HTTP portalu', '', `${S.probesAll - S.probesDown} z ${S.probesAll} odpowiada`, S.probesDown ? 'crit' : 'ok')
    + (pubRead && !pubN && nI ? `<tr><td style="padding:0 24px;font-size:12.5px;color:#64748b;line-height:1.5">Publiczna strona stanu usług Microsoft 365 pokazuje tylko awarie, które odcinają dostęp do centrum administracyjnego. Dlatego incydent widoczny w Service health tenanta może na niej nie występować.</td></tr>` : '');

  if (events.length) {
    h += h2(events.length > 1 ? `Zgłoszenia, których dotyczy wiadomość (${events.length})` : 'Zgłoszenie, którego dotyczy wiadomość');
    for (const e of events.slice(0, 8)) {
      if (e.issue) {
        const kind = e.att ? (e.type === 'closed' ? `${ATT_NAME}: zgłoszenie zamknięte przez Microsoft` : `${ATT_NAME} (ocena portalu; według Microsoft: porada)`) : e.type === 'new' ? (isIncident(e.issue) ? (e.reclass ? 'Porada przeklasyfikowana na incydent' : e.reopened ? 'Incydent otwarty ponownie' : 'Nowy incydent') : 'Nowa porada') : e.type === 'closed' ? (isFalse(e.issue) ? 'Incydent zamknięty jako fałszywy alarm' : 'Incydent zamknięty') : e.type === 'withdrawn' ? 'Incydent wycofany z Service health' : e.type === 'restored' ? 'Incydent przywrócony w Service health' : e.type === 'downgraded' ? 'Incydent przeklasyfikowany na poradę' : `Aktualizacja Microsoft${e.prevStatus ? `: ${hstWord(e.prevStatus)} → ${hstWord(e.issue.status)}` : ''}`;
        h += issueCard(e.issue, kind, e.sev, true, events.filter((x) => x.issue).length > 1 ? ++evNo : 0);
      } else if (e.azi) {
        const z = e.azi; const i = z.inc; const lab = z.kind === 'new' ? 'Nowy incydent Azure' : z.kind === 'update' ? 'Aktualizacja incydentu Azure' : 'Incydent Azure zdjęty ze strony stanu';
        const sv = z.services.slice(0, 12).map((x, k) => `<tr><td style="padding:7px 0;${k ? 'border-top:1px solid #d6dde8;' : ''}font-size:14px;font-weight:600;color:#0f1b2d">${esc(x.service)}</td><td align="right" style="padding:7px 0;${k ? 'border-top:1px solid #d6dde8;' : ''}font-size:13.5px;font-weight:700;color:${COL[x.worst]};white-space:nowrap">regiony: ${x.regions}</td></tr>`).join('');
        const parts = (i.parts || []).map((q) => `<div style="margin-top:11px">${q.h ? `<div style="font-size:12.5px;font-weight:700;color:#334155">${esc(q.h)}</div>` : ''}<div style="font-size:14px;line-height:1.55;color:#0f1b2d;margin-top:2px;overflow-wrap:anywhere">${esc(q.t)}</div></div>`).join('');
        const regs = [...new Set(z.regions)];
        h += `<tr><td style="padding:6px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #b4bfce;border-left:4px solid ${COL[e.sev]};border-radius:12px"><tr><td style="padding:13px 16px"><div style="font-size:12.5px;font-weight:700;color:${COL[e.sev]}">${lab}</div><div style="font-size:19px;font-weight:700;color:#0f1b2d;line-height:1.3;margin-top:3px">${esc(i.title)}</div>`
          + fact('Identyfikator Microsoft', esc(i.id || 'brak')) + (i.updated ? fact('Ostatnia aktualizacja według Microsoft', esc(warsawFull(i.updated))) : '')
          + (z.first ? fact('Na stronie stanu Azure od', esc(warsawFull(z.first))) : '') + (z.kind === 'closed' ? fact('Czas widoczności na stronie stanu', esc(span(z.durationMin))) : '')
          + (parts ? `<div style="margin-top:12px;border:1px solid #c9d3e0;border-radius:10px;padding:4px 14px 13px;background:#f6f8fb"><div style="font-size:12.5px;font-weight:700;color:#4f46e5;margin-top:9px">${z.kind === 'closed' ? 'Ostatni komunikat Microsoft (oryginał)' : 'Komunikat Microsoft (oryginał)'}</div>${parts}</div>` : fact('Komunikat Microsoft', 'strona stanu nie podaje opisu incydentu'))
          + (sv ? `<div style="font-size:12.5px;font-weight:700;color:#334155;margin-top:14px">${z.kind === 'closed' ? 'Pozostałe odstępstwa w tabeli stanu Azure' : 'Zasięg według tabeli stanu Azure'}: regiony ${z.regions.length}, usługi ${z.services.length}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;border-top:1px solid #b4bfce">${sv}</table>${z.services.length > 12 ? fact('Kolejne usługi', String(z.services.length - 12)) : ''}${fact('Regiony', esc(regs.slice(0, 30).join(', ') + (regs.length > 30 ? ` i ${regs.length - 30} kolejnych` : '')))}` : (z.kind === 'closed' ? fact('Tabela stanu Azure', 'bez odstępstw') : ''))
          + (z.kind === 'closed' ? fact('Co dalej', 'Microsoft publikuje przegląd po incydencie (Post Incident Review) na stronie historii stanu Azure, zwykle w ciągu kilku dni') : fact('Kolejne wiadomości', `po każdej aktualizacji Microsoft, najwyżej jedna na ${AZ_INC_UPDATE_MIN} minut; zmiany w pojedynczych regionach nie są wysyłane osobno`))
          + `${links([[LINK.azure, 'Strona stanu Azure'], [LINK.azureHistory, 'Historia incydentów Azure'], [`${SITE}#/regiony`, 'Regiony Azure w portalu']])}</td></tr></table></td></tr>`;
      } else if (e.azw) {
        const w = e.azw; const sv = w.services.slice(0, 12).map((x, k) => `<tr><td style="padding:7px 0;${k ? 'border-top:1px solid #d6dde8;' : ''}font-size:14px;font-weight:600;color:#0f1b2d">${esc(x.service)}</td><td align="right" style="padding:7px 0;${k ? 'border-top:1px solid #d6dde8;' : ''}font-size:13.5px;font-weight:700;color:${COL[x.worst]};white-space:nowrap">regiony: ${x.regions}</td></tr>`).join('');
        h += `<tr><td style="padding:6px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #b4bfce;border-left:4px solid ${COL[e.sev]};border-radius:12px"><tr><td style="padding:13px 16px"><div style="font-size:12.5px;font-weight:700;color:${COL[e.sev]}">Azure: odstępstwo według strony stanu, regiony: ${w.regions.length}</div><div style="font-size:19px;font-weight:700;color:#0f1b2d;line-height:1.3;margin-top:3px">${esc(w.incident ? w.incident.title : 'Odstępstwo w wielu regionach')}</div>`
          + (w.incident ? fact('Identyfikator Microsoft', esc(w.incident.id || 'brak')) + fact('Komunikat Microsoft (oryginał)', esc(cut(w.incident.text, 640))) : fact('Komunikat Microsoft', 'strona stanu nie podaje opisu incydentu'))
          + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;border-top:1px solid #b4bfce">${sv}</table>${w.services.length > 12 ? fact('Kolejne usługi', String(w.services.length - 12)) : ''}`
          + fact('Regiony', esc((() => { const u = [...new Set(w.regions)]; return u.slice(0, 80).join(', ') + (u.length > 80 ? ` i ${u.length - 80} kolejnych` : ''); })()))
          + fact('Kolejne wiadomości', `przez ${AZ_WIDE_COOLDOWN_MIN / 60} godziny portal nie wysyła osobnych wiadomości o następnych regionach; bieżący stan jest w zakładce „Regiony Azure”`)
          + `${links([[`${SITE}#/regiony`, 'Regiony Azure w portalu'], [LINK.azure, 'Strona stanu Azure']])}</td></tr></table></td></tr>`;
      } else if (e.az) {
        h += `<tr><td style="padding:6px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #b4bfce;border-left:4px solid ${COL[e.sev]};border-radius:12px"><tr><td style="padding:13px 16px"><div style="font-size:12.5px;font-weight:700;color:${COL[e.sev]}">Azure: odstępstwo według strony stanu</div><div style="font-size:19px;font-weight:700;color:#0f1b2d;line-height:1.3;margin-top:3px">${esc(e.az.region)}</div>${azTable(e.az.items)}</td></tr></table></td></tr>`;
      } else if (e.probe) {
        h += `<tr><td style="padding:6px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #b4bfce;border-left:4px solid ${COL[e.sev]};border-radius:8px"><tr><td style="padding:13px 16px"><div style="font-size:11px;font-weight:700;color:${COL[e.sev]}">${esc(KIND[e.type])}</div><div style="font-size:15px;font-weight:600;color:#0f1b2d;margin-top:5px">${esc(`${e.probe.name}: ${e.probe.what}`)}</div>${fact('Wynik', esc(e.type === 'probe-down' ? `dwa kolejne nieudane pomiary, ostatni kod odpowiedzi: ${e.probe.last?.code || 'brak odpowiedzi'}` : `ostatni pomiar poprawny, ${e.probe.last?.ms} ms`))}${(() => { const f = probeFacts(e); return fact('Stan obecny', esc(f.now.map((x) => `${x[0]}: ${x[1]}`).join('; '))) + fact('Stan zwykły', esc(f.normal.map((x) => `${x[0]}: ${x[1]}`).join('; '))); })()}${fact('Sprawdzany adres', esc(e.probe.url || ''))}${fact('Zastrzeżenie', 'pomiar z jednej lokalizacji (GitHub Actions); brak odpowiedzi nie przesądza o awarii usługi')}${links([[LINK.probes, 'Sondy HTTP w portalu'], [`${SITE}#/sygnaly`, 'Panel sygnalizacyjny'], [LINK.m365, 'Publiczna strona stanu usług']])}</td></tr></table></td></tr>`;
      } else {
        h += `<tr><td style="padding:6px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #b4bfce;border-left:4px solid ${COL.crit};border-radius:8px"><tr><td style="padding:13px 16px"><div style="font-size:11px;font-weight:700;color:${COL.crit}">${esc(KIND.signal)}</div><div style="font-size:15px;font-weight:600;color:#0f1b2d;margin-top:5px">${esc(e.name)}</div>${fact('Źródło', esc(e.signal.source || ''))}${(() => { const f = signalFacts(e); return fact('Stan obecny', esc(f.now.map((x) => `${x[0]}: ${x[1]}`).join('; '))) + fact('Stan zwykły', esc(f.normal.map((x) => `${x[0]}: ${x[1]}`).join('; '))); })()}${links([[LINK.analysis, 'Sygnały zewnętrzne w portalu'], [`${SITE}#/telemetria`, 'Wykresy w zakładce „Telemetria”']])}</td></tr></table></td></tr>`;
      }
    }
    if (events.length > 8) h += `<tr><td style="padding:6px 24px;font-size:13px;color:#475569">Pozostałe zmiany: ${events.length - 8}. Pełna lista: ${a(LINK.portal, 'dziennik zmian w portalu')}.</td></tr>`;
  }

  const shown = new Set(events.filter((e) => e.issue).map((e) => e.issue.id));
  const rest = S.open.filter((i) => !shown.has(i.id));
  if (rest.length) {
    const more = (n) => `<tr><td style="padding:6px 24px;font-size:13px;color:#475569">Pozostałe zgłoszenia: ${n}. ${a(LINK.issues, 'Pełna lista w portalu')}.</td></tr>`;
    const rI = rest.filter(isIncident); const rA = rest.filter((i) => !isIncident(i));
    if (rI.length) { h += h2(shown.size ? `Pozostałe otwarte incydenty Microsoft (${rI.length})` : `Otwarte incydenty Microsoft (${rI.length})`); rI.slice(0, 10).forEach((i, k) => { h += issueCard(i, '', 'crit', false, k + 1); }); if (rI.length > 10) h += more(rI.length - 10); }
    if (rA.length) { h += h2(`Otwarte porady Microsoft (${rA.length})`); rA.slice(0, 10).forEach((i, k) => { h += issueCard(i, '', 'warn', false, k + 1); }); if (rA.length > 10) h += more(rA.length - 10); }
  } else if (!events.length && S.healthRead) h += `<tr><td style="padding:14px 24px 0;font-size:14px;color:#334155">${dot('ok')}Microsoft nie zgłasza otwartych incydentów ani porad w tenantach testowych.</td></tr>`;

  const wd = (Array.isArray(st.withdrawn) ? st.withdrawn : []).filter((w) => !shown.has(w.id));
  if (wd.length) {
    h += h2(`Incydenty wycofane przez Microsoft w ostatnich 7 dniach (${wd.length})`);
    h += `<tr><td style="padding:0 24px 4px;font-size:13px;color:#475569;line-height:1.5">Microsoft usunął te zgłoszenia z Service health bez oznaczenia zamknięcia i bez komunikatu końcowego.</td></tr>`;
    for (const w of wd.slice(0, 6)) h += `<tr><td style="padding:6px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #b4bfce;border-left:4px solid #64748b;border-radius:12px"><tr><td style="padding:13px 16px"><div style="font-size:15px;font-weight:600;color:#0f1b2d;line-height:1.35">${esc(w.title)}</div><div style="margin-top:6px"><span style="display:inline-block;padding:2px 9px;border-radius:999px;background:#eef2f7;color:#475569;font-size:12px;font-weight:700;white-space:nowrap">Wycofany incydent</span> &nbsp;<span style="font-size:14px;font-weight:700;color:#0f1b2d">${esc(w.id)}</span></div>${fact('Usługa', esc(w.service || 'brak danych'))}${fact('Ostatni znany stan', esc(hstWord(w.status)))}${fact('Początek', esc(both(w.start)))}${fact('Ostatnia zmiana po stronie Microsoft', esc(both(w.last)))}${w.gone ? fact('Ostatnio widoczny w odczycie', esc(both(w.gone))) : ''}${links([[LINK.analysis, 'Karta analizy incydentu']])}</td></tr></table></td></tr>`;
  }

  const closedAll = S.closed.filter((i) => !shown.has(i.id));
  if (closedAll.length) {
    h += h2(`Incydenty zamknięte przez Microsoft w ostatnich 7 dniach (${closedAll.length})`);
    closedAll.slice(0, 3).forEach((i, k) => { h += issueCard(i, '', 'ok', false, k + 1); });
    h += `<tr><td style="padding:6px 24px;font-size:13px;color:#475569;line-height:1.5">${closedAll.length > 3 ? `Pozostałe zamknięte incydenty: ${closedAll.length - 3}. ` : ''}${a(LINK.analysis, 'Karty analizy zamkniętych incydentów')} &nbsp;·&nbsp; ${a(LINK.issues, 'Rejestr incydentów')}</td></tr>`;
  }

  const bad = S.m.filter((g) => g.down || (g.avail !== null && g.avail < 100));
  const avAll = S.m.filter((g) => g.avail !== null);
  const avg = avAll.length ? avAll.reduce((n, g) => n + g.avail, 0) / avAll.length : null;
  const sg = st.signals || {};
  const SW = { ok: 'bez odchyleń', warn: 'odchylenie', crit: 'duże odchylenie' };
  const sc = (k) => (['ok', 'warn', 'crit'].includes(sg[k]?.state) ? sg[k].state : 'mute');
  const meas = [];
  if (avg !== null) meas.push(['Sondy HTTP', 'średnia dostępność z 24 godzin', `${avg.toFixed(2).replace('.', ',')}%`, S.probesDown ? 'crit' : avg < 100 ? 'warn' : 'ok']);
  if (sg.atlas?.n) meas.push(['Sondy RIPE Atlas', 'osiągalność sieci Microsoft', `${String(sg.atlas.reach).replace('.', ',')}%, ${SW[sg.atlas.state] || 'brak oceny'}`, sc('atlas')]);
  if (sg.bgp?.v4) meas.push(['Trasy BGP', 'ogłoszenia sieci Microsoft', SW[sg.bgp.state] || 'brak oceny', sc('bgp')]);
  if (sg.radar?.configured && sg.radar.values) meas.push(['Cloudflare Radar', 'ruch do sieci Microsoft', SW[sg.radar.state] || 'brak oceny', sc('radar')]);
  const rows = daily ? S.m : bad;
  if (meas.length || rows.length) h += h2('Pomiary własne i sygnały zewnętrzne');
  if (meas.length) {
    const mt = 'padding:10px 14px;font-size:12.5px;font-weight:700;color:#64748b;text-align:left;border-bottom:2px solid #b4bfce';
    h += `<tr><td style="padding:0 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #b4bfce;border-radius:12px;background:#f8fafc"><tr><th style="${mt}">Pomiar</th><th style="${mt};text-align:right">Wynik</th></tr>`
      + meas.map(([k, sub, v, c], x) => { const bb = x === meas.length - 1 ? '' : 'border-bottom:1px solid #cdd5e0;'; return `<tr><td valign="middle" style="padding:10px 14px;${bb}"><div style="font-size:14px;font-weight:700;color:#0f1b2d;line-height:1.3">${esc(k)}</div><div style="font-size:12.5px;color:#64748b;line-height:1.35">${esc(sub)}</div></td><td valign="middle" style="padding:10px 14px;${bb}text-align:right;font-size:14.5px;font-weight:700;color:${COL[c]};line-height:1.35">${dot(c)}${esc(v)}</td></tr>`; }).join('')
      + `</table></td></tr>`;
  }
  if (rows.length) {
    const td = 'padding:8px 6px;border-bottom:1px solid #e5e9f0;font-size:13px;color:#1f2937';
    const th = 'padding:7px 6px;border-bottom:2px solid #d5dbe5;font-size:11px;color:#64748b;text-align:left';
    h += `<tr><td style="padding:14px 24px 0"><div style="font-size:14px;font-weight:700;color:#0f1b2d;margin-bottom:4px">${daily ? 'Sondy HTTP według usług' : 'Usługi z nieudanymi pomiarami lub dostępnością poniżej 100%'}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><th style="${th}">Usługa</th><th style="${th};white-space:nowrap">Sondy</th><th style="${th};text-align:right">Dostępność 24&nbsp;h</th><th style="${th};text-align:right">Mediana</th></tr>`;
    for (const g of rows) {
      const c = g.down === g.probes ? 'crit' : g.down ? 'warn' : 'ok';
      h += `<tr><td style="${td}">${esc(g.name)}</td><td style="${td};color:${COL[c]};font-weight:700;white-space:nowrap">${g.probes - g.down}&nbsp;z&nbsp;${g.probes}</td><td style="${td};text-align:right;white-space:nowrap">${g.avail === null ? 'brak' : `${g.avail.toFixed(2).replace('.', ',')}%`}</td><td style="${td};text-align:right;white-space:nowrap">${g.median === null ? 'brak' : `${g.median}&nbsp;ms`}</td></tr>`;
    }
    h += `</table></td></tr>`;
  }

  if (daily) {
    const seen = new Set();
    const dayAgo = new Date(now - 86400000).toISOString();
    const mc = (st.health || []).flatMap((x) => (x.ok ? x.messages || [] : [])).filter((x) => x && x.id && !seen.has(x.id) && seen.add(x.id) && String(x.modified || '') > dayAgo).sort((x, y) => (Number(!!y.major) - Number(!!x.major)) || String(y.modified).localeCompare(String(x.modified)));
    if (mc.length) {
      h += h2(`Centrum wiadomości Microsoft 365: zmiany z 24 godzin (${mc.length})`);
      h += `<tr><td style="padding:0 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">`;
      for (const x of mc.slice(0, 6)) h += `<tr><td style="padding:8px 0;border-bottom:1px solid #e5e9f0;font-size:13px;color:#1f2937;line-height:1.45"><a href="${esc(LINK.mc(x.id))}" style="font-family:Consolas,Menlo,monospace;font-weight:700;color:#0b63ce">${esc(x.id)}</a>${x.major ? ` &nbsp;${chip('Istotna zmiana', 'warn')}` : ''}${x.actionBy ? ` &nbsp;${chip(`Termin działania: ${fdt(x.actionBy).slice(0, 10)}`, 'info')}` : ''}<br>${esc(cut(x.title, 150))}</td></tr>`;
      h += `</table>${mc.length > 6 ? `<div style="font-size:13px;color:#475569;margin-top:8px">Pozostałe wiadomości: ${mc.length - 6}. ${a(LINK.messages, 'Pełna lista w portalu')}.</div>` : ''}</td></tr>`;
    }
  }

  h += `<tr><td style="padding:22px 24px 6px"><a href="${esc(events.some((e) => e.issue) ? LINK.issues : LINK.portal)}" style="display:inline-block;background:#0b63ce;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:8px">${esc(events.some((e) => e.issue) ? 'Otwórz incydenty w portalu' : 'Otwórz portal AzureMe Pulse')}</a></td></tr>`;
  h += `<tr><td style="padding:6px 24px 20px">${links([[LINK.portal, 'Przegląd'], [LINK.issues, 'Incydenty'], [LINK.analysis, 'Analiza incydentów'], [LINK.services, 'Stan usług'], [LINK.messages, 'Komunikaty Microsoft'], [LINK.adminHealth, 'Service health w centrum administracyjnym'], [LINK.m365, 'status.cloud.microsoft'], [LINK.azure, 'Azure Status']])}</td></tr>`;
  h += `<tr><td style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e5e9f0;border-radius:0 0 12px 12px;font-size:12px;line-height:1.55;color:#64748b">Wiadomość wygenerowana automatycznie przez AzureMe Pulse. Portal wysyła wiadomość, gdy Microsoft otworzy, zaktualizuje lub zamknie incydent, gdy własna sonda wykryje brak odpowiedzi usługi oraz raz na dobę jako raport. Stan Service health pochodzi z tenantów testowych; treść zgłoszeń jest cytowana w brzmieniu Microsoft, w skrócie. Odnośniki do centrum administracyjnego wymagają konta administratora tenanta, w którym zgłoszenie jest widoczne.</td></tr></table></td></tr></table></body></html>`;
  return { subject, html: h };
}

// Returns the notify state to store in the data file: the date of the last daily report and cooldown keys (no addresses).
// Zdarzenia o konfiguracji portalu (lista tenantów, lista adresatów) trafiają tylko do administratorów z pola admins.
const CONFIG_TYPES = new Set(['tenants', 'recipients']);
const validAddr = (a) => typeof a === 'string' && /^[^@\s]+@[^@\s]+$/.test(a);
// Adres w wiadomości dla administratora: dwa pierwsze znaki i domena. Pełny adres zna tylko właściciel pliku konfiguracji.
export const maskAddr = (a) => { const [u, d] = String(a).split('@'); return `${u.slice(0, 2)}…@${d || ''}`; };
// Skrót adresu do pliku danych: HMAC z kluczem z sekretu, więc adresu nie da się potwierdzić zgadywaniem.
export const addrKey = (a, tenant) => createHmac('sha256', `${tenant?.tenantId || ''}|${tenant?.clientId || ''}`).update(String(a).trim().toLowerCase()).digest('hex').slice(0, 16);
// Porównanie listy adresatów z poprzednim przebiegiem. Pierwszy przebieg tylko zapamiętuje listę.
export function recipientChanges(state, to, tenant) {
  const keys = to.map((a) => addrKey(a, tenant));
  const had = Array.isArray(state.rcp) ? state.rcp : null;
  const out = { keys, added: [], removed: 0, before: had ? had.length : keys.length, after: keys.length };
  if (had) { out.added = to.filter((a, k) => !had.includes(keys[k])); out.removed = had.filter((k) => !keys.includes(k)).length; }
  return out;
}
// Wiadomość o zmianie konfiguracji portalu: osobna, bez stanu usług i bez zgłoszeń Microsoft. Tylko dla administratorów.
export function buildConfigMail(st, config, now = Date.now()) {
  const F = 'font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif';
  const e0 = config[0];
  let h = `<div style="${F};font-size:15px;line-height:1.5;color:#0f172a;max-width:640px"><div style="font-size:12px;letter-spacing:.14em;font-weight:700;color:#0b63ce">AZUREME PULSE · KONFIGURACJA</div>`
    + `<div style="font-size:12.5px;color:#64748b;margin:2px 0 12px">${esc(warsawFull(new Date(now).toISOString()))}</div>`;
  for (const e of config) {
    const y = whyEvent(e);
    h += `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #b4c7e7;border-radius:12px;background:#eef4ff;margin:0 0 12px"><tr><td style="padding:14px 16px">`
      + `<div style="font-size:12px;font-weight:700;color:#1d4ed8">${esc(e.type === 'recipients' ? 'Adresaci powiadomień' : 'Lista monitorowanych tenantów')}</div>`
      + `<div style="font-size:16px;font-weight:700;margin:4px 0 10px">${esc(y.lead)}</div>`
      + y.items.map((x) => `<div style="border-top:1px solid #c9d7f0;padding:9px 0"><div style="font-size:14.5px;font-weight:700;color:#0f172a;margin:0 0 3px">${esc(x[0])}</div>${Array.isArray(x[1])
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;color:#1e293b">${x[1].map((r) => `<tr><td valign="top" width="46%" style="padding:2px 12px 2px 0;color:#475569">${esc(r[0])}</td><td valign="top" style="padding:1px 0">${esc(r[1])}</td></tr>`).join('')}</table>`
        : `<div style="font-size:14px;color:#1e293b">${esc(x[1])}</div>`}</div>`).join('')
      + `</td></tr></table>`;
  }
  h += `<p style="margin:0 0 8px;font-size:13.5px;color:#475569">Wiadomość dotyczy konfiguracji portalu i nie jest alertem o stanie usług. Portal wysyła ją jeden raz, po wykryciu zmiany. Szczegóły: <a href="${SITE}#/tenanty" style="color:#0b63ce">zakładka „Tenanty” w portalu</a>.</p></div>`;
  return { subject: `[AzureMe Pulse] ${eventSubject(e0)}${config.length > 1 ? ` (+${config.length - 1})` : ''}`, html: h };
}

// Powitanie nowego adresata: układ jak w powiadomieniach (pasek, nagłówek, ramka powodu, karty), ale bez odnośników, obrazów
// i adresu portalu – pierwsza wiadomość od nieznanego nadawcy jest oceniana przez filtry najsurowiej.
export function buildWelcome(st, now = Date.now()) {
  const F = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const card = (col, kind, title, txt) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;border:1px solid #b4bfce;border-left:5px solid ${col};border-radius:10px"><tr><td style="padding:12px 16px 13px"><div style="font-size:12.5px;font-weight:700;color:${col}">${kind}</div><div style="font-size:16.5px;font-weight:700;color:#0f1b2d;margin-top:2px">${title}</div><div style="font-size:14px;color:#334155;margin-top:4px;line-height:1.5">${txt}</div></td></tr></table>`;
  const html = `<div style="background:#eef1f6;padding:14px 10px;${F}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #b4bfce;border-top:8px solid ${COL.info}"><tr><td style="padding:22px 24px 24px">`
    + `<div style="font-size:12.5px;letter-spacing:.06em;font-weight:700;color:#0b63ce">AZUREME PULSE</div>`
    + `<h1 style="font-size:25px;font-weight:700;color:#0f1b2d;margin:6px 0 0;line-height:1.25">Witaj w AzureMe Pulse</h1>`
    + `<div style="font-size:14px;color:#64748b;margin-top:5px">${warsawFull(new Date(now).toISOString())} czasu polskiego</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;background:${BG.info};border:1px solid #c7d7f5"><tr><td style="padding:16px 20px 18px"><div style="font-size:17px;font-weight:700;color:${COL.info}">Powód wiadomości</div>`
    + `<div style="font-size:16px;font-weight:700;color:#0f1b2d;margin-top:10px;line-height:1.4">Administrator portalu dopisał Cię do listy odbiorców powiadomień.</div>`
    + `<div style="font-size:14.5px;color:#334155;margin-top:6px;line-height:1.55">Ta wiadomość nie wymaga żadnego działania.</div></td></tr></table>`
    + `<div style="font-size:17px;font-weight:700;color:#0f1b2d;margin-top:22px">Czym jest AzureMe Pulse</div>`
    + `<div style="font-size:14.5px;color:#334155;margin-top:6px;line-height:1.6">AzureMe Pulse to niezależny portal, który obserwuje stan usług Microsoft 365 i Azure. Łączy oficjalne komunikaty Microsoft z własnymi pomiarami dostępności usług i pokazuje je w jednym miejscu. Gdy stan się zmienia, portal wysyła powiadomienie.</div>`
    + `<div style="font-size:17px;font-weight:700;color:#0f1b2d;margin-top:22px">Będziesz otrzymywać</div>`
    + card(COL.crit, 'Od razu', 'Incydenty Microsoft 365 i Azure', 'Nowy incydent, każda aktualizacja Microsoft i zamknięcie. Z tytułem, opisem i zasięgiem.')
    + card(COL.warn, 'Od razu', 'Awarie wykryte przez sondy portalu', 'Gdy usługa przestaje odpowiadać na pomiar portalu oraz gdy odpowiedź wraca.')
    + card(COL.info, 'Raz dziennie', 'Raport dobowy', 'Stan wszystkich źródeł w jednej wiadomości, także wtedy, gdy nic się nie dzieje.')
    + `<div style="font-size:14px;color:#334155;margin-top:16px;line-height:1.55">Każde powiadomienie zaczyna się od ramki „Powód powiadomienia”, która mówi, co się zmieniło.</div>`
    + `<div style="font-size:13px;color:#64748b;margin-top:14px;line-height:1.6">Wiadomości nie zawierają identyfikatorów tenantów ani adresów skrzynek. Ta wiadomość nie zawiera odnośników ani załączników.<br>Aby zrezygnować z powiadomień, skontaktuj się z administratorem portalu AzureMe Pulse.</div>`
    + `</td></tr></table></div>`;
  return { subject: '[AzureMe Pulse] Powiadomienia o stanie usług Microsoft: pierwsza wiadomość', html };
}

// Komunikaty portalu do wszystkich adresatów (np. sprostowanie błędnej wiadomości): każdy wychodzi raz, do daty `until`.
// Treść bez odnośników, identyfikatorów i adresów. Nowy komunikat dopisuje się do listy; starych nie trzeba usuwać.
export const NOTICES = [
  {
    id: 'sprostowanie-2026-12-19-bgp',
    from: '2026-12-19T17:00:00Z',
    until: '2026-12-21T00:00:00Z',
    subject: '[AzureMe Pulse] Sprostowanie: wiadomość o trasach BGP z 19-12-2026 18:27 była fałszywym alarmem',
    title: 'Sprostowanie: fałszywy alarm',
    lead: 'Wiadomość „Sygnał zewnętrzny: duże odchylenie” o trasach BGP sieci Microsoft (AS8075), wysłana 19-12-2026 o 18:27 czasu polskiego, była fałszywym alarmem. Wynikała z błędnej odpowiedzi źródła danych, a nie ze zmiany w sieci Microsoft.',
    parts: [
      ['Co się stało', 'Zewnętrzne źródło danych (RIPEstat) podało 0 rozgłaszanych prefiksów, chociaż sieć Microsoft widziało 325 z 325 punktów obserwacyjnych. Portal potraktował tę wartość jako spadek liczby prefiksów z 1260 do 0 i wysłał powiadomienie po jednym odczycie.'],
      ['Co zostało poprawione', 'Taka odpowiedź źródła jest teraz traktowana jako brak wartości. Powiadomienie o dużym odchyleniu sygnału zewnętrznego wychodzi dopiero po potwierdzeniu w drugim odczycie. Wiadomości o sygnałach i sondach podają stan obecny i stan zwykły w liczbach oraz miejsce w portalu.'],
    ],
  },
];
export function buildNotice(n, now = Date.now()) {
  const F = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const html = `<div style="background:#eef1f6;padding:14px 10px;${F}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #b4bfce;border-top:8px solid ${COL.info}"><tr><td style="padding:22px 24px 24px">`
    + `<div style="font-size:12.5px;letter-spacing:.06em;font-weight:700;color:#0b63ce">AZUREME PULSE</div>`
    + `<h1 style="font-size:25px;font-weight:700;color:#0f1b2d;margin:6px 0 0;line-height:1.25">${esc(n.title)}</h1>`
    + `<div style="font-size:14px;color:#64748b;margin-top:5px">${warsawFull(new Date(now).toISOString())} czasu polskiego</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;background:${BG.info};border:1px solid #c7d7f5"><tr><td style="padding:16px 20px 18px"><div style="font-size:17px;font-weight:700;color:${COL.info}">Powód wiadomości</div>`
    + `<div style="font-size:16px;font-weight:700;color:#0f1b2d;margin-top:10px;line-height:1.45">${esc(n.lead)}</div>`
    + `<div style="font-size:14.5px;color:#334155;margin-top:6px;line-height:1.55">Ta wiadomość nie wymaga żadnego działania.</div></td></tr></table>`
    + n.parts.map(([k, v]) => `<div style="font-size:17px;font-weight:700;color:#0f1b2d;margin-top:22px">${esc(k)}</div><div style="font-size:14.5px;color:#334155;margin-top:6px;line-height:1.6">${esc(v)}</div>`).join('')
    + `<div style="font-size:13px;color:#64748b;margin-top:18px;line-height:1.6">Ta wiadomość nie zawiera odnośników ani załączników.<br>Aby zrezygnować z powiadomień, skontaktuj się z administratorem portalu AzureMe Pulse.</div>`
    + `</td></tr></table></div>`;
  return { subject: n.subject, html };
}
export function noticesDue(state, now = Date.now(), list = NOTICES) {
  const done = state?.notices || {};
  return list.filter((n) => done[n.id] === undefined && now >= Date.parse(n.from) && now < Date.parse(n.until));
}

// Numer zmiany w dzienniku zmian portalu: stały, rosnący, nadawany raz. Wpisy sprzed numeracji dostają numery od najstarszego.
// fresh i old są ułożone od najnowszego; zwraca listę od najnowszego i ostatni nadany numer.
export function numberEvents(fresh, old, seq) {
  let n = Number.isInteger(seq) && seq >= 0 ? seq : 0;
  const o = (Array.isArray(old) ? old : []).map((e) => ({ ...e }));
  for (const e of o) if (Number.isInteger(e.n) && e.n > n) n = e.n;
  for (let i = o.length - 1; i >= 0; i--) if (!Number.isInteger(o[i].n)) o[i].n = ++n;
  const f = (Array.isArray(fresh) ? fresh : []).map((e) => ({ ...e }));
  for (let i = f.length - 1; i >= 0; i--) f[i].n = ++n;
  return { events: [...f, ...o], seq: n };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Odstęp między wiadomościami przy liście dłuższej niż 25 adresów i jednostka oczekiwania po odpowiedzi 429 (zmienne dla testów).
const sendPauseMs = () => Number(process.env.PULSE_SEND_PAUSE_MS ?? 2100);
const retryUnitMs = () => Number(process.env.PULSE_RETRY_UNIT_MS ?? 1000);

export async function notify(prev, next, now = Date.now(), fetchImpl = fetch) {
  const state = { ...(prev.notify || {}) };
  // Wynik kontroli wiadomości (strażnik) dotyczy tylko bieżącego przebiegu.
  delete state.guard;
  let cfg;
  try { cfg = JSON.parse(process.env.PULSE_NOTIFY || 'null'); } catch { console.log('notify: PULSE_NOTIFY nie jest poprawnym JSON'); return state; }
  const to = [].concat(cfg?.to || []).filter(validAddr);
  const admins = [].concat(cfg?.admins || []).filter(validAddr);
  if (!cfg || !to.length || !cfg.from || !cfg.tenant) { console.log('notify: brak konfiguracji, pomijam'); return state; }
  let tenant = null;
  try { tenant = JSON.parse(process.env.PULSE_TENANTS || '[]').find((t) => t.label === cfg.tenant) || null; } catch { tenant = null; }
  const hasPrev = Array.isArray(prev.samples) && prev.samples.length > 0;
  const all = hasPrev ? mailEvents(prev, next, state, now, cfg) : [];
  const events = all.filter((e) => !CONFIG_TYPES.has(e.type));
  const config = all.filter((e) => CONFIG_TYPES.has(e.type));
  const rc = tenant ? recipientChanges(state, to, tenant) : null;
  if (rc && (rc.added.length || rc.removed)) config.push({ type: 'recipients', sev: 'info', added: rc.added.map(maskAddr), removed: rc.removed, before: rc.before, after: rc.after });
  const daily = dailyDue(prev, now);
  // Komunikaty portalu wychodzą tylko wtedy, gdy portal ma już poprzedni stan (pierwszy przebieg niczego nie wysyła).
  const notices = hasPrev ? noticesDue(state, now) : [];
  if (!events.length && !daily && !config.length && !notices.length) { console.log('notify: brak zmian wymagających wiadomości'); if (rc) state.rcp = rc.keys; return state; }
  try {
    if (!tenant) throw new Error('tenant nadawcy nie występuje w PULSE_TENANTS');
    const token = await graphToken(tenant, await githubOidcToken());
    // Każdy adresat dostaje osobną wiadomość ze swoim adresem w polu „Do”, więc adresaci nie widzą się nawzajem.
    // Limit Exchange Online to 30 wiadomości na minutę ze skrzynki: przy dłuższej liście wysyłka zwalnia.
    const post = (mail, address) => fetchImpl(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cfg.from)}/sendMail`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ message: { subject: mail.subject, body: { contentType: 'HTML', content: mail.html }, toRecipients: [{ emailAddress: { address } }] }, saveToSentItems: false }),
    });
    const send = async (mail, list) => {
      const seen = new Set();
      const uniq = list.filter((x) => { const k = String(x).trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
      const errors = [];
      let ok = 0;
      for (const [i, address] of uniq.entries()) {
        if (i && uniq.length > 25) await sleep(sendPauseMs());
        try {
          let r = await post(mail, address);
          if (r.status === 429) { await sleep(Math.min(30, Number(r.headers?.get?.('retry-after')) || 5) * retryUnitMs()); r = await post(mail, address); }
          if (r.status !== 202) throw new Error(`sendMail: HTTP ${r.status}`);
          ok++;
        } catch (e) { errors.push(String(e.message || e).slice(0, 60)); }
      }
      // Żaden adres nie trafia do dziennika: tylko liczby i kody błędów.
      if (!ok) throw new Error(errors[0] || 'sendMail: brak adresatów');
      if (errors.length) console.log(`notify: część wiadomości nie wyszła: ${errors.length} z ${uniq.length} (${[...new Set(errors)].join('; ')})`);
      return { ok, total: uniq.length };
    };
    if (events.length || daily) {
      const mail = buildMail(next, events, daily, now);
      // Strażnik: wiadomość wychodzi także wtedy, gdy wygląda podejrzanie; anomalia trafia do zgłoszenia.
      try { const g = lintMail(mail, events.length); if (g.length) { state.guard = g; console.log(`notify: strażnik zgłasza uwagi do wiadomości: ${g.map((x) => x.id).join(', ')}`); } } catch { /* kontrola nie może zatrzymać wysyłki */ }
      const res = await send(mail, to);
      if (res.ok < res.total) state.sendError = `część wiadomości nie wyszła: ${res.total - res.ok} z ${res.total}`; else delete state.sendError;
      console.log(`notify: wysłano (${events.map((e) => e.type).join(', ') || 'bez zdarzeń'}${daily ? ', raport dobowy' : ''}), osobnych wiadomości: ${res.ok} z ${res.total}`);
      if (daily) state.lastDaily = daily;
    }
    // Komunikat portalu: raz do każdego adresata; znacznik w stanie zapisuje się także przy wysyłce częściowej, żeby nikt nie dostał go dwa razy.
    for (const n of notices) {
      const res = await send(buildNotice(n, now), to);
      state.notices = { ...(state.notices || {}), [n.id]: Math.floor(now / 60000) };
      console.log(`notify: wysłano komunikat portalu (${n.id}), osobnych wiadomości: ${res.ok} z ${res.total}`);
    }
    // Zmiany konfiguracji: tylko administratorzy. Bez pola admins wiadomość nie wychodzi do nikogo.
    if (config.length) {
      if (admins.length) { const res = await send(buildConfigMail(next, config, now), admins); console.log(`notify: wysłano administratorom (${config.map((e) => e.type).join(', ')}), osobnych wiadomości: ${res.ok} z ${res.total}`); }
      else console.log(`notify: zmiana konfiguracji (${config.map((e) => e.type).join(', ')}) bez wiadomości: PULSE_NOTIFY nie ma pola admins`);
    }
    // Powitanie: jedna wiadomość do każdego nowego adresu, osobno, żeby adresaci nie widzieli się nawzajem.
    for (const a of (rc ? rc.added : []).slice(0, 5)) { await send(buildWelcome(next, now), [a]); console.log('notify: wysłano powitanie do nowego adresata'); }
    if (rc) state.rcp = rc.keys;
  } catch (e) {
    // The address must not reach the log, so only the message of the error is printed.
    console.log(`notify: błąd wysyłki: ${String(e.message || e).slice(0, 160)}`);
    // Do danych publicznych trafia tylko kod odpowiedzi, bez treści błędu.
    state.sendError = (String(e.message || e).match(/HTTP \d{3}/) || ['błąd bez kodu odpowiedzi'])[0];
  }
  return state;
}
// Sender for notifications must be an existing mailbox (user or shared) in the tenant named in PULSE_NOTIFY.
