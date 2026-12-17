# Movie Reservation System

A small cinema booking app, built for the roadmap.sh **Movie Reservation System**
project.

- [`frontend/`](frontend) — React + Vite single-page app (works with mock data
  or the real API). See [`frontend/README.md`](frontend/README.md).
- [`backend/`](backend) — REST API: Node.js + TypeScript + PostgreSQL + JWT.
  See [`backend/README.md`](backend/README.md).

## Features

- Browse movies by date and genre, see showtimes per movie.
- Pick seats on a seat map; the server never allows double booking.
- Sign up, sign in, see your reservations, cancel upcoming ones.
- Admins manage movies, showtimes, all reservations, user accounts and reports
  (sales, occupancy, revenue per movie and per day).

## Quick start (API + database with Docker Compose)

You need Docker with the Compose plugin.

```bash
cp .env.example .env      # fill in the empty values (passwords, JWT secret, admin)
docker compose up --build
```

Then open:

- API: <http://localhost:4000>
- Interactive API docs: <http://localhost:4000/docs>

To run the frontend against this API, see [`frontend/README.md`](frontend/README.md).

Without Docker, follow the local steps in [`backend/README.md`](backend/README.md)
(`npm ci`, `npm run migrate`, `npm run seed`, `npm run dev`).
