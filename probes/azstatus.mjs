// AzureMe Pulse: the public Azure status page (azure.status.microsoft) as a table of services and regions.
// Microsoft publishes no API for this table, so the HTML is read. Only cells other than "Good" are kept: the page has about 250 services
// in about 60 regions, and a complete copy would be noise. A reading that does not look like the known layout is reported as failed
// (ok: false) and never as "everything is fine".
import { REGIONS } from './regions.mjs';

export const STATUS_URL = 'https://azure.status.microsoft/en-us/status';
export const MIN_INTERVAL_MIN = 14; // the page is about 7 MB, so it is read every third run
// Geography tabs of the page that the portal uses; Azure Government and Jio are not available to ordinary customers.
const ZONES = { americas: 'am', europe: 'eu', asia: 'ap', 'middle-east-africa': 'mea', 'azure-china': 'cn' };
const ICON = { 'svg-health-information': 'info', 'svg-health-warning': 'warn', 'svg-health-error': 'crit' };
const WORD = { info: 'Informacja', warn: 'Ostrzeżenie', crit: 'Awaria' };
const ID = new Map(REGIONS.map((r) => [r[1].toLowerCase(), r[0]]));
const text = (h) => String(h || '').replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;|&#160;/g, ' ').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

// Returns { ok, error, services, regions, cells, total, items: [{ zone, region, id, service, cat, level, label }], cn: [region names], banner, incidents: [{ id, title, sev, updated, parts: [{ h, t }], text }] }.
// A service with a deviation is listed twice in each geography table (once at the top, once in its category): it is kept once.
export const MAX_ITEMS = 1200;
export function parseStatus(html) {
  const out = { ok: false, error: '', services: 0, regions: 0, cells: 0, total: 0, items: [], cn: [], banner: '', incidents: [] };
  const seenItem = new Map();
  // Active incidents above the tables: tracking ID, title and Microsoft's statement.
  for (const b of html.matchAll(/<meta name="Tracking ID" content="([^"]*)"\s*\/?>\s*<p class="incident-semibold">([\s\S]*?)<\/p>([\s\S]*?)(?=<meta name="Tracking ID"|<div class="row incidents |<div id="status-content"|<table|$)/g)) {
    const title = text(b[2]).slice(0, 200); if (!title || out.incidents.some((x) => x.id === b[1] && x.title === title)) continue;
    // Severity icon of the block, Microsoft's sections ("Impact Statement", "Current Status", "What happened?" ...) and the time of Microsoft's last update.
    const lab = [...html.slice(Math.max(0, b.index - 1500), b.index).matchAll(/data-label="(Warning|Critical|Error|Information)"/g)].pop();
    const sev = !lab ? 'warn' : /Critical|Error/.test(lab[1]) ? 'crit' : lab[1] === 'Information' ? 'info' : 'warn';
    const up = b[3].match(/last updated at\s+(\d{1,2}):(\d{2})\s+UTC\s+on\s+(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
    const mon = up ? ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(up[4].slice(0, 3).toLowerCase()) : -1;
    const updated = mon >= 0 ? new Date(Date.UTC(+up[5], mon, +up[3], +up[1], +up[2])).toISOString() : '';
    const body = b[3].replace(/<p>\s*This message was last updated[\s\S]*?<\/p>/i, '');
    const parts = [];
    for (const m of body.matchAll(/<strong>\s*([^<]{2,90}?)\s*:?\s*<\/strong>\s*:?([\s\S]*?)(?=<p>\s*<strong>|<strong>[^<]{2,90}<\/strong>\s*:|$)/g)) {
      const t = text(m[2].replace(/<li[^>]*>/g, ' • ')).replace(/^[:\s]+/, '').slice(0, 1400); if (t && parts.length < 8) parts.push({ h: text(m[1]).replace(/[:\s]+$/, '').slice(0, 90), t });
    }
    if (!parts.length) { const t = text(body).slice(0, 1400); if (t) parts.push({ h: '', t }); }
    out.incidents.push({ id: text(b[1]).slice(0, 20), title, sev, updated, parts, text: text(body).slice(0, 700) });
    if (out.incidents.length >= 5) break;
  }
  const seenRegion = new Set(); const seenService = new Set(); let tables = 0;
  const re = /<table[^>]*data-zone-name="([a-z-]+)"[^>]*>([\s\S]*?)<\/table>/g; let m;
  while ((m = re.exec(html))) {
    const zone = ZONES[m[1]];
    if (m[1] === 'current-impact') { const b = text((m[2].match(/<tr class="current-incident">([\s\S]*?)<\/tr>/) || [])[1]); if (b && !/no active events/i.test(b)) out.banner = b.slice(0, 300); continue; }
    if (!zone) continue;
    const head = (m[2].match(/<thead[\s\S]*?<\/thead>/) || [''])[0];
    const cols = [...head.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((x) => text(x[1]).replace(/^[*†‡§]\s*/, '').trim()).slice(1);
    if (!cols.length) continue;
    tables += 1;
    if (zone === 'cn') out.cn = cols.filter((c) => !/non-regional/i.test(c));
    cols.forEach((c) => { if (!/non-regional/i.test(c)) seenRegion.add(`${zone}|${c}`); });
    let cat = '';
    for (const r of m[2].matchAll(/<tr([^>]*)>([\s\S]*?)<\/tr>/g)) {
      if (/status-category/.test(r[1])) { cat = text(r[2]); continue; }
      const tds = [...r[2].matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/g)];
      if (tds.length < 2 || !/status-cell/.test(tds[1][1])) continue;
      const service = text(tds[0][2]);
      if (!service) continue;
      seenService.add(service);
      tds.slice(1).forEach((c, k) => {
        out.cells += 1;
        const label = (c[2].match(/data-label="([^"]*)"/) || [])[1] || text(c[2]);
        const icon = (c[2].match(/xlink:href="#([a-z-]+)"/) || [])[1] || '';
        if (icon === 'svg-check' || icon === 'svg-health-unknown' || /^(good|not available)$/i.test(label) || (!label && !icon)) return;
        const level = ICON[icon] || (/critical|error|outage/i.test(label) ? 'crit' : /warn|degrad/i.test(label) ? 'warn' : 'info');
        const region = cols[k] || '';
        const reg = /non-regional/i.test(region) ? 'Non-Regional' : region; const key = `${zone}|${reg}|${service}`; const had = seenItem.get(key);
        if (had) { if (!had.cat && cat) had.cat = cat; return; }
        out.total += 1;
        const item = { zone, region: reg, id: ID.get(region.toLowerCase()) || '', service, cat, level, label: WORD[level], raw: label.slice(0, 60) };
        seenItem.set(key, item);
        if (out.items.length < MAX_ITEMS) out.items.push(item);
      });
    }
  }
  out.services = seenService.size; out.regions = seenRegion.size;
  // The known layout has four public geography tables with thousands of cells; anything much smaller means the page changed or was not delivered whole.
  if (tables < 4 || out.cells < 3000 || out.regions < 30) { out.error = `nieznany układ strony (tabele: ${tables}, komórki: ${out.cells}, regiony: ${out.regions})`; out.items = []; return out; }
  if (!out.banner && out.incidents.length) out.banner = out.incidents[0].title;
  out.ok = true;
  return out;
}

export async function readStatusTable(prev = null, now = Date.now(), fetchImpl = fetch) {
  if (prev?.ok && prev.fetched && now - Date.parse(prev.fetched) < MIN_INTERVAL_MIN * 60000) return prev;
  let res;
  try {
    const r = await fetchImpl(STATUS_URL, { signal: AbortSignal.timeout(45000), headers: { accept: 'text/html', 'user-agent': 'Mozilla/5.0 (compatible; AzureMePulse/1.0; +https://pulse.azureme.pl)' } });
    if (r.status !== 200) res = { ok: false, error: `kod ${r.status}`, items: [] };
    else res = parseStatus(await r.text());
  } catch (e) {
    res = { ok: false, error: String(e.message || e).slice(0, 120), items: [] };
  }
  res.fetched = new Date(now).toISOString();
  // A failed reading keeps the last good one, marked with the error and its own time, so the page can say how old the data is.
  if (!res.ok && prev?.ok) return { ...prev, lastError: res.error, lastTry: res.fetched };
  return res;
}

// Deviations grouped by region: [{ region, id, zone, worst, items }], worst first.
export function byRegion(st) {
  const g = new Map(); const rank = { crit: 0, warn: 1, info: 2 };
  for (const i of st?.items || []) { const k = `${i.zone}|${i.region}`; if (!g.has(k)) g.set(k, { region: i.region, id: i.id, zone: i.zone, worst: i.level, items: [] }); const o = g.get(k); o.items.push(i); if (rank[i.level] < rank[o.worst]) o.worst = i.level; }
  return [...g.values()].sort((a, b) => rank[a.worst] - rank[b.worst] || a.region.localeCompare(b.region));
}

// Deviations grouped by service: [{ service, worst, regions }], most regions first. "Non-Regional" counts as one region.
export function byService(st, only = null) {
  const g = new Map(); const rank = { crit: 0, warn: 1, info: 2 };
  for (const i of st?.items || []) { if (only && !only.has(`${i.zone}|${i.region}`)) continue; if (!g.has(i.service)) g.set(i.service, { service: i.service, worst: i.level, regions: 0 }); const o = g.get(i.service); o.regions += 1; if (rank[i.level] < rank[o.worst]) o.worst = i.level; }
  return [...g.values()].sort((a, b) => b.regions - a.regions || a.service.localeCompare(b.service));
}
