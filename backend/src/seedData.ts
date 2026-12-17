// Seed catalogue. It matches the frontend mock data so both modes look alike.

export const SEED_GENRES = [
  'Action',
  'Animation',
  'Comedy',
  'Drama',
  'Horror',
  'Romance',
  'Sci-Fi',
  'Thriller',
] as const;

export interface SeedHall {
  name: string;
  rows: number;
  seatsPerRow: number;
}

export const SEED_HALLS: SeedHall[] = [
  { name: 'Hall 1 · IMAX', rows: 4, seatsPerRow: 10 },
  { name: 'Hall 2', rows: 4, seatsPerRow: 10 },
  { name: 'Hall 3 · Dolby', rows: 4, seatsPerRow: 10 },
];

export interface SeedMovie {
  title: string;
  genre: string;
  durationMinutes: number;
  rating: number;
  releaseYear: number;
  description: string;
}

export const SEED_MOVIES: SeedMovie[] = [
  {
    title: 'Dune: Part Two',
    genre: 'Sci-Fi',
    durationMinutes: 166,
    rating: 8.6,
    releaseYear: 2024,
    description:
      'Paul Atreides joins the Fremen to strike back at the conspiracy that destroyed his family, caught between revenge and a war he can see coming.',
  },
  {
    title: 'Oppenheimer',
    genre: 'Drama',
    durationMinutes: 180,
    rating: 8.4,
    releaseYear: 2023,
    description:
      'The physicist who built the bomb spends the rest of his life arguing about what he actually built.',
  },
  {
    title: 'Mad Max: Fury Road',
    genre: 'Action',
    durationMinutes: 120,
    rating: 8.1,
    releaseYear: 2015,
    description:
      'A drifter and a runaway commander cross a desert wasteland in a chase that barely stops for breath.',
  },
  {
    title: 'Spirited Away',
    genre: 'Animation',
    durationMinutes: 125,
    rating: 8.6,
    releaseYear: 2001,
    description:
      'A girl wanders into a bathhouse for spirits and has to work there to get her parents back.',
  },
  {
    title: 'The Grand Budapest Hotel',
    genre: 'Comedy',
    durationMinutes: 99,
    rating: 8.1,
    releaseYear: 2014,
    description:
      'A legendary concierge and his lobby boy tumble through a stolen painting, a family fortune and a very pink hotel.',
  },
  {
    title: 'Get Out',
    genre: 'Horror',
    durationMinutes: 104,
    rating: 7.8,
    releaseYear: 2017,
    description:
      'A weekend with the in-laws turns into something much stranger than awkward small talk.',
  },
  {
    title: 'Parasite',
    genre: 'Thriller',
    durationMinutes: 132,
    rating: 8.5,
    releaseYear: 2019,
    description:
      'One family talks its way into the household of another, and the arrangement holds right up until it does not.',
  },
  {
    title: 'La La Land',
    genre: 'Romance',
    durationMinutes: 128,
    rating: 8.0,
    releaseYear: 2016,
    description:
      'A pianist and an actor fall for each other in Los Angeles while their careers pull in different directions.',
  },
];

export const TIME_SLOTS = ['12:00', '15:30', '18:45', '21:30'] as const;

/** How many days of showtimes the seed creates, starting today. */
export const SHOWTIME_DAYS = 10;

/* ---------- deterministic helpers (same idea as the frontend mock) ---------- */

export function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Calendar dates from today (local time) for `count` days. */
export function upcomingDates(count: number, today = new Date()): string[] {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + index);
    return toISODate(date);
  });
}
