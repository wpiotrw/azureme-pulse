// AzureMe Pulse: where a tenant is located, so that the area of a Microsoft incident can be compared with it.
// 1. Identity region: the public OpenID configuration document of the tenant (field tenant_region_scope); no permission is needed.
// 2. Microsoft 365 data location: Microsoft offers no API for the "Data location" card of the admin center, so the owner may copy it
//    into the optional field "dataLocation" of a PULSE_TENANTS entry (for example "European Union" or "Poland").
// 3. Country of registration: the "Country/Region" chosen when the tenant was created (Microsoft Graph, organization.countryLetterCode,
//    permission Organization.Read.All). It says which geography Microsoft assigned, not where data is stored.
// The optional fields "country" and "regionScope" of a PULSE_TENANTS entry (printed by New-PulseReaderApp.ps1) are used only
// until the first successful reading and when a reading is not possible.
// Nothing here identifies a tenant: the result holds a region code, a country code, area names and boxes only.
import { AREAS, areasIn } from './geo.mjs';

const area = (k) => { const a = AREAS.find((x) => x.k === k); return a ? { n: a.n, b: a.b } : null; };
// Region codes used by Microsoft Entra in tenant_region_scope, mapped to an area of probes/geo.mjs.
export const SCOPES = {
  EU: area('europe'), NA: area('north-america'), SA: area('south-america'), AS: area('asia-pacific'), AF: area('africa'), ME: area('middle-east'),
  OC: { n: 'Australia i Oceania', b: [110, -48, 180, -8] },
};
const DAY = 24 * 3600 * 1000;
const code = (v, n) => { const s = String(v || '').toUpperCase().replace(/[^A-Z]/g, ''); return n ? (s.length === n ? s : '') : s.slice(0, 8); };
// Polish name of a country code ("PL" -> "Polska"); the code itself when the runtime has no name for it.
export function countryName(cc, lang = 'pl') {
  if (!cc) return '';
  try { const n = new Intl.DisplayNames([lang], { type: 'region' }).of(cc); return n && n !== cc ? n : cc; } catch { return cc; }
}

export async function readScope(tenantId, fetchImpl = fetch) {
  const r = await fetchImpl(`https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/v2.0/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10000), headers: { accept: 'application/json' } });
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  return code(j.tenant_region_scope);
}

export async function readCountry(token, fetchImpl = fetch) {
  const r = await fetchImpl('https://graph.microsoft.com/v1.0/organization?$select=countryLetterCode', { signal: AbortSignal.timeout(10000), headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  return code(j.value && j.value[0] && j.value[0].countryLetterCode, 2);
}

// Adds the country of registration to loc: { cc, cat }. Read once a day; a failed reading keeps the previous value.
export async function tenantCountry(loc, token, now = Date.now(), fetchImpl = fetch) {
  const out = { ...(loc || {}) };
  if (out.cc && out.cat && now - Date.parse(out.cat) <= DAY) return out;
  try { const cc = await readCountry(token, fetchImpl); if (cc) { out.cc = cc; out.cat = new Date(now).toISOString(); } } catch { /* the previous value stays */ }
  return out;
}

// loc: { scope, sn, sb, data, da: [{ n, b }], at, cc, cat }. The region of a tenant does not change, so it is read once a day.
export async function tenantLoc(tenant, prev = null, now = Date.now(), fetchImpl = fetch) {
  const out = { scope: prev?.scope || '', sn: '', sb: null, data: '', da: [], at: prev?.at || null };
  if (!out.scope || !out.at || now - Date.parse(out.at) > DAY) {
    try { out.scope = await readScope(tenant.tenantId, fetchImpl); out.at = new Date(now).toISOString(); } catch { /* the previous value stays */ }
  }
  if (!out.scope) out.scope = code(tenant.regionScope);
  const cc = prev?.cc || code(tenant.country, 2);
  if (cc) { out.cc = cc; if (prev?.cc && prev?.cat) out.cat = prev.cat; }
  const s = SCOPES[out.scope];
  if (s) { out.sn = s.n; out.sb = s.b; }
  out.data = String(tenant.dataLocation || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (out.data) out.da = areasIn(out.data).slice(0, 3).map((a) => ({ n: a.n, b: a.b }));
  return out;
}

export const locBoxes = (loc) => (!loc ? [] : loc.da && loc.da.length ? loc.da.map((a) => a.b) : loc.sb ? [loc.sb] : []);
export const locName = (loc) => (!loc ? '' : loc.da && loc.da.length ? loc.da.map((a) => a.n).join(', ') : loc.sn || '');
// Areas are approximate boxes, so neighbours touch (Germany and Poland). Two areas count as overlapping when the shared part
// is at least 15% of the smaller one.
const size = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const hit = (a, b) => { const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]); const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); return w > 0 && h > 0 && w * h >= 0.15 * Math.min(size(a), size(b)); };

// How an incident relates to one tenant:
// 'hidden' Microsoft does not show it in the tenant; 'noarea' visible, Microsoft named no area; 'noloc' visible, tenant location unknown;
// 'in' visible and the area overlaps the tenant location; 'out' visible, the area lies elsewhere.
// Issues carry tenant labels without the identifier fragment ("Tenant 1"), tenants carry it ("Tenant 1 (8c6e…)").
const short = (l) => String(l).replace(/\s*\(.*$/, '');
export function verdict(issue, label, loc) {
  if (!(issue.tenants || []).some((x) => short(x) === short(label))) return 'hidden';
  const g = (issue.geo || []).filter((x) => x && Array.isArray(x.b));
  if (!g.length) return 'noarea';
  const boxes = locBoxes(loc);
  if (!boxes.length) return 'noloc';
  return g.some((x) => boxes.some((b) => hit(x.b, b))) ? 'in' : 'out';
}
export const VERDICT = {
  in: ['dotyczy lokalizacji tenanta', 'crit'], out: ['widoczny, obszar poza lokalizacją tenanta', 'warn'], hidden: ['niewidoczny w tenancie', 'mute'],
  noarea: ['widoczny, Microsoft nie wskazał obszaru', 'warn'], noloc: ['widoczny, lokalizacja tenanta nieznana', 'warn'],
};
// One row per tenant for an incident: [{ label, v, text, c, where }].
export function reach(issue, health) {
  return (health || []).filter((h) => h && h.label && h.label !== 'konfiguracja').map((h) => { const v = verdict(issue, h.label, h.loc); return { label: h.label, v, text: VERDICT[v][0], c: VERDICT[v][1], where: locName(h.loc), country: countryName(h.loc && h.loc.cc) }; });
}
