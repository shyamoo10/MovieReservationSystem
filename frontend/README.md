# Reelhouse — Movie Reservation Service (frontend)

React + Vite frontend for the Movie Reservation System. Styling is plain CSS
(no UI framework). The backend is built separately; this app runs entirely on
mock data for now, but every screen is functional: browse, book, manage bookings,
sign up, log in and run the cinema as an admin.

## Status

| Stage | Scope | State |
| --- | --- | --- |
| 1 | Repo check, folder structure, assumed API contract | done — see [API.md](API.md) |
| 2 | Project setup, browse movies by date, genre filter, movie details | done |
| 3 | Seat selection and booking | done |
| 4 | My reservations | done |
| 5 | Sign up, log in, roles | done |
| 6 | Admin pages | done |

## Requirements

- Node.js 18+ (tested on Node 20/22) and npm.

## Setup

Run everything from inside `frontend/`:

```bash
cd frontend
npm install
cp .env.example .env      # optional; defaults already use mock data
npm run dev
```

Open <http://localhost:3000>.

Other scripts:

```bash
npm run build     # production build into dist/
npm run preview   # serve dist/ on http://localhost:3000
```

## Demo accounts (mock data)

The mock API seeds one admin and one regular user:

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@reelhouse.test` | `Admin12345!` |
| User | `ada@example.com` | `correct-horse-9` |

Signing up creates another regular user. The seeded admin is the **main
admin**: it can promote, demote, ban and remove accounts from **Admin → Users**.
Accounts, bookings and admin edits are kept in `localStorage`; clear
`reelhouse.mock.v1` (DevTools → Application → Local Storage) to reset the demo.

Mock-only note: accounts are stored in plain text in `localStorage`. That is fine
for this frontend demo and must never be copied to a real backend.

## Environment variables

All optional — the defaults are mock mode, same-origin API.

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITE_API_BASE_URL` | empty | Backend base URL, e.g. `http://localhost:8080`. Empty means same-origin `/api/*`. |
| `VITE_USE_MOCK` | `true` | `true` uses the in-browser mock API, `false` calls your backend at the routes in [API.md](API.md). |
| `VITE_SIMULATE_API_ERROR` | `false` | Dev aid: forces read requests to fail so you can check error UI. |

`.env` and `.env.*.local` are git-ignored; only `.env.example` is committed.

## What each stage does

**Stage 2 — browse**

- Date strip for the next 10 days; picks the first date by default.
- Movies that have showtimes on the chosen date, with their showtimes.
- Genre filter (`All` + the genres your API returns).
- Movie details page: poster, title, genre, rating, runtime, description and the
  showtimes for the chosen date (deep link keeps the date in the query).

**Stage 3 — seats and booking**

- Every showtime links to `/showtimes/:id` with a seat map (rows A–D, 10 seats
  per row in the mock).
- Booked seats are disabled and cannot be selected; your own booked seats are
  marked separately.
- Up to 8 seats per booking, running total on the side.
- Reserving requires an account: guests see “Log in to reserve”, and their picks
  are kept through the login page.
- `SEATS_TAKEN` (someone booked first) shows a message and reloads the seat map;
  `SHOWTIME_PAST` blocks booking and cancelling; past showtimes show no seat
  picker.

**Stage 4 — my reservations**

- `/reservations` groups your bookings into **Upcoming**, **Cancelled** and
  **Past**, each with its own empty message.
- Cancel asks for an inline confirmation, and only confirmed, upcoming bookings
  can be cancelled. Cancelling keeps the record with a **Cancelled** status and
  frees its seats; cancelled bookings never count as seats sold or revenue.
- Cancel failures show an error and keep the booking listed.

**Stage 5 — accounts and roles**

- Sign up (`/signup`), log in (`/login`) and log out from the header.
- Field-level validation errors from the API are shown per field; duplicate
  email (`EMAIL_TAKEN`) and wrong credentials (`UNAUTHORIZED`) have clear
  messages.
- After logging in you are returned to the page you came from (`?redirect=`).
- `/reservations` requires an account and `/admin` requires the admin role;
  signed-out users are sent to the login page, and regular users see an
  “admins only” notice.

**Stage 6 — admin**

- `/admin` with tabs for **Movies**, **Showtimes**, **Reservations** and
  **Users** (the tab is kept in the URL).
- Movies: add, edit and delete (delete is refused while upcoming showtimes
  exist).
- Showtimes: add with hall-overlap protection (a showtime keeps its hall busy
  for its runtime plus 15 minutes of cleanup; `HALL_OVERLAP` is shown with the
  conflicting window) and delete (refused while bookings exist).
- Reservations: totals for reservations, seats sold and revenue, plus every
  booking with its customer.
- Users: promote a regular user, and ban, unban or remove an account (ban and
  remove ask for confirmation). A banned account cannot log in or book; if it is
  already signed in, its next request signs it out. Removing an account disables
  it and cancels its upcoming reservations while keeping past records.
- Main admin rules: the seeded admin is the main admin. Only it can withdraw
  admin access, and only it can ban or remove another admin. Nobody can ban,
  remove or demote the main admin or their own account, and buttons the current
  user is not allowed to use are hidden.

All screens include loading skeletons, empty states, error states with retry, a
dark theme, responsive layout and keyboard-accessible controls.

## Folder structure

```
frontend/
├── index.html
├── package.json
├── vite.config.js
├── .env.example
├── .gitignore
├── README.md
├── API.md                      # Stage 1: assumed backend contract
├── public/
│   └── favicon.svg
└── src/
    ├── main.jsx                # React entry, router, auth provider
    ├── App.jsx                 # layout + routes
    ├── api.js                  # every API call lives here
    ├── apiError.js             # shared ApiError
    ├── auth/
    │   ├── AuthProvider.jsx    # session context: user, login, signup, logout
    │   └── guards.jsx          # RequireAuth / RequireAdmin
    ├── data/
    │   ├── mockData.js         # base catalogue: movies, halls, seats, showtimes
    │   └── mockStore.js        # mock "backend": users, bookings, admin edits
    ├── components/
    │   ├── Header.jsx
    │   ├── DateStrip.jsx
    │   ├── GenreFilter.jsx
    │   ├── MovieCard.jsx
    │   ├── Poster.jsx
    │   ├── SeatMap.jsx
    │   ├── ShowtimeList.jsx
    │   ├── StatusMessage.jsx
    │   ├── TextField.jsx
    │   └── admin/
    │       ├── AdminMovies.jsx
    │       ├── AdminShowtimes.jsx
    │       ├── AdminReservations.jsx
    │       └── AdminUsers.jsx
    ├── pages/
    │   ├── MoviesPage.jsx
    │   ├── MovieDetailsPage.jsx
    │   ├── SeatSelectionPage.jsx
    │   ├── MyReservationsPage.jsx
    │   ├── LoginPage.jsx
    │   ├── SignupPage.jsx
    │   ├── AdminPage.jsx
    │   └── NotFoundPage.jsx
    ├── utils/
    │   └── format.js           # date/time/duration/price formatting
    └── styles/
        └── global.css
```

## Posters

Mock movies have no image files, so `Poster.jsx` draws a gradient placeholder
with the title initials, and falls back to it if an image fails to load. To use real
art, drop files in `frontend/public/posters/` and set `posterUrl` (e.g.
`/posters/dune-2.jpg`) on each movie — in `mockData.js` while on mock data, or in
your backend later.

## Swapping mock data for the real API

1. Implement the routes in [API.md](API.md).
2. Set `VITE_API_BASE_URL` to your backend.
3. Set `VITE_USE_MOCK=false`.

No component changes are needed: components only talk to `src/api.js`. In real
mode the JWT is stored under `reelhouse.token` and sent as
`Authorization: Bearer <token>`.

## Scope note

Work for this project lives only in `frontend/`. Nothing outside that folder is
created or edited, and there is no backend code here.
