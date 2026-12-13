# Strażnik: obsługa zgłoszeń z etykietą „straznik”

Zgłoszenia zakłada automat (GitHub Actions), gdy reguła wykryje błąd portalu: w danych przebiegu, w zbudowanej wiadomości albo na stronie. Jedno otwarte zgłoszenie odpowiada jednej regule. Tytuł ma postać `[strażnik] <id reguły>`.

## Skąd pochodzą zgłoszenia

| Źródło | Kiedy działa | Reguły |
|---|---|---|
| krok „Guard” w `probes.yml` | po każdym przebiegu sond (co 5 minut) | `probes/guard.mjs`: `checkData` (dane) i `lintMail` (wiadomość) |
| zadanie `site` w `guard.yml` | co godzinę i po każdej zmianie w gałęzi `main` | `dev/guard/site.py` (strona w przeglądarce), świeżość danych, nieudane przebiegi |
| zadanie `code` w `guard.yml` | po każdej zmianie w gałęzi `main` | budowanie i testy `t4`–`t16` |

## Postępowanie

1. Odczytać otwarte zgłoszenia: `gh issue list --label straznik --state open`. Brak zgłoszeń kończy pracę.
2. Odtworzyć anomalię: `node probes/guard.mjs <status.json>` na danych z gałęzi `data` albo `python3 dev/guard/site.py`.
3. Ustalić przyczynę. Typowe: zmiana układu strony źródłowej, nowy rodzaj danych, błąd w ostatniej zmianie kodu.
4. Poprawić kod i dopisać test, który odtwarza przypadek. Uruchomić pełną procedurę z `CLAUDE.md`.
5. Zamknąć zgłoszenie z jednym zdaniem o przyczynie i numerem zatwierdzenia.

## Granice

- Samodzielnie wolno zmieniać kod i testy. Sekrety, konfiguracja poczty, listy tenantów i adresatów pozostają bez zmian: taką sprawę opisuje się w zgłoszeniu i zostawia właścicielowi.
- Reguła zgłaszająca fałszywy alarm jest poprawiana razem z testem, a nie wyłączana.
- Opis w zgłoszeniu i w komentarzach zawiera tylko nazwy reguł i liczby. Identyfikatory tenantów, subskrypcji i adresy e-mail nie mogą się w nim znaleźć.
- Nowy rodzaj błędu, którego żadna reguła nie wykryła, kończy się dopisaniem reguły.
