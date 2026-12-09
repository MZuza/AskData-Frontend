# Kontrakt API – AskData

> **Status:** konwencje (adres, `/v1`, błędy, stronicowanie, logowanie) są wzięte z istniejącego backendu.
> Endpointy sprawozdań, czatu i podobieństwa to **propozycja frontendu, do uzgodnienia z backendem**.
> Każda zmiana tutaj → aktualizacja modeli w `src/app/core/models/` i mocków w `src/app/core/mocks/`.

Backend: **.NET 10**, repo `AskData-Backend` (modularny monolit, Postgres w Dockerze na porcie `5435`).
Stan backendu (przegląd 2026-12-09, ostatni commit 2026-11-25): są moduły **Accounts** (logowanie) i **Media** (`v1/media-files`: upload do RustFS/S3, pobieranie, OCR przez kontener Tesseract). Endpointów sprawozdań, czatu i podobieństwa jeszcze nie ma.

Bazowy adres: `environment.apiUrl`

- dev: `http://localhost:5555/v1` (profil `http` z `launchSettings.json`, Swagger: `http://localhost:5555/swagger`)
- prod: `/v1`

Format: JSON, pola w `camelCase`, daty w ISO 8601. CORS w backendzie: dowolne origin.

---

## Konwencje backendu (już istnieją)

### Błędy

Każda odpowiedź `4xx/5xx` (`ErrorResponse`):

```json
{ "errors": [{ "code": "invalid_credentials", "message": "Nieprawidłowy e-mail lub hasło." }] }
```

Frontend: `ApiError` + `errorMessage()` / `isNotFound()` w `core/models/api-error.ts`.

Jak backend mapuje błędy dziś (zweryfikowane w `ExceptionToResponseMapper`):

- walidacja (FluentValidation) → `400`, `code` = nazwa pola w `snake_case` (np. `email`, `password`);
- każdy `BusinessException` → `400` – **także „nie znaleziono”** (kody `<encja>_not_found`, np. `user_not_found`). Frontend rozpoznaje to przez `isNotFound()` (404 albo kod `*_not_found`), więc zadziała i dziś, i po ewentualnej zmianie na `404`;
- `401` (JwtBearer) przychodzi **bez body** – frontend pokazuje wtedy własny komunikat o wygasłej sesji;
- inne wyjątki → `500`, `code: "error"`;
- `message` jest po angielsku i frontend wyświetla go wprost (patrz otwarte pytania).

### Stronicowanie

Listy zwracają `PagedResult<T>`, query `page` (od 1) i `pageSize`:

```json
{ "items": [], "page": 1, "pageSize": 20, "totalCount": 0, "totalPages": 0 }
```

### Logowanie (moduł Accounts, `v1/accounts`)

| Metoda | Ścieżka                      | Opis                                                                                                          |
| ------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `POST` | `/accounts/sign-in`          | `{ email, password }` → `JsonWebToken` (anonimowy)                                                            |
| `POST` | `/accounts/register`         | `{ email, password }` (hasło min. 6 znaków) → `200 { userId }` – **bez tokena**, logujemy się drugim żądaniem |
| `POST` | `/accounts/reset-password`   | reset hasła                                                                                                   |
| `GET`  | `/accounts/me`               | `{ id, email, userName, roles[], createdAt }`                                                                 |
| `PUT`  | `/accounts/change-user-name` | `{ userName }`                                                                                                |
| `GET`  | `/accounts`                  | `PagedResult<{ id, email, userName, createdAt }>`                                                             |

`JsonWebToken`:

```json
{ "accessToken": "eyJ…", "expiresAt": 1764072000, "userId": "…", "email": "…", "roles": ["…"] }
```

Pozostałe endpointy wymagają nagłówka `Authorization: Bearer <accessToken>`.

`expiresAt` to **sekundy** Unix (`ToUnixTimeSeconds()`), ważność 60 min, brak refresh tokena.
Konta w dev (seeder): `admin@admin.com` / `Admin123!`, `Uzytkownik@test1.com` / `Uzytkownik1`.

Health: `GET /health/live`, `GET /health/ready`.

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
- Komunikaty błędów po polsku w backendzie czy frontend tłumaczy po `code`?
- Widoczność: prowadzący widzi tylko swoje sprawozdania (filtr po `CreatedBy`, jak w Media) czy wszystkie?
- Limity uploadu: frontend blokuje pliki > 20 MB, Media ma 50 MB na plik i 55 MB na całe żądanie – przy kilku plikach naraz limit żądania trzeba podnieść.
- Ekstrakcja tekstu per strona (np. PdfPig + OCR tylko dla stron bez tekstu) i dostawca LLM / embeddingów (lokalnie czy API – dane osobowe studentów).
- Historia rozmów po stronie backendu? Kiedy streaming?
- Produkcja: kto hostuje frontend / reverse proxy pod `/v1` na tym samym originie?
