# Assumed API contract (Stage 1)

The backend is built separately, so this is the contract the frontend assumes.
Every call is made from `src/api.js` only. Swap mock for real by setting
`VITE_USE_MOCK=false` and `VITE_API_BASE_URL`.

- Base URL: `VITE_API_BASE_URL` (empty = same origin).
- All request/response bodies are JSON (`Content-Type: application/json`).
- Collections are wrapped: `{ "data": [...] }`. Singles are `{ "data": { ... } }`.
- Dates are calendar dates `YYYY-MM-DD` with no timezone. `startTime` is 24h `HH:MM`
  local to the cinema, not an instant.
- Money is a decimal number in the cinema's currency (USD in the mock).
- Auth uses a JWT bearer token: `Authorization: Bearer <token>`. The frontend keeps
  it in `localStorage` under `reelhouse.token` and sends it on every request.
- Roles: `USER` and `ADMIN`. The seeded first admin is created by the backend; the
  frontend cannot self-promote.
- Errors: non-2xx returns `{ "error": "<CODE>", "message": "<human text>", ... }`.
  Codes used by the UI: `VALIDATION`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`,
  `SEATS_TAKEN`, `SHOWTIME_PAST`, `HALL_OVERLAP`, `EMAIL_TAKEN`.

A showtime past its start time is treated as past by the server. Past showtimes
cannot be booked, and past reservations cannot be cancelled; the server is the
source of truth and the UI mirrors it.

---

## 1. Movies and showtimes (Stage 2)

### `GET /api/dates`

Dates that currently have showtimes, ascending.

```json
{ "data": ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-11"] }
```

### `GET /api/genres`

```json
{
  "data": ["Action", "Animation", "Comedy", "Drama", "Horror", "Romance", "Sci-Fi", "Thriller"]
}
```

### `GET /api/movies?date=2026-12-04&genre=Sci-Fi`

Movies with at least one showtime on `date` (default: today). Both query params are
optional. `genre` omitted or `All` means no genre filter.

Request:

```http
GET /api/movies?date=2026-12-04&genre=Sci-Fi
```

Response `200`:

```json
{
  "data": [
    {
      "id": "mv-1",
      "title": "Dune: Part Two",
      "description": "Paul Atreides joins the Fremen to fight the conspiracy that destroyed his family, torn between love and the war he can see coming.",
      "genre": "Sci-Fi",
      "posterUrl": "https://example.com/posters/dune-2.jpg",
      "durationMinutes": 166,
      "rating": 8.6,
      "releaseYear": 2024,
      "showtimes": [
        {
          "id": "st-1001",
          "movieId": "mv-1",
          "date": "2026-12-04",
          "startTime": "15:30",
          "hallId": "hall-1",
          "hallName": "Hall 1 · IMAX",
          "price": 14.5,
          "seatsTotal": 40,
          "seatsAvailable": 21
        },
        {
          "id": "st-1002",
          "movieId": "mv-1",
          "date": "2026-12-04",
          "startTime": "21:30",
          "hallId": "hall-3",
          "hallName": "Hall 3 · Dolby",
          "price": 14.5,
          "seatsTotal": 40,
          "seatsAvailable": 6
        }
      ]
    }
  ]
}
```

`posterUrl` may be `null`; the UI then draws a placeholder. `rating` is 0–10, one
decimal. `seatsAvailable` is `seatsTotal` minus booked seats.

### `GET /api/movies/:id`

One movie, no showtimes. `404 NOT_FOUND` if unknown.

```json
{
  "data": {
    "id": "mv-1",
    "title": "Dune: Part Two",
    "description": "Paul Atreides joins the Fremen ...",
    "genre": "Sci-Fi",
    "posterUrl": "https://example.com/posters/dune-2.jpg",
    "durationMinutes": 166,
    "rating": 8.6,
    "releaseYear": 2024
  }
}
```

### `GET /api/movies/:id/showtimes?date=2026-12-04`

Showtimes for one movie on one date, ascending by `startTime`.

```json
{
  "data": [
    {
      "id": "st-1001",
      "movieId": "mv-1",
      "date": "2026-12-04",
      "startTime": "15:30",
      "hallId": "hall-1",
      "hallName": "Hall 1 · IMAX",
      "price": 14.5,
      "seatsTotal": 40,
      "seatsAvailable": 21
    }
  ]
}
```

---

## 2. Seats and reservations (Stage 3)

### `GET /api/showtimes/:id/seats`

Seat map for one showtime.

```json
{
  "data": {
    "showtimeId": "st-1001",
    "rows": ["A", "B", "C", "D"],
    "seatsPerRow": 10,
    "price": 14.5,
    "seats": [
      { "label": "A1", "status": "AVAILABLE" },
      { "label": "A2", "status": "BOOKED" },
      { "label": "A3", "status": "MINE" }
    ]
  }
}
```

`status` is `AVAILABLE`, `BOOKED` or `MINE` (booked by the signed-in user).

### `POST /api/reservations`

Request:

```json
{ "showtimeId": "st-1001", "seats": ["B4", "B5"] }
```

Response `201`:

```json
{
  "data": {
    "id": "rs-77",
    "showtimeId": "st-1001",
    "movieId": "mv-1",
    "movieTitle": "Dune: Part Two",
    "date": "2026-12-04",
    "startTime": "15:30",
    "hallName": "Hall 1 · IMAX",
    "seats": ["B4", "B5"],
    "totalPrice": 29.0,
    "status": "CONFIRMED",
    "createdAt": "2026-12-03T09:12:41Z"
  }
}
```

Conflicts and rejections:

```json
// 409 SEATS_TAKEN — someone else got there first; reload the seat map
{
  "error": "SEATS_TAKEN",
  "message": "Seat B5 was just taken. Pick another seat.",
  "takenSeats": ["B5"]
}

// 409 SHOWTIME_PAST
{
  "error": "SHOWTIME_PAST",
  "message": "This showtime has already started."
}
```

`takenSeats` is optional; the UI treats all seats as reloaded either way.

---

## 3. My reservations (Stage 4)

### `GET /api/reservations/mine`

Only the signed-in user's reservations. `status` is `CONFIRMED` or `CANCELLED`.

```json
{
  "data": [
    {
      "id": "rs-77",
      "showtimeId": "st-1001",
      "movieId": "mv-1",
      "movieTitle": "Dune: Part Two",
      "posterUrl": "https://example.com/posters/dune-2.jpg",
      "date": "2026-12-04",
      "startTime": "15:30",
      "hallName": "Hall 1 · IMAX",
      "seats": ["B4", "B5"],
      "totalPrice": 29.0,
      "status": "CONFIRMED",
      "createdAt": "2026-12-03T09:12:41Z"
    }
  ]
}
```

`canCancel` is not a separate field: the UI cancels only `CONFIRMED` reservations
whose showtime has not started yet. Cancelling keeps the record with
`status: "CANCELLED"` and frees its seats; cancelled reservations never count as
booked seats or revenue. The UI shows three sections: Upcoming, Cancelled, Past.

### `DELETE /api/reservations/:id`

Cancels an upcoming reservation of the signed-in user. `204` on success.

```json
// 409 SHOWTIME_PAST
{ "error": "SHOWTIME_PAST", "message": "This showtime has already started." }

// 403 FORBIDDEN — not your reservation
{ "error": "FORBIDDEN", "message": "You can only cancel your own reservations." }
```

---

## 4. Auth (Stage 5)

### `POST /api/auth/signup`

Request:

```json
{ "name": "Ada Lovelace", "email": "ada@example.com", "password": "correct-horse-9" }
```

Response `201`:

```json
{
  "data": {
    "token": "eyJhbGciOi...",
    "user": { "id": "u-2", "name": "Ada Lovelace", "email": "ada@example.com", "role": "USER" }
  }
}
```

`409 EMAIL_TAKEN` if the email is used; `400 VALIDATION` with a `fields` map for bad
input:

```json
{ "error": "VALIDATION", "message": "Check the highlighted fields.", "fields": { "password": "At least 8 characters." } }
```

### `POST /api/auth/login`

```json
{ "email": "ada@example.com", "password": "correct-horse-9" }
```

Response `200`: same shape as signup. `401 UNAUTHORIZED` for bad credentials
(same message for unknown email and wrong password).

The backend seeds the first admin, e.g. `admin@reelhouse.test` / `Admin12345!`,
documented in the backend README.

### `POST /api/auth/logout`

`204`. The frontend also discards its stored token.

### `GET /api/auth/me`

```json
{ "data": { "id": "u-2", "name": "Ada Lovelace", "email": "ada@example.com", "role": "USER" } }
```

`401 UNAUTHORIZED` when the token is missing or expired; the frontend then sends the
user to the login page.

---

## 5. Admin (Stage 6)

All routes below require `role: "ADMIN"`, else `403 FORBIDDEN`.

### Movies

| Method | Path | Body / notes |
| --- | --- | --- |
| `POST` | `/api/admin/movies` | `{ title, description, genre, posterUrl, durationMinutes, rating, releaseYear }` → `201 { "data": movie }` |
| `PUT` | `/api/admin/movies/:id` | same fields, all required; `200 { "data": movie }` |
| `DELETE` | `/api/admin/movies/:id` | `204`; `409` if future showtimes exist |

Example `POST /api/admin/movies` request:

```json
{
  "title": "Arrival",
  "description": "A linguist is recruited to talk to visitors whose language refuses to line up with time.",
  "genre": "Sci-Fi",
  "posterUrl": "https://example.com/posters/arrival.jpg",
  "durationMinutes": 116,
  "rating": 7.9,
  "releaseYear": 2016
}
```

### Showtimes

| Method | Path | Body / notes |
| --- | --- | --- |
| `POST` | `/api/admin/showtimes` | `{ movieId, hallId, date, startTime, price, seatsTotal }` → `201` |
| `PUT` | `/api/admin/showtimes/:id` | same fields; `200` |
| `DELETE` | `/api/admin/showtimes/:id` | `204`; `409` if bookings exist |
| `GET` | `/api/admin/halls` | `{ "data": [{ "id": "hall-1", "name": "Hall 1 · IMAX", "seatsTotal": 40 }] }` |

Overlap rule: two showtimes in the same hall must not overlap, where a showtime
occupies `[startTime, startTime + durationMinutes + 15 min cleanup)`. If they do:

```json
// 409 HALL_OVERLAP
{
  "error": "HALL_OVERLAP",
  "message": "Hall 1 · IMAX already has a showtime from 15:00 to 18:15.",
  "conflictShowtimeId": "st-1001"
}
```

Example `POST /api/admin/showtimes` request:

```json
{ "movieId": "mv-1", "hallId": "hall-1", "date": "2026-12-06", "startTime": "18:00", "price": 15.0, "seatsTotal": 40 }
```

### Reports

`GET /api/admin/reports?from=2026-12-01&to=2026-12-31`

```json
{
  "data": {
    "from": "2026-12-01",
    "to": "2026-12-31",
    "reservationCount": 128,
    "seatsSold": 264,
    "revenue": 3812.5,
    "occupancyRate": 0.58,
    "topMovies": [
      { "movieId": "mv-1", "title": "Dune: Part Two", "seatsSold": 96, "revenue": 1392.0 }
    ],
    "byDay": [
      { "date": "2026-12-01", "seatsSold": 12, "revenue": 174.0 }
    ]
  }
}
```

`occupancyRate` is a fraction of capacity in the window (`0.58` = 58%).

### All reservations

`GET /api/admin/reservations?date=2026-12-04&movieId=mv-1`

```json
{
  "data": [
    {
      "id": "rs-77",
      "user": { "id": "u-2", "name": "Ada Lovelace", "email": "ada@example.com" },
      "movieTitle": "Dune: Part Two",
      "date": "2026-12-04",
      "startTime": "15:30",
      "hallName": "Hall 1 · IMAX",
      "seats": ["B4", "B5"],
      "totalPrice": 29.0,
      "status": "CONFIRMED"
    }
  ]
}
```

### Users

The seeded admin (`admin@reelhouse.test`) is the **main admin** (`isMainAdmin`).
Its account cannot be banned, removed or demoted. Only the main admin can
withdraw admin access from another admin, and only the main admin can ban or
remove another admin. No admin can ban, remove or demote their own account.
Admins can ban, unban and remove regular users; any admin can promote a regular
user (never a banned or removed one).

A banned account cannot log in or book. If it is already signed in, its next
request returns `403 ACCOUNT_BANNED` and signs it out. Removing an account sets
`removed: true` (and `banned: true`), disables it the same way and cancels its
upcoming reservations; past reservations are kept for reports. Removed accounts
stay in the list so admins can still find their history.

`GET /api/admin/users?q=ada`

```json
{
  "data": [
    {
      "id": "u-2",
      "name": "Ada Lovelace",
      "email": "ada@example.com",
      "role": "USER",
      "banned": false,
      "removed": false,
      "isMainAdmin": false,
      "reservationCount": 2,
      "createdAt": "2026-11-20T18:02:11Z"
    }
  ]
}
```

`PATCH /api/admin/users/:id/role`

```json
{ "role": "ADMIN" }
```

Response `200`:

```json
{ "data": { "id": "u-2", "name": "Ada Lovelace", "email": "ada@example.com", "role": "ADMIN", "banned": false, "removed": false, "isMainAdmin": false, "createdAt": "2026-11-20T18:02:11Z" } }
```

The same route demotes with `{ "role": "USER" }` (main admin only).

| Method | Path | Body / notes |
| --- | --- | --- |
| `PATCH` | `/api/admin/users/:id/role` | `{ "role": "ADMIN" }` promotes; `{ "role": "USER" }` demotes (main admin only) |
| `POST` | `/api/admin/users/:id/ban` | bans → `200 { "data": user }` with `banned: true` |
| `DELETE` | `/api/admin/users/:id/ban` | unbans → `200 { "data": user }` with `banned: false` |
| `DELETE` | `/api/admin/users/:id` | disables the account and cancels upcoming reservations → `204`; the row stays with `removed: true` |

Policy rejections:

```json
// 403 FORBIDDEN
{ "error": "FORBIDDEN", "message": "Only the main admin can withdraw admin access." }
{ "error": "FORBIDDEN", "message": "The main admin cannot be banned, removed or demoted." }
{ "error": "FORBIDDEN", "message": "You cannot do that to your own account." }
{ "error": "FORBIDDEN", "message": "Only the main admin can ban another admin." }

// 409 CONFLICT
{ "error": "CONFLICT", "message": "That account is already banned." }
{ "error": "CONFLICT", "message": "That account is not an admin." }
```

`GET /api/auth/me` and the login response include `banned`, `removed` and
`isMainAdmin`. Login with a banned or removed account returns
`403 ACCOUNT_BANNED` / `403 ACCOUNT_DISABLED`.

---

## 6. Additions used by the UI

These three read routes are used by the seat and admin pages and are part of the
contract too:

- `GET /api/showtimes/:id` — one showtime, with the movie facts the seat page
  needs (this is the showtime object from §1 plus
  `movieTitle`, `posterUrl`, `posterColors`, `durationMinutes`).
- `GET /api/admin/movies` — every movie, including ones with no showtimes, plus
  `showtimeCount` and `futureShowtimeCount`. Requires `ADMIN`.
- `GET /api/admin/showtimes` — every showtime with `movieTitle`, `isPast`,
  `seatsSold` and `reservationCount`. Requires `ADMIN`.

`DELETE /api/admin/reservations` is not needed: cancelling is the customer's
route. Admin movie deletion returns `409 CONFLICT` while upcoming showtimes exist.

---

## Frontend mapping

| `src/api.js` function | Route |
| --- | --- |
| `getDates()` | `GET /api/dates` |
| `getGenres()` | `GET /api/genres` |
| `getMovies({ date, genre })` | `GET /api/movies` |
| `getMovie(id)` | `GET /api/movies/:id` |
| `getShowtimes(movieId, date)` | `GET /api/movies/:id/showtimes` |
| `getShowtime(showtimeId)` | `GET /api/showtimes/:id` |
| `getSeats(showtimeId)` | `GET /api/showtimes/:id/seats` |
| `createReservation(body)` | `POST /api/reservations` |
| `getMyReservations()` | `GET /api/reservations/mine` |
| `cancelReservation(id)` | `DELETE /api/reservations/:id` |
| `signup`, `login`, `logout`, `getMe` | `/api/auth/*` |
| `adminGetMovies`, `adminCreateMovie`, `adminUpdateMovie`, `adminDeleteMovie` | `/api/admin/movies` |
| `adminGetShowtimes`, `adminCreateShowtime`, `adminDeleteShowtime`, `adminGetHalls` | `/api/admin/showtimes`, `/api/admin/halls` |
| `adminGetReservations` | `GET /api/admin/reservations` (+ reports) |
| `adminGetUsers`, `adminPromoteUser`, `adminDemoteUser` | `/api/admin/users` (+ `/role`) |
| `adminBanUser`, `adminUnbanUser`, `adminRemoveUser` | `/api/admin/users` (+ `/ban`, `DELETE /:id`) |

All six stages are implemented on the frontend. While `VITE_USE_MOCK=true`
(the default) every function above is served by `src/data/mockStore.js` from
`localStorage`; no network calls are made.
