// Base catalogue used by the mock API (src/data/mockStore.js layers users,
// reservations and admin edits on top of it).
// Everything here is deterministic, so reloads look the same.

// The seeded admin is the main admin: only it can manage other admins.
export const MAIN_ADMIN_EMAIL = 'admin@reelhouse.test';

export const HALLS = [
  { id: 'hall-1', name: 'Hall 1 · IMAX', seatsTotal: 40 },
  { id: 'hall-2', name: 'Hall 2', seatsTotal: 40 },
  { id: 'hall-3', name: 'Hall 3 · Dolby', seatsTotal: 40 },
];

export const TIME_SLOTS = ['12:00', '15:30', '18:45', '21:30'];

export const SEAT_ROWS = ['A', 'B', 'C', 'D'];
export const SEATS_PER_ROW = 10;
export const SEATS_TOTAL = SEAT_ROWS.length * SEATS_PER_ROW;

export const DAYS_OF_SHOWTIMES = 10;

export const GENRES = [
  'Action',
  'Animation',
  'Comedy',
  'Drama',
  'Horror',
  'Romance',
  'Sci-Fi',
  'Thriller',
];

export const BASE_MOVIES = [
  {
    id: 'mv-1',
    title: 'Dune: Part Two',
    genre: 'Sci-Fi',
    durationMinutes: 166,
    rating: 8.6,
    releaseYear: 2024,
    posterUrl: '',
    posterColors: ['#3a2a1c', '#c98b52'],
    description:
      'Paul Atreides joins the Fremen to strike back at the conspiracy that destroyed his family, caught between revenge and a war he can see coming.',
  },
  {
    id: 'mv-2',
    title: 'Oppenheimer',
    genre: 'Drama',
    durationMinutes: 180,
    rating: 8.4,
    releaseYear: 2023,
    posterUrl: '',
    posterColors: ['#2b1a14', '#c4552f'],
    description:
      'The physicist who built the bomb spends the rest of his life arguing about what he actually built.',
  },
  {
    id: 'mv-3',
    title: 'Mad Max: Fury Road',
    genre: 'Action',
    durationMinutes: 120,
    rating: 8.1,
    releaseYear: 2015,
    posterUrl: '',
    posterColors: ['#40210d', '#e0803a'],
    description:
      'A drifter and a runaway commander cross a desert wasteland in a chase that barely stops for breath.',
  },
  {
    id: 'mv-4',
    title: 'Spirited Away',
    genre: 'Animation',
    durationMinutes: 125,
    rating: 8.6,
    releaseYear: 2001,
    posterUrl: '',
    posterColors: ['#12303a', '#59b7a6'],
    description:
      'A girl wanders into a bathhouse for spirits and has to work there to get her parents back.',
  },
  {
    id: 'mv-5',
    title: 'The Grand Budapest Hotel',
    genre: 'Comedy',
    durationMinutes: 99,
    rating: 8.1,
    releaseYear: 2014,
    posterUrl: '',
    posterColors: ['#3a1420', '#d1607f'],
    description:
      'A legendary concierge and his lobby boy tumble through a stolen painting, a family fortune and a very pink hotel.',
  },
  {
    id: 'mv-6',
    title: 'Get Out',
    genre: 'Horror',
    durationMinutes: 104,
    rating: 7.8,
    releaseYear: 2017,
    posterUrl: '',
    posterColors: ['#1a1c26', '#6f7fa8'],
    description:
      'A weekend with the in-laws turns into something much stranger than awkward small talk.',
  },
  {
    id: 'mv-7',
    title: 'Parasite',
    genre: 'Thriller',
    durationMinutes: 132,
    rating: 8.5,
    releaseYear: 2019,
    posterUrl: '',
    posterColors: ['#1d2a20', '#7fae7a'],
    description:
      'One family talks its way into the household of another, and the arrangement holds right up until it does not.',
  },
  {
    id: 'mv-8',
    title: 'La La Land',
    genre: 'Romance',
    durationMinutes: 128,
    rating: 8.0,
    releaseYear: 2016,
    posterUrl: '',
    posterColors: ['#1b1f3a', '#7b8ad6'],
    description:
      'A pianist and an actor fall for each other in Los Angeles while their careers pull in different directions.',
  },
];

const ALL_SEAT_LABELS = SEAT_ROWS.flatMap((row) =>
  Array.from({ length: SEATS_PER_ROW }, (_, index) => `${row}${index + 1}`),
);

export function seatLabels() {
  return [...ALL_SEAT_LABELS];
}

export function priceForHall(hallId) {
  return hallId === 'hall-1' ? 15 : 12.5;
}

/* ---------- small deterministic helpers ---------- */

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function toISODate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function upcomingDates(count = DAYS_OF_SHOWTIMES) {
  const today = new Date();
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + index);
    return toISODate(date);
  });
}

// Seats blocked before anyone books anything. Reservations add to these.
export function baseBookedSeats(showtimeId) {
  const random = mulberry32(hashString(showtimeId));
  const pool = [...ALL_SEAT_LABELS];
  const bookedCount = 12 + Math.floor(random() * 20);

  for (let i = 0; i < bookedCount; i += 1) {
    const swapIndex = i + Math.floor(random() * (pool.length - i));
    [pool[i], pool[swapIndex]] = [pool[swapIndex], pool[i]];
  }

  return pool.slice(0, bookedCount).sort();
}

/* ---------- generated base showtimes ---------- */

function buildShowtimes() {
  const dates = upcomingDates();
  const showtimes = [];

  BASE_MOVIES.forEach((movie) => {
    dates.forEach((date) => {
      const random = mulberry32(hashString(`${movie.id}|${date}`));
      const wanted = 1 + Math.floor(random() * 3);
      const occupied = new Set();

      for (let i = 0; i < wanted; i += 1) {
        const startTime = TIME_SLOTS[Math.floor(random() * TIME_SLOTS.length)];
        const hall = HALLS[Math.floor(random() * HALLS.length)];
        const slotKey = `${hall.id}|${startTime}`;
        // One hall cannot run two showtimes at the same time.
        if (occupied.has(slotKey)) continue;
        occupied.add(slotKey);

        const id = `st-${movie.id.slice(3)}-${date.replace(/-/g, '')}-${hall.id.slice(5)}-${startTime.replace(':', '')}`;

        showtimes.push({
          id,
          movieId: movie.id,
          date,
          startTime,
          hallId: hall.id,
          price: priceForHall(hall.id),
        });
      }
    });
  });

  return showtimes.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.startTime.localeCompare(b.startTime) ||
      a.hallId.localeCompare(b.hallId),
  );
}

export const BASE_SHOWTIMES = buildShowtimes();
