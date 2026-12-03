# TMC Aparaty Słuchowe — projekt strony

Samodzielna demonstracja koncepcji strony internetowej TMC przygotowana do publikacji przez GitHub Pages.

## Uruchomienie lokalne

```bash
npm install
npm run dev
```

## Nota

To projekt demonstracyjny. Nie jest oficjalną publikacją firmy TMC.

## Rezerwacja demonstracyjna i recepcja

Na stronie wybierz „Zobacz terminy demo”. Widok recepcji jest dostępny przy
adresie z fragmentem `#recepcja`. Domyślny tryb działa także na GitHub Pages:
rezerwacje pozostają w pamięci bieżącej karty do jej odświeżenia.

Aby sprawdzić współdzielony zapis w SQLite, uruchom w dwóch terminalach:

```bash
npm run demo:api
npm run dev:booking
```

W trybie SQLite serwer nasłuchuje na 127.0.0.1:4174, a Vite przekazuje żądania
z lokalnego interfejsu. Baza `.tmc-booking-demo.sqlite` jest ignorowana przez Git.
Grafik, nazwiska i usługi używane w formularzu są przykładowe. API demonstracyjne
przyjmuje wyłącznie parametry grafiku. Panel nie ma logowania personelu.

`npm run test:booking` sprawdza dostępność, ponowienia, przełożenie i równoległy zapis.
Testy i API wymagają środowiska Node z obsługą `node:sqlite` i bezpośrednim
uruchamianiem plików TypeScript, np. Node 24.

Przed użyciem z danymi pacjentów wymagane są produkcyjna autoryzacja,
potwierdzenie źródła grafiku placówki, decyzje RODO, retencja i powiadomienia.
Szczegóły opisuje [plan wdrożenia](docs/plan-wdrozenia-rezerwacji.txt).
Wersja demonstracyjna zawiera `noindex`. Ustawienia indeksowania i właściwą
domenę trzeba zatwierdzić przy publikacji oficjalnej strony.

Ilustrację hero wygenerowano w ImageGen. Brief: realistyczna fotografia
redakcyjna, specjalistka w ciemnozielonym uniformie pokazuje starszej pacjentce
aparat słuchowy w jasnym gabinecie. Naturalne światło, kadr 4:3, bez tekstu.
