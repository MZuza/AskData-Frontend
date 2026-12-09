# Plan pracy – AskData Frontend

Zasada: frontend nie czeka na backend. Wszystko budujemy najpierw na mockach (`environment.useMocks`) za tym samym interfejsem serwisów, a kontrakt API trzymamy w [API.md](API.md).

Kolejność: 0 → 1 → 1b → 2 → 3 → 4 → 5 → 6 → 7. Etapy 3–6 działają w pełni na mockach.

Najbliższa runda (ustalenie 2026-12-09): **najpierw 1b, równolegle przygotowanie czatu**.

1. `integrator-api`: 1b.1 → 1b.2, potem 5.1. `programista`: 1b.3 → 1b.4 → 1b.5 → 1b.6 (rdzeń logowania).
2. Po rdzeniu 1b: `programista` 5.2 → 5.3 → 5.4 → 5.5 → 5.7 → 5.6 → 5.8; 1b.7–1b.8 wg decyzji D3/D9.
3. `dostepnosc-ux` (1b.9, 5.9) i `tester` (1b.10, 5.10) po każdym bloku, `recenzent` (1b.11, 5.11) na koniec etapu.

Powód: logowanie to jedyna część, którą da się dziś zintegrować z prawdziwym backendem; interceptor i guard dotykają każdego żądania i każdej trasy, a historia czatu w `sessionStorage` potrzebuje `userId` – dorobienie tego po czacie oznaczałoby poprawki w gotowym kodzie. Czat i tak pracuje na mockach (backend nie ma `/chat`), więc nic go nie przyspiesza poza naszym czasem. Wspólne pliki obu etapów: `app.routes.ts`, `layout/header/*`, `chat.service.ts` – zmieniać je po kolei, nie równolegle.

Legenda: `- [ ]` do zrobienia, `- [x]` zrobione.

---

## Etap 0 – Pliki projektu

- [x] `CLAUDE.md` – kontekst projektu i konwencje
- [x] `docs/PLAN.md` – ten plan
- [x] `docs/API.md` – proponowany kontrakt API
- [ ] Uzgodnić `docs/API.md` z osobą od backendu

## Etap 1 – Fundamenty: modele, serwisy, mocki ✅

- [x] `core/models/report.ts` – `Report`, `ReportStatus`, `ReportDetails`, `ReportSection`, `ReportTable`, `UploadProgress`
- [x] `core/models/chat.ts` – `ChatMessage`, `ChatRequest`, `ChatResponse`, `ChatContext`, `Source`
- [x] `core/models/similarity.ts` – `SimilarPair`
- [x] `core/models/paged-result.ts`, `api-error.ts` – zgodne z konwencjami backendu (.NET)
- [x] `core/services/reports.service.ts` – load (stronicowanie), get, upload z postępem, remove, fileUrl
- [x] `core/services/chat.service.ts` – wysyłanie pytania, historia i `conversationId` w signals
- [x] `core/services/similarity.service.ts`
- [x] `environment.useMocks` (dev: `true`, prod: `false`), `apiUrl` → backend .NET (`:5555/v1`)
- [x] `core/mocks/` – `MockDb` (w pamięci), `mockApiInterceptor`, dane przykładowe, `MOCK_API_CONFIG`
- [x] Testy serwisów (`HttpTestingController`) i interceptora
- [x] `npm test` i `npm run build` przechodzą

## Etap 1b – Logowanie (backend ma JWT, moduł Accounts)

Fakty z backendu (API.md, przegląd 2026-12-09): `sign-in` → `JsonWebToken` (`expiresAt` w **sekundach** Unix, ważność 60 min, brak refresh tokena); błędne dane → **`400` + `invalid_credentials`** (nie 401); `register` → `200 { userId }` **bez tokena**; `401` z JwtBearer przychodzi **bez body**; komunikaty błędów po angielsku. Hasło (ASP.NET Identity): min. 6 znaków, **wymagana cyfra i mała litera**. Konto dev: `admin@admin.com` / `Admin123!`.

- [x] Sprawdzić z backendem jednostkę `expiresAt` i body `register` (opisane w API.md)
- [x] **1b.1** `integrator-api` – kontrakt i modele. API.md: reguły hasła (cyfra + mała litera), kody `invalid_credentials`, `email_already_in_use`, `user_creation_failed`, „błędne dane = 400, nie 401”. Modele `JsonWebToken`, `Account` (`me`), `SignInRequest`, `RegisterRequest`, `RegisterResponse { userId }`; polskie komunikaty dla kodów z Accounts (słownik `code → tekst` w `errorMessage()`, patrz decyzja D7).
      Pliki: `docs/API.md`, `core/models/auth.ts`, `core/models/index.ts`, `core/models/api-error.ts` (+ `.spec.ts`)
- [x] **1b.2** `integrator-api` – mocki Accounts: `POST /accounts/sign-in` (konta z seedera, zły login → `400 invalid_credentials`), `POST /accounts/register` (`{ userId }`, zajęty e-mail → `400 email_already_in_use`), `GET /accounts/me`. Token mocka z `expiresAt` w sekundach. Flaga w `MOCK_API_CONFIG` `requireAuth`: bez nagłówka `Bearer` pozostałe endpointy → `401` **bez body** (jak JwtBearer).
      Pliki: `core/mocks/mock-db.ts`, `mock-data.ts`, `mock-api.interceptor.ts`, `mock-api.config.ts`, `mock-api.interceptor.spec.ts`
- [x] **1b.3** `programista` – `AuthService`: `signIn()`, `register()` (= register, potem drugie żądanie `sign-in` tymi samymi danymi), `signOut()`, `loadMe()`; token w storage (D4, odczyt/zapis w `try/catch`); przy starcie odrzuca token, gdy `expiresAt * 1000 <= Date.now()`; signals `token`, `currentUser` (od razu z `JsonWebToken`: `userId`, `email`, `roles`; `userName` dociągany z `me`), `computed` `isAuthenticated`; wylogowanie po czasie (timer do `expiresAt`, D5).
      Pliki: `core/services/auth.service.ts` (+ `.spec.ts`)
- [x] **1b.4** `programista` – `authInterceptor`: nagłówek `Authorization` tylko dla adresów zaczynających się od `environment.apiUrl` i nie dla `sign-in`/`register`; `401` → `signOut()` + przejście na `/sign-in?returnUrl=…`. W `app.config.ts` kolejność `[authInterceptor, ...mockInterceptors]` (mock działa jak backend, więc musi być ostatni). `PdfViewer` pobiera blob przez `HttpClient`, więc dostanie nagłówek bez zmian.
      Pliki: `core/auth/auth.interceptor.ts` (+ `.spec.ts`), `app.config.ts`
- [x] **1b.5** `programista` – `authGuard` (zalogowany, inaczej `/sign-in?returnUrl=`) i `guestGuard` (zalogowany na `/sign-in` → `/reports`), funkcyjne `CanActivateFn`. Trasy aplikacji pod rodzicem z `canActivateChild` (D2); `sign-in` (i `register`, D3) publiczne, lazy.
      Pliki: `core/auth/auth.guard.ts` (+ `.spec.ts`), `app.routes.ts`, `app.routes.spec.ts`
- [x] **1b.6** `programista` – strona `pages/sign-in`: formularz e-mail + hasło (`ReactiveFormsModule`), walidacja przed wysłaniem, blokada przycisku w trakcie, komunikat z `errorMessage()`, `returnUrl` przez `input()` (tylko ścieżki wewnętrzne zaczynające się od `/`, bez open redirect).
      Pliki: `pages/sign-in/sign-in.ts/.html/.scss/.spec.ts`
- [x] **1b.7** `programista` – (zależnie od D3) strona `pages/register`: e-mail, hasło (reguły z 1b.1), powtórzenie hasła; po sukcesie automatyczne logowanie i przejście do `/reports`.
      Pliki: `pages/register/register.ts/.html/.scss/.spec.ts`
- [x] **1b.8** `programista` – header: e-mail / `userName` zalogowanego i przycisk „Wyloguj”; bez nawigacji, gdy niezalogowany. Wylogowanie czyści stan użytkownika: `ChatService.reset()` + historia czatu z `sessionStorage`, upload w toku wg D9.
      Pliki: `layout/header/header.ts/.html/.scss/.spec.ts`, `core/services/auth.service.ts` (koordynacja z `dostepnosc-ux`, która teraz pracuje na szablonach)
- [x] **1b.9** `dostepnosc-ux` – formularze logowania/rejestracji: `<label>`, `autocomplete="email" / "current-password" / "new-password"`, błędy pól przez `aria-describedby`, błąd serwera w `role="alert"`, fokus na pierwszym błędnym polu, przycisk „Pokaż hasło”, teksty po polsku; przycisk „Wyloguj” w headerze dostępny z klawiatury.
      Pliki: szablony/style z 1b.6–1b.8
- [x] **Poprawki po przeglądzie 1b** (recenzent + dostępność):
  - [x] Wylogowanie przerywa `ReportsService.load()` / `loadGroups()` w toku (`clear$` + `takeUntil`) – spóźniona odpowiedź nie przywraca listy poprzedniego użytkownika; wgrywanie trwa dalej (D9), ale jego postęp i wynik (`uploadState`, `uploadedCount`, `uploadError`, `completedUploads`) są ignorowane po `clear()` (licznik `generation`), następny użytkownik może od razu wgrywać.
  - [x] `SimilarityService.clear()` (jak wyżej), wywoływane w `AuthService.signOut()`.
  - [x] Lokalny termin sesji: `Date.now() + (exp − nbf)` z JWT (backend: `notBefore: now`, `AuthManager.cs`), zapas `iat`, a dla tokena nie-JWT (mock) `expiresAt`; zapisywany w storage obok tokena (`StoredSession`, stary format = wylogowanie). `authGuard` / `guestGuard` odrzucają sesję po terminie (`hasValidSession()`, np. po uśpieniu laptopa).
  - [x] Opis D4 i komentarz `AUTH_STORAGE`: `localStorage` wymaga nasłuchu zdarzenia `storage` (nasłuch niezaimplementowany).
  - [x] Logowanie: hasło z samych spacji → „Podaj hasło.” (`notBlankValidator`).
  - [x] Komunikat „Sesja wygasła” tylko przy pierwszym wejściu na logowanie (`acknowledgeSessionExpired()` przy opuszczeniu strony).
  - [x] Wysłanie formularza logowania / rejestracji ukrywa pokazane hasło.
  - [x] Podpowiedź długości hasła z `PASSWORD_MIN_LENGTH` + `plural()` (`passwordMinLengthText()`).
  - [x] Testy: `returnUrl` w linkach logowanie ↔ rejestracja przez `RouterTestingHarness`; timer poprzedniej sesji przy ponownym logowaniu.
        Pliki: `core/services/{reports,similarity,auth}.service.ts`, `core/auth/{jwt,auth.guard,validators}.ts`, `core/models/auth.ts`, `pages/sign-in/*`, `pages/register/*`, `core/testing/fixtures.ts` (+ `.spec.ts`)
- [ ] **1b.10** `tester` – testy (serwis, interceptor, guardy, strony) + ręcznie z prawdziwym backendem (`docker compose up -d`, D6): logowanie `admin@admin.com`, złe hasło, rejestracja, odświeżenie strony z ważnym i z przeterminowanym tokenem, `401` po ręcznym usunięciu tokena, powrót pod `returnUrl`.
- [ ] **1b.11** `recenzent` – przegląd: token nie wycieka do obcych adresów, brak open redirect w `returnUrl`, sprzątanie stanu przy wylogowaniu, brak pętli przekierowań przy `401`
- [ ] `npm test` i `npm run build` przechodzą

## Etap 2 – Layout i nawigacja ✅

- [x] Header: linki Sprawozdania / Czat / Podobieństwo (`routerLinkActive`, `aria-current`), znacznik „dane testowe” przy `useMocks`
- [x] Trasy: `''` → `reports`, `reports`, `reports/:id`, `chat`, `similar`, `**` → `NotFound` (lazy, tytuły kart)
- [x] Usunięty placeholder `Home`; strony-zaślepki do wypełnienia w etapach 3–6
- [x] Zmienne w `styles.scss`: kolory (z wersją ciemną przez `prefers-color-scheme`), spacing, radius, focus ring; klasy `.page-header`, `.back-link`, `.btn`, `.btn--primary`, `.visually-hidden`
- [x] `shared/`: `StatusBadge`, `Spinner`, `EmptyState` (input `heading`), `ErrorMessage` (`showRetry` + `retry`)
- [x] Testy: header, trasy (`RouterTestingHarness`), komponenty shared

## Etap 3 – Sprawozdania: upload i lista (`pages/reports`) ✅

- [x] `shared/FileDropzone` – drag & drop + wybór z dysku, tylko `.pdf`, wiele plików, limit 20 MB, lista odrzuconych
- [x] Pasek postępu uploadu – `withFetch()` usunięte z `app.config.ts` (tylko XHR raportuje postęp wysyłania)
- [x] Tabela (`reports-table`): plik (link do podglądu), autor, temat, grupa, status, data, akcje; komunikat błędu odczytu
- [x] Usuwanie z potwierdzeniem w wierszu („Usunąć? Tak / Nie”)
- [x] Polling w tle co 3 s, dopóki coś jest `processing` (bez migania spinnera); potem odświeżenie grup
- [x] Filtry: szukaj (debounce 300 ms), grupa, status – trzymane w adresie (`?q=&group=&status=&page=`)
- [x] Stronicowanie (20 na stronę), stany: ładowanie / błąd z „Spróbuj ponownie” / pusto / brak wyników
- [x] Nowy endpoint `GET /reports/groups` (API.md + mock), `load(…, { background })` w serwisie
- [x] Testy: strona sprawozdań, FileDropzone, `plural`

## Etap 4 – Podgląd sprawozdania (`pages/report-detail`) ✅

- [x] Metadane: autorzy (z nr indeksu), grupa, data, liczba stron, status
- [x] Sekcje (`<details>`), tabele wyników jako `<table>`, wnioski
- [x] Braki w sprawozdaniu („Brak sekcji z analizą wyników”, „Brak wniosków”) z `flags`
- [x] `shared/PdfViewer`: PDF pobierany jako blob (gotowe pod JWT) → `URL.createObjectURL` → `<iframe>` + `#page=N`; stany ładowanie / brak pliku / błąd
- [x] `?page=N` w adresie (input) – linki „s. N” przy sekcjach i tabelach, ograniczenie do liczby stron
- [x] Odpytywanie co 3 s, dopóki sprawozdanie jest `processing`
- [x] Mock: generowany PDF z treścią przykładowych sprawozdań (`core/mocks/mock-pdf.ts`), wgrane pliki zwracane bez zmian
- [x] Testy: strona szczegółów, generator PDF, `getFile`
- [ ] (opcjonalnie) `ngx-extended-pdf-viewer`, jeśli natywny viewer nie wystarczy (np. podświetlanie cytatu)

## Poprawki po przeglądzie (2026-12-09) ✅

- [x] Lista: ładowanie i polling w jednym strumieniu na zestaw filtrów – spóźniona odpowiedź pollingu nie nadpisze nowej listy
- [x] Strona poza zakresem (`?page=99`, usunięcie ostatniego wiersza) → „Na tej stronie nic nie ma” + przejście do ostatniej strony; po usunięciu lista się dociąga, grupy odświeżają
- [x] Wyszukiwanie działa ponownie po „Wyczyść filtry” (porównanie z `q` z adresu zamiast `distinctUntilChanged`)
- [x] Wgrywanie w `ReportsService` (`startUpload`, `uploadState`, `uploadError`) – nie przerywa się po wyjściu ze strony; po zakończeniu lista przeładowuje się z aktualnymi filtrami
- [x] `ChatService`: `reset()` anuluje trwające żądanie, drugie pytanie w trakcie czekania jest ignorowane, pusta `reportIds` nie jest wysyłana, unikalne id wiadomości
- [x] Mocki poza buildem produkcyjnym (`mock-interceptors.ts` + `fileReplacements` w dev)
- [x] Dostępność: fokus przy „Usuń / Tak / Nie”, Escape anuluje; sekcje szczegółów jako przyciski z `aria-expanded` (bez linku w `<summary>`)
- [x] `errorMessage()`: 401 bez body, 403; `isNotFound()` – 404 albo `400` z kodem `*_not_found` (tak dziś odpowiada backend)
- [x] API.md uzupełnione o fakty z backendu (enumy, `expiresAt` w sekundach, `register`, kody błędów, Guid)

## Poprawki po rundzie 1 zespołu (2026-12-09) ✅

- [x] `parseBlobError()` (`api-error.ts`) w `getFile`: body błędu przy `responseType: 'blob'` parsowane do `ApiError` – PdfViewer rozpoznaje `400 report_not_found` z backendu („Brak pliku PDF”)
- [x] Wyszukiwarka nie zjada spacji na końcu – pole nadpisywane tylko przy zmianach `q` z zewnątrz (Wyczyść filtry, nawigacja)
- [x] Usuwanie: „Usuń” z `aria-disabled` w trakcie; po sukcesie fokus na „Usuń” następnego / poprzedniego wiersza albo na `h1`, ogłoszenie „Usunięto plik X.”; po błędzie fokus wraca na „Usuń”
- [x] Błąd pierwszego ładowania listy nie uruchamia pollingu starej listy
- [x] Mock: „nie znaleziono” jak backend – `400` + `report_not_found` (nieobsługiwany endpoint dalej `404 not_found`)
- [x] Szczegóły nieistniejącego sprawozdania → „Nie ma takiego sprawozdania” z linkiem do listy (bez „Spróbuj ponownie”)
- [x] Komunikat po wgraniu „Wgrano N plików – trwa odczytywanie.” (stały region `role="status"`, znika przy kolejnym wgrywaniu)
- [x] Tytuł karty w szczegółach: `<temat albo plik> · AskData` – `PageTitleService` (własny `TitleStrategy`) trzyma go przy zmianie samego `?page=`

## Etap 5 – Czat (`pages/chat`)

Backend nie ma jeszcze `POST /chat` – całość na mockach. Gotowe: `ChatService` (send, reset, pending, error, anulowanie), mock `MockDb.chat()` (zawęża po `reportIds`/`group`, odpowiedź w markdown ze `sources`). Styl strony < 4 kB → widok dzielimy na podkomponenty w `pages/chat/`.

- [ ] **5.1** `integrator-api` – mock czatu do testów UI: wariant błędu (np. pytanie z „błąd” → `503 llm_unavailable`), odpowiedź bez źródeł, dłuższa odpowiedź z listą / pogrubieniem / tabelą markdown, kilka źródeł z tego samego pliku; polski komunikat dla `llm_unavailable` i `report_not_ready` (jak w 1b.1). Jeśli zapadną D10/D11 – dopisać do API.md.
      Pliki: `core/mocks/mock-db.ts`, `mock-api.interceptor.ts` (+ `.spec.ts`), `core/models/api-error.ts`, `docs/API.md`
- [ ] **5.2** `programista` – `ChatService`: historia (`messages` + `conversationId` + kontekst) w `sessionStorage`, odtwarzana przy starcie, klucz z `userId` po 1b (`try/catch`, uszkodzone dane = pusta rozmowa); `retry()` ponawia ostatnie pytanie po błędzie (bez dublowania wiadomości użytkownika); kontekst jako signal w serwisie (przetrwa przejście do PDF i powrót).
      Pliki: `core/services/chat.service.ts` (+ `.spec.ts`), `core/models/chat.ts` (jeśli potrzebny typ stanu)
- [ ] **5.3** `programista` – szkielet strony: lista wiadomości (`chat-message`), pole pytania (`chat-composer`): `<textarea>`, Enter wysyła, Shift+Enter nowa linia, ignorowanie Entera w trakcie kompozycji IME (`isComposing`), blokada w trakcie `pending`; wskaźnik „Szukam odpowiedzi…”; błąd z „Spróbuj ponownie” (`retry()`); przycisk „Nowa rozmowa” (`reset()`); przewinięcie do nowej wiadomości.
      Pliki: `pages/chat/chat.ts/.html/.scss/.spec.ts`, `pages/chat/chat-message/*`, `pages/chat/chat-composer/*`
- [ ] **5.4** `programista` – odpowiedź jako markdown: `shared/markdown` (komponent z `input()` tekstu → HTML przez `[innerHTML]`, czyli wbudowana sanityzacja Angulara; biblioteka wg D8); linki z odpowiedzi z `rel="noopener"`, bez `javascript:`. Biblioteka ląduje w lazy chunku czatu – sprawdzić budżet `initial` w `npm run build`.
      Pliki: `shared/markdown/markdown.ts` (+ `.spec.ts`), `package.json`, `package-lock.json`
- [ ] **5.5** `programista` – źródła: chipy „plik.pdf, s. 4” → `routerLink="/reports/:id"` + `queryParams: { page }`; scalanie duplikatów (ten sam plik + strona); podgląd cytowanego fragmentu po kliknięciu „Pokaż fragment” (przycisk z `aria-expanded`, jak sekcje w szczegółach); komunikat, gdy `sources` puste („Brak źródeł – odpowiedź może być niepewna”).
      Pliki: `pages/chat/chat-sources/*`
- [ ] **5.6** `programista` – wybór kontekstu: „Wszystkie / Grupa / Wybrane sprawozdania”; grupy z `ReportsService` (`GET /reports/groups`), wybór sprawozdań przez wyszukiwarkę gotowych (`GET /reports?status=ready&q=`) z listą zaznaczonych; kontekst w query params (`?group=L3` albo `?reports=id1,id2`) czytanych przez `input()` – pozwala linkować do czatu; zmiana kontekstu w trakcie rozmowy wg D10.
      Pliki: `pages/chat/chat-context/*`, `pages/chat/chat.ts`
- [ ] **5.7** `programista` – pusty ekran: 3–4 przykładowe pytania (np. „Jakie wnioski przedstawił Jan Kowalski?”, „Które sprawozdania nie mają analizy wyników?”), kliknięcie wysyła pytanie z bieżącym kontekstem.
      Pliki: `pages/chat/chat.html`, `pages/chat/chat.ts`
- [ ] **5.8** `programista` – wejście do czatu ze szczegółów sprawozdania: przycisk „Zapytaj o to sprawozdanie” → `/chat?reports=:id` (po 5.6).
      Pliki: `pages/report-detail/report-detail.html/.ts` (koordynacja z `dostepnosc-ux`)
- [ ] **5.9** `dostepnosc-ux` – dostępność czatu: nowe odpowiedzi ogłaszane przez region `aria-live="polite"` (tylko ostatnia wiadomość, nie cała lista), etykieta pola i podpowiedź „Enter – wyślij, Shift+Enter – nowa linia”, fokus zostaje w polu po wysłaniu, wskaźnik oczekiwania ogłaszany, kontrast chipów w trybie ciemnym, układ na wąskim ekranie, teksty po polsku z `plural()` („3 źródła”).
      Pliki: szablony/style z 5.3–5.7
- [ ] **5.10** `tester` – testy: klawisze w polu (Enter / Shift+Enter / IME), odtwarzanie historii z `sessionStorage`, `retry()`, sanityzacja markdown (`<script>`, `onerror`, `javascript:`), adresy chipów (`/reports/:id?page=N`), kontekst → body `POST /chat`; ręcznie scenariusz końcowy z sekcji „Weryfikacja” na mockach.
- [ ] **5.11** `recenzent` – przegląd: XSS w markdown, wyścigi `pending`/`reset`/`retry`, czyszczenie historii przy wylogowaniu, rozmiar paczki
- [ ] `npm test` i `npm run build` przechodzą
- [ ] (później) Streaming odpowiedzi (SSE / `fetch` + `ReadableStream`) – czeka na `POST /chat/stream` w backendzie

## Etap 6 – Podobne sprawozdania (`pages/similar`)

- [ ] Lista par z wynikiem podobieństwa, sortowanie, próg
- [ ] Widok dwóch sprawozdań obok siebie

## Etap 7 – Dopracowanie i integracja

- [ ] Przełączenie na prawdziwy backend (`useMocks: false` w `environment.development.ts`)
- [ ] `proxy.conf.json` dla `/api` w dev (bez CORS)
- [ ] Globalna obsługa błędów HTTP (interceptor + toast)
- [ ] Responsywność i dostępność (focus, aria, kontrast)
- [ ] Stany puste / błędów na każdym widoku
- [ ] Testy kluczowych komponentów (upload, czat, źródła)
- [ ] Aktualizacja `README.md`

---

## Decyzje

- Własne komponenty + SCSS zamiast Angular Material.
- Podgląd PDF: natywny viewer przeglądarki w `<iframe>` na start.
- Stan w signals, bez NgRx.

## Podjęte decyzje (2026-12-09)

- **D2 ✅** Cała aplikacja wymaga logowania (bez tokena widać tylko logowanie / rejestrację).
- **D3 ✅** Publiczna rejestracja – strona `register` (1b.7).
- **D4 ⏳** Długość sesji wyznacza ważność tokena z `sign-in` (auto-wylogowanie po czasie; termin liczony z zegara przeglądarki jako `teraz + (exp − nbf)` z JWT, więc przestawiony zegar komputera nie skraca sesji). Miejsce tokena: domyślnie `sessionStorage` (do zamknięcia karty, każda karta ma osobną sesję) – do potwierdzenia. Przejście na `localStorage` to **nie** jedna linia: oprócz zmiany fabryki `AUTH_STORAGE` (`core/services/auth.service.ts`) potrzebny nasłuch zdarzenia `storage` na kluczu `askdata.auth` – wylogowanie albo zalogowanie innego użytkownika w innej karcie musi wyczyścić stan tej karty (inaczej pokazuje dane poprzedniego użytkownika).
- **D8 ✅** Markdown w czacie: `marked` + wbudowana sanityzacja Angulara (`[innerHTML]`).
- **D9 ✅** Wylogowanie czyści historię czatu (`ChatService.reset()`) i stan list (`ReportsService.clear()`); trwającego wgrywania nie przerywa.

## Do decyzji (osoba prowadząca projekt)

Etap 1b:

- **D1** Kolejność: 1b przed 5 (propozycja wyżej) – zatwierdzić.
- **D2** Czy cała aplikacja (lista, PDF, czat, podobieństwo) wymaga logowania? Propozycja: tak – backend ma `[Authorize]` na Media i pewnie tak samo zrobi Reports/Chat; dane osobowe studentów.
- **D3** Rejestracja: publiczna strona `register` czy konta zakłada administrator? Publiczna rejestracja = każdy z dostępem do adresu widzi sprawozdania (zależy też od widoczności „swoje / wszystkie” – pytanie w API.md).
- **D4** Gdzie token: `localStorage` (przetrwa zamknięcie karty, wspólny dla kart) czy `sessionStorage` (wylogowanie po zamknięciu karty, mniej narażony)? Oba są czytelne dla XSS – stąd waga sanityzacji markdown w czacie.
- **D5** Ważność 60 min bez refresh tokena: wystarczy automatyczne wylogowanie + powrót pod `returnUrl`, czy prosimy backend o refresh token / dłuższą ważność? Czy ostrzegać kilka minut przed końcem sesji i zachować niewysłane pytanie z czatu?
- **D6** Mocki per moduł: `environment` z osobnym przełącznikiem dla Accounts (logowanie z prawdziwego backendu, reszta z mocków)? Dziś `useMocks` jest wszystko albo nic, a backend ma tylko Accounts – bez tego nie przetestujemy logowania razem z listą.
- **D7** Tłumaczenie komunikatów: frontend mapuje `code` → polski tekst (backend zwraca angielski `message`, np. „Invalid email or password.”) – czy backend przejdzie na polskie komunikaty? Propozycja: słownik na froncie dla znanych kodów, `message` jako zapas.

Etap 5:

- **D8** Markdown w czacie: `marked` + wbudowana sanityzacja Angulara (`[innerHTML]`) – lekko, propozycja; `marked` + `DOMPurify` – podwójna ochrona, +~20 kB; `ngx-markdown` – wygodne, ale cięższe; własny mini-parser (pogrubienie, listy, kod) – bez zależności, ale bez tabel. Zgoda na nową zależność w `package.json`.
- **D9** Wylogowanie w trakcie: czyścić historię czatu (propozycja: tak) i przerywać trwający upload?
- **D10** Zmiana kontekstu (grupa / sprawozdania) w trakcie rozmowy: zaczyna nową rozmowę (nowy `conversationId`) czy kontynuuje ze zmienionym zakresem? Do ustalenia z backendem.
- **D11** Czy odpowiedź ma mieć znaczniki cytowań w tekście (`[1]`, `[2]` powiązane ze `sources`)? Wymaga zmiany kontraktu `POST /chat`.
- **D12** Podgląd fragmentu: wystarczy tekst pod chipem, czy podświetlenie cytatu w PDF (wtedy `ngx-extended-pdf-viewer` z etapu 4)?
- **D13** Historia rozmów: tylko bieżąca rozmowa w `sessionStorage` (karta) czy lista rozmów zapisywana w backendzie (pytanie otwarte w API.md)?

## Weryfikacja

- Po każdym etapie: `npm test` zielony, `npm run build` bez błędów budżetu, ręczne przejście w `npm start`.
- Scenariusz końcowy: wgraj PDF → `processing` → `ready` → podgląd danych → pytanie w czacie → odpowiedź ze źródłem → klik w źródło otwiera PDF na właściwej stronie.
