# Movie Reservation System — Backend

REST API for a small cinema. Visitors browse movies and showtimes, pick seats
on a seat map, and reserve them. Signed-in users see and cancel their own
reservations. Admins manage the catalogue, the schedule, every booking, user
accounts and sales reports.

It is the backend for the roadmap.sh **Movie Reservation System** project and
matches the contract the frontend in [`../frontend`](../frontend) uses
(see [`../frontend/API.md`](../frontend/API.md)).

## Stack

- Node.js 20+ and TypeScript (strict, ESM)
- Express 5
- PostgreSQL (tested with PostgreSQL 19; uses `btree_gist` from contrib)
- `pg` + `node-pg-migrate` for migrations (no manual SQL needed)
- `zod` for input validation, `bcryptjs` for passwords, `jsonwebtoken` (HS256) for auth
- `helmet` for security headers, `cors`, `express-rate-limit` for rate limits
- `swagger-ui-express` + `yaml` for the API docs at `/docs`
- `vitest` + `supertest` for tests

## Quick start with Docker Compose

From the repository root:

```bash
cp .env.example .env          # then fill in the empty values in .env
docker compose up --build
```

That starts PostgreSQL and the API. On every start the container applies the
migrations and runs the seed (both are safe to repeat), then serves:

- API: <http://localhost:4000>
- Interactive API docs: <http://localhost:4000/docs>
- Health check: <http://localhost:4000/api/health>

Sign in with the `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` you put in `.env`.

> Docker was not available in the environment where this backend was built, so
> the Docker files are provided but were not run there. The API itself was run
> and tested locally (without Docker) on PostgreSQL.

## Run locally without Docker

You need Node.js 20+ and a PostgreSQL server.

1. Create a database (for example `movie_reservation`).
2. Create the environment file and fill in the empty values:

   ```bash
   cd backend
   cp .env.example .env
   ```

   `DATABASE_URL` must point to your database, for example
   `postgres://postgres:yourpassword@localhost:5432/movie_reservation`.
   `JWT_SECRET` must be at least 32 characters. Set `SEED_ADMIN_EMAIL` and
   `SEED_ADMIN_PASSWORD` for the first admin.

3. Install, migrate, seed and start:

   ```bash
   npm install
   npm run migrate
   npm run seed
   npm run dev
   ```

   The repository does not include `package-lock.json`, so `npm install`
   resolves the versions from `package.json`.

   For a production-style start run `npm run build && npm start` instead of
   `npm run dev`.

The seed creates the main admin, 8 genres, 3 halls, 8 movies and up to 10 days
of showtimes starting today. Running it again is safe.

### Run the tests

The tests need a separate database. The test setup applies the migrations to it
automatically.

```bash
cd backend
createdb movie_reservation_test        # or create it in your DB tool
TEST_DATABASE_URL=postgres://postgres:yourpassword@localhost:5432/movie_reservation_test npm test
```

Without `TEST_DATABASE_URL` the tests use
`postgres://postgres:postgres@localhost:5432/movie_reservation_test`.

Other checks: `npm run typecheck` and `npm run build`.

## Environment variables

See [`.env.example`](.env.example) for the full list. Summary:

| Variable | Meaning |
| --- | --- |
| `PORT` | API port (default `4000`) |
| `DATABASE_URL` | PostgreSQL connection URL |
| `JWT_SECRET` | Secret for signing JWTs, at least 32 characters |
| `JWT_EXPIRES_IN` | Token lifetime (default `1d`) |
| `BCRYPT_ROUNDS` | Password hashing cost (default `12`) |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Main admin created by the seed |
| `CORS_ORIGIN` | Comma-separated browser origins allowed to call the API |
| `LOGIN_RATE_LIMIT_MAX`, `LOGIN_RATE_LIMIT_WINDOW_MINUTES` | Login attempts per IP + email |
| `API_RATE_LIMIT_MAX`, `API_RATE_LIMIT_WINDOW_MINUTES` | Requests per IP on all `/api` routes |

No real secrets are stored in the code. `.env` is git-ignored; only
`.env.example` with empty values is committed.

## Data model

```mermaid
erDiagram
    USERS ||--o{ RESERVATIONS : makes
    USERS {
        uuid id PK
        text name
        text email UK
        text password_hash
        user_role role "USER | ADMIN"
        boolean banned
        boolean removed
        boolean is_main_admin
        timestamptz created_at
    }
    GENRES ||--o{ MOVIES : labels
    GENRES {
        uuid id PK
        text name UK
    }
    MOVIES ||--o{ SHOWTIMES : has
    MOVIES {
        uuid id PK
        text title
        text description
        uuid genre_id FK
        text poster_url
        int duration_minutes
        numeric rating
        int release_year
        timestamptz deleted_at "soft delete"
    }
    HALLS ||--o{ SHOWTIMES : hosts
    HALLS {
        uuid id PK
        text name UK
        int rows_count
        int seats_per_row
    }
    SHOWTIMES ||--o{ RESERVATIONS : receives
    SHOWTIMES {
        uuid id PK
        uuid movie_id FK
        uuid hall_id FK
        timestamp starts_at
        timestamp ends_at
        numeric price
        int seats_total
        timestamptz deleted_at "soft delete"
    }
    RESERVATIONS ||--|{ RESERVATION_SEATS : holds
    RESERVATIONS {
        uuid id PK
        uuid user_id FK
        uuid showtime_id FK
        text status "CONFIRMED | CANCELLED"
        numeric total_price
        timestamptz created_at
        timestamptz cancelled_at
    }
    RESERVATION_SEATS {
        uuid id PK
        uuid reservation_id FK
        uuid showtime_id FK
        text seat_label "e.g. B4"
        timestamptz released_at "NULL while booked"
    }
```

Notes:

- **Seats are not a table.** A hall has `rows_count` × `seats_per_row` seats, so
  labels are rows `A..` and numbers `1..` (for example `A1` … `D10`).
  `reservation_seats` only stores seats that are actually booked.
- **Money** is `numeric(10,2)` and comes back as a JSON number.
- **Showtime times** are `timestamp without time zone`: a showtime is a cinema
  calendar date plus wall-clock time, not a single UTC instant. The API returns
  `date` (`YYYY-MM-DD`) and `startTime` / `endTime` (`HH:MM`).
- **Soft delete**: deleting a movie or showtime sets `deleted_at`. The row stays
  so past reservations and reports keep their history, while the API hides it and
  it no longer blocks the hall's time slot.
- **Cancelling** keeps the reservation with `status = 'CANCELLED'` and sets
  `released_at` on its seats, which frees those seats.

## API

Interactive docs with examples: **<http://localhost:4000/docs>**
(spec source: [`openapi.yaml`](openapi.yaml)).

All routes are under `/api`. Collections are `{ "data": [...] }`, single items
are `{ "data": { ... } }`. Errors are
`{ "error": "CODE", "message": "Human text", ... }`.

### Health

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/health` | API + database check |

### Auth

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/auth/signup` | `{ name, email, password }` → `201 { data: { token, user } }` |
| `POST` | `/api/auth/login` | `{ email, password }` → `200 { data: { token, user } }`; rate limited |
| `POST` | `/api/auth/logout` | `204` (JWTs are stateless; the client drops the token) |
| `GET` | `/api/auth/me` | Current user; needs `Authorization: Bearer <token>` |

### Catalogue and seats (public)

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/dates` | Dates that have showtimes, ascending |
| `GET` | `/api/genres` | All genre names |
| `GET` | `/api/movies?date=&genre=` | Movies with showtimes on that date (default today) |
| `GET` | `/api/movies/:id` | One movie |
| `GET` | `/api/movies/:id/showtimes?date=` | Showtimes of one movie |
| `GET` | `/api/showtimes/:id` | One showtime with movie facts |
| `GET` | `/api/showtimes/:id/seats` | Seat map (`AVAILABLE`, `BOOKED`, `MINE` with a token) |

### Reservations (signed-in user)

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/reservations` | `{ showtimeId, seats }`, at most 8 seats → `201` |
| `GET` | `/api/reservations/mine` | Own reservations: upcoming, then past and cancelled |
| `DELETE` | `/api/reservations/:id` | Cancel own upcoming reservation → `204`; `403` for someone else's, `409 SHOWTIME_PAST` after it starts |

### Admin (role `ADMIN` only)

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/admin/movies` | All movies with showtime counts |
| `POST` | `/api/admin/movies` | Create a movie |
| `PUT` | `/api/admin/movies/:id` | Replace a movie |
| `DELETE` | `/api/admin/movies/:id` | Soft delete; `409` while upcoming showtimes exist |
| `GET` | `/api/admin/showtimes` | All showtimes with `seatsSold`, `reservationCount`, `isPast` |
| `POST` | `/api/admin/showtimes` | Create a showtime; `409 HALL_OVERLAP` on overlap |
| `PUT` | `/api/admin/showtimes/:id` | Update a showtime; bookings block changing movie/hall |
| `DELETE` | `/api/admin/showtimes/:id` | Soft delete; `409` with bookings, `409 SHOWTIME_PAST` when past |
| `GET` | `/api/admin/halls` | Halls and capacity |
| `GET` | `/api/admin/reports?from=&to=&movieId=&userId=` | Sales report; defaults to the last 30 days |
| `GET` | `/api/admin/reservations?date=&movieId=&userId=` | Every reservation (incl. cancelled/past), newest first |
| `GET` | `/api/admin/users?q=` | Accounts with `reservationCount`; main admin first |
| `PATCH` | `/api/admin/users/:id/role` | `{ role: "ADMIN" }` promotes; `{ role: "USER" }` demotes (main admin only) |
| `POST` | `/api/admin/users/:id/ban` | Ban an account |
| `DELETE` | `/api/admin/users/:id/ban` | Unban an account |
| `DELETE` | `/api/admin/users/:id` | Remove an account; cancels upcoming reservations, keeps history |

Report fields: `reservationCount`, `seatsSold`, `revenue`, `occupancyRate`
(seats sold ÷ capacity of the showtimes in the window), `topMovies` (up to 10,
by revenue) and `byDay`. Only confirmed reservations count; cancelled ones never
do.

User rules: the seeded admin is the **main admin** (`isMainAdmin`) and cannot be
banned, removed or demoted. Only the main admin can demote, ban, unban or remove
another admin. Nobody can do these things to their own account. Any admin can
promote a regular user who is not banned or removed. A banned account gets
`403 ACCOUNT_BANNED`; a removed account gets `403 ACCOUNT_DISABLED` and its
upcoming reservations are cancelled (past ones stay for reports).

### Error codes

| Code | HTTP | Meaning |
| --- | --- | --- |
| `VALIDATION` | 400 | Bad input; `fields` maps field → message |
| `UNAUTHORIZED` | 401 | Missing or invalid token, or wrong credentials |
| `FORBIDDEN` | 403 | Not allowed (role, ownership, admin policy) |
| `NOT_FOUND` | 404 | Unknown route or resource |
| `EMAIL_TAKEN` | 409 | Email already registered |
| `HALL_OVERLAP` | 409 | Showtime overlaps another in the same hall; `conflictShowtimeId` |
| `SHOWTIME_PAST` | 409 | The showtime has already started |
| `SEATS_TAKEN` | 409 | One or more seats are already booked; `takenSeats` |
| `CONFLICT` | 409 | Other conflicts (movie has upcoming showtimes, account state) |
| `ACCOUNT_BANNED` | 403 | Account is banned |
| `ACCOUNT_DISABLED` | 403 | Account was removed |
| `RATE_LIMITED` | 429 | Too many requests |
| `PAYLOAD_TOO_LARGE` | 413 | Request body over 100 kB |
| `DB_UNAVAILABLE` | 503 | Health check cannot reach PostgreSQL |
| `INTERNAL` | 500 | Unexpected server error |

## Design decisions

### No double booking

Two layers protect a seat:

1. **Transaction + row lock.** `POST /api/reservations` runs in one transaction.
   It locks the showtime row (`SELECT ... FOR UPDATE OF s`), checks that the
   showtime has not started, checks that none of the requested seats have an
   active booking (`released_at IS NULL`), then inserts the reservation and its
   seats. Because the lock is on the showtime, bookings for the same showtime
   run one at a time; different showtimes do not wait for each other.
2. **Database constraint.** A partial unique index
   `reservation_seats_active_seat_uidx ON reservation_seats (showtime_id, seat_label) WHERE released_at IS NULL`
   allows only one active booking per seat per showtime. If two writers ever
   race, the loser gets a unique violation, which the API maps to
   `409 SEATS_TAKEN` with `takenSeats`. Cancelled seats have `released_at` set,
   so the same seat can be booked again later.

`tests/reservations.test.ts` fires 8 parallel requests for the same seat and
checks that exactly one succeeds and the rest get `409 SEATS_TAKEN`. It also
checks parallel partial overlaps (for example two requests sharing one seat) and
that a cancelled seat can be booked again.

### Showtimes do not overlap in a hall

- The API checks for an overlap before writing and returns `409 HALL_OVERLAP`
  with the conflicting showtime id.
- The database backs this up with an exclusion constraint
  `EXCLUDE USING gist (hall_id WITH =, tsrange(starts_at, ends_at) WITH &&) WHERE (deleted_at IS NULL)`.
  Ranges are half-open, so back-to-back showtimes are allowed. Each showtime's
  `ends_at` includes the movie duration plus 15 minutes for cleaning.

### Other choices

- **Stateless JWT, fresh user lookup.** Every protected request verifies the
  token and loads the user from the database, so bans, removals and role changes
  apply on the next request.
- **Passwords** are hashed with bcrypt (cost from `BCRYPT_ROUNDS`). Login returns
  the same message for an unknown email and a wrong password.
- **Rate limits.** Login counts attempts per IP + email; all other `/api` routes
  are limited per IP. Health checks are not limited.
- **Security headers.** `helmet` is enabled and `x-powered-by` is off. CORS only
  allows the configured origins.
- **Input validation** uses `zod`; every field error has a clear message in
  `fields`.
- **Seat labels** are normalised on input (`b4`, ` B4 ` → `B4`) and de-duplicated.
- **Soft delete** keeps reports and reservation history intact.

## Tests

```bash
npm test        # 6 files, 92 tests
```

- `tests/auth.test.ts` — signup, login, logout, `/me`, validation, rate limit
- `tests/catalogue.test.ts` — dates, genres, movies, showtimes, seats visibility
- `tests/adminCatalogue.test.ts` — movie/showtime CRUD, overlap rules, permissions
- `tests/reservations.test.ts` — seat map, booking, cancel rules, double-booking
  concurrency, no overbooking
- `tests/adminReports.test.ts` — reports, filters, all-reservations filters
- `tests/adminUsers.test.ts` — user list/search, promote/demote, ban/unban,
  remove with reservation cleanup, role permissions

## Not included

Seat holds with a timer, email notifications and payments are optional extras of
the roadmap project and are not built.
