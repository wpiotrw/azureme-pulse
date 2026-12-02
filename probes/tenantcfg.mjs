// Konfiguracja tenantów widoczna publicznie i dziennik zmian listy tenantów.
// Do pliku danych trafia tylko: etykieta z czterema znakami identyfikatora, dwa znaczniki tak/nie i data dodania.
// Adres skrzynki, pełny identyfikator tenanta i identyfikator aplikacji nie są zapisywane.
import { publicLabel } from './health.mjs';

const DAY = 86400000;
export const LOG_DAYS = 30; // jak długo zmiana jest pamiętana (zakładka „Tenanty”)
export const BANNER_DAYS = 3; // jak długo zmiana jest pokazywana na „Przeglądzie”
const MAX_LOG = 20;

// cfg: { mb: sprawdzenie Exchange Online skonfigurowane, sc: odczyt ograniczony do jednej skrzynki (true, false albo null = nie podano) }
export const cfgOf = (tenant) => ({ mb: !!String(tenant?.mailboxUser || '').trim(), sc: typeof tenant?.mailboxScoped === 'boolean' ? tenant.mailboxScoped : null });

export function readTenants(env = process.env) {
  try { const t = JSON.parse(env.PULSE_TENANTS || '[]'); return Array.isArray(t) ? t.filter((x) => x && typeof x === 'object' && x.label) : []; } catch { return []; }
}

const real = (health) => (Array.isArray(health) ? health : []).filter((h) => h && h.label && h.label !== 'konfiguracja');
// Skrót stanu jednego tenanta: tylko wartości, które mogą być publiczne.
export const snap = (h) => ({ cc: h.loc?.cc || '', scope: h.loc?.scope || '', data: h.loc?.data || '', mb: h.cfg ? !!h.cfg.mb : null, sc: h.cfg ? h.cfg.sc ?? null : null });

// Dopisuje cfg do wpisów health (według etykiety publicznej) i wylicza zmiany względem poprzedniego przebiegu.
// Zwraca { log, fresh }: log to dziennik z ostatnich LOG_DAYS dni, fresh to zmiany wykryte w tym przebiegu.
export function trackTenants(prev, next, tenants, now = Date.now()) {
  const at = new Date(now).toISOString();
  const cur = real(next.health);
  const old = real(prev?.health);
  const before = new Map(old.map((h) => [h.label, h]));
  const byLabel = new Map(tenants.map((t) => [publicLabel(t), t]));
  for (const h of cur) {
    const t = byLabel.get(h.label);
    if (!t) continue;
    const p = before.get(h.label);
    h.cfg = { ...cfgOf(t) };
    if (p?.cfg?.since) h.cfg.since = p.cfg.since;
  }
  const kept = (Array.isArray(prev?.tenantLog) ? prev.tenantLog : []).filter((x) => x && x.t && now - Date.parse(x.t) <= LOG_DAYS * DAY);
  // Bez poprzedniego odczytu albo bez listy z sekretu nie ma czego porównywać (pierwszy przebieg, błąd konfiguracji).
  if (!old.length || !cur.length || !tenants.length) return { log: kept, fresh: [] };
  const fresh = [];
  const count = [old.length, cur.length];
  const after = new Set(cur.map((h) => h.label));
  for (const h of cur) {
    const p = before.get(h.label);
    if (!p) { h.cfg = { ...(h.cfg || {}), since: at }; fresh.push({ t: at, kind: 'added', label: h.label, now: snap(h), was: null, count }); continue; }
    // Zmiana ustawień: tylko wartości z sekretu, i tylko gdy poprzedni przebieg już je zapisał.
    if (!p.cfg || !h.cfg) continue;
    const a = snap(p); const b = snap(h);
    const diff = ['mb', 'sc', 'data'].filter((k) => a[k] !== b[k]);
    if (diff.length) fresh.push({ t: at, kind: 'changed', label: h.label, now: b, was: a, diff, count });
  }
  for (const p of old) if (!after.has(p.label)) fresh.push({ t: at, kind: 'removed', label: p.label, now: null, was: snap(p), count });
  return { log: [...fresh, ...kept].slice(0, MAX_LOG), fresh };
}

const yn = (v) => (v === true ? 'tak' : v === false ? 'nie' : 'nie podano');
// Stan tenanta jako wiersze [etykieta, wartość], do wiadomości e-mail.
export function snapRows(s) {
  if (!s) return [];
  return [['Kraj rejestracji', s.cc || 'brak odczytu'], ['Region tożsamości', s.scope || 'brak odczytu'], ['Lokalizacja danych Microsoft 365', s.data || 'nie podano'],
    ['Sprawdzenie Exchange Online', yn(s.mb)], ['Odczyt ustawień ograniczony do jednej skrzynki', yn(s.sc)]];
}
export const FIELD = { mb: 'sprawdzenie Exchange Online', sc: 'odczyt ustawień ograniczony do jednej skrzynki', data: 'lokalizacja danych Microsoft 365' };
export const fieldText = (k, v) => (k === 'data' ? v || 'nie podano' : yn(v));
