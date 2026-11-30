// Zamknięcie jako fałszywy alarm i możliwa kontynuacja pod innym numerem. Dane: live27.json – odczyt rzeczywisty z 30-11-2026
// (MO1574146 zamknięty ze stanem falsePositive, MO1574193 tej samej usługi przeklasyfikowany w tym samym czasie na incydent).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import * as N from '../../probes/notify.mjs';

const live = JSON.parse(readFileSync(new URL('./data/live27.json', import.meta.url), 'utf8'));
const now = Date.parse(live.generated) + 60000;
const A = 'MO1574146'; const B = 'MO1574193';
const clone = (x) => JSON.parse(JSON.stringify(x));
// 1. Powiązanie: zamknięty fałszywy alarm i trwający incydent tej samej usługi, który zaczął się przed zamknięciem.
{ const bare = clone(live); delete bare.links;
  const l = N.trackLinks(bare, bare, now); assert.deepEqual(l.map((x) => [x.from, x.to]), [[A, B]]);
  assert.deepEqual(N.trackLinks({ ...bare, links: l }, bare, now + 300000), l, 'powiązanie nie powstaje drugi raz');
  assert.equal(N.trackLinks({ ...bare, links: l }, bare, now + 8 * 86400000).length, 0, 'powiązanie wygasa po 7 dniach');
  assert.deepEqual(N.linkOf({ links: l }, A), { dir: 'next', id: B }); assert.deepEqual(N.linkOf({ links: l }, B), { dir: 'prev', id: A }); assert.equal(N.linkOf({ links: l }, 'EX1'), null); }
// 2. Brak powiązania: inna usługa; zwykłe zamknięcie bez aktualizacji drugiego zgłoszenia w ciągu 60 minut; zamknięcie starsze niż doba; nieudany odczyt.
{ const other = clone(live); delete other.links; for (const h of other.health) for (const i of h.issues) if (i.id === B) i.service = 'Exchange Online';
  assert.equal(N.trackLinks(other, other, now).length, 0);
  const plain = clone(live); delete plain.links; for (const h of plain.health) for (const i of h.issues) { if (i.id === A) i.status = 'serviceRestored'; if (i.id === B) { i.updateAt = '2026-11-30T16:10:00Z'; i.modified = '2026-11-30T16:10:00Z'; } }
  assert.equal(N.trackLinks(plain, plain, now).length, 0);
  const near = clone(plain); for (const h of near.health) for (const i of h.issues) if (i.id === B) i.updateAt = '2026-11-30T19:50:00Z';
  assert.equal(N.trackLinks(near, near, now).length, 1, 'zwykłe zamknięcie i aktualizacja drugiego zgłoszenia w ciągu 60 minut');
  const bare = clone(live); delete bare.links; assert.equal(N.trackLinks(bare, bare, now + 2 * 86400000).length, 0);
  const down = clone(bare); for (const h of down.health) h.ok = false; assert.equal(N.trackLinks(down, down, now).length, 0); }
// 3. Wiadomość o zamknięciu: temat i powód mówią o fałszywym alarmie i wskazują możliwą kontynuację.
{ const prev = clone(live); for (const h of prev.health) for (const i of h.issues) if (i.id === A) { i.resolved = false; i.status = 'serviceDegradation'; i.end = null; }
  const next = clone(live); next.links = N.trackLinks(prev, next, now);
  const ev = N.mailEvents(prev, next, {}, now).filter((e) => e.issue && e.issue.id === A); assert.deepEqual(ev.map((e) => e.type), ['closed']);
  const m = N.buildMail(next, ev, null, now);
  assert.match(m.subject, /Incydent zamknięty jako fałszywy alarm MO1574146 \[Stany Zjednoczone\]/);
  assert.ok(m.html.includes('Incydent zamknięty przez Microsoft jako fałszywy alarm') && m.html.includes('Microsoft zamknął incydent jako fałszywy alarm (false positive).'));
  assert.ok(m.html.includes('Fałszywy alarm (false positive)') && m.html.includes('Możliwa kontynuacja') && m.html.includes('MO1574193, trwający incydent tej samej usługi'));
  assert.ok(N.diffEvents(prev, next).some((e) => e.kind === 'Zgłoszenie zamknięte' && /fałszywy alarm/.test(e.text)));
  const ok = clone(next); for (const h of ok.health) for (const i of h.issues) if (i.id === A) i.status = 'serviceRestored'; ok.links = [];
  const m2 = N.buildMail(ok, N.mailEvents(prev, ok, {}, now).filter((e) => e.issue && e.issue.id === A), null, now);
  assert.match(m2.subject, /Incydent zamknięty MO1574146/); assert.ok(!/fałszywy alarm|Możliwa kontynuacja/.test(m2.html));
  if (process.env.MAIL_OUT) writeFileSync(process.env.MAIL_OUT, m.html); }
console.log('FALSE POSITIVE AND LINK TESTS PASSED');
