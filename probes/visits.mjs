// Odwiedziny portalu: sumy z licznika (GoatCounter, bez plików cookie). Do danych trafiają wyłącznie liczby:
// odwiedziny na dzień i na kraj. Klucz odczytu jest w zmiennej PULSE_GOATCOUNTER i nie pojawia się w dzienniku.
const BASE = 'https://azuremepulse.goatcounter.com/api/v0';
export const VISITS_EVERY_MIN = 15;   // odczyt najwyżej raz na kwadrans (5 żądań)
export const VISITS_RETRY_MIN = 15;  // po błędzie ponowienie po kwadransie
export const VISITS_DAYS = 30;        // zakres linii trendu
export const VISITS_SINCE = '2026-12-13T00:00:00Z';   // początek pomiaru (uruchomienie licznika)
export const VISITS_TOP = 25;         // najwyżej tyle krajów w danych
const PAUSE_MS = () => Number(process.env.PULSE_VISITS_PAUSE_MS ?? 400);   // limit usługi: 4 żądania na sekundę

const hour = (ms) => new Date(Math.floor(ms / 3600000) * 3600000).toISOString().replace('.000Z', 'Z');
const dayStart = (ms) => Math.floor(ms / 86400000) * 86400000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const int = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : 0);

async function get(fetchImpl, token, path, start, end, extra = '') {
  const r = await fetchImpl(`${BASE}${path}?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}${extra}`,
    { headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
  if (!r.ok) {
    const e = new Error(`HTTP ${r.status}`); e.code = r.status; e.step = path.endsWith('/total') ? 'dni' : 'kraje';
    // Opis błędu z usługi trafia tylko do dziennika przebiegu (bez wartości z żądania).
    try { const b = await r.json(); e.note = String(b?.error ?? '').replace(/[^\p{L}\p{N} .,:'\-]/gu, '').slice(0, 80); } catch { e.note = ''; }
    throw e;
  }
  return r.json();
}

// Kraje z odpowiedzi /stats/locations: kod dwuliterowy (gdy usługa go podaje), nazwa angielska, liczba odwiedzin.
function countries(res) {
  const out = [];
  for (const s of Array.isArray(res?.stats) ? res.stats : []) {
    const id = String(s?.id ?? '').trim().toUpperCase();
    const name = String(s?.name ?? '').replace(/[^\p{L}\p{N} .,'()\-]/gu, '').trim().slice(0, 60);
    const n = int(s?.count);
    if (n > 0) out.push({ cc: /^[A-Z]{2}$/.test(id) ? id : '', name: name || '(unknown)', n });
  }
  return out;
}
const key = (c) => c.cc || c.name;

export async function readVisits(prev, now = Date.now(), fetchImpl = fetch) {
  const token = (process.env.PULSE_GOATCOUNTER || '').trim();
  if (!token) return prev || null;
  if (prev?.at && now - Date.parse(prev.at) < VISITS_EVERY_MIN * 60000 && !prev.err) return prev;
  if (prev?.errSince && prev?.tried && now - Date.parse(prev.tried) < VISITS_RETRY_MIN * 60000) return prev;
  const end = hour(now + 3600000), d0 = dayStart(now);
  try {
    const total = await get(fetchImpl, token, '/stats/total', hour(d0 - (VISITS_DAYS - 1) * 86400000), end);
    const byDay = new Map();
    for (const s of Array.isArray(total?.stats) ? total.stats : []) if (/^\d{4}-\d{2}-\d{2}/.test(String(s?.day))) byDay.set(String(s.day).slice(0, 10), int(s.daily));
    const days = [];
    for (let i = VISITS_DAYS - 1; i >= 0; i--) { const d = new Date(d0 - i * 86400000).toISOString().slice(0, 10); days.push([d, byDay.get(d) || 0]); }
    await sleep(PAUSE_MS());
    const ever = await get(fetchImpl, token, '/stats/total', VISITS_SINCE, end);
    const all = Math.max(int(ever?.total), (Array.isArray(ever?.stats) ? ever.stats : []).reduce((s, x) => s + int(x?.daily), 0));
    await sleep(PAUSE_MS());
    const c30 = countries(await get(fetchImpl, token, '/stats/locations', hour(d0 - (VISITS_DAYS - 1) * 86400000), end, '&limit=100'));
    await sleep(PAUSE_MS());
    const c7 = countries(await get(fetchImpl, token, '/stats/locations', hour(d0 - 6 * 86400000), end, '&limit=100'));
    await sleep(PAUSE_MS());
    const p7 = countries(await get(fetchImpl, token, '/stats/locations', hour(d0 - 13 * 86400000), hour(d0 - 6 * 86400000), '&limit=100'));
    const m7 = new Map(c7.map((c) => [key(c), c.n])), mp = new Map(p7.map((c) => [key(c), c.n]));
    c30.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    const top = c30.slice(0, VISITS_TOP).map((c) => ({ cc: c.cc, name: c.name, n: c.n, w: m7.get(key(c)) || 0, p: mp.get(key(c)) || 0 }));
    const rest = c30.slice(VISITS_TOP);
    return {
      at: new Date(now).toISOString(), days, total: days.reduce((a, d) => a + d[1], 0), all, since: VISITS_SINCE.slice(0, 10),
      countries: top, countriesAll: c30.length, rest: rest.reduce((a, c) => a + c.n, 0),
    };
  } catch (e) {
    // Błąd: zostają poprzednie liczby; do danych trafia tylko kod odpowiedzi.
    const err = e.code ? `HTTP ${e.code}${e.step ? ` (${e.step})` : ''}` : 'brak odpowiedzi';
    const out = { ...(prev || { days: [], total: 0, countries: [], countriesAll: 0, rest: 0 }), err, tried: new Date(now).toISOString(), errSince: prev?.errSince || new Date(now).toISOString() };
    Object.defineProperty(out, 'note', { value: e.note || '', enumerable: false });
    return out;
  }
}

// Wiersz dziennika przebiegu: bez liczby odwiedzin, tylko stan odczytu.
export function visitsLine(v, prev) {
  if (!v) return null;
  if (v.err) return prev && prev.tried === v.tried ? null : `FAIL odwiedziny: ${v.err}${v.note ? ` – ${v.note}` : ''}`;
  if (prev && prev.at === v.at) return null;
  return `OK   odwiedziny: dni ${v.days.length}, kraje ${v.countriesAll}, z kodem kraju ${v.countries.filter((c) => c.cc).length}`;
}
