# Strażnik: obsługa zgłoszeń z etykietą „straznik”

Zgłoszenia zakłada automat (GitHub Actions), gdy reguła wykryje błąd portalu: w danych przebiegu, w zbudowanej wiadomości albo na stronie. Jedno otwarte zgłoszenie odpowiada jednej regule. Tytuł ma postać `[strażnik] <id reguły>`.

## Skąd pochodzą zgłoszenia

| Źródło | Kiedy działa | Reguły |
|---|---|---|
| krok „Guard” w `probes.yml` | po każdym przebiegu sond (co 5 minut) | `probes/guard.mjs`: `checkData` (dane) i `lintMail` (wiadomość) |
| zadanie `site` w `guard.yml` | co godzinę i po każdej zmianie w gałęzi `main` | `dev/guard/site.py` (strona w przeglądarce), świeżość danych, nieudane przebiegi, nieudane wdrożenie strony (ponawiane najwyżej 2 razy) |
| zadanie `code` w `guard.yml` | po każdej zmianie w gałęzi `main` | budowanie i testy `t4`–`t16` |

## Postępowanie

1. Odczytać otwarte zgłoszenia: `gh api "repos/wpiotrw/azureme-pulse/issues?labels=straznik&state=open" -q '.[] | "#\(.number) \(.title)"'` (polecenie `gh issue list` nie działa w sesjach Claude). Brak zgłoszeń kończy pracę bez dalszych czynności.
2. Odtworzyć anomalię: `node probes/guard.mjs <status.json>` na danych z gałęzi `data` albo `python3 dev/guard/site.py`.
3. Ustalić przyczynę. Typowe: zmiana układu strony źródłowej, nowy rodzaj danych, błąd w ostatniej zmianie kodu.
4. Poprawić kod i dopisać test, który odtwarza przypadek. Uruchomić pełną procedurę z `CLAUDE.md`.
5. Sprawdzić skutek: po wdrożeniu uruchomić przebieg `Guard` (`gh workflow run guard.yml --ref main`) i potwierdzić w jego dzienniku, że reguła przestała się zgłaszać.
6. Dodać komentarz z jednym zdaniem o przyczynie i numerem zatwierdzenia, potem zamknąć zgłoszenie: `gh api -X POST repos/wpiotrw/azureme-pulse/issues/<nr>/comments -f body='…'` i `gh api -X PATCH repos/wpiotrw/azureme-pulse/issues/<nr> -f state=closed`.
7. Zgłoszenie `wdrozenie-strony`: ponowić wdrożenie (`gh run rerun <id> --failed`); kodu nie zmieniać.

## Granice

- Jedna sesja zajmuje się najwyżej 3 zgłoszeniami. Poprawka, która po 2 próbach nie przechodzi testów, kończy się komentarzem w zgłoszeniu z opisem ustaleń, bez publikacji.
- Samodzielnie wolno zmieniać kod i testy. Sekrety, konfiguracja poczty, listy tenantów i adresatów pozostają bez zmian: taką sprawę opisuje się w zgłoszeniu i zostawia właścicielowi.
- Reguła zgłaszająca fałszywy alarm jest poprawiana razem z testem, a nie wyłączana.
- Opis w zgłoszeniu i w komentarzach zawiera tylko nazwy reguł i liczby. Identyfikatory tenantów, subskrypcji i adresy e-mail nie mogą się w nim znaleźć.
- Nowy rodzaj błędu, którego żadna reguła nie wykryła, kończy się dopisaniem reguły.

## Dane nieaktualne (rytm pomiarów)

Pomiary uruchamia przebieg „Ticker” (co 5 minut, łańcuch przebiegów po około 5,5 godziny). Harmonogramy GitHub bywają pomijane przez wiele godzin, więc łańcuch ma trzy zabezpieczenia: ponawianie w samym „Ticker”, krok „Ticker watchdog” w przebiegach „Probes” i „Guard” oraz tę kontrolę.

1. Wiek danych: `gh api "repos/wpiotrw/azureme-pulse/contents/status.json?ref=data" -H "Accept: application/vnd.github.raw" | python3 -c "import json,sys,datetime; d=json.load(sys.stdin); print(d['generated'])"`.
2. Jeśli dane są starsze niż 30 minut: `gh api "repos/wpiotrw/azureme-pulse/actions/workflows/ticker.yml/runs?per_page=10" --jq '[.workflow_runs[]|select(.status!="completed")]|length'`.
3. Wynik 0 oznacza przerwany łańcuch: `gh api -X POST repos/wpiotrw/azureme-pulse/actions/workflows/ticker.yml/dispatches -f ref=main`, po 2 minutach sprawdzić, czy powstał nowy przebieg „Probes”. Wynik większy od 0 przy starych danych: nie uruchamiać drugiego łańcucha, zgłosić właścicielowi.

## Strona niezgodna z danymi (zgłoszenie albo utrudnienie niewidoczne)

Reguły `strona-zgloszenie-niewidoczne` i `strona-utrudnienie-niewidoczne` oznaczają, że dane zawierają otwarte zgłoszenie Microsoft, którego użytkownik nie widzi na stronie. Postępowanie:

1. Pobrać bieżące dane: `gh api "repos/wpiotrw/azureme-pulse/contents/status.json?ref=data" -H "Accept: application/vnd.github.raw" > /tmp/live.json`.
2. Odtworzyć błąd lokalnie: `python3 dev/build.py`, potem `python3 -m http.server 8811 &` w katalogu repozytorium i `VERBOSE=1 LIVE=/tmp/live.json python3 dev/guard/site.py http://localhost:8811/index.html`. Wiersz „zgodność z danymi” podaje liczby: otwarte zgłoszenia, brakujące w tabeli, utrudnienia, brakujące ramki.
3. Ustalić, którego zgłoszenia brakuje: porównać identyfikatory otwartych zgłoszeń z danych z komórkami `.sv-id` w `#rows-real` (zakładka „Stan usług”) oraz z treścią `#hl-att` („Przegląd”). Zgłoszenie usługi, której nie ma na liście usług tenanta, jest pomijane celowo.
4. Poprawić wyświetlanie w `dev/src.html` (funkcje `renderRealTable`, ramka `hl-att`, `isAtt`, `issueSum`). Reguły, kiedy porada jest utrudnieniem, nie zmieniać: jest w sondzie (`isAttention` w `probes/health.mjs`) i wymaga decyzji właściciela.
5. Dopisać przypadek do `dev/shots/v30.py` (dane, na których strona gubiła zgłoszenie, zapisać w `dev/tests/data/` bez identyfikatorów i adresów) i przejść całą procedurę z `CLAUDE.md`.
