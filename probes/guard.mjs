// AzureMe Pulse: strażnik. Reguły, które sprawdzają dane przebiegu i zbudowaną wiadomość pod kątem błędów portalu,
// a nie awarii Microsoft. Wynik trafia do pola `guard` w status.json i do zgłoszeń (Issues) z etykietą „straznik”.
// Repozytorium jest publiczne: opis anomalii zawiera wyłącznie nazwę reguły i liczby, nigdy wartości z danych.

const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const MAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[a-z]{2,}/g;
// Adresy, które są częścią opisu sondy albo adresem bota GitHub, a nie danymi właściciela.
const MAIL_OK = new Set(['pulse@outlook.com', '41898282+github-actions[bot]@users.noreply.github.com']);
const JUNK = /\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date/g;
// Nazwa regionu albo usługi: litery, cyfry, odstępy i zwykłe znaki przestankowe. Inny znak oznacza zmianę układu strony źródłowej.
const NAME_OK = /^[\p{L}\p{N} ()&.,/+'’\-–:]+$/u;
const REQUIRED = ['generated', 'services', 'health', 'azure', 'public', 'regions', 'azstatus', 'signals', 'events', 'samples'];
export const LIMITS = { sizeBytes: 1500000, eventsPerRun: 15, staleSourceMin: 360, mailBytes: 250000, mailChanges: 8, subjectMore: 10 };

const item = (id, sev, text) => ({ id, sev, text });
const ageMin = (iso, now) => (iso ? (now - Date.parse(iso)) / 60000 : Infinity);

// Dane jednego przebiegu. Zwraca listę [{ id, sev: 'warn' | 'crit', text }].
export function checkData(prev, next, now = Date.now()) {
  const out = [];
  const missing = REQUIRED.filter((k) => next?.[k] === undefined || next[k] === null);
  if (missing.length) out.push(item('dane-struktura', 'crit', `w status.json brakuje pól: ${missing.join(', ')}`));
  let json = '';
  try { const { notify: _n, ...pub } = next || {}; json = JSON.stringify(pub); } catch { out.push(item('dane-struktura', 'crit', 'status.json nie daje się zapisać')); return out; }
  if (json.length > LIMITS.sizeBytes) out.push(item('dane-rozmiar', 'warn', `status.json ma ${Math.round(json.length / 1024)} kB (limit ${Math.round(LIMITS.sizeBytes / 1024)} kB)`));
  const guids = (json.match(GUID) || []).length; const mails = (json.match(MAIL) || []).filter((m) => !MAIL_OK.has(m)).length;
  if (guids || mails) out.push(item('dane-identyfikatory', 'crit', `dane publiczne zawierają pełne identyfikatory (${guids}) albo adresy e-mail (${mails})`));
  const junk = (json.match(JUNK) || []).length;
  if (junk) out.push(item('dane-tekst', 'warn', `teksty w danych zawierają „undefined”, „NaN” albo podobne wartości techniczne: ${junk}`));

  const az = next?.azstatus || {}; const items = Array.isArray(az.items) ? az.items : [];
  const seen = new Set(); let dup = 0; let odd = 0;
  for (const i of items) { const k = `${i.zone}|${i.region}|${i.service}`; if (seen.has(k)) dup += 1; seen.add(k); if (!NAME_OK.test(String(i.region || '')) || !NAME_OK.test(String(i.service || ''))) odd += 1; }
  if (dup) out.push(item('azstatus-powtorzenia', 'warn', `strona stanu Azure: ta sama usługa powtórzona w regionie, pozycje: ${dup}`));
  if (odd) out.push(item('azstatus-nazwy', 'warn', `strona stanu Azure: nazwy regionów albo usług z nieznanymi znakami, pozycje: ${odd}`));
  if (az.ok && Number.isFinite(az.total) && az.total > items.length) out.push(item('azstatus-limit', 'warn', `strona stanu Azure: lista ucięta, zapisano ${items.length} z ${az.total} pozycji`));
  // Nieudany odczyt zachowuje ostatni dobry (pole fetched) i dopisuje lastError: liczy się wiek ostatniego dobrego odczytu.
  if (az.lastError && ageMin(az.fetched, now) > 180) out.push(item('azstatus-brak-odczytu', 'warn', 'strona stanu Azure: brak poprawnego odczytu od ponad 3 godzin'));

  const fresh = (next?.events || []).filter((e) => e.t === next.generated);
  if (fresh.length > LIMITS.eventsPerRun) out.push(item('zdarzenia-seria', 'warn', `jeden przebieg dopisał ${fresh.length} zdarzeń do dziennika zmian (limit ${LIMITS.eventsPerRun})`));
  const cnt = new Map(); for (const e of fresh) { const k = `${e.kind}|${e.title}`; cnt.set(k, (cnt.get(k) || 0) + 1); }
  const rep = [...cnt.values()].filter((v) => v >= 2).reduce((a, b) => a + b, 0);
  if (rep) out.push(item('zdarzenia-powtorzenia', 'warn', `dziennik zmian: identyczne zdarzenia w jednym przebiegu: ${rep}`));

  const stale = [];
  for (const [name, o] of [['publiczne strony stanu', next?.public], ['kanał Azure Status', next?.azure], ['Azure Service Health', next?.azureHealth], ['regiony', next?.regions], ['BGP', next?.signals?.bgp], ['RIPE Atlas', next?.signals?.atlas]]) {
    if (o && o.fetched && ageMin(o.fetched, now) > LIMITS.staleSourceMin) stale.push(name);
  }
  // Licznik odwiedzin: błąd odczytu utrzymujący się ponad dobę (na przykład wygasły klucz).
  const vis = next.visits;
  if (vis && vis.err && vis.errSince && ageMin(vis.errSince, now) > 1440) out.push(item('odwiedziny-brak-odczytu', 'warn', `licznik odwiedzin: brak poprawnego odczytu od ponad doby (${String(vis.err).slice(0, 20)})`));
  if (stale.length) out.push(item('zrodla-nieczytane', 'warn', `źródła bez odczytu od ponad ${LIMITS.staleSourceMin / 60} godzin: ${stale.join(', ')}`));
  const health = Array.isArray(next?.health) ? next.health : [];
  if (health.length && health.every((t) => t && t.ok === false) && Array.isArray(prev?.health) && prev.health.length && prev.health.every((t) => t && t.ok === false)) out.push(item('tenanty-brak-odczytu', 'crit', `żaden tenant nie zwrócił danych w dwóch kolejnych przebiegach (tenanty: ${health.length})`));
  const sv = Array.isArray(next?.services) ? next.services : [];
  if (sv.length >= 5 && sv.every((s) => s.last && s.last.ok === false)) out.push(item('sondy-wszystkie', 'warn', `wszystkie sondy (${sv.length}) bez odpowiedzi naraz: prawdopodobny problem po stronie miejsca pomiaru`));

  const n = next?.notify || {};
  if (n.sendError) out.push(item('poczta-blad', 'crit', `wysyłka wiadomości nie powiodła się: ${String(n.sendError).slice(0, 40)}`));
  if (n.sent && Object.keys(n.sent).length > 3000) out.push(item('poczta-stan', 'warn', `stan wysyłki ma ${Object.keys(n.sent).length} kluczy`));
  // Sygnał zewnętrzny: ocena „duże odchylenie” musi wynikać z liczb. Sprzeczność (np. zero prefiksów przy pełnej widoczności tras)
  // oznacza błędną odpowiedź źródła albo błąd reguły, a nie zdarzenie w sieci Microsoft.
  const sg = next?.signals || {}; const mid = (a) => { if (!a.length) return 0; const x = a.slice().sort((p, q) => p - q); return x[Math.floor(x.length / 2)]; };
  const b = sg.bgp;
  if (b && b.ok && b.v4) {
    const vis = b.v4.total ? b.v4.seen / b.v4.total : 0; const base = mid((b.hist || []).map((h) => h[1]).filter((v) => v > 0)); const pf = b.v4.prefixes;
    if (pf === 0 && vis >= 0.5) out.push(item('sygnal-sprzeczny', 'crit', `trasy BGP: 0 prefiksów przy widoczności ${Math.round(vis * 100)}%`));
    else if (b.state === 'crit' && !(vis < 0.5 || (base && typeof pf === 'number' && pf / base < 0.5))) out.push(item('sygnal-sprzeczny', 'crit', `trasy BGP: ocena „duże odchylenie” bez pokrycia w liczbach (widoczność ${Math.round(vis * 100)}%, prefiksy ${pf === null ? 'brak' : pf} przy zwykłych ${base})`));
    if ((b.hist || []).some((h) => h[1] === 0 && h[2] >= 50)) out.push(item('sygnal-historia', 'warn', 'trasy BGP: w historii jest odczyt 0 prefiksów przy widocznych trasach'));
  }
  const a = sg.atlas;
  if (a && a.ok && a.state === 'crit') { const base = mid((a.hist || []).slice(0, -1).map((h) => h[1]).filter((v) => v > 0)); if (!(a.n > 0) || !(base && a.reach < base - 20)) out.push(item('sygnal-sprzeczny', 'crit', `RIPE Atlas: ocena „duże odchylenie” bez pokrycia w liczbach (osiągalność ${a.reach}%, zwykle ${base}%, sondy ${a.n || 0})`)); }
  for (const g of Array.isArray(n.guard) ? n.guard : []) if (g && g.id) out.push(item(String(g.id).slice(0, 40), g.sev === 'crit' ? 'crit' : 'warn', String(g.text || '').slice(0, 200)));
  return out.slice(0, 20);
}

// Zbudowana wiadomość z alertem albo raportem (nie dotyczy wiadomości konfiguracyjnych, które z założenia podają adresy).
export function lintMail(mail, changes = 0) {
  const out = []; const subject = String(mail?.subject || ''); const html = String(mail?.html || '');
  const visible = html.replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const more = Number((subject.match(/\(\+(\d+)\)/) || [])[1] || 0);
  if (more >= LIMITS.subjectMore) out.push(item('poczta-temat', 'warn', `temat wiadomości zapowiada ${more} kolejnych zmian`));
  if (subject.length > 220) out.push(item('poczta-temat-dlugosc', 'warn', `temat wiadomości ma ${subject.length} znaków`));
  if (changes > LIMITS.mailChanges) out.push(item('poczta-liczba-zmian', 'warn', `jedna wiadomość opisuje ${changes} zmian (limit ${LIMITS.mailChanges})`));
  if (html.length > LIMITS.mailBytes) out.push(item('poczta-rozmiar', 'warn', `wiadomość ma ${Math.round(html.length / 1024)} kB`));
  const junk = (`${subject} ${visible}`.match(JUNK) || []).length;
  if (junk) out.push(item('poczta-tekst', 'warn', `wiadomość zawiera „undefined”, „NaN” albo podobne wartości techniczne: ${junk}`));
  if (/([^,;:.()]{6,80} \([^()]{3,30}\)), \1(?=[,. ]|$)/.test(visible)) out.push(item('poczta-powtorzenia', 'warn', 'wiadomość zawiera tę samą pozycję wymienioną dwa razy z rzędu'));
  const guids = (`${subject} ${html}`.match(GUID) || []).length; const mails = (visible.match(MAIL) || []).filter((m) => !MAIL_OK.has(m)).length;
  if (guids || mails) out.push(item('poczta-identyfikatory', 'crit', `wiadomość zawiera pełne identyfikatory (${guids}) albo adresy e-mail (${mails})`));
  if (!subject.trim() || visible.length < 200) out.push(item('poczta-pusta', 'crit', 'wiadomość bez tematu albo prawie bez treści'));
  // Wiadomość o sygnale zewnętrznym albo sondzie musi podawać liczby: stan obecny, stan zwykły i miejsce w portalu.
  if (/Sygnał zewnętrzny: duże odchylenie|Awaria wykryta przez sondę portalu/.test(visible)) {
    const lack = ['Stan obecny', 'Stan zwykły', 'Reguła', 'Gdzie w portalu'].filter((t) => !visible.includes(t));
    if (lack.length) out.push(item('poczta-bez-liczb', 'crit', `wiadomość o sygnale albo sondzie bez części: ${lack.length} z 4`));
  }
  // Wiadomość o zdarzeniu musi podawać region i kraje (albo wprost ich brak); raport dobowy musi mieć mapę stanu.
  if (visible.includes('Stan według źródeł w chwili wysyłki') && !['Region według Microsoft', 'Geografie Azure', 'Zasięg geograficzny'].some((t) => visible.includes(t))) out.push(item('poczta-bez-regionu', 'crit', 'wiadomość o zdarzeniu bez wiersza o regionie i krajach'));
  if (visible.includes('Stan według źródeł w chwili raportu') && !(visible.includes('Mapa stanu') && (mail?.attachments || []).length)) out.push(item('poczta-bez-mapy', 'warn', 'raport dobowy bez mapy stanu'));
  const cids = (html.match(/cid:[a-z0-9-]+/g) || []).map((x) => x.slice(4)); const have = new Set((mail?.attachments || []).map((x) => x.contentId));
  const lost = cids.filter((c) => !have.has(c)).length; if (lost) out.push(item('poczta-obraz', 'crit', `wiadomość odwołuje się do obrazów bez załącznika: ${lost}`));
  return out;
}

// Pole `guard` dla status.json: { at, items }.
export function runGuard(prev, next, now = Date.now()) {
  let items;
  try { items = checkData(prev, next, now); } catch (e) { items = [item('straznik-blad', 'warn', `reguły strażnika zakończyły się błędem: ${String(e.message || e).replace(GUID, '…').replace(MAIL, '…').slice(0, 80)}`)]; }
  return { at: new Date(now).toISOString(), items };
}

// Wiersz polecenia: node probes/guard.mjs status.json [prev.json] wypisuje anomalie w postaci „id<TAB>poziom<TAB>opis”.
if (import.meta.url === `file://${process.argv[1]}`) {
  const { readFileSync } = await import('node:fs');
  const read = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return {}; } };
  const next = read(process.argv[2]); const prev = process.argv[3] ? read(process.argv[3]) : {};
  const items = Array.isArray(next.guard?.items) && !process.argv[3] ? next.guard.items : checkData(prev, next, next.generated ? Date.parse(next.generated) : Date.now());
  for (const g of items) console.log(`${g.id}\t${g.sev}\t${g.text}`);
}
