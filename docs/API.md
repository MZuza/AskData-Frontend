# Kontrakt API – AskData

> **Status:** konwencje (adres, `/v1`, błędy, stronicowanie, logowanie) są wzięte z istniejącego backendu.
> Endpointy sprawozdań, czatu i podobieństwa to **propozycja frontendu, do uzgodnienia z backendem**.
> Każda zmiana tutaj → aktualizacja modeli w `src/app/core/models/` i mocków w `src/app/core/mocks/`.

Backend: **.NET 10**, repo `AskData-Backend` (modularny monolit, Postgres w Dockerze na porcie `5435`).
Stan backendu (przegląd 2026-12-09, ostatni commit `db06188` z 2026-11-25 – bez nowych commitów): są moduły **Accounts** (logowanie) i **Media** (`v1/media-files`: upload do RustFS/S3, pobieranie, OCR przez kontener Tesseract). Endpointów sprawozdań, czatu i podobieństwa jeszcze nie ma.

Bazowy adres: `environment.apiUrl`

- dev: `http://localhost:5555/v1` (profil `http` z `launchSettings.json`, Swagger: `http://localhost:5555/swagger`)
- prod: `/v1`

Format: JSON, pola w `camelCase`, daty w ISO 8601. CORS w backendzie: dowolne origin.

---

## Konwencje backendu (już istnieją)

### Błędy

Każda odpowiedź `4xx/5xx` (`ErrorResponse`):

```json
{ "errors": [{ "code": "invalid_credentials", "message": "Invalid email or password." }] }
```

Frontend: `ApiError` + `errorMessage()` / `isNotFound()` w `core/models/api-error.ts`.

Jak backend mapuje błędy dziś (zweryfikowane w `ExceptionToResponseMapper`, `ErrorHandlerMiddleware`):

- walidacja (FluentValidation, uruchamiana w `CommandDispatcher`) → `400`, `code` = nazwa pola w `snake_case` (np. `email`, `password`, `user_name`); jedno pole może dać kilka błędów z tym samym `code`;
- każdy `BusinessException` → `400` – **także „nie znaleziono”** (kody `<encja>_not_found`, np. `user_not_found`). Frontend rozpoznaje to przez `isNotFound()` (404 albo kod `*_not_found`), więc zadziała i dziś, i po ewentualnej zmianie na `404`;
- `401` (JwtBearer: brak / zły / przeterminowany token) i `403` (zła rola) przychodzą **bez body** – frontend pokazuje wtedy własny komunikat;
- inne wyjątki → `500`, `code: "error"`;
- **wyjątek od formatu:** puste / brakujące pole albo niepoprawny JSON odrzuca już ASP.NET przed FluentValidation (endpointy Ardalis mają `[ApiController]`, a `Nullable` jest włączone, więc `string` w rekordzie = pole wymagane) → `400` jako `ValidationProblemDetails`, nie `ErrorResponse`:

  ```json
  {
    "type": "https://tools.ietf.org/html/rfc9110#section-15.5.1",
    "title": "One or more validation errors occurred.",
    "status": 400,
    "errors": { "Email": ["The Email field is required."] }
  }
  ```

  (wniosek z kodu, do potwierdzenia na działającym backendzie). `errorMessage()` obsługuje oba kształty – klucze pól zamienia na `snake_case` (`Email` → `email`) i tłumaczy jak kody walidacji.

**Komunikaty (D7):** backend zwraca `message` po angielsku. Frontend tłumaczy po `code` (słownik `ERROR_MESSAGES` w `core/models/api-error.ts`), a `message` z backendu pokazuje tylko dla kodów spoza słownika. Nowy kod w backendzie → wpis w słowniku.

### Stronicowanie

Listy zwracają `PagedResult<T>`, query `page` (od 1) i `pageSize`:

```json
{ "items": [], "page": 1, "pageSize": 20, "totalCount": 0, "totalPages": 0 }
```

### Logowanie (moduł Accounts, `v1/accounts`)

Zweryfikowane w kodzie backendu (`src/Modules/Accounts/**`, `src/Shared/**/Auth`), stan z commita `db06188`.

| Metoda | Ścieżka                      | Dostęp            | Body → odpowiedź                                                                                   |
| ------ | ---------------------------- | ----------------- | -------------------------------------------------------------------------------------------------- |
| `POST` | `/accounts/sign-in`          | anonimowy         | `SignInRequest { email, password }` → `200 JsonWebToken`                                           |
| `POST` | `/accounts/register`         | anonimowy         | `RegisterRequest { email, password }` → `200 { userId }` – **bez tokena**                          |
| `POST` | `/accounts/reset-password`   | anonimowy         | `{ email, password }` → `200` bez body (ustawia hasło bez weryfikacji – tylko dev)                 |
| `GET`  | `/accounts/me`               | token             | → `200 Account { id, email, userName, roles[], createdAt }`                                        |
| `PUT`  | `/accounts/change-user-name` | token             | `{ userName }` (3–25 liter a–z/A–Z) → `200 { userId }`                                             |
| `GET`  | `/accounts`                  | token, rola Admin | query `page`, `pageSize` (1–100, domyślnie 20) → `PagedResult<{ id, email, userName, createdAt }>` |

Modele: `core/models/auth.ts` (`SignInRequest`, `RegisterRequest`, `RegisterResponse`, `JsonWebToken`, `Account`). Identyfikatory to `Guid` (string), `createdAt` w ISO 8601 UTC.

`JsonWebToken`:

```json
{
  "accessToken": "eyJ…",
  "expiresAt": 1764072000,
  "userId": "0b9e5a3c-…",
  "email": "admin@admin.com",
  "roles": ["Admin"]
}
```

- `expiresAt` to **sekundy** Unix (`ToUnixTimeSeconds()`), ważność `auth:ExpiryMinutes` = 60 min, brak refresh tokena. JwtBearer ma `ClockSkew` 30 s – token działa jeszcze do 30 s po `expiresAt`. Frontend wylogowuje się po czasie ważności tokena liczonym z zegara przeglądarki: `teraz + (exp − nbf)` z payloadu JWT (backend ustawia `nbf` = chwila wydania, `iat` nie wysyła), żeby przestawiony zegar komputera nie skracał ani nie wydłużał sesji; gdy tokena nie da się zdekodować (mock), używa `expiresAt`.
- `email` w pisowni z rejestracji (logowanie nie rozróżnia wielkości liter e-maila; hasło – tak).
- Role: `"Admin"`, `"User"` (`USER_ROLES`). Rejestracja nadaje `User`.
- Pozostałe endpointy (Media, docelowo Reports / Chat) wymagają nagłówka `Authorization: Bearer <accessToken>`.

**Rejestracja i hasło.** Kolejność sprawdzeń w backendzie:

1. walidacja modelu ASP.NET: brak / puste `email` lub `password` → `400 ValidationProblemDetails`;
2. FluentValidation (`RegisterUserValidator`): e-mail z jedną `@` nie na początku ani końcu (`code: "email"`), hasło min. **6 znaków** (`code: "password"`) – oba błędy naraz;
3. zajęty e-mail (bez względu na wielkość liter) → `email_already_in_use`;
4. ASP.NET Identity (`UserManager.CreateAsync`): hasło musi mieć **cyfrę 0–9** i **małą literę a–z** (polskie litery się nie liczą; wielka litera i znak specjalny niewymagane). Dopiero gdy hasło przejdzie: `UserName` = e-mail, więc e-mail może zawierać tylko `a–z A–Z 0–9 - . _ @ +`. Wszystkie te błędy → **jeden** kod `user_creation_failed`, powody sklejone w `message` (`"Could not create the account: Passwords must have at least one digit ('0'-'9').; …"`).

Frontend sprawdza reguły hasła przed wysłaniem: `passwordRuleViolations()` + `PASSWORD_RULE_MESSAGES` w `core/models/auth.ts`.

**Kody błędów Accounts** (wszystkie `400`; polski tekst w `ERROR_MESSAGES`):

| `code`                  | Kiedy                                                                    |
| ----------------------- | ------------------------------------------------------------------------ |
| `invalid_credentials`   | `sign-in`: nieznany e-mail albo złe hasło – **`400`, nie `401`**         |
| `email_already_in_use`  | `register`: e-mail zajęty                                                |
| `user_creation_failed`  | `register`: reguły Identity (cyfra / mała litera, znaki e-maila)         |
| `user_not_found`        | `me`, `change-user-name` (konto usunięte), `reset-password` (zły e-mail) |
| `password_reset_failed` | `reset-password`: reguły Identity                                        |
| `email`, `password`     | FluentValidation (format e-maila, długość hasła)                         |
| `user_name`             | FluentValidation w `change-user-name`                                    |

`GET /accounts/me` i `PUT /accounts/change-user-name` bez ważnego tokena → `401` bez body; `GET /accounts` bez roli Admin → `403` bez body.

Konta w dev (seeder `AccountsSeeder`): `admin@admin.com` / `Admin123!` (Admin), `Uzytkownik@test1.com` / `Uzytkownik1` (User).

**Mock** (`core/mocks`): `sign-in`, `register`, `me` z tymi samymi kontami, kodami, statusami i angielskimi komunikatami co backend; token to string `mock.<userId>.<expiresAt>.<n>` (niesie właściciela i ważność jak podpisany JWT, więc sesja przetrwa odświeżenie strony mimo nowego `MockDb`), `expiresAt` w sekundach (`MOCK_API_CONFIG.tokenLifetimeMinutes`, domyślnie 60). `MOCK_API_CONFIG.requireAuth` (domyślnie `true`, testy mocka podają własną konfigurację) – wszystko poza `sign-in` / `register` bez `Bearer <ważny token>` dostaje `401` bez body. `GET /accounts/me` wymaga tokena zawsze. Konta zarejestrowane w mocku znikają po odświeżeniu strony.

Health (anonimowe): `GET /health/live` → `{ "status": "live" }`, `GET /health/ready` → `{ "status": "ready" }`.

---

## Sprawozdania (propozycja)

### `POST /reports`

Wgranie jednego lub wielu plików PDF. `multipart/form-data`, pole `files` (powtarzane).

Odpowiedź `201`: `Report[]` – nowo utworzone sprawozdania ze statusem `processing`.

### `GET /reports`

Query: `group`, `status`, `q` (wyszukiwanie po autorze/temacie/nazwie pliku), `page`, `pageSize`.

Odpowiedź `200`: `PagedResult<Report>`, gdzie `Report`:

```json
{
  "id": "r_01",
  "filename": "Kowalski_lab3.pdf",
  "status": "ready",
  "uploadedAt": "2026-11-25T10:15:00Z",
  "author": "Jan Kowalski",
  "topic": "Wyznaczanie współczynnika lepkości",
  "group": "L3",
  "pageCount": 8,
  "error": null
}
```

`id` to `Guid` (string w JSON). Trasy w backendzie z ograniczeniem `{id:guid}`, dzięki czemu `/reports/groups` i `/reports/similar` nie kolidują z `/reports/{id}`.

`status`: `"processing" | "ready" | "error"` – **stringi**. Backend serializuje dziś enumy jako liczby, więc potrzebny jest `JsonStringEnumConverter` (camelCase) w `AddControllers().AddJsonOptions(...)`. Pola `author`, `topic`, `group`, `pageCount` mogą być `null`, dopóki status nie jest `ready`. `error` – komunikat, gdy `status = "error"`.

### `GET /reports/groups`

Lista wszystkich grup laboratoryjnych (do filtra listy), posortowana.

Odpowiedź `200`: `string[]`, np. `["L3", "L4"]`

### `GET /reports/{id}`

Szczegóły odczytanej treści.

Odpowiedź `200`: `ReportDetails` = `Report` +

```json
{
  "authors": [{ "name": "Jan Kowalski", "studentId": "123456" }],
  "date": "2026-11-10",
  "sections": [{ "title": "Wstęp", "pageStart": 1, "pageEnd": 2, "content": "..." }],
  "tables": [
    {
      "caption": "Tabela 1. Wyniki pomiarów",
      "page": 4,
      "headers": ["Lp.", "t [s]", "h [cm]"],
      "rows": [["1", "2.31", "10.0"]]
    }
  ],
  "conclusions": "...",
  "flags": { "hasResultsAnalysis": true, "hasConclusions": true }
}
```

### `GET /reports/{id}/file`

Oryginalny plik PDF (`application/pdf`). Frontend wyświetla go w `<iframe>` z `#page=N`.

Frontend pobiera plik przez `HttpClient` jako blob (więc z nagłówkiem `Authorization`) i pokazuje go przez `URL.createObjectURL` w `<iframe>` – backend nie musi robić podpisanych linków. Wystarczy, że endpoint zwraca bajty PDF; `Content-Type` frontend i tak ustawia na `application/pdf`. Brak pliku → `404` albo `400` z kodem `*_not_found`. Wzorzec w backendzie: `DownloadFileEndpoint` (`/media-files/{id}/content`).

### `DELETE /reports/{id}`

Odpowiedź `204`.

---

## Czat (propozycja)

### `POST /chat`

```json
{
  "question": "Jakie wnioski przedstawił Jan Kowalski?",
  "reportIds": ["r_01"],
  "group": null,
  "conversationId": "c_abc"
}
```

- `reportIds` – opcjonalne; brak = wszystkie sprawozdania (frontend nie wysyła pustej listy).
- `group` – opcjonalne; zawęża do grupy laboratoryjnej.
- `conversationId` – opcjonalne; `null` = nowa rozmowa.

Odpowiedź `200`:

```json
{
  "conversationId": "c_abc",
  "answer": "Student stwierdził, że ... (markdown)",
  "sources": [
    {
      "reportId": "r_01",
      "filename": "Kowalski_lab3.pdf",
      "page": 7,
      "fragment": "Na podstawie pomiarów stwierdzono, że ..."
    }
  ]
}
```

`sources` zawsze obecne (puste tylko, gdy model nie znalazł informacji).

Wymaga, żeby ekstrakcja zachowywała **granice stron** – dzisiejszy OCR w backendzie skleja tekst wszystkich stron w jeden string, więc bez zmiany nie da się podać strony źródła.

**Później:** `POST /chat/stream` – Server-Sent Events: zdarzenia `token` (`{ "text": "..." }`), na końcu `sources` i `done`.

---

## Podobieństwo (propozycja)

### `GET /reports/similar`

Query: `minScore` (0–1, domyślnie 0.8), `group`.

Odpowiedź `200`:

```json
[
  {
    "a": { "id": "r_01", "filename": "Kowalski_lab3.pdf", "author": "Jan Kowalski" },
    "b": { "id": "r_07", "filename": "Nowak_lab3.pdf", "author": "Anna Nowak" },
    "score": 0.93
  }
]
```

---

## Proponowane kody błędów

`snake_case`, w stylu backendu (`<encja>_not_found`): `report_not_found`, `no_files`, `invalid_pdf`, `file_too_large`, `report_not_ready`, `llm_unavailable`.

## Otwarte pytania do backendu

- Kto robi moduł Reports i czy można ruszyć wspólny kod (konwerter enumów, 404/403, przeniesienie storage z Media, obraz Postgresa z pgvector)?
- Reports korzysta z modułu Media (plik jako `MediaFile`) czy ma własne przechowywanie?
- `404` dla „nie znaleziono” czy zostaje `400` + `report_not_found`? (frontend obsłuży oba)
- Komunikaty błędów: frontend tłumaczy po `code` (D7) – prośba o stabilne kody zamiast sklejonego `user_creation_failed` (patrz niżej).
- `user_creation_failed` skleja różne przyczyny w jednym `message` po angielsku – czy backend może zwracać osobny błąd na każdy `IdentityError` (np. `code` z `IdentityError.Code` w `snake_case`: `password_requires_digit`, `password_requires_lower`, `invalid_user_name`)?
- Puste pola / zły JSON zwracają `ValidationProblemDetails` zamiast `ErrorResponse` – czy ujednolicić (`InvalidModelStateResponseFactory` → `ErrorResponse`, kody `snake_case`)?
- Widoczność: prowadzący widzi tylko swoje sprawozdania (filtr po `CreatedBy`, jak w Media) czy wszystkie?
- Limity uploadu: frontend blokuje pliki > 20 MB, Media ma 50 MB na plik i 55 MB na całe żądanie – przy kilku plikach naraz limit żądania trzeba podnieść.
- Ekstrakcja tekstu per strona (np. PdfPig + OCR tylko dla stron bez tekstu) i dostawca LLM / embeddingów (lokalnie czy API – dane osobowe studentów).
- Historia rozmów po stronie backendu? Kiedy streaming?
- Produkcja: kto hostuje frontend / reverse proxy pod `/v1` na tym samym originie?
