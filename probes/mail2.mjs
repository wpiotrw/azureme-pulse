// Notification e-mail, layout of 19-12-2026: one skeleton for every kind of message.
// Header (what happened, when), table of facts in a fixed order, then sections whose titles sit in rounded frames:
// timeline of Microsoft's updates, tenants, regions with a map, comparison "now / usually", Microsoft's texts in the
// original, state of the other sources. Nothing from the earlier layout is left out; only the order and the form change.
// The helpers of notify.mjs come in as H, so this file has no imports from it.
import { regionMap } from './mapimg.mjs';

const TONE = { crit: '#b91c1c', warn: '#b45309', ok: '#15803d', info: '#1d4ed8', att: '#6d28d9', mute: '#64748b' };
const F = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cellHtml = (c) => (c && typeof c === 'object' ? `<span style="${c.tone ? `color:${TONE[c.tone]};` : ''}${c.b || c.tone ? 'font-weight:700;' : ''}${c.mono ? 'white-space:nowrap;' : ''}">${c.html || esc(c.t)}</span>${[].concat(c.sub || []).filter(Boolean).map((x) => `<div style="font-size:12.5px;color:#475569;font-weight:400;line-height:1.4;margin-top:2px">${esc(x)}</div>`).join('')}` : esc(c));

// ---- pieces -------------------------------------------------------------------------------------------------------
const secTitle = (t, n) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px"><tr><td style="background:#eef4ff;border:1px solid #c7d7f5;border-radius:10px;padding:8px 13px;font-size:14.5px;font-weight:700;color:#0f2a55;line-height:1.3">${esc(t)}${n !== undefined ? ` <span style="font-weight:400;color:#475569">(${esc(n)})</span>` : ''}</td></tr></table>`;
const factsTable = (rows) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;border:1px solid #cbd5e1;border-collapse:collapse;table-layout:fixed">${rows.map((r) => `<tr><td width="40%" valign="top" style="background:#f1f5f9;color:#475569;font-size:13.5px;padding:7px 10px;border-bottom:1px solid #cbd5e1;line-height:1.35">${esc(r[0])}</td><td valign="top" style="font-size:13.5px;font-weight:600;color:#0f1b2d;padding:7px 10px;border-bottom:1px solid #cbd5e1;line-height:1.35;word-wrap:break-word">${cellHtml(r[1])}</td></tr>`).join('')}</table>`;
const dataTable = (head, rows, widths = []) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;border:1px solid #cbd5e1;border-collapse:collapse;table-layout:fixed"><tr>${head.map((h, k) => `<td valign="bottom"${widths[k] ? ` width="${widths[k]}"` : ''} style="background:#f1f5f9;color:#475569;font-size:12.5px;padding:6px 8px;border-bottom:1px solid #cbd5e1;line-height:1.3">${esc(h)}</td>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td valign="top" style="font-size:13px;color:#0f1b2d;padding:6px 8px;border-bottom:1px solid #cbd5e1;line-height:1.4;word-wrap:break-word">${cellHtml(c)}</td>`).join('')}</tr>`).join('')}</table>`;
const sentences = (t) => { const m = String(t || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-ZŁŚŻŹĆ„"'(\d])/); const out = []; for (const x of m) { if (!x) continue; if (out.length && (x.length < 25 || /(?:\b[A-Z]\.|e\.g\.|i\.e\.|etc\.|vs\.|approx\.|np\.|m\.in\.)$/.test(out[out.length - 1]))) out[out.length - 1] += ` ${x}`; else out.push(x); } return out; };
const textBlock = (t, orig) => { const l = sentences(t); const body = l.length > 1 ? `<ul style="margin:0;padding:0 0 0 18px">${l.map((x) => `<li style="font-size:14px;line-height:1.5;color:#0f1b2d;margin:0 0 4px">${esc(x)}</li>`).join('')}</ul>` : `<div style="font-size:14px;line-height:1.5;color:#0f1b2d">${esc(l[0] || '')}</div>`; return `<div style="margin-top:8px;padding:0 2px">${body}${orig ? '<div style="font-size:12px;color:#64748b;margin-top:2px">Treść w oryginalnym brzmieniu Microsoft.</div>' : ''}</div>`; };
const timeline = (items) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px">${items.map((x, k) => { const l = x.cur ? sentences(x.text) : [x.text]; return `<tr><td valign="top" style="border-left:4px solid ${x.cur ? TONE[x.tone || 'crit'] : '#cbd5e1'};padding:0 0 ${k < items.length - 1 ? 14 : 0}px 12px"><div style="font-size:13px;line-height:1.4;color:${x.cur ? TONE[x.tone || 'crit'] : '#475569'};font-weight:700">${esc(x.when)}${x.title ? ` <span style="color:#0f1b2d">· ${esc(x.title)}</span>` : ''}</div>${l.length > 1 ? `<ul style="margin:4px 0 0;padding:0 0 0 18px">${l.map((q) => `<li style="font-size:14px;line-height:1.5;color:#0f1b2d;margin:0 0 4px">${esc(q)}</li>`).join('')}</ul>` : `<div style="font-size:14px;line-height:1.5;color:${x.cur ? '#0f1b2d' : '#475569'};margin-top:3px">${esc(l[0] || '')}</div>`}${x.sub ? `<div style="font-size:12.5px;color:#64748b;margin-top:2px">${esc(x.sub)}</div>` : ''}</td></tr>`; }).join('')}</table>`;
const noteLine = (t) => `<div style="font-size:12.5px;color:#64748b;line-height:1.5;margin-top:6px;padding:0 2px">${esc(t)}</div>`;
const button = (href, text) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:18px"><tr><td style="background:#0b63ce;border-radius:8px"><a href="${esc(href)}" style="display:inline-block;padding:10px 16px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none">${esc(text)}</a></td></tr></table>`;
const linkRow = (list) => (list.length ? `<div style="margin-top:10px;font-size:13px;line-height:1.9">${list.map(([href, text]) => `<a href="${esc(href)}" style="color:#0b63ce;text-decoration:underline;white-space:nowrap">${esc(text)}</a>`).join(' <span style="color:#94a3b8">|</span> ')}</div>` : '');

function block(b) {
  if (b.type === 'facts') return b.rows.length ? factsTable(b.rows) : '';
  if (b.type === 'table') return (b.title ? secTitle(b.title, b.count) : '') + (b.lead ? `<div style="font-size:14px;font-weight:600;color:#0f1b2d;line-height:1.45;margin-top:8px;padding:0 2px">${esc(b.lead)}</div>` : '') + dataTable(b.head, b.rows, b.widths) + (b.note ? noteLine(b.note) : '');
  if (b.type === 'text') return secTitle(b.title) + textBlock(b.text, b.orig);
  if (b.type === 'timeline') return secTitle(b.title) + timeline(b.items);
  if (b.type === 'map') return secTitle(b.title, b.count) + `<div style="margin-top:8px"><img src="${b.src}" width="${b.w}" alt="${esc(b.alt)}" style="display:block;width:100%;max-width:${b.w}px;height:auto;border:1px solid #cbd5e1;border-radius:6px"></div>` + noteLine(b.note);
  if (b.type === 'note') return noteLine(b.text);
  if (b.type === 'sub') return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:26px"><tr><td style="border-top:2px solid #b4bfce;padding-top:14px"><div style="font-size:12px;font-weight:700;letter-spacing:.06em;color:${TONE[b.tone] || TONE.info}">${esc(b.kicker)}</div><div style="font-size:17px;font-weight:700;color:#0f1b2d;line-height:1.3;margin-top:3px">${esc(b.title)}</div>${b.lead ? `<div style="font-size:14.5px;color:#0f1b2d;line-height:1.5;margin-top:6px">${esc(b.lead)}</div>` : ''}</td></tr></table>`;
  return '';
}

export function render(m) {
  const tone = TONE[m.tone] || TONE.info;
  return `<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(m.title)}</title></head><body style="margin:0;padding:0;background:#eef1f6;${F}">`
    + `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(m.preheader || m.lead || m.title)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f6"><tr><td align="center" style="padding:16px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;background:#ffffff;border:1px solid #b4bfce;border-top:6px solid ${tone};border-radius:10px"><tr><td style="padding:20px 22px 24px;${F}">`
    + `<div style="font-size:11.5px;letter-spacing:.07em;font-weight:700;color:#0b63ce">AZUREME PULSE · <span style="color:${tone}">${esc(m.kicker)}</span></div>`
    + `<div style="font-size:20px;font-weight:700;color:#0f1b2d;line-height:1.3;margin-top:6px">${esc(m.title)}</div>`
    + `<div style="font-size:13px;color:#64748b;margin-top:4px">${esc(m.time)}</div>`
    + (m.lead ? `<div style="font-size:12px;font-weight:700;color:#475569;margin-top:12px">Powód powiadomienia</div><div style="font-size:15px;font-weight:600;color:#0f1b2d;line-height:1.5;margin-top:2px">${esc(m.lead)}</div>` : '')
    + m.blocks.map(block).join('')
    + (m.button ? button(m.button[0], m.button[1]) : '') + linkRow(m.links || [])
    + `<div style="font-size:12px;color:#64748b;line-height:1.6;margin-top:18px;border-top:1px solid #e2e8f0;padding-top:10px">${esc(m.footer)}</div>`
    + `</td></tr></table></td></tr></table></body></html>`;
}

// ---- model --------------------------------------------------------------------------------------------------------
const KICK = { new: 'Nowy incydent', update: 'Aktualizacja Microsoft', closed: 'Incydent zamknięty', withdrawn: 'Incydent wycofany przez Microsoft', restored: 'Incydent przywrócony przez Microsoft', downgraded: 'Zmiana klasyfikacji', 'probe-down': 'Awaria wykryta przez sondę portalu', 'probe-up': 'Sonda portalu: odpowiedź przywrócona', signal: 'Sygnał zewnętrzny: duże odchylenie', 'az-incident': 'Incydent Azure', 'az-status': 'Strona stanu Azure: odstępstwo' };
const LEVEL = { crit: ['Awaria', 'crit'], warn: ['Ostrzeżenie', 'warn'], info: ['Informacja', 'info'] };
const few = (n, one, some, many) => (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? some : many);

export function build(st, events, daily, now, H) {
  const S = H.summary(st, now);
  const when = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? H.warsawFull(iso) : 'brak danych');
  const rel = (iso) => { const mn = Math.round((now - Date.parse(iso)) / 60000); return Math.abs(mn) < 1 ? 'teraz' : mn < 0 ? `za ${H.span(-mn)}` : `${H.span(mn)} temu`; };
  const attachments = [];
  const tenantsRead = (st.health || []).filter((x) => x && x.ok);

  // Geography of a Microsoft 365 issue: the area Microsoft names in the scope (issue.geo) and every area and country named
  // anywhere in the issue (title, scope, impact, posts). Countries and regions are listed apart.
  const COUNTRY = new Set(['us', 'canada', 'mexico', 'brazil', 'chile', 'uk', 'ireland', 'germany', 'france', 'netherlands', 'switzerland', 'italy', 'spain', 'poland', 'norway', 'sweden', 'uae', 'qatar', 'israel', 'south-africa', 'india', 'japan', 'korea', 'china', 'singapore', 'indonesia', 'australia', 'new-zealand']);
  const areasAll = (text) => { let t = ` ${String(text || '').replace(/\s+/g, ' ')} `; const out = []; for (const a of H.AREAS || []) { if (!a.re.test(t)) continue; out.push(a); t = t.replace(new RegExp(a.re.source, a.cs ? 'g' : 'gi'), ' ~ '); } return out; };
  const issueGeo = (i) => {
    const seen = new Set(); const all = [];
    for (const a of [...(i.geo || []), ...areasAll([i.title, i.scope, i.impact, i.current, i.more, ...(i.hist || []).map((h) => h.s)].filter(Boolean).join(' . '))]) { if (!a || !a.k || seen.has(a.k)) continue; seen.add(a.k); all.push(a); }
    const countries = all.filter((a) => COUNTRY.has(a.k)); const regions = all.filter((a) => !COUNTRY.has(a.k));
    return { all, countries, regions, regionText: regions.map((a) => a.n).join('; '), countryText: countries.map((a) => a.n).join(', ') };
  };
  const geoFacts = (g) => [['Region według Microsoft', g.regionText || (g.countryText ? 'Microsoft wymienił tylko kraje' : 'nie wskazano – zgłoszenie może dotyczyć dowolnego regionu')], ['Kraje wymienione przez Microsoft', g.countryText || 'Microsoft nie wymienił krajów']];
  const attach = (img) => { const cid = `mapa-${attachments.length + 1}`; attachments.push({ name: `${cid}.png`, contentType: 'image/png', contentId: cid, bytes: img.png.toString('base64') }); return { src: `cid:${cid}`, w: Math.round(img.w / 2) }; };
  // Map of one issue: regions are tinted, countries (or regions, when no country is named) carry numbers that match the table.
  const issueMap = (i, level) => {
    const g = issueGeo(i);
    if (!g.all.length) {
      // Microsoft names no area: the map shows where the monitored tenants that see the issue are located.
      try { const vis = new Set(H.tenantReach(i, st.health).filter((r) => r.v !== 'hidden').map((r) => r.label)); const locs = new Map();
        for (const h of st.health || []) if (h && vis.has(h.label) && h.loc && Array.isArray(h.loc.sb) && h.loc.sb.length === 4) locs.set(h.loc.sn || h.loc.scope, h.loc.sb);
        if (!locs.size) return [];
        const img = regionMap([], [], 560, [...locs.values()].map((b) => ({ b, level })));
        return img ? [{ type: 'map', title: 'Mapa: lokalizacje tenantów, w których zgłoszenie jest widoczne', ...attach(img), alt: `Mapa lokalizacji tenantów, w których zgłoszenie ${i.id} jest widoczne: ${[...locs.keys()].join('; ')}.`, note: `Microsoft nie wskazał regionu ani kraju. Kolorem zaznaczono lokalizacje monitorowanych tenantów, w których zgłoszenie jest widoczne: ${[...locs.keys()].join('; ')}. Zaznaczony obszar jest przybliżony.` }] : [];
      } catch { return []; }
    }
    const numbered = g.countries.length ? g.countries : g.regions; const out = [];
    try {
      const img = regionMap(numbered.map((a, k) => ({ lon: (a.b[0] + a.b[2]) / 2, lat: (a.b[1] + a.b[3]) / 2, level, n: k + 1 })), [], 560, (g.regions.length ? g.regions : g.countries).map((a) => ({ ...a, level })));
      if (img) out.push({ type: 'map', title: 'Mapa obszaru zgłoszenia', ...attach(img), alt: `Mapa obszaru zgłoszenia ${i.id}: ${[g.regionText, g.countryText].filter(Boolean).join('; ')}.`, note: 'Obszar zaznaczony kolorem jest przybliżony. Numery na mapie odpowiadają numerom w tabeli poniżej.' });
    } catch { /* mapa jest dodatkiem: bez niej zostaje tabela */ }
    out.push({ type: 'table', title: 'Region i kraje według Microsoft', widths: ['12%', '52%', '36%'], head: ['Nr', 'Obszar', 'Rodzaj'], rows: [...numbered.map((a, k) => [{ t: String(k + 1), b: true, mono: true }, { t: a.n, b: true }, COUNTRY.has(a.k) ? 'kraj' : 'region']), ...(g.countries.length ? g.regions.map((a) => ['–', { t: a.n, b: true }, 'region (zaznaczony kolorem)']) : [])], note: 'Źródło: tytuł, zakres wpływu i wpisy Microsoft w tym zgłoszeniu.' });
    return out;
  };
  // Country of an Azure region, read from its display name.
  const AZC = [[/\bUS\b|USGov|US Gov|US DoD/i, 'Stany Zjednoczone'], [/Canada/i, 'Kanada'], [/Mexico/i, 'Meksyk'], [/Brazil/i, 'Brazylia'], [/Chile/i, 'Chile'], [/North Europe/i, 'Irlandia'], [/West Europe/i, 'Holandia'], [/\bUK\b/i, 'Wielka Brytania'], [/France/i, 'Francja'], [/Germany/i, 'Niemcy'], [/Switzerland/i, 'Szwajcaria'], [/Norway/i, 'Norwegia'], [/Sweden/i, 'Szwecja'], [/Poland/i, 'Polska'], [/Italy/i, 'Włochy'], [/Spain/i, 'Hiszpania'], [/Austria/i, 'Austria'], [/Belgium/i, 'Belgia'], [/Denmark/i, 'Dania'], [/UAE/i, 'Zjednoczone Emiraty Arabskie'], [/Qatar/i, 'Katar'], [/Israel/i, 'Izrael'], [/South Africa/i, 'Republika Południowej Afryki'], [/Southeast Asia/i, 'Singapur'], [/East Asia/i, 'Hongkong'], [/Japan/i, 'Japonia'], [/Korea/i, 'Korea Południowa'], [/India/i, 'Indie'], [/Australia/i, 'Australia'], [/New Zealand/i, 'Nowa Zelandia'], [/Indonesia/i, 'Indonezja'], [/Malaysia/i, 'Malezja'], [/Taiwan/i, 'Tajwan'], [/China/i, 'Chiny']];
  const azCountry = (name) => { const m = AZC.find((x) => x[0].test(String(name || ''))); return m ? m[1] : ''; };

  // Regions with a deviation on the Azure status page: numbered table and a map with the same numbers.
  const regionBlocks = (only) => {
    const azs = st.azstatus || {}; if (!azs.ok) return Object.assign([], { facts: [] });
    let g = H.byRegion(azs); if (only && only.length) { const set = new Set(only); const f = g.filter((x) => set.has(x.region)); if (f.length) g = f; }
    if (!g.length) return Object.assign([], { facts: [] });
    const list = (st.regions && st.regions.list) || []; const find = (x) => list.find((r) => r.id === x.id) || list.find((r) => String(r.name).toLowerCase() === String(x.region).toLowerCase());
    const ZN = { eu: 'Europa', am: 'Ameryki', mea: 'Bliski Wschód i Afryka', ap: 'Azja i Pacyfik', cn: 'Chiny' }; const ZO = ['eu', 'am', 'mea', 'ap', 'cn'];
    const zoneOf = (x, r) => (ZN[x.zone] ? x.zone : r && ZN[r.geo] ? r.geo : 'x');
    const rows = g.map((x) => { const r = find(x); return { x, r, z: zoneOf(x, r), lv: LEVEL[x.worst] || LEVEL.warn }; })
      .sort((a, b) => ((ZO.indexOf(a.z) + 9) % 9) - ((ZO.indexOf(b.z) + 9) % 9) || a.x.region.localeCompare(b.x.region));
    rows.forEach((q, k) => { q.n = k + 1; });
    const out = [];
    try {
      for (const z of ZO) {
        const zr = rows.filter((q) => q.z === z && q.r && q.n <= 60); if (!zr.length) continue;
        const img = regionMap(zr.map((q) => ({ lat: q.r.lat, lon: q.r.lon, level: q.x.worst, n: q.n })), list.filter((r) => !rows.some((q) => q.r && q.r.id === r.id)));
        if (!img) continue;
        out.push({ type: 'map', title: `Mapa: ${ZN[z]}`, count: `regiony z odstępstwem: ${zr.length}`, ...attach(img), alt: `Mapa, ${ZN[z]}: regiony Azure z odstępstwem (${zr.length}). Pełna lista jest w tabeli poniżej.`, note: 'Numery na mapie odpowiadają numerom w tabeli „Regiony z odstępstwem”. Zielone punkty oznaczają regiony bez odstępstw.' });
      }
    } catch { /* mapa jest dodatkiem: bez niej zostaje tabela */ }
    out.push({ type: 'table', title: 'Regiony z odstępstwem', count: rows.length, widths: ['11%', '33%', '32%', '24%'], head: ['Nr', 'Region', 'Usługi', 'Stan'], rows: rows.map((q) => [{ t: String(q.n), b: true, mono: true }, { t: q.x.region, b: true, sub: [[q.r && q.r.city, azCountry(q.x.region)].filter(Boolean).join(', '), ZN[q.z]].filter(Boolean) }, q.x.items.slice(0, 12).map((i) => i.service).join(', ') + (q.x.items.length > 12 ? ` i ${q.x.items.length - 12} kolejnych` : ''), { t: q.lv[0], tone: q.lv[1], mono: true }]) });
    const uniq = (l) => [...new Set(l.filter(Boolean))]; const named = rows.filter((q) => q.x.region !== 'Non-Regional');
    out.facts = [['Geografie Azure', uniq(rows.map((q) => ZN[q.z])).join('; ') || 'brak danych'], ['Kraje (według położenia regionów)', uniq(named.map((q) => azCountry(q.x.region))).join(', ') || 'brak danych'], ['Regiony Azure', `${named.length}: ${named.slice(0, 24).map((q) => q.x.region).join(', ')}${named.length > 24 ? ` i ${named.length - 24} kolejnych` : ''}`]];
    return out;
  };

  const tenantBlock = (i) => {
    const rows = H.tenantReach(i, st.health); if (!rows.length) return [];
    const vis = rows.filter((r) => r.v !== 'hidden').length; const inN = rows.filter((r) => r.v === 'in').length;
    const lead = (i.geo || []).length ? `Obszar incydentu obejmuje lokalizację ${inN} z ${rows.length} tenantów; widoczny w ${vis} z ${rows.length}.` : `Widoczny w ${vis} z ${rows.length} tenantów; Microsoft nie wskazał obszaru.`;
    return [{ type: 'table', title: 'Zasięg w monitorowanych tenantach', lead, widths: ['34%', '24%', '42%'], head: ['Tenant', 'Zgłoszenie widoczne', 'Lokalizacja i ocena zasięgu'], rows: rows.map((r) => [{ t: r.label, b: true }, r.v === 'hidden' ? { t: 'nie', tone: 'ok' } : { t: 'tak', tone: 'crit' }, { t: r.text || '', tone: TONE[r.c] ? r.c : undefined, sub: `${r.where ? `lokalizacja: ${r.where}` : 'lokalizacja nieznana'}${r.country ? `; kraj rejestracji: ${r.country}` : ''}` }]) }];
  };

  // One event -> header fields, facts and sections. whyEvent already knows every kind of event; this adds what it leaves out.
  const eventModel = (e) => {
    const y = H.whyEvent(e); const i = e.issue; const facts = []; const blocks = []; const texts = []; const seen = new Set();
    const key = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 70).toLowerCase();
    const addText = (title, text, orig) => { const k = key(text); if (!text || seen.has(k)) return; seen.add(k); texts.push({ type: 'text', title, text, orig }); };
    let kicker = KICK[e.type] || 'Zmiana stanu'; let title = H.eventSubject(e); let button = [H.LINK.portal, 'Otwórz portal']; const links = [];
    if (i) {
      const inc = H.isIncident(i);
      kicker = e.att ? (e.type === 'closed' ? `${H.ATT_NAME}: zgłoszenie zamknięte przez Microsoft` : `${H.ATT_NAME} (ocena portalu; według Microsoft: porada)`) : e.type === 'new' ? (inc ? (e.reclass ? 'Porada przeklasyfikowana na incydent' : e.reopened ? 'Incydent otwarty ponownie' : 'Nowy incydent') : 'Nowa porada') : e.type === 'closed' ? (H.isFalse(i) ? 'Incydent zamknięty przez Microsoft jako fałszywy alarm' : inc ? 'Incydent zamknięty' : 'Porada zamknięta') : e.type === 'withdrawn' ? 'Incydent wycofany z Service health' : e.type === 'restored' ? 'Incydent przywrócony w Service health' : e.type === 'downgraded' ? 'Incydent przeklasyfikowany na poradę' : `Aktualizacja Microsoft${e.prevStatus ? `: ${H.hstWord(e.prevStatus)} → ${H.hstWord(i.status)}` : ''}`;
      title = `${i.service ? `${i.service}: ` : ''}${i.title}`;
      facts.push(['Zgłoszenie', i.id], ['Usługa', i.service || 'brak danych'], ['Rodzaj według Microsoft', inc ? 'Incydent' : 'Porada']);
      if (i.att && !i.resolved) facts.push(['Ocena portalu', { t: H.ATT_NAME, tone: 'att' }]);
      facts.push(...geoFacts(issueGeo(i)));
      if (i.feature) facts.push(['Funkcja', i.feature]);
      button = [H.LINK.issues, 'Zgłoszenie w portalu']; links.push([H.LINK.admin(i.id), 'Centrum administracyjne Microsoft 365']); if (inc) links.push([H.LINK.analysis, 'Analiza incydentu w portalu']);
    } else if (e.azi) { const z = e.azi; kicker = z.kind === 'new' ? 'Nowy incydent Azure' : z.kind === 'update' ? 'Aktualizacja incydentu Azure' : 'Incydent Azure zdjęty ze strony stanu'; title = z.inc.title || 'Incydent na stronie stanu Azure'; button = [`${H.SITE}#/regiony`, 'Regiony Azure w portalu']; links.push([H.LINK.azure, 'Strona stanu Azure'], [H.LINK.azureHistory, 'Historia incydentów Azure']); }
    else if (e.azw || e.az) { button = [`${H.SITE}#/regiony`, 'Regiony Azure w portalu']; links.push([H.LINK.azure, 'Strona stanu Azure']); }
    else if (e.probe) { title = `${e.probe.name}: ${e.type === 'probe-down' ? 'sonda nie otrzymuje odpowiedzi' : 'sonda ponownie otrzymuje odpowiedź'}`; button = [H.LINK.probes, 'Sondy HTTP w portalu']; links.push([`${H.SITE}#/sygnaly`, 'Panel sygnalizacyjny'], [`${H.SITE}#/telemetria`, 'Telemetria'], [H.LINK.m365, 'Publiczna strona stanu usług']); }
    else if (e.type === 'signal') { title = e.name; button = [H.LINK.analysis, 'Sygnały zewnętrzne w portalu']; links.push([`${H.SITE}#/telemetria`, 'Telemetria']); }
    // Layout C for an update: the whole course of the issue first, newest entry on top.
    if (i && e.type === 'update') {
      const items = [{ when: when(i.updateAt || i.modified), title: 'Najnowszy wpis Microsoft', text: H.cut(i.current || 'brak treści', 1200), cur: true, tone: e.sev === 'ok' ? 'ok' : H.isIncident(i) ? 'crit' : 'warn', sub: !i.resolved && i.next && !Number.isNaN(Date.parse(i.next)) ? `Następna aktualizacja: ${when(i.next)}` : '' }];
      for (const x of i.hist || []) items.push({ when: when(x.t), text: x.s });
      if (i.start) items.push({ when: when(i.start), text: 'Początek według Microsoft.' });
      seen.add(key(i.current)); blocks.push({ type: 'timeline', title: `Przebieg zgłoszenia${i.posts ? ` (wpisów Microsoft: ${i.posts})` : ''}`, items });
    }
    for (const [k, v, o] of y.items) {
      if (o && o.t) facts.push([k, { t: when(o.t), sub: rel(o.t) }]);
      else if (o && o.cmp) blocks.push({ type: 'table', title: 'Porównanie ze stanem zwykłym', widths: ['30%', '32%', '38%'], head: ['Wskaźnik', 'Stan obecny', 'Stan zwykły (mediana z ostatniej doby)'], rows: [...new Set([...o.cmp.now.map((r) => r[0]), ...o.cmp.normal.map((r) => r[0])])].map((n) => [n, ((v0) => (v0 === '–' ? '–' : { t: v0, b: true }))((o.cmp.now.find((r) => r[0] === n) || [0, '–'])[1]), (o.cmp.normal.find((r) => r[0] === n) || [0, '–'])[1]]) });
      else if (o && o.x) addText(k, o.x, true);
      else if (String(v).length <= 64) facts.push([k, v]);
      else addText(k, v, false);
    }
    if (i) {
      const has = (n) => facts.some((f) => f[0] === n); const at = (n) => Math.max(0, facts.findIndex((f) => f[0] === n)) + 1;
      if (!has('Stan według Microsoft')) facts.splice(at('Rodzaj według Microsoft'), 0, ['Stan według Microsoft', H.hstWord(i.status)]);
      if (!has('Początek według Microsoft') && i.start) facts.push(['Początek według Microsoft', { t: when(i.start), sub: rel(i.start) }]);
      if (i.posts && !has('Wpisy Microsoft')) facts.push(['Wpisy Microsoft', String(i.posts)]);
      blocks.push(...issueMap(i, e.sev === 'att' ? 'att' : e.sev === 'ok' ? 'info' : H.isIncident(i) ? 'crit' : 'warn'), ...tenantBlock(i));
      addText('Wpływ na użytkowników (User impact)', i.impact, true); addText('Zakres wpływu (Scope of impact)', i.scope, true); addText('Więcej informacji (More info)', i.more, true); addText('Przyczyna źródłowa (Root cause)', i.root, true);
      addText(i.resolved ? 'Komunikat końcowy Microsoft' : 'Ostatni wpis Microsoft', i.current, true);
      const lk = H.linkOf(st, i.id); if (lk) addText('Możliwa kontynuacja', lk.dir === 'next' ? `${lk.id}, trwający incydent tej samej usługi. To wniosek portalu z czasu i usługi, a nie informacja Microsoft.` : `Zgłoszenia ${lk.id}, które Microsoft zamknął w tym samym czasie. To wniosek portalu, a nie informacja Microsoft.`, false);
      if (Array.isArray(i.affected) && i.affected.length) blocks.push({ type: 'table', title: 'Usługi objęte zgłoszeniem', count: i.affected.length, head: ['Usługa'], rows: i.affected.slice(0, 20).map((a) => [a]) });
    }
    if (e.azi) { const z = e.azi; facts.unshift(['Stan', z.kind === 'new' || z.kind === 'update' ? { t: 'Trwa: incydent opublikowany na stronie stanu Azure', tone: 'crit' } : { t: 'Incydent zdjęty ze strony stanu Azure', tone: 'ok' }]); if (z.inc.id) facts.unshift(['Zgłoszenie', z.inc.id]); for (const q of z.inc.parts || []) addText(`${z.kind === 'closed' ? 'Ostatni komunikat Microsoft' : 'Microsoft'}${q.h ? `: ${q.h}` : z.kind === 'closed' ? '' : ': opis'}`, q.t, true); const rb = regionBlocks(z.regions); facts.push(...rb.facts);
      if (z.first) facts.push(['Na stronie stanu Azure od', { t: when(z.first), sub: rel(z.first) }]); if (z.kind === 'closed' && z.durationMin) facts.push(['Czas widoczności na stronie stanu', H.span(z.durationMin)]);
      if (!(z.inc.parts || []).length) facts.push(['Komunikat Microsoft', 'strona stanu nie podaje opisu incydentu']);
      if ((z.services || []).length) blocks.push({ type: 'table', title: z.kind === 'closed' ? 'Pozostałe odstępstwa w tabeli stanu Azure' : 'Usługi objęte incydentem', count: z.services.length, widths: ['64%', '36%'], head: ['Usługa', 'Liczba regionów'], rows: z.services.slice(0, 20).map((x) => [{ t: x.service, b: true }, { t: String(x.regions), tone: x.worst === 'crit' ? 'crit' : 'warn' }]), note: z.services.length > 20 ? `Kolejne usługi: ${z.services.length - 20}.` : '' });
      blocks.push(...rb);
      addText(z.kind === 'closed' ? 'Co dalej' : 'Kolejne wiadomości', z.kind === 'closed' ? 'Microsoft publikuje przegląd po incydencie (Post Incident Review) na stronie historii stanu Azure, zwykle w ciągu kilku dni.' : `Portal wysyła wiadomość po każdej aktualizacji Microsoft, najwyżej jedną na ${H.AZ_INC_UPDATE_MIN} minut. Zmiany w pojedynczych regionach nie są wysyłane osobno.`, false); }
    if (e.probe) facts.unshift(['Sonda', e.probe.name], ['Przedmiot pomiaru', e.probe.what || 'brak opisu'], ['Stan', e.type === 'probe-down' ? { t: 'Brak poprawnej odpowiedzi', tone: 'crit' } : { t: 'Odpowiedź poprawna', tone: 'ok' }], ['Czas pomiaru', when(nowIso)], ['Zasięg geograficzny', 'Pomiar z jednej lokalizacji. Wynik nie wskazuje regionu ani kraju, w którym użytkownicy mają problem.']);
    if (e.type === 'signal') facts.unshift(['Sygnał', e.name], ['Źródło danych', (e.signal && e.signal.source) || 'brak danych'], ['Stan', { t: 'Duże odchylenie od stanu zwykłego', tone: 'crit' }], ['Odczyt źródła', e.signal && e.signal.fetched && !Number.isNaN(Date.parse(e.signal.fetched)) ? { t: when(e.signal.fetched), sub: rel(e.signal.fetched) } : when(nowIso)], ['Zasięg geograficzny', e.key === 'atlas' ? `Sondy RIPE Atlas w wielu krajach${e.signal && e.signal.countries ? ` (${e.signal.countries})` : ''}. Kraje z niską osiągalnością są w tabeli porównania.` : 'Sieć Microsoft na całym świecie. Sygnał nie wskazuje regionu ani kraju.']);
    if (e.azw) { const w = e.azw; const rb = regionBlocks(w.regions); facts.push(...rb.facts); title = w.incident ? w.incident.title : 'Odstępstwo w wielu regionach Azure'; kicker = `Azure: odstępstwo według strony stanu, regiony: ${w.regions.length}`;
      if (w.incident) { facts.unshift(['Identyfikator Microsoft', w.incident.id || 'brak']); addText('Komunikat Microsoft', H.cut(w.incident.text, 900), true); } else facts.push(['Komunikat Microsoft', 'strona stanu nie podaje opisu incydentu']);
      if ((w.services || []).length) blocks.push({ type: 'table', title: 'Usługi z odstępstwem', count: w.services.length, widths: ['64%', '36%'], head: ['Usługa', 'Liczba regionów'], rows: w.services.slice(0, 20).map((x) => [{ t: x.service, b: true }, { t: String(x.regions), tone: x.worst === 'crit' ? 'crit' : 'warn' }]), note: w.services.length > 20 ? `Kolejne usługi: ${w.services.length - 20}.` : '' });
      blocks.push(...rb); addText('Kolejne wiadomości', `Przez ${H.AZ_WIDE_COOLDOWN_MIN / 60} godziny portal nie wysyła osobnych wiadomości o następnych regionach. Bieżący stan jest w zakładce „Regiony Azure”.`, false); }
    if (e.az) { const rb = regionBlocks([e.az.region]); facts.push(...rb.facts); blocks.push(...rb); title = `Azure, region ${e.az.region}`; kicker = 'Azure: odstępstwo według strony stanu'; }
    { const seenF = new Set(); for (let k = 0; k < facts.length; k += 1) { if (seenF.has(facts[k][0])) { facts.splice(k, 1); k -= 1; } else seenF.add(facts[k][0]); } }
    const st0 = facts.find((f) => f[0] === 'Stan według Microsoft'); if (st0 && typeof st0[1] === 'string') st0[1] = { t: st0[1], tone: i && i.resolved ? 'ok' : e.sev === 'att' ? 'att' : e.sev === 'ok' ? 'ok' : 'crit' };
    const first = texts.findIndex((t) => /^Wpływ na użytkowników|Impact Statement/.test(t.title)); const lead1 = first >= 0 ? texts.splice(first, 1) : [];
    const tl = blocks.filter((b) => b.type === 'timeline'); const rest = blocks.filter((b) => b.type !== 'timeline');
    return { tone: e.sev === 'att' ? 'att' : e.sev || 'info', kicker, title, lead: y.lead, facts, blocks: [...tl, ...lead1, ...rest, ...texts], button, links };
  };

  // State of all sources at the moment of sending: one table.
  const sources = () => {
    const nI = S.incidents.length; const nU = S.advisories.filter((x) => x.att).length; const nA = S.advisories.length - nU;
    const pubRead = !!(st.public && st.public.ok); const pubN = pubRead ? ((st.public.m365 && st.public.m365.status && st.public.m365.status !== 'Available' ? 1 : 0) + (st.azure && st.azure.ok && Array.isArray(st.azure.items) ? st.azure.items.length : 0)) : 0;
    const azs = st.azstatus || {}; const azG = azs.ok ? H.byRegion(azs) : []; const azh = st.azureHealth || {}; const azN = (azh.items || []).filter((x) => x.active).length;
    const cAll = (st.health || []).filter(Boolean); const cBad = cAll.filter((x) => !x.ok || x.lastError);
    const sg = st.signals || {}; const sgBad = ['bgp', 'radar', 'atlas'].filter((k) => sg[k] && sg[k].ok && sg[k].state && sg[k].state !== 'ok'); const sgRead = ['bgp', 'radar', 'atlas'].filter((k) => sg[k] && sg[k].ok).length;
    const reach = (i) => { const n = (i.tenants || []).length; const all = tenantsRead.length; return !all || !n ? '' : n >= all ? `wykryto we wszystkich tenantach (${all})` : `wykryto w ${n} z ${all} tenantów`; };
    const shArea = [...new Set(S.incidents.flatMap((x) => (x.geo || []).map((g) => g.n)))]; const cAzBad = ((azh.tenants || []).filter((t) => !t.ok)).length; const azW = azG.some((g) => g.worst === 'crit') ? 'crit' : azG.some((g) => g.worst === 'warn') ? 'warn' : 'info';
    const none = { t: 'brak odczytu', tone: 'mute' }; const r = [];
    r.push([{ t: 'Microsoft 365: incydenty', sub: 'Service health w tenantach testowych' }, !S.healthRead ? none : nI ? { t: `Incydenty: ${nI}`, tone: 'crit', sub: [nI === 1 ? reach(S.incidents[0]) : '', shArea.length ? `Obszar: ${shArea.join('; ')}` : ''] } : { t: 'Incydenty: brak', tone: 'ok' }]);
    r.push(['Microsoft 365: utrudnienia w działaniu usług', !S.healthRead ? none : nU ? { t: `Utrudnienia w działaniu usług: ${nU}`, tone: 'att' } : { t: 'Utrudnienia: brak', tone: 'ok' }]);
    r.push(['Microsoft 365: porady', !S.healthRead ? none : nA ? { t: `Porady: ${nA}`, tone: 'warn' } : { t: 'Porady: brak', tone: 'ok' }]);
    r.push([{ t: 'Publiczne strony stanu usług Microsoft', sub: 'status.cloud.microsoft i kanał zdarzeń azure.status.microsoft' }, !pubRead ? none : pubN ? { t: `${pubN} ${few(pubN, 'zgłoszenie', 'zgłoszenia', 'zgłoszeń')}`, tone: 'crit' } : { t: 'brak incydentów', tone: 'ok' }]);
    r.push([{ t: 'Strona stanu Azure', sub: 'usługi w regionach' }, !azs.ok ? none : azG.length ? { t: `Regiony z odstępstwem: ${azG.length}`, tone: azW, sub: [`Usługi z odstępstwem: ${new Set(azs.items.map((i) => i.service)).size}`, ...(azG.length > 4 ? H.byService(azs).slice(0, 5).map((x) => `${x.service}: regiony ${x.regions}`) : azG.map((g) => `${g.region}: ${g.items.slice(0, 3).map((i) => i.service).join(', ')}${g.items.length > 3 ? ` i ${g.items.length - 3} kolejnych` : ''}`))] } : { t: `wszystkie usługi w normie (usługi: ${azs.services}, regiony: ${azs.regions})`, tone: 'ok' }]);
    r.push([{ t: 'Azure Service Health w subskrypcjach', sub: 'widok subskrypcji podłączonych tenantów' }, !azh.ok ? none : !azh.subs ? { t: 'brak subskrypcji w odczycie', tone: 'mute' } : azN ? { t: `${azN} ${few(azN, 'aktywny problem', 'aktywne problemy', 'aktywnych problemów')}`, tone: 'crit', sub: `subskrypcje: ${azh.subs}` } : { t: `brak aktywnych problemów (subskrypcje: ${azh.subs})`, tone: 'ok' }]);
    r.push([{ t: 'Regiony Azure', sub: 'pomiar własny portalu' }, !S.regionsAll ? none : { t: `${S.regionsAll - S.regionsDown} z ${S.regionsAll} odpowiada`, tone: S.regionsDown ? 'warn' : 'ok' }]);
    r.push(['Sondy HTTP portalu', { t: `${S.probesAll - S.probesDown} z ${S.probesAll} odpowiada`, tone: S.probesDown ? 'crit' : 'ok' }]);
    r.push([{ t: 'Sygnały zewnętrzne', sub: 'trasy BGP, RIPE Atlas, Cloudflare Radar' }, !sgRead ? none : sgBad.length ? { t: `z odchyleniem: ${sgBad.length} z ${sgRead}`, tone: 'warn' } : { t: `bez odchyleń (${sgRead} z ${sgRead})`, tone: 'ok' }]);
    r.push(['Połączenia portalu', !cAll.length ? { t: 'brak skonfigurowanych tenantów', tone: 'mute' } : { t: `Tenanty: ${cAll.length - cBad.length} z ${cAll.length} połączone${cBad.length ? `; brak połączenia: ${cBad.map((x) => x.label).join(', ')}` : ''}`, tone: cBad.length ? 'crit' : 'ok', sub: [!azh.ok ? 'Subskrypcje Azure: brak odczytu' : cAzBad ? `Subskrypcje Azure: ${azh.subs || 0}; odczyt nie działa w tenantach: ${cAzBad}` : `Subskrypcje Azure: ${azh.subs || 0}`] }]);
    return { type: 'table', title: daily && !events.length ? '1. Stan według źródeł w chwili raportu' : 'Stan według źródeł w chwili wysyłki', widths: ['52%', '48%'], head: ['Źródło', 'Stan'], rows: r.map((x) => [x[0], x[1]]) };
  };

  const nowIso = new Date(now).toISOString();
  const footer0 = 'Godziny podano w czasie polskim. Aby zrezygnować z powiadomień, skontaktuj się z administratorem portalu AzureMe Pulse.';
  const footer = `Wiadomość wygenerowana automatycznie przez AzureMe Pulse. Portal wysyła wiadomość, gdy Microsoft otworzy, zaktualizuje lub zamknie incydent, gdy własna sonda wykryje brak odpowiedzi usługi oraz raz na dobę jako raport. Stan Service health pochodzi z tenantów testowych; treść zgłoszeń jest cytowana w brzmieniu Microsoft, w skrócie. Odnośniki do centrum administracyjnego wymagają konta administratora tenanta, w którym zgłoszenie jest widoczne. ${footer0}`;
  const common = [[H.LINK.portal, 'Przegląd'], [H.LINK.issues, 'Incydenty'], [H.LINK.analysis, 'Analiza incydentów'], [H.LINK.services, 'Stan usług'], [H.LINK.messages, 'Komunikaty Microsoft'], [H.LINK.adminHealth, 'Service health w centrum administracyjnym'], [H.LINK.m365, 'status.cloud.microsoft'], [H.LINK.azure, 'Azure Status']];
  const linkSet = (l) => { const seen = new Set(); return [...l, ...common].filter((x) => !seen.has(x[0]) && seen.add(x[0])); };
  let m;
  if (events.length) {
    const first = eventModel(events[0]);
    m = { tone: first.tone, kicker: first.kicker, title: first.title, time: `${when(nowIso)} czasu polskiego`, lead: first.lead, blocks: [{ type: 'facts', rows: first.facts }, ...first.blocks], button: first.button, links: linkSet(first.links), footer };
    for (const e of events.slice(1, 8)) { const x = eventModel(e); m.blocks.push({ type: 'sub', tone: x.tone, kicker: x.kicker, title: x.title, lead: x.lead }, { type: 'facts', rows: x.facts }, ...x.blocks); }
    if (events.length > 1) { m.kicker = `${first.kicker} i ${events.length - 1} ${few(events.length - 1, 'kolejna zmiana', 'kolejne zmiany', 'kolejnych zmian')}`; }
    if (events.length > 8) m.blocks.push({ type: 'note', text: `Wiadomość opisuje 8 z ${events.length} zmian. Pozostałe są w portalu.` });
    m.blocks.push(sources());
    { const shown = new Set(events.filter((e) => e.issue).map((e) => e.issue.id)); const rest = S.open.filter((i) => !shown.has(i.id)); const rI = rest.filter(H.isIncident); const rU = rest.filter((i) => !H.isIncident(i) && i.att); const rA = rest.filter((i) => !H.isIncident(i) && !i.att);
      const brief = (i) => [{ t: `${i.id} · ${i.service || ''}`, b: true, sub: [H.cut(i.title, 140), `Ostatni wpis Microsoft: ${when(i.updateAt || i.modified)}`] }, { t: H.hstWord(i.status), tone: H.isIncident(i) ? 'crit' : i.att ? 'att' : 'warn' }];
      const sect = (title, l) => { if (l.length) m.blocks.push({ type: 'table', title, count: l.length, widths: ['68%', '32%'], head: ['Zgłoszenie', 'Stan według Microsoft'], rows: l.slice(0, 10).map(brief), note: l.length > 10 ? `Pozostałe zgłoszenia: ${l.length - 10}. Pełna lista jest w portalu.` : '' }); };
      sect(shown.size ? 'Pozostałe otwarte incydenty Microsoft' : 'Otwarte incydenty Microsoft', rI); sect('Pozostałe utrudnienia w działaniu usług', rU); sect('Otwarte porady Microsoft', rA); }
  } else {
    // Daily report, layout R1: state of the sources, changes of the day, then full lists in numbered sections.
    const day = daily.split('-').reverse().join('-'); const since = now - 86400000; let no = 1; const sec = (t) => `${++no}. ${t}`;
    const ev = (st.events || []).filter((x) => Date.parse(x.t) >= since).slice().reverse();
    const row = (i) => [{ t: `${i.id} · ${i.service || ''}`, b: true, sub: [H.cut(i.title, 160), i.restoredAt ? `Przywrócony przez Microsoft ${when(i.restoredAt)}${i.goneAt ? `; wcześniej niewidoczny w odczycie od ${when(i.goneAt)}` : ''}.` : '', `Początek: ${when(i.start)}`, `Ostatni wpis Microsoft: ${when(i.updateAt || i.modified)}`, `Widoczne w tenantach: ${(i.tenants || []).length} z ${tenantsRead.length}`, ((g) => `Region: ${g.regionText || 'Microsoft nie wskazał'}. Kraje: ${g.countryText || 'Microsoft nie wymienił'}.`)(issueGeo(i))] }, i.resolved ? { t: 'Zamknięte', tone: 'ok', sub: when(i.end || i.updateAt || i.modified) } : { t: H.hstWord(i.status), tone: H.isIncident(i) ? 'crit' : i.att ? 'att' : 'warn' }];
    const head = ['Zgłoszenie', 'Stan według Microsoft']; const wI = ['68%', '32%'];
    const closed = S.closed;
    const att = S.advisories.filter((i) => i.att); const adv = S.advisories.filter((i) => !i.att);
    const blocks = [sources()];
    try { const list = (st.regions && st.regions.list) || []; const dev = new Map((st.azstatus && st.azstatus.ok ? H.byRegion(st.azstatus) : []).map((x) => [x.id || String(x.region).toLowerCase(), x.worst]));
      const lv = (r) => dev.get(r.id) || dev.get(String(r.name).toLowerCase()) || (r.ok === false ? 'crit' : '');
      const open = [...S.incidents, ...S.advisories.filter((i) => i.att)]; const tint = open.flatMap((i) => { const g = issueGeo(i); return (g.regions.length ? g.regions : g.countries).map((a) => ({ ...a, level: H.isIncident(i) ? 'crit' : 'att' })); });
      const img = regionMap(list.filter(lv).map((r) => ({ lat: r.lat, lon: r.lon, level: lv(r), small: true })), list.filter((r) => !lv(r)), 560, tint, { world: true });
      if (img) blocks.push({ type: 'map', title: sec('Mapa stanu: Microsoft 365 i Azure'), ...attach(img), alt: 'Mapa świata: obszary otwartych incydentów Microsoft 365 i stan regionów Azure. Szczegóły są w kolejnych sekcjach.', note: `Kolor na lądzie: obszar otwartego incydentu albo utrudnienia Microsoft 365, gdy Microsoft go wskazał (teraz: ${tint.length ? [...new Set(tint.map((a) => a.n))].join('; ') : 'brak wskazanych obszarów'}). Punkty zielone: regiony Azure bez odstępstw (${list.filter((r) => !lv(r)).length}). Punkty pomarańczowe i czerwone: regiony Azure z odstępstwem (${list.filter(lv).length}).` });
    } catch { /* mapa jest dodatkiem */ }
    blocks.push(ev.length ? { type: 'table', title: sec('Zmiany w ciągu doby'), count: ev.length, widths: ['27%', '73%'], head: ['Czas', 'Zdarzenie'], rows: ev.slice(0, 40).map((x) => [{ t: when(x.t).split(' ')[0], mono: true, sub: when(x.t).split(' ').slice(1).join(' ') }, { t: x.kind, tone: x.sev === 'crit' ? 'crit' : x.sev === 'warn' ? 'warn' : x.sev === 'ok' ? 'ok' : undefined, b: true, sub: [H.cut(x.title, 140), x.text && x.text !== x.title ? H.cut(x.text, 160) : ''] }]), note: ev.length > 40 ? `Pokazano 40 z ${ev.length} zmian. Pełna lista jest w portalu.` : '' } : { type: 'text', title: sec('Zmiany w ciągu doby'), text: 'Portal nie zarejestrował żadnej zmiany stanu.' });
    blocks.push(S.incidents.length ? { type: 'table', title: sec('Otwarte incydenty Microsoft 365'), count: S.incidents.length, head, widths: wI, rows: S.incidents.map(row) } : { type: 'text', title: sec('Otwarte incydenty Microsoft 365'), text: 'Brak otwartych incydentów.' });
    { const open = [...S.incidents, ...att]; const withGeo = open.map((i) => ({ i, g: issueGeo(i) })).filter((q) => q.g.all.length);
      if (withGeo.length) { try {
        const marks = withGeo.map((q, k) => { const a = q.g.countries[0] || q.g.regions[0]; return { lon: (a.b[0] + a.b[2]) / 2, lat: (a.b[1] + a.b[3]) / 2, level: H.isIncident(q.i) ? 'crit' : 'att', n: k + 1 }; });
        const img = regionMap(marks, [], 560, withGeo.flatMap((q) => (q.g.regions.length ? q.g.regions : q.g.countries).map((a) => ({ ...a, level: H.isIncident(q.i) ? 'crit' : 'att' }))));
        if (img) blocks.push({ type: 'map', title: sec('Mapa otwartych incydentów i utrudnień Microsoft 365'), count: `z regionem albo krajem: ${withGeo.length} z ${open.length}`, ...attach(img), alt: 'Mapa obszarów otwartych incydentów i utrudnień Microsoft 365. Lista jest w tabeli poniżej.', note: 'Obszary zaznaczone kolorem są przybliżone. Numery odpowiadają numerom w tabeli poniżej.' });
        blocks.push({ type: 'table', widths: ['12%', '34%', '54%'], head: ['Nr', 'Zgłoszenie', 'Region i kraje według Microsoft'], rows: withGeo.map((q, k) => [{ t: String(k + 1), b: true, mono: true }, { t: q.i.id, b: true, sub: q.i.service || '' }, { t: q.g.regionText || 'Microsoft nie wskazał regionu', sub: q.g.countryText ? `Kraje: ${q.g.countryText}` : 'Microsoft nie wymienił krajów' }]), note: open.length > withGeo.length ? `Bez wskazanego regionu i kraju: ${open.filter((i) => !issueGeo(i).all.length).map((i) => i.id).join(', ')}.` : '' });
      } catch { /* mapa jest dodatkiem */ } } }
    if (closed.length) blocks.push({ type: 'table', title: sec('Incydenty zamknięte przez Microsoft w ostatnich 7 dniach'), count: closed.length, head, widths: wI, rows: closed.map(row) });
    { const wd = Array.isArray(st.withdrawn) ? st.withdrawn : []; if (wd.length) blocks.push({ type: 'table', title: sec('Incydenty wycofane przez Microsoft w ostatnich 7 dniach'), count: wd.length, widths: ['68%', '32%'], head: ['Zgłoszenie', 'Ostatni znany stan'], rows: wd.slice(0, 10).map((w) => [{ t: `${w.id} · ${w.service || 'brak danych'}`, b: true, sub: [H.cut(w.title, 160), `Początek: ${when(w.start)}`, `Ostatnia zmiana po stronie Microsoft: ${when(w.last)}`, w.gone ? `Ostatnio widoczny w odczycie: ${when(w.gone)}` : ''] }, H.hstWord(w.status)]), note: 'Microsoft usunął te zgłoszenia z Service health bez oznaczenia zamknięcia i bez komunikatu końcowego.' }); }
    if (att.length) blocks.push({ type: 'table', title: sec('Utrudnienia w działaniu usług'), count: att.length, head, widths: wI, rows: att.map(row), note: 'Ocena portalu: porady nowe albo często aktualizowane przez Microsoft.' });
    blocks.push(adv.length ? { type: 'table', title: sec('Otwarte porady Microsoft 365'), count: adv.length, head, widths: wI, rows: adv.map(row) } : { type: 'text', title: sec('Otwarte porady Microsoft 365'), text: 'Brak otwartych porad.' });
    const azInc = ((st.azstatus || {}).incidents || []); const rb = regionBlocks();
    if (azInc.length) blocks.push({ type: 'table', title: sec('Incydenty na stronie stanu Azure'), count: azInc.length, widths: ['64%', '36%'], head: ['Incydent', 'Aktualizacja Microsoft'], rows: azInc.map((q) => [{ t: q.id || 'bez identyfikatora', b: true, sub: q.title || '' }, when(q.updated)]) });
    if (rb.length) { rb.forEach((b) => { b.title = sec(b.title); }); blocks.push(...rb); } else blocks.push({ type: 'text', title: sec('Azure'), text: 'Strona stanu Azure nie pokazuje odstępstw w żadnym regionie.' });
    blocks.push({ type: 'table', title: sec('Sondy HTTP portalu'), count: `${S.probesAll - S.probesDown} z ${S.probesAll} odpowiada`, widths: ['40%', '18%', '22%', '20%'], head: ['Usługa', 'Sondy', 'Dostępność', 'Mediana'], rows: S.m.map((g) => [{ t: g.name, b: true }, g.down ? { t: `${g.probes - g.down} z ${g.probes}`, tone: 'crit' } : { t: `${g.probes} z ${g.probes}`, tone: 'ok' }, `${String(Math.round(g.avail * 100) / 100).replace('.', ',')}%`, `${g.median} ms`]) });
    const sgRows = []; const sg = st.signals || {}; const W = { ok: ['bez odchyleń', 'ok'], warn: ['odchylenie', 'warn'], crit: ['duże odchylenie', 'crit'] };
    for (const [k, name] of [['bgp', 'Trasy BGP sieci Microsoft (AS8075)'], ['atlas', 'Osiągalność www.office.com z sond RIPE Atlas'], ['radar', 'Ruch sieci Microsoft w Cloudflare Radar']]) { const c = sg[k]; if (!c) continue; if (!c.ok && !c.state) { sgRows.push([{ t: name, b: true }, { t: 'brak odczytu', tone: 'mute' }]); continue; } const f = H.signalFacts({ type: 'signal', key: k, name, signal: c }); const w = W[c.state || 'ok']; sgRows.push([{ t: name, b: true, sub: [`Stan obecny: ${f.now.map((x) => `${x[0]}: ${x[1]}`).join('; ')}`, `Stan zwykły: ${f.normal.map((x) => `${x[0]}: ${x[1]}`).join('; ')}`] }, { t: w[0], tone: w[1] }]); }
    if (sgRows.length) blocks.push({ type: 'table', title: sec('Sygnały zewnętrzne o sieci Microsoft'), widths: ['70%', '30%'], head: ['Sygnał', 'Ocena'], rows: sgRows });
    { const seenM = new Set(); const dayAgo = new Date(since).toISOString();
      const mc = (st.health || []).flatMap((x) => (x && x.ok ? x.messages || [] : [])).filter((x) => x && x.id && !seenM.has(x.id) && seenM.add(x.id) && String(x.modified || '') > dayAgo).sort((x, y) => (Number(!!y.major) - Number(!!x.major)) || String(y.modified).localeCompare(String(x.modified)));
      if (mc.length) blocks.push({ type: 'table', title: sec('Centrum wiadomości Microsoft 365: zmiany z 24 godzin'), count: mc.length, widths: ['30%', '70%'], head: ['Wiadomość', 'Tytuł'], rows: mc.slice(0, 10).map((x) => [{ html: `<a href="${esc(H.LINK.mc(x.id))}" style="color:#0b63ce;font-weight:700">${esc(x.id)}</a>`, sub: [x.major ? 'Istotna zmiana' : '', x.actionBy ? `Termin działania: ${when(x.actionBy).slice(0, 10)}` : ''] }, H.cut(x.title, 150)]), note: mc.length > 10 ? `Pozostałe wiadomości: ${mc.length - 10}. Pełna lista jest w portalu.` : '' }); }
    const nI = S.incidents.length;
    m = { tone: nI || S.probesDown ? 'crit' : S.advisories.length ? 'warn' : 'ok', kicker: 'Raport dobowy', title: `${day}: ${nI ? `${nI} ${few(nI, 'otwarty incydent', 'otwarte incydenty', 'otwartych incydentów')}` : 'brak otwartych incydentów'}, zmiany w ciągu doby: ${ev.length}`, time: `Okres: ${when(new Date(since).toISOString())} – ${when(nowIso)} czasu polskiego`, lead: '', blocks, button: [H.LINK.portal, 'Otwórz portal'], links: linkSet([[`${H.SITE}#/regiony`, 'Regiony Azure'], [H.LINK.probes, 'Sondy HTTP']]), footer };
  }
  return { html: render(m), attachments, model: m };
}
