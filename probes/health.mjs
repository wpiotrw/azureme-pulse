// AzureMe Pulse: Microsoft 365 Service Health read through Microsoft Graph.
// Authentication: GitHub Actions OIDC token exchanged for a Graph token (workload identity federation, no secret).
// Configuration: env PULSE_TENANTS = JSON array of { "label": "...", "tenantId": "...", "clientId": "..." }.
// Tenant and client identifiers are never written to the output file; only the label is.

import { htmlToText } from './azure.mjs';
import { slimPost, postServices, postRefs } from './mscloud.mjs';
import { geoScope } from './geo.mjs';
import { tenantLoc, tenantCountry } from './tenantloc.mjs';

const GRAPH = 'https://graph.microsoft.com/v1.0/admin/serviceAnnouncement';
const AUDIENCE = 'api://AzureADTokenExchange';
const GRAPH_ROOT = 'https://graph.microsoft.com/v1.0';
const CHECK_TIMEOUT_MS = 15000;

// Functional checks: one cheap read per service, each behind the narrowest application permission
// that Microsoft documents for that call. A check runs only when the token carries its permission.
// Response bodies are discarded; only the outcome, HTTP code and duration are stored.
export const CHECKS = [
  { id: 'dir', service: 'Microsoft Entra', name: 'odczyt organizacji z katalogu', role: 'Organization.Read.All', path: () => '/organization?$select=id' },
  { id: 'exo', service: 'Exchange Online', name: 'odczyt ustawień skrzynki testowej', role: 'MailboxSettings.Read', needs: 'mailboxUser', path: (t) => `/users/${encodeURIComponent(t.mailboxUser)}/mailboxSettings` },
  { id: 'spo', service: 'SharePoint Online', name: 'odczyt ustawień SharePoint tenanta', role: 'SharePointTenantSettings.Read.All', path: () => '/admin/sharepoint/settings' },
  { id: 'intune', service: 'Microsoft Intune', name: 'odczyt konfiguracji rejestracji urządzeń', role: 'DeviceManagementServiceConfig.Read.All', path: () => '/deviceManagement/deviceEnrollmentConfigurations?$top=1&$select=id' },
  { id: 'teams', service: 'Microsoft Teams', name: 'odczyt listy zespołów', role: 'Team.ReadBasic.All', path: () => '/teams?$top=1&$select=id' },
];

export function tokenRoles(token) {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).roles || []; } catch { return []; }
}

export async function runChecks(tenant, token, fetchImpl = fetch) {
  const roles = tokenRoles(token);
  return Promise.all(CHECKS.map(async (c) => {
    const base = { id: c.id, service: c.service, name: c.name, role: c.role };
    if (c.needs && !tenant[c.needs]) return { ...base, state: 'noconfig', code: 0, ms: 0 };
    // Mailbox checks may be authorised in Exchange Online (RBAC for Applications) instead of Entra ID;
    // such a grant is not visible in the token, so these checks run whenever the mailbox is configured.
    if (!c.needs && !roles.includes(c.role)) return { ...base, state: 'noperm', code: 0, ms: 0 };
    const t0 = performance.now();
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), CHECK_TIMEOUT_MS);
    try {
      const call = () => fetchImpl(GRAPH_ROOT + c.path(tenant), { signal: ac.signal, headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
      let r = await call();
      await r.arrayBuffer().catch(() => {});
      // 429 is Microsoft Graph throttling of the test application, not a service failure: wait as asked and try once more.
      if (r.status === 429) {
        const wait = Math.min(Math.max(Number(r.headers?.get?.('retry-after')) || 2, 1), 8);
        await new Promise((res) => setTimeout(res, wait * 1000));
        r = await call();
        await r.arrayBuffer().catch(() => {});
      }
      // 403 after the role check means the service itself refused (for example no licence), not an outage.
      const state = r.status === 200 ? 'ok' : r.status === 403 ? 'denied' : r.status === 429 ? 'throttled' : 'fail';
      return { ...base, state, code: r.status, ms: Math.round(performance.now() - t0) };
    } catch (e) {
      return { ...base, state: 'fail', code: 0, ms: Math.round(performance.now() - t0), err: e.name === 'AbortError' ? 'timeout' : 'sieć' };
    } finally { clearTimeout(timer); }
  }));
}

const RECENT_DAYS = 7;
const MAX_ISSUES = 40;

export async function githubOidcToken() {
  const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const token = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !token) throw new Error('brak tokenu OIDC (zadanie nie ma uprawnienia id-token: write)');
  const r = await fetch(`${url}&audience=${encodeURIComponent(AUDIENCE)}`, { headers: { authorization: `bearer ${token}` } });
  if (!r.ok) throw new Error(`OIDC GitHub: HTTP ${r.status}`);
  return (await r.json()).value;
}

export async function graphToken(tenant, assertion) {
  const body = new URLSearchParams({
    client_id: tenant.clientId,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: assertion,
  });
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant.tenantId)}/oauth2/v2.0/token`, { method: 'POST', body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    const code = /AADSTS\d+/.exec(j.error_description || '')?.[0] || j.error || `HTTP ${r.status}`;
    // The subject claim identifies the workflow, not a secret; reporting it makes a mismatch with the federated credential visible.
    let sub = '';
    try { sub = JSON.parse(Buffer.from(assertion.split('.')[1], 'base64url').toString()).sub || ''; } catch { sub = ''; }
    throw new Error(`logowanie: ${code}; sub=${sub}`);
  }
  return j.access_token;
}

async function graphGet(url, token) {
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, body: j };
}

// Label shown on the public page: the configured name plus the first four characters of the tenant id,
// enough for the owner to tell tenants apart without publishing the identifier.
// Podsumowanie konfiguracji z sekretów do dziennika zadania: same liczby i etykiety publiczne, bez identyfikatorów i adresów.
export function configSummary(env = process.env) {
  const out = { tenants: 0, labels: [], mailboxChecks: 0, recipients: 0, admins: 0, sender: false, senderTenantOk: false, advisories: false, cloudflare: !!String(env.PULSE_CF_TOKEN || '').trim(), errors: [] };
  let t = [];
  try { t = JSON.parse(env.PULSE_TENANTS || '[]'); if (!Array.isArray(t)) throw new Error('nie jest listą'); } catch { t = []; out.errors.push('PULSE_TENANTS nie jest poprawnym JSON'); }
  t = t.filter((x) => x && typeof x === 'object');
  out.tenants = t.length; out.labels = t.map((x) => publicLabel(x)); out.mailboxChecks = t.filter((x) => x && x.mailboxUser).length;
  let n = null;
  try { n = JSON.parse(env.PULSE_NOTIFY || 'null'); } catch { out.errors.push('PULSE_NOTIFY nie jest poprawnym JSON'); }
  if (n) { out.recipients = [].concat(n.to || []).filter((a) => /^[^@\s]+@[^@\s]+$/.test(a)).length; out.admins = [].concat(n.admins || []).filter((a) => /^[^@\s]+@[^@\s]+$/.test(a)).length; out.sender = !!n.from; out.senderTenantOk = t.some((x) => x && x.label === n.tenant); out.advisories = n.advisories === true; }
  return out;
}
export function configLine(c) {
  return `konfiguracja: tenanty=${c.tenants}${c.labels.length ? ` [${c.labels.join(', ')}]` : ''} sprawdzenie-skrzynki=${c.mailboxChecks} adresaci-powiadomien=${c.recipients} administratorzy=${c.admins} nadawca=${c.sender ? 'ustawiony' : 'brak'} tenant-nadawcy=${c.senderTenantOk ? 'zgodny' : 'BRAK NA LIŚCIE'} porady-w-powiadomieniach=${c.advisories ? 'tak' : 'nie'} token-cloudflare=${c.cloudflare ? 'ustawiony' : 'brak'}${c.errors.length ? ` BŁĘDY: ${c.errors.join('; ')}` : ''}`;
}
export function publicLabel(tenant) {
  return `${tenant.label} (${String(tenant.tenantId || '').slice(0, 4)}…)`;
}

// An advisory that deserves attention ("Utrudnienie w działaniu usługi" in the portal): Microsoft keeps the type
// "advisory", yet the issue is fresh or Microsoft updates it often. This is the portal's assessment, not Microsoft's.
export const ATT_FRESH_H = 48;
export const ATT_POSTS_H = 24;
export const ATT_POSTS_N = 2;
export function isAttention(i, now = Date.now()) {
  if (!i || i.isResolved || String(i.classification || '').toLowerCase() !== 'advisory') return false;
  const st = Date.parse(i.startDateTime || '');
  const recent = (Array.isArray(i.posts) ? i.posts : []).filter((p) => { const t = Date.parse(p.createdDateTime || ''); return !Number.isNaN(t) && now - t <= ATT_POSTS_H * 3600000; });
  // Fresh: started within two days and Microsoft wrote about it within the last day (a new advisory left without updates drops out after a day).
  if (!Number.isNaN(st) && now - st <= ATT_FRESH_H * 3600000 && recent.length >= 1) return true;
  return recent.length >= ATT_POSTS_N;
}

const HIST_N = 3;
const HIST_LEN = 420;

export function slimIssue(i, now = Date.now()) {
  const o = {
    id: i.id,
    title: String(i.title || '').slice(0, 300),
    service: i.service,
    feature: i.featureGroup || i.feature || '',
    status: i.status,
    classification: i.classification,
    start: i.startDateTime || null,
    end: i.endDateTime || null,
    modified: i.lastModifiedDateTime || null,
    resolved: !!i.isResolved,
    ...latestPost(i),
  };
  // Geographic area named by Microsoft (scope section, otherwise the title). Absent when Microsoft names no area.
  const geo = geoScope(o.scope, o.title);
  if (geo.length) o.geo = geo;
  if (isAttention(i, now)) o.att = true;
  // Earlier Microsoft updates (before the latest one), newest first, for open incidents and attention advisories only.
  const open = !o.resolved && (String(o.classification || '').toLowerCase() === 'incident' || o.att);
  if (open && Array.isArray(o.log) && o.log.length > 1) o.hist = o.log.slice(0, -1).slice(-HIST_N).reverse().map((x) => ({ t: x.t, s: x.s.length > HIST_LEN ? `${x.s.slice(0, HIST_LEN - 1).trimEnd()}…` : x.s }));
  return o;
}

// Latest Microsoft update on the issue, as plain text. Only a short excerpt is published.
export function latestPost(i) {
  const posts = Array.isArray(i.posts) ? i.posts.slice() : [];
  if (!posts.length) return {};
  posts.sort((a, b) => String(b.createdDateTime).localeCompare(String(a.createdDateTime)));
  const text = htmlToText(posts[0].description?.content, 8000);
  if (!text) return {};
  const html = posts[0].description?.content;
  const all = posts.map((p) => htmlToText(p.description?.content, 20000)).join(' ');
  // Full list of update times with the status text; used only for incident case files and removed before publishing status.json.
  const log = posts.map((p) => ({ t: p.createdDateTime || null, s: slimPost(htmlToText(p.description?.content, 8000)).current || htmlToText(p.description?.content, 700) })).reverse();
  const slim = slimPost(text);
  // Later updates often drop the "Scope of impact" section; the newest post that has it still describes the scope.
  if (!slim.scope) for (const p of posts.slice(1)) { const sc = slimPost(htmlToText(p.description?.content, 8000)).scope; if (sc) { slim.scope = sc; break; } }
  // "More info" and "Root cause" also appear only in some posts; the newest post that has the part is used.
  for (const k of ['more', 'root']) if (!slim[k]) for (const p of posts.slice(1)) { const v = slimPost(htmlToText(p.description?.content, 8000))[k]; if (v) { slim[k] = v; break; } }
  return { ...slim, updateAt: posts[0].createdDateTime || null, posts: posts.length, affected: postServices(html), refs: postRefs(all, i.id), log };
}

export function slimMessage(m) {
  return {
    id: m.id,
    title: String(m.title || '').slice(0, 240),
    services: Array.isArray(m.services) ? m.services.slice(0, 6) : [],
    category: m.category || '',
    major: !!m.isMajorChange,
    actionBy: m.actionRequiredByDateTime || null,
    modified: m.lastModifiedDateTime || null,
  };
}

const MESSAGE_DAYS = 14;
const MAX_MESSAGES = 20;

// Message Center: announcements changed in the last 14 days. Runs only when the token carries ServiceMessage.Read.All.
async function loadMessages(token) {
  if (!tokenRoles(token).includes('ServiceMessage.Read.All')) return { state: 'noperm', list: [] };
  const since = new Date(Date.now() - MESSAGE_DAYS * 86400000).toISOString().replace(/\.\d+Z$/, 'Z');
  const attempts = [
    `${GRAPH}/messages?$filter=${encodeURIComponent(`lastModifiedDateTime ge ${since}`)}&$top=100`,
    `${GRAPH}/messages?$top=100`,
  ];
  for (const url of attempts) {
    const r = await graphGet(url, token);
    if (r.status !== 200) continue;
    const list = (r.body.value || [])
      .filter((m) => Date.parse(m.lastModifiedDateTime || '') >= Date.parse(since))
      .sort((a, b) => String(b.lastModifiedDateTime).localeCompare(String(a.lastModifiedDateTime)))
      .slice(0, MAX_MESSAGES)
      .map(slimMessage);
    return { state: 'ok', list };
  }
  return { state: 'fail', list: [] };
}

export function isRelevant(i, now = Date.now()) {
  if (!i.isResolved) return true;
  const m = Date.parse(i.lastModifiedDateTime || i.endDateTime || '');
  return !Number.isNaN(m) && now - m <= RECENT_DAYS * 86400000;
}

// The documentation does not list which $filter expressions the issues endpoint accepts,
// so try the narrow queries first and fall back to paging through everything.
async function loadIssues(token) {
  const since = new Date(Date.now() - RECENT_DAYS * 86400000).toISOString().replace(/\.\d+Z$/, 'Z');
  const attempts = [
    ['filter:lastModified', `${GRAPH}/issues?$filter=${encodeURIComponent(`lastModifiedDateTime ge ${since}`)}`],
    ['filter:unresolved', `${GRAPH}/issues?$filter=${encodeURIComponent('isResolved eq false')}`],
    ['paging', `${GRAPH}/issues`],
  ];
  for (const [mode, first] of attempts) {
    let url = first;
    const all = [];
    let pages = 0;
    let failed = false;
    while (url && pages < 25) {
      const r = await graphGet(url, token);
      if (r.status !== 200) { failed = true; break; }
      all.push(...(r.body.value || []));
      url = r.body['@odata.nextLink'] || null;
      pages += 1;
    }
    if (!failed) return { mode, issues: all.filter((i) => isRelevant(i)) };
  }
  throw new Error('issues: żadne zapytanie nie powiodło się');
}

async function readTenant(tenant, assertion, prev = null) {
  const out = { label: publicLabel(tenant), fetched: new Date().toISOString(), ok: false, error: '', services: [], issues: [], checks: [], query: '' };
  // Location of the tenant (identity region, optional data location); independent of the sign-in, so it is read first.
  try { out.loc = await tenantLoc(tenant, prev?.loc || null); } catch { if (prev?.loc) out.loc = prev.loc; }
  try {
    const token = await graphToken(tenant, assertion);
    // Country of registration needs the Graph token (Organization.Read.All); a failure leaves the rest of the reading intact.
    try { out.loc = await tenantCountry(out.loc, token); } catch { /* the location stays as read above */ }
    out.checks = await runChecks(tenant, token);
    const ho = await graphGet(`${GRAPH}/healthOverviews`, token);
    if (ho.status !== 200) throw new Error(`healthOverviews: HTTP ${ho.status} ${ho.body?.error?.code || ''}`.trim());
    out.services = (ho.body.value || []).map((s) => ({ id: s.id, name: s.service, status: s.status }));
    const { mode, issues } = await loadIssues(token);
    out.query = mode;
    out.issues = issues
      .sort((a, b) => String(b.lastModifiedDateTime).localeCompare(String(a.lastModifiedDateTime)))
      .slice(0, MAX_ISSUES)
      .map((i) => slimIssue(i));
    out.ok = true;
    // Message Center is supplementary: its failure must not invalidate the Service Health reading.
    try { const mc = await loadMessages(token); out.messages = mc.list; out.messagesState = mc.state; } catch { out.messagesState = 'fail'; }
  } catch (e) {
    out.error = String(e.message || e).slice(0, 200);
  }
  return out;
}

export async function readServiceHealth(prevHealth = []) {
  const before = new Map((Array.isArray(prevHealth) ? prevHealth : []).map((h) => [h.label, h]));
  let tenants;
  try { tenants = JSON.parse(process.env.PULSE_TENANTS || '[]'); } catch { return [{ label: 'konfiguracja', ok: false, error: 'PULSE_TENANTS nie jest poprawnym JSON', services: [], issues: [] }]; }
  if (!Array.isArray(tenants) || tenants.length === 0) return [];
  let assertion;
  try { assertion = await githubOidcToken(); } catch (e) {
    return tenants.map((t) => ({ label: publicLabel(t), fetched: new Date().toISOString(), ok: false, error: String(e.message).slice(0, 200), services: [], issues: [], loc: before.get(publicLabel(t))?.loc }));
  }
  return Promise.all(tenants.map((t) => readTenant(t, assertion, before.get(publicLabel(t)))));
}
