# AzureMe Pulse – notatki techniczne

Portal: https://pulse.azureme.pl (GitHub Pages; gałąź `main`, dane w gałęzi `data`).

Ten plik zawiera wyłącznie informacje potrzebne do budowania i testowania portalu. Pełne notatki projektu (zasady pracy, stan, decyzje, dziennik zmian, konfiguracja) są prywatne: dokument `claude/azureme-pulse-CLAUDE.md` w projekcie Claude właściciela. Każda sesja pracy zaczyna się od jego przeczytania i kończy jego aktualizacją. Do tego pliku nie dopisywać stanu prac, decyzji, dziennika zmian ani opisu konfiguracji.

## Zasady

- Nie dodawać do repozytorium opisu architektury, skryptów konfiguracyjnych, nazw aplikacji, uprawnień ani ścieżek z komputera właściciela. Bez folderów `docs/` i `tools/`.
- Identyfikatory tenantów, aplikacji i subskrypcji oraz adresy e-mail nie mogą trafić do kodu, logów ani plików danych. Sekretów nie wklejać do kodu.
- `index.html` jest plikiem generowanym; zmiany wprowadza się w `dev/src.html`.
- Kod testować przed publikacją. Teksty portalu po polsku, z tłumaczeniem w `dev/i18n/hand.txt`.

## Układ repozytorium

| Ścieżka | Zawartość |
|---|---|
| `index.html` | Cały portal w jednym pliku. **Plik generowany – nie edytować ręcznie.** |
| `dev/src.html` | Źródło portalu (HTML, CSS, JS w jednym pliku). Tu wprowadza się zmiany. |
| `dev/build.py` | Buduje `index.html`: wstawia słownik tłumaczeń, znacznik wersji, kontury lądów i granic (`dev/land.json`). |
| `dev/land.json`, `dev/mkland.mjs` | Kontury lądów i granic państw dla globusa, mapy świata i map regionów (Natural Earth 1:50m, domena publiczna; współrzędne × 10 zapisane różnicowo). `mkland.mjs` odtwarza plik z pakietu npm `world-atlas`. |
| `dev/i18n/` | `runtime.js` (warstwa tłumaczenia w przeglądarce, reguły `PRE`/`POST`), `hand.txt` (`polski|angielski`, tu dopisuje się nowe teksty), `idx.txt` + `tr_keys.json` (starszy słownik indeksowany). |
| `dev/tests/` | Testy Node (`t4` sondy i zdarzenia, `t5` teczki incydentów, `t6` sygnały i RIPE Atlas, `t7` poczta, `t8` porównanie tygodniowe Cloudflare, `t9` Azure Service Health w subskrypcjach, `t10` ramka „Dlaczego ta wiadomość” w poczcie, `t11` obszar geograficzny incydentu, `t12` tabela usług i regionów ze strony stanu Azure, rejestr i historia regionów, wiadomość o odstępstwie, `t13` lokalizacja tenantów, kraj rejestracji i ocena zasięgu incydentu, `t14` zamknięcie jako fałszywy alarm i możliwa kontynuacja pod innym numerem (dane rzeczywiste `live27.json`), `t15` lista tenantów: znaczniki konfiguracji, dziennik zmian, osobna wiadomość konfiguracyjna do administratorów, powitanie nowego adresata; `t10`–`t15` zapisują podgląd wiadomości do pliku ze zmiennej `MAIL_OUT`) i dane testowe w `data/`. |
| `dev/shots/` | Skrypty Playwright (zrzuty i testy w przeglądarce; `en.py` wykrywa nieprzetłumaczone teksty). Wymagają Chrome pod `/usr/bin/google-chrome`. |
| `probes/` | Kod sond uruchamiany w GitHub Actions: `probe.mjs`, `health.mjs`, `azurehealth.mjs`, `cases.mjs`, `signals.mjs`, `notify.mjs`, `azstatus.mjs` (tabela usług i regionów ze strony stanu Azure: zapisywane są tylko pozycje inne niż „Good”; nieznany układ strony oznacza brak odczytu), `regions.mjs` (pomiar regionów oraz tabela `META`: strefy dostępności i region sparowany), `tenantloc.mjs` (lokalizacja tenanta: region tożsamości z publicznego dokumentu konfiguracji logowania, kraj rejestracji z Microsoft Graph (`organization.countryLetterCode`, pola `cc` i `cat`), opcjonalne pole `dataLocation`; ocena zasięgu incydentu dla tenanta – te same reguły są w `dev/src.html`, funkcja `tzVerdict`), `tenantcfg.mjs` (znaczniki konfiguracji tenanta `cfg` i dziennik zmian listy tenantów `tenantLog`; do danych trafia tylko etykieta z czterema znakami identyfikatora, dwa znaczniki tak/nie i data dodania; wiadomości o konfiguracji buduje `buildConfigMail` w `notify.mjs` i dostają je tylko adresy z pola `admins`), `geo.mjs` (obszar geograficzny incydentu: tabela obszarów z polską nazwą i obrysem; nowy obszar dopisuje się tylko tam i w `dev/i18n/hand.txt`). |
| `incidents.json`, `routines/incydenty.md` | Rejestr incydentów i instrukcja zadania, które go prowadzi. |

## Procedura zmiany portalu

1. Edytować `dev/src.html`. Nowe polskie teksty dopisać do `dev/i18n/hand.txt` z tłumaczeniem.
2. `python3 dev/build.py && node --check dev/.out/p.js`
3. `cd dev/tests && for t in t4 t5 t6 t7 t8 t9 t10 t11 t12 t13 t14 t15; do node $t.mjs | tail -1; done`
4. `python3 dev/shots/en.py` – wynik `MISS []` i `ERRORS []`. Zrzuty: `v3.py` (wszystkie zakładki), `v10.py`–`v12.py` (przegląd, nawigacja), `v16.py` (telefon: zakres, opis wykresu, przykład awarii, zwijany pasek; zmienna `LIVE` wskazuje plik danych), `v15.py` (zakładka „Telemetria”), `v14.py` (wykresy: podpowiedź, kliknięcie, okno sondy, ruch), `v18.py` (zgłoszenia Microsoft na „Przeglądzie”: karty, brak powtórzeń, kafelek paska; domyślne dane `live18.json`; `live19.json` zawiera wycofany incydent), `v13.py` (sondy, także na danych z wstrzykniętymi błędami; katalog zrzutów w zmiennej `SHOTS`), `v20.py` (menu boczne: ikony w kafelkach; kafelek „tenantów połączonych” w pasku stanu; zmienna `BROKEN` wskazuje dane z tenantem bez połączenia; wynik `FAILS []`), `v21.py` (polityka CSP: wszystkie widoki bez naruszeń, obcy skrypt i obce połączenie zablokowane, strona w ramce ukryta; wynik `FAILS []`), `v22.py` (obszar geograficzny incydentu: karta, pasek, wiersz pod nagłówkiem, globus i mapa; dane `live21.json`; wynik `FAILS []`), `v23.py` (zakładka „Regiony Azure”: kafelki, ramka odstępstw, wybór geografii, mapa z numerami, lista i karta regionu, kontury lądów na globusie i mapie; dane `live22.json` z odstępstwami, `live23.json` bez odstępstw, `live24.json` w starym formacie; wynik `FAILS []`), `v24.py` (zakładka „Tenanty”: tabela z wyrównaniem nagłówka, kraj rejestracji, objaśnienie trzech wartości, kafelki, wyszukiwanie, filtr, szczegóły tenanta, kafelek na „Przeglądzie”; tabela zasięgu w szczegółach incydentu; dane `live25.json` z 2 tenantami i `live26.json` z 10 tenantami; wynik `FAILS []`), `v25.py` (ramka „Obszar: Microsoft nie wskazał” pod nagłówkiem i dopisek o możliwej kontynuacji; dane `live27.json`; wynik `FAILS []`), `v26.py` (szerokie ekrany 1920, 2560 i 3440 px: treść bez pustych pasów po bokach, płótno globusa w wysokości ekranu, kwadratowa tekstura lądów (`window.pulseGlobe`), proporcje płótna mapy 2,07 na komputerze i 1,81 na telefonie – muszą odpowiadać stałej `MAPR` z funkcji `mapExt`; wynik `FAILS []`), `v27.py` (zasięg incydentu w tenantach na „Przeglądzie”: ramka pod nagłówkiem i wiersz w kafelku paska na telefonie; dane `live28.json` z incydentem w 1 z 2 tenantów; wynik `FAILS []`), `v28.py` (zmiana listy tenantów: ramka na „Przeglądzie” przez 3 dni, konfiguracja w karcie tenanta, dziennik zmian z 30 dni w zakładce „Tenanty”; dane `live29.json` i `live30.json`; wynik `FAILS []`). Zrzuty obejrzeć przed publikacją: telefon 390 px, komputer 1280 px, tryb ciemny i jasny.
5. Zatwierdzenie: `git pull -q --rebase --autostash origin main`, opis po polsku, na końcu wiersze `Co-Authored-By` i `Claude-Session`, potem `git -c push.negotiate=true push -q origin main`.
6. Zmiana w `probes/**` uruchamia przebieg „Probes”; sprawdzić log: `gh run list --workflow Probes`, `gh run view <id> --log`.

Polityka CSP: `dev/build.py` wylicza skróty skryptów i wstawia znacznik `<meta>` w miejsce `<!--CSP-->`. Nowy adres zewnętrzny (skrypt, czcionka, dane) trzeba dopisać do polityki w `dev/build.py`; obsługi zdarzeń nie wpisywać w atrybutach HTML (`onclick=`), bo budowanie się zatrzyma. `build.py` odnawia też `.well-known/security.txt`, gdy do daty `Expires` zostaje mniej niż 200 dni.

Pułapki tłumaczeń: klucz kończący się literą nie dopasuje się przed cyfrą (potrzebna reguła `PRE` w `runtime.js`); reguła `(\d+) godzin…` przepisuje „24 godziny”, więc zdania z liczbą godzin wymagają własnej, wcześniejszej reguły albo innego sformułowania; teksty z `::before/::after` nie są tłumaczone.

Nazwy klas CSS: przed dodaniem klasy sprawdzić, czy nazwa nie jest już używana (`grep`); nowe widoki dostają własny przedrostek (zakładka „Regiony Azure”: `rz-`, zakładka „Tenanty”: `tz-`).
