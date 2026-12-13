// Odwiedziny portalu: odczyt sum z licznika (żądania podstawione), zakres dat, kraje, błędy, częstotliwość.
import assert from 'node:assert/strict';
process.env.PULSE_VISITS_PAUSE_MS = '0';
const V = await import('../../probes/visits.mjs');
const T = Date.parse('2026-12-13T21:40:00Z');
const calls = [];
const mk = (over = {}) => async (url, opt) => {
  calls.push({ url, auth: opt?.headers?.authorization });
  const u = new URL(url); const start = u.searchParams.get('start'); const end = u.searchParams.get('end');
  if (over.status) return { ok: false, status: over.status, json: async () => ({}) };
  if (over.throw) throw new Error('sieć');
  if (u.pathname.endsWith('/stats/total') && start === V.VISITS_SINCE) return { ok: true, status: 200, json: async () => ({ total: 40, stats: [{ day: '2026-12-13', daily: 8 }] }) };
  if (u.pathname.endsWith('/stats/total')) return { ok: true, status: 200, json: async () => ({ total: 12, stats: [{ day: '2026-12-12', daily: 4, hourly: [] }, { day: '2026-12-13', daily: 8, hourly: [] }, { day: 'x', daily: 99 }] }) };
  if (u.pathname.endsWith('/stats/locations')) {
    const last7 = start === '2026-12-07T00:00:00Z', prev7 = end === '2026-12-07T00:00:00Z';
    const stats = prev7 ? [{ id: 'DE', name: 'Germany', count: 3 }]
      : last7 ? [{ id: 'PL', name: 'Poland', count: 7 }, { id: 'DE', name: 'Germany', count: 1 }]
        : [{ id: 'PL', name: 'Poland', count: 9 }, { id: 'DE', name: 'Germany', count: 2 }, { id: '', name: '(unknown)', count: 1 }, { id: 'US-TX', name: 'Texas <b>', count: 0 }];
    return { ok: true, status: 200, json: async () => ({ stats, more: false }) };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};

// 1. Bez klucza: nic nie jest czytane, poprzednie dane zostają.
delete process.env.PULSE_GOATCOUNTER; calls.length = 0;
assert.equal(await V.readVisits(null, T, mk()), null); assert.deepEqual(await V.readVisits({ at: 'x' }, T, mk()), { at: 'x' }); assert.equal(calls.length, 0);

// 2. Poprawny odczyt: 30 dni bez luk, kraje z trendem tygodniowym, klucz tylko w nagłówku.
process.env.PULSE_GOATCOUNTER = 'klucz-testowy-123';
const v = await V.readVisits(null, T, mk());
assert.equal(calls.length, 5); assert.equal(v.all, 40); assert.equal(v.since, '2026-12-13'); assert.ok(calls.every((c) => c.auth === 'Bearer klucz-testowy-123' && !c.url.includes('klucz')));
assert.ok(calls[0].url.includes('start=2026-11-14T00%3A00%3A00Z') && calls[0].url.includes('end=2026-12-13T22%3A00%3A00Z'), calls[0].url);
assert.equal(v.days.length, 30); assert.deepEqual(v.days[29], ['2026-12-13', 8]); assert.deepEqual(v.days[28], ['2026-12-12', 4]); assert.deepEqual(v.days[0], ['2026-11-14', 0]); assert.equal(v.total, 12);
assert.deepEqual(v.countries, [{ cc: 'PL', name: 'Poland', n: 9, w: 7, p: 0 }, { cc: 'DE', name: 'Germany', n: 2, w: 1, p: 3 }, { cc: '', name: '(unknown)', n: 1, w: 0, p: 0 }]);
assert.equal(v.countriesAll, 3); assert.equal(v.rest, 0); assert.ok(!v.err && !JSON.stringify(v).includes('klucz'));
assert.match(V.visitsLine(v, null), /^OK   odwiedziny: dni 30, kraje 3, z kodem kraju 2$/); assert.ok(!/\b(12|9|8)\b/.test(V.visitsLine(v, null).replace('dni 30', '')), 'dziennik bez liczby odwiedzin');

// 3. Częstotliwość: przed upływem odstępu bez żądań; po nim nowy odczyt.
calls.length = 0; assert.equal(await V.readVisits(v, T + (V.VISITS_EVERY_MIN - 1) * 60000, mk()), v); assert.equal(calls.length, 0); assert.equal(V.visitsLine(v, v), null);
const v2 = await V.readVisits(v, T + (V.VISITS_EVERY_MIN + 1) * 60000, mk()); assert.equal(calls.length, 5); assert.notEqual(v2.at, v.at);

// 4. Błąd: poprzednie liczby zostają, zapisany tylko kod; ponowienie dopiero po godzinie; po naprawie błąd znika.
calls.length = 0; const e1 = await V.readVisits(v, T + 61 * 60000, mk({ status: 401 }));
assert.equal(e1.err, 'HTTP 401 (dni)'); assert.equal(e1.at, v.at); assert.deepEqual(e1.days, v.days); assert.equal(calls.length, 1); assert.match(V.visitsLine(e1, v), /^FAIL odwiedziny: HTTP 401 \(dni\)$/);
assert.equal(e1.errSince, e1.tried); assert.ok(!('note' in JSON.parse(JSON.stringify(e1))), 'opis błędu nie trafia do danych');
calls.length = 0; assert.equal(await V.readVisits(e1, T + 70 * 60000, mk()), e1); assert.equal(calls.length, 0); assert.equal(V.visitsLine(e1, e1), null);
const e1b = await V.readVisits(e1, T + 80 * 60000, mk({ status: 500 })); assert.equal(e1b.errSince, e1.errSince, 'początek błędu zostaje'); assert.notEqual(e1b.tried, e1.tried);
// zapis sprzed pola errSince: ponowienie od razu
calls.length = 0; await V.readVisits({ days: [], countries: [], err: 'HTTP 404', tried: new Date(T).toISOString() }, T + 60000, mk()); assert.equal(calls.length, 5);
const e2 = await V.readVisits(e1, T + 125 * 60000, mk()); assert.ok(!e2.err && !e2.tried && !e2.errSince && e2.total === 12);
const e3 = await V.readVisits(null, T, mk({ throw: true })); assert.equal(e3.err, 'brak odpowiedzi'); assert.deepEqual(e3.days, []);

// 5. Więcej krajów niż limit: reszta zsumowana.
{ const many = async (url, opt) => { const u = new URL(url); if (u.pathname.endsWith('/stats/total')) return { ok: true, status: 200, json: async () => ({ stats: [] }) };
    return { ok: true, status: 200, json: async () => ({ stats: Array.from({ length: 40 }, (_, i) => ({ id: 'A' + String.fromCharCode(65 + (i % 26)), name: 'Kraj ' + i, count: 40 - i })) }) }; };
  const m = await V.readVisits(null, T, many); assert.equal(m.countries.length, V.VISITS_TOP); assert.equal(m.countriesAll, 40); assert.equal(m.rest, 15 * 16 / 2); }

console.log('VISITS TESTS PASSED');
