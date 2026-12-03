// Mock "backend" for every stage: catalogue, seat maps, bookings, accounts,
// roles and admin edits. State is kept in localStorage so it survives reloads.
// Only src/api.js talks to this module; components never import it directly.
//
// Mock-only: passwords are stored as-is on purpose. Never do this for real.

import {
  BASE_MOVIES,
  BASE_SHOWTIMES,
  GENRES,
  HALLS,
  MAIN_ADMIN_EMAIL,
  SEATS_PER_ROW,
  SEATS_TOTAL,
  SEAT_ROWS,
  baseBookedSeats,
  priceForHall,
  seatLabels,
} from './mockData.js';
import { ApiError } from '../apiError.js';

export const MAX_SEATS_PER_BOOKING = 8;
const CLEANUP_MINUTES = 15;

const STORAGE_KEY = 'reelhouse.mock.v1';

// Two actions can land in the same millisecond, so add a random suffix.
function nextId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const SEED_ADMIN = {
  id: 'u-1',
  name: 'Reelhouse Admin',
  email: MAIN_ADMIN_EMAIL,
  password: 'Admin12345!',
  role: 'ADMIN',
  isMainAdmin: true,
  banned: false,
  removed: false,
  createdAt: '2026-01-01T09:00:00.000Z',
};

const SEED_USER = {
  id: 'u-2',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  password: 'correct-horse-9',
  role: 'USER',
  isMainAdmin: false,
  banned: false,
  removed: false,
  createdAt: '2026-01-01T09:00:00.000Z',
};

const POSTER_PALETTE = [
  ['#3a2a1c', '#c98b52'],
  ['#12303a', '#59b7a6'],
  ['#3a1420', '#d1607f'],
  ['#1b1f3a', '#7b8ad6'],
  ['#40210d', '#e0803a'],
  ['#1d2a20', '#7fae7a'],
];

/* ---------- errors ---------- */

function notFound(message = 'That item was not found.') {
  return new ApiError(message, { status: 404, code: 'NOT_FOUND' });
}

function validation(fields, message = 'Check the highlighted fields.') {
  return new ApiError(message, { status: 400, code: 'VALIDATION', details: { fields } });
}

/* ---------- state ---------- */

function emptyState() {
  return {
    users: [{ ...SEED_ADMIN }, { ...SEED_USER }],
    sessionUserId: null,
    reservations: [],
    movieOverrides: {},
    hiddenMovieIds: [],
    customMovies: [],
    customShowtimes: [],
    hiddenShowtimeIds: [],
  };
}

let state = null;

function save() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be unavailable (private mode); the app still works in memory.
  }
}

function load() {
  if (state) return state;

  let stored = null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch {
    stored = null;
  }

  state = { ...emptyState(), ...(stored && typeof stored === 'object' ? stored : {}) };

  if (!Array.isArray(state.users)) state.users = [];
  if (!Array.isArray(state.reservations)) state.reservations = [];
  if (!Array.isArray(state.customMovies)) state.customMovies = [];
  if (!Array.isArray(state.customShowtimes)) state.customShowtimes = [];
  if (!Array.isArray(state.hiddenMovieIds)) state.hiddenMovieIds = [];
  if (!Array.isArray(state.hiddenShowtimeIds)) state.hiddenShowtimeIds = [];
  if (!state.movieOverrides || typeof state.movieOverrides !== 'object') {
    state.movieOverrides = {};
  }

  // Account flags were added later; old storage will not have them.
  state.users.forEach((user) => {
    if (typeof user.banned !== 'boolean') user.banned = false;
    if (typeof user.removed !== 'boolean') user.removed = false;
    // Exactly one main admin: the seeded account.
    user.isMainAdmin = String(user.email).toLowerCase() === MAIN_ADMIN_EMAIL;
  });

  // The seeded admin always exists, even in storage saved by an older build.
  if (!state.users.some((user) => user.email === SEED_ADMIN.email)) {
    state.users.unshift({ ...SEED_ADMIN });
  }
  if (!state.users.some((user) => user.email === SEED_USER.email)) {
    state.users.push({ ...SEED_USER });
  }

  save();
  return state;
}

/* ---------- catalogue ---------- */

function mergedMovies() {
  load();
  const overrides = state.movieOverrides;

  const base = BASE_MOVIES.filter((movie) => !state.hiddenMovieIds.includes(movie.id)).map(
    (movie) => ({ ...movie, ...(overrides[movie.id] || {}) }),
  );

  const custom = state.customMovies
    .filter((movie) => !state.hiddenMovieIds.includes(movie.id))
    .map((movie) => ({ ...movie, ...(overrides[movie.id] || {}) }));

  return [...base, ...custom];
}

function movieById(movieId) {
  return mergedMovies().find((movie) => movie.id === movieId) || null;
}

function allShowtimeRecords() {
  load();
  const movieIds = new Set(mergedMovies().map((movie) => movie.id));

  return [...BASE_SHOWTIMES, ...state.customShowtimes]
    .filter((showtime) => !state.hiddenShowtimeIds.includes(showtime.id))
    .filter((showtime) => movieIds.has(showtime.movieId))
    .map((showtime) => ({
      ...showtime,
      price: showtime.price ?? priceForHall(showtime.hallId),
    }));
}

function showtimeRecord(showtimeId) {
  return allShowtimeRecords().find((showtime) => showtime.id === showtimeId) || null;
}

function hallById(hallId) {
  return HALLS.find((hall) => hall.id === hallId) || HALLS[0];
}

function reservedSeatsFor(showtimeId, { userId = null } = {}) {
  return state.reservations
    .filter((reservation) => reservation.showtimeId === showtimeId)
    .filter((reservation) => reservation.status === 'CONFIRMED')
    .filter((reservation) => !userId || reservation.userId === userId)
    .flatMap((reservation) => reservation.seats);
}

function bookedSeatsFor(showtimeId) {
  load();
  return [...new Set([...baseBookedSeats(showtimeId), ...reservedSeatsFor(showtimeId)])].sort(
    compareSeatLabels,
  );
}

function decorateShowtime(record) {
  const hall = hallById(record.hallId);
  const seatsAvailable = Math.max(0, SEATS_TOTAL - bookedSeatsFor(record.id).length);

  return {
    id: record.id,
    movieId: record.movieId,
    date: record.date,
    startTime: record.startTime,
    hallId: record.hallId,
    hallName: hall.name,
    price: record.price,
    seatsTotal: SEATS_TOTAL,
    seatsAvailable,
  };
}

function compareSeatLabels(a, b) {
  const rowCompare = a.slice(0, 1).localeCompare(b.slice(0, 1));
  if (rowCompare !== 0) return rowCompare;
  return Number(a.slice(1)) - Number(b.slice(1));
}

function sortShowtimes(a, b) {
  return (
    a.date.localeCompare(b.date) ||
    a.startTime.localeCompare(b.startTime) ||
    a.hallId.localeCompare(b.hallId)
  );
}

/* ---------- date / time helpers ---------- */

function showtimeStart(showtime) {
  const [year, month, day] = showtime.date.split('-').map(Number);
  const [hours, minutes] = showtime.startTime.split(':').map(Number);
  return new Date(year, month - 1, day, hours, minutes);
}

function isShowtimePast(showtime) {
  return showtimeStart(showtime).getTime() <= Date.now();
}

function minutesOf(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function timeOf(minutes) {
  const hours = Math.floor(minutes / 60) % 24;
  const rest = minutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

function durationOf(movieId) {
  return movieById(movieId)?.durationMinutes || 120;
}

/* ---------- reads used by the browse pages ---------- */

export function listDates() {
  return [...new Set(allShowtimeRecords().map((showtime) => showtime.date))].sort();
}

export function listGenres() {
  return [...GENRES];
}

export function listMovies({ date, genre } = {}) {
  const showtimes = allShowtimeRecords();

  return mergedMovies()
    .filter((movie) => !genre || genre === 'All' || movie.genre === genre)
    .map((movie) => ({
      ...movie,
      showtimes: showtimes
        .filter((showtime) => showtime.movieId === movie.id)
        .filter((showtime) => !date || showtime.date === date)
        .sort(sortShowtimes)
        .map(decorateShowtime),
    }))
    .filter((movie) => movie.showtimes.length > 0);
}

export function findMovie(movieId) {
  return movieById(movieId);
}

export function listShowtimes(movieId, date) {
  return allShowtimeRecords()
    .filter((showtime) => showtime.movieId === movieId)
    .filter((showtime) => !date || showtime.date === date)
    .sort(sortShowtimes)
    .map(decorateShowtime);
}

export function findShowtime(showtimeId) {
  const record = showtimeRecord(showtimeId);
  if (!record) throw notFound('That showtime was not found.');
  const movie = movieById(record.movieId);

  return {
    ...decorateShowtime(record),
    movieTitle: movie?.title ?? 'Movie',
    posterUrl: movie?.posterUrl ?? '',
    posterColors: movie?.posterColors ?? [],
    durationMinutes: movie?.durationMinutes ?? 120,
  };
}

export function listSeats(showtimeId) {
  const showtime = findShowtime(showtimeId);
  const booked = new Set(bookedSeatsFor(showtimeId));
  const mine = new Set(
    reservedSeatsFor(showtimeId, { userId: load().sessionUserId }),
  );

  return {
    showtimeId,
    movieId: showtime.movieId,
    rows: [...SEAT_ROWS],
    seatsPerRow: SEATS_PER_ROW,
    price: showtime.price,
    seats: seatLabels().map((label) => ({
      label,
      status: mine.has(label) ? 'MINE' : booked.has(label) ? 'BOOKED' : 'AVAILABLE',
    })),
  };
}

/* ---------- accounts ---------- */

function publicUser(user) {
  if (!user) return null;
  const { password, ...rest } = user;
  return rest;
}

function findUserRecord(userId) {
  return load().users.find((user) => user.id === userId) || null;
}

export function getCurrentUser() {
  const current = load();
  const record = findUserRecord(current.sessionUserId);
  if (!record) return null;

  // A banned or removed account is signed out the next time it is checked.
  if (record.banned || record.removed) {
    current.sessionUserId = null;
    save();
    return null;
  }

  return publicUser(record);
}

function accountBlockedError(user) {
  return new ApiError(
    user.removed
      ? 'This account has been disabled. Contact the cinema for help.'
      : 'This account has been banned. Contact the cinema for help.',
    { status: 403, code: user.removed ? 'ACCOUNT_DISABLED' : 'ACCOUNT_BANNED' },
  );
}

function requireUser() {
  const current = load();
  const record = findUserRecord(current.sessionUserId);

  if (!record) {
    throw new ApiError('Log in to continue.', { status: 401, code: 'UNAUTHORIZED' });
  }

  // Already signed in, but banned or removed: sign them out on this action.
  if (record.banned || record.removed) {
    current.sessionUserId = null;
    save();
    throw accountBlockedError(record);
  }

  return publicUser(record);
}

function requireAdmin() {
  const user = requireUser();
  if (user.role !== 'ADMIN') {
    throw new ApiError('Admin pages are for admins only.', {
      status: 403,
      code: 'FORBIDDEN',
    });
  }
  return user;
}

export function signup({ name, email, password } = {}) {
  load();
  const fields = {};
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim();

  if (!cleanName) fields.name = 'Tell us your name.';
  if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) fields.email = 'Enter a valid email address.';
  if (String(password || '').length < 8) {
    fields.password = 'Use at least 8 characters.';
  }
  if (Object.keys(fields).length) throw validation(fields);

  if (state.users.some((user) => user.email.toLowerCase() === cleanEmail.toLowerCase())) {
    throw new ApiError('That email is already registered. Try logging in instead.', {
      status: 409,
      code: 'EMAIL_TAKEN',
    });
  }

  const user = {
    id: nextId('u'),
    name: cleanName,
    email: cleanEmail,
    password: String(password),
    role: 'USER',
    isMainAdmin: false,
    banned: false,
    removed: false,
    createdAt: new Date().toISOString(),
  };

  state.users.push(user);
  state.sessionUserId = user.id;
  save();
  return publicUser(user);
}

export function login({ email, password } = {}) {
  load();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const user = state.users.find((candidate) => candidate.email.toLowerCase() === cleanEmail);

  if (!user || user.password !== String(password || '')) {
    throw new ApiError('Email or password is incorrect.', {
      status: 401,
      code: 'UNAUTHORIZED',
    });
  }

  // Banned and removed accounts cannot log in.
  if (user.banned || user.removed) throw accountBlockedError(user);

  state.sessionUserId = user.id;
  save();
  return publicUser(user);
}

export function logout() {
  load();
  state.sessionUserId = null;
  save();
}

/* ---------- reservations ---------- */

function decorateReservation(reservation) {
  const showtime = showtimeRecord(reservation.showtimeId);
  const movie = movieById(reservation.movieId);
  const cancelled = reservation.status === 'CANCELLED';
  const past = !cancelled && showtime ? isShowtimePast(showtime) : false;
  const hall = showtime ? hallById(showtime.hallId) : null;

  return {
    id: reservation.id,
    showtimeId: reservation.showtimeId,
    movieId: reservation.movieId,
    movieTitle: movie?.title ?? reservation.movieTitle ?? 'Movie',
    posterUrl: movie?.posterUrl ?? '',
    posterColors: movie?.posterColors ?? [],
    date: showtime?.date ?? reservation.date ?? '',
    startTime: showtime?.startTime ?? reservation.startTime ?? '',
    hallName: hall?.name ?? reservation.hallName ?? '',
    seats: [...reservation.seats].sort(compareSeatLabels),
    totalPrice: reservation.totalPrice,
    status: cancelled ? 'CANCELLED' : past ? 'PAST' : 'CONFIRMED',
    createdAt: reservation.createdAt,
  };
}

export function createReservation({ showtimeId, seats } = {}) {
  const user = requireUser();
  const record = showtimeRecord(showtimeId);

  if (!record) throw notFound('That showtime was not found.');
  if (isShowtimePast(record)) {
    throw new ApiError('This showtime has already started.', {
      status: 409,
      code: 'SHOWTIME_PAST',
    });
  }

  const known = new Set(seatLabels());
  const wanted = [...new Set((seats || []).map((seat) => String(seat).toUpperCase()))];

  if (!wanted.length) {
    throw validation({ seats: 'Pick at least one seat.' }, 'Pick at least one seat.');
  }
  if (wanted.length > MAX_SEATS_PER_BOOKING) {
    throw validation(
      { seats: `Reserve at most ${MAX_SEATS_PER_BOOKING} seats at once.` },
      `You can reserve at most ${MAX_SEATS_PER_BOOKING} seats at once.`,
    );
  }
  if (wanted.some((seat) => !known.has(seat))) {
    throw validation({ seats: 'Those seats are not in this hall.' }, 'Those seats are not in this hall.');
  }

  const booked = new Set(bookedSeatsFor(showtimeId));
  const taken = wanted.filter((seat) => booked.has(seat)).sort(compareSeatLabels);
  if (taken.length) {
    throw new ApiError(
      taken.length === 1
        ? `Seat ${taken[0]} was just taken. Pick another seat.`
        : `Seats ${taken.join(', ')} were just taken. Pick other seats.`,
      { status: 409, code: 'SEATS_TAKEN', details: { takenSeats: taken } },
    );
  }

  const movie = movieById(record.movieId);
  const reservation = {
    id: nextId('rs'),
    userId: user.id,
    showtimeId,
    movieId: record.movieId,
    movieTitle: movie?.title ?? 'Movie',
    date: record.date,
    startTime: record.startTime,
    hallName: hallById(record.hallId).name,
    seats: wanted.sort(compareSeatLabels),
    totalPrice: Math.round(wanted.length * record.price * 100) / 100,
    status: 'CONFIRMED',
    createdAt: new Date().toISOString(),
  };

  state.reservations.push(reservation);
  save();
  return decorateReservation(reservation);
}

export function listMyReservations() {
  const user = requireUser();

  return state.reservations
    .filter((reservation) => reservation.userId === user.id)
    .map(decorateReservation)
    .sort((a, b) => {
      const aUpcoming = a.status === 'CONFIRMED';
      const bUpcoming = b.status === 'CONFIRMED';
      if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
      const aKey = `${a.date}T${a.startTime}`;
      const bKey = `${b.date}T${b.startTime}`;
      return aUpcoming ? aKey.localeCompare(bKey) : bKey.localeCompare(aKey);
    });
}

export function cancelReservation(reservationId) {
  const user = requireUser();
  const reservation = state.reservations.find((item) => item.id === reservationId);

  if (!reservation) throw notFound('That reservation was not found.');
  if (reservation.userId !== user.id) {
    throw new ApiError('You can only cancel your own reservations.', {
      status: 403,
      code: 'FORBIDDEN',
    });
  }

  const record = showtimeRecord(reservation.showtimeId);
  if (reservation.status === 'CONFIRMED' && record && isShowtimePast(record)) {
    throw new ApiError('This showtime has already started, so it cannot be cancelled.', {
      status: 409,
      code: 'SHOWTIME_PAST',
    });
  }

  reservation.status = 'CANCELLED';
  save();
  return decorateReservation(reservation);
}

/* ---------- admin ---------- */

function validateMovieInput(input, { movieId = null } = {}) {
  const fields = {};
  const title = String(input.title || '').trim();
  const description = String(input.description || '').trim();
  const genre = String(input.genre || '').trim();
  const posterUrl = String(input.posterUrl || '').trim();
  const durationMinutes = Number(input.durationMinutes);
  const rating = Number(input.rating);
  const releaseYear = Number(input.releaseYear);
  const currentYear = new Date().getFullYear();

  if (!title) fields.title = 'A title is required.';
  else if (title.length > 120) fields.title = 'Keep the title under 120 characters.';
  if (!description) fields.description = 'A short description is required.';
  if (!GENRES.includes(genre)) fields.genre = 'Pick one of the genres.';
  if (!Number.isInteger(durationMinutes) || durationMinutes < 30 || durationMinutes > 400) {
    fields.durationMinutes = 'Runtime must be a whole number from 30 to 400 minutes.';
  }
  if (Number.isNaN(rating) || rating < 0 || rating > 10) {
    fields.rating = 'Rating must be between 0 and 10.';
  }
  if (!Number.isInteger(releaseYear) || releaseYear < 1888 || releaseYear > currentYear + 2) {
    fields.releaseYear = `Release year must be between 1888 and ${currentYear + 2}.`;
  }
  if (posterUrl && !/^(https?:\/\/|\/)/.test(posterUrl)) {
    fields.posterUrl = 'Use an http(s) URL or a path that starts with /.';
  }
  if (movieId && !movieById(movieId)) {
    throw notFound('That movie was not found.');
  }
  if (Object.keys(fields).length) throw validation(fields);

  return {
    title,
    description,
    genre,
    posterUrl,
    durationMinutes,
    rating: Math.round(rating * 10) / 10,
    releaseYear,
  };
}

function colorsForTitle(title) {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  return [...POSTER_PALETTE[hash % POSTER_PALETTE.length]];
}

export function listAdminMovies() {
  requireAdmin();
  const records = allShowtimeRecords();

  return mergedMovies().map((movie) => {
    const showtimes = records.filter((showtime) => showtime.movieId === movie.id);
    return {
      ...movie,
      showtimeCount: showtimes.length,
      futureShowtimeCount: showtimes.filter((showtime) => !isShowtimePast(showtime)).length,
    };
  });
}

export function createAdminMovie(input = {}) {
  requireAdmin();
  const fields = validateMovieInput(input);
  const movie = {
    id: nextId('mv-c'),
    ...fields,
    posterColors: colorsForTitle(fields.title),
  };

  state.customMovies.push(movie);
  save();
  return movie;
}

export function updateAdminMovie(movieId, input = {}) {
  requireAdmin();
  const fields = validateMovieInput(input, { movieId });
  const existing = movieById(movieId);

  state.movieOverrides[movieId] = { ...(state.movieOverrides[movieId] || {}), ...fields };
  save();
  return { ...existing, ...fields };
}

export function deleteAdminMovie(movieId) {
  requireAdmin();
  const movie = movieById(movieId);
  if (!movie) throw notFound('That movie was not found.');

  const hasFutureShowtimes = allShowtimeRecords().some(
    (showtime) => showtime.movieId === movieId && !isShowtimePast(showtime),
  );
  if (hasFutureShowtimes) {
    throw new ApiError(
      'This movie still has upcoming showtimes. Delete those showtimes first.',
      { status: 409, code: 'CONFLICT' },
    );
  }

  if (!state.hiddenMovieIds.includes(movieId)) state.hiddenMovieIds.push(movieId);
  state.customMovies = state.customMovies.filter((candidate) => candidate.id !== movieId);
  allShowtimeRecords()
    .filter((showtime) => showtime.movieId === movieId)
    .forEach((showtime) => {
      if (!state.hiddenShowtimeIds.includes(showtime.id)) {
        state.hiddenShowtimeIds.push(showtime.id);
      }
    });
  save();
}

export function listHalls() {
  return HALLS.map((hall) => ({ ...hall, seatsTotal: SEATS_TOTAL }));
}

export function listAdminShowtimes() {
  requireAdmin();

  return allShowtimeRecords()
    .sort(sortShowtimes)
    .map((record) => {
      const movie = movieById(record.movieId);
      const booked = bookedSeatsFor(record.id).length;
      return {
        ...decorateShowtime(record),
        movieTitle: movie?.title ?? 'Movie',
        durationMinutes: movie?.durationMinutes ?? 120,
        isPast: isShowtimePast(record),
        seatsSold: booked,
        reservationCount: state.reservations.filter(
          (reservation) =>
            reservation.showtimeId === record.id && reservation.status === 'CONFIRMED',
        ).length,
      };
    });
}

export function createAdminShowtime(input = {}) {
  requireAdmin();
  const fields = {};
  const movieId = String(input.movieId || '');
  const hallId = String(input.hallId || '');
  const date = String(input.date || '');
  const startTime = String(input.startTime || '');

  const movie = movieById(movieId);
  if (!movie) fields.movieId = 'Pick a movie.';
  if (!HALLS.some((hall) => hall.id === hallId)) fields.hallId = 'Pick a hall.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fields.date = 'Pick a date.';
  if (!/^\d{2}:\d{2}$/.test(startTime)) fields.startTime = 'Pick a start time.';
  if (Object.keys(fields).length) throw validation(fields);

  const duration = movie.durationMinutes;
  const startMinutes = minutesOf(startTime);
  const endMinutes = startMinutes + duration + CLEANUP_MINUTES;

  const sameHall = allShowtimeRecords().filter(
    (showtime) => showtime.hallId === hallId && showtime.date === date,
  );

  for (const existing of sameHall) {
    const existingStart = minutesOf(existing.startTime);
    const existingEnd = existingStart + durationOf(existing.movieId) + CLEANUP_MINUTES;
    if (startMinutes < existingEnd && existingStart < endMinutes) {
      throw new ApiError(
        `${hallById(hallId).name} already has a showtime from ${existing.startTime} to ${timeOf(
          existingStart + durationOf(existing.movieId),
        )} on that day. Pick another time or hall.`,
        {
          status: 409,
          code: 'HALL_OVERLAP',
          details: { conflictShowtimeId: existing.id },
        },
      );
    }
  }

  const record = {
    id: nextId('st-c'),
    movieId,
    hallId,
    date,
    startTime,
    price: priceForHall(hallId),
  };

  state.customShowtimes.push(record);
  save();
  return decorateShowtime(record);
}

export function deleteAdminShowtime(showtimeId) {
  requireAdmin();
  const record = showtimeRecord(showtimeId);
  if (!record) throw notFound('That showtime was not found.');

  const bookings = state.reservations.filter(
    (reservation) =>
      reservation.showtimeId === showtimeId && reservation.status === 'CONFIRMED',
  ).length;
  if (bookings > 0) {
    throw new ApiError(
      'This showtime has reservations. Cancel them with the customer before deleting it.',
      { status: 409, code: 'CONFLICT' },
    );
  }

  if (isShowtimePast(record)) {
    throw new ApiError('This showtime is already in the past.', {
      status: 409,
      code: 'SHOWTIME_PAST',
    });
  }

  if (!state.hiddenShowtimeIds.includes(showtimeId)) {
    state.hiddenShowtimeIds.push(showtimeId);
  }
  state.customShowtimes = state.customShowtimes.filter((item) => item.id !== showtimeId);
  save();
}

export function listAdminReservations() {
  requireAdmin();

  const reservations = state.reservations
    .map((reservation) => ({
      ...decorateReservation(reservation),
      user: publicUser(findUserRecord(reservation.userId)) ?? {
        id: reservation.userId,
        name: 'Removed account',
        email: '—',
        role: 'USER',
      },
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const confirmed = state.reservations.filter(
    (reservation) => reservation.status === 'CONFIRMED',
  );

  return {
    reservations,
    summary: {
      reservationCount: confirmed.length,
      seatsSold: confirmed.reduce((total, reservation) => total + reservation.seats.length, 0),
      revenue:
        Math.round(
          confirmed.reduce((total, reservation) => total + reservation.totalPrice, 0) * 100,
        ) / 100,
    },
  };
}

export function listAdminUsers() {
  requireAdmin();

  return state.users
    .map((user) => ({
      ...publicUser(user),
      reservationCount: state.reservations.filter(
        (reservation) => reservation.userId === user.id && reservation.status === 'CONFIRMED',
      ).length,
    }))
    .sort(
      (a, b) =>
        Number(b.isMainAdmin) - Number(a.isMainAdmin) ||
        a.role.localeCompare(b.role) ||
        a.name.localeCompare(b.name),
    );
}

// Nobody may touch the main admin, their own account, or a removed account.
// Regular admins manage plain users; the main admin manages other admins too.
function requireManageableTarget(actor, userId, adminOnlyMessage) {
  const target = findUserRecord(userId);
  if (!target) throw notFound('That account was not found.');

  if (target.id === actor.id) {
    throw new ApiError('You cannot do that to your own account.', {
      status: 403,
      code: 'FORBIDDEN',
    });
  }
  if (target.isMainAdmin) {
    throw new ApiError('The main admin cannot be banned, removed or demoted.', {
      status: 403,
      code: 'FORBIDDEN',
    });
  }
  if (target.removed) {
    throw new ApiError('That account has been removed.', {
      status: 409,
      code: 'CONFLICT',
    });
  }
  if (target.role === 'ADMIN' && !actor.isMainAdmin) {
    throw new ApiError(adminOnlyMessage, { status: 403, code: 'FORBIDDEN' });
  }

  return target;
}

export function promoteAdminUser(userId) {
  requireAdmin();
  const user = findUserRecord(userId);
  if (!user) throw notFound('That account was not found.');

  if (user.role === 'ADMIN') {
    throw new ApiError('That account is already an admin.', {
      status: 409,
      code: 'CONFLICT',
    });
  }
  if (user.banned || user.removed) {
    throw new ApiError('Unban that account before promoting it.', {
      status: 409,
      code: 'CONFLICT',
    });
  }

  user.role = 'ADMIN';
  save();
  return publicUser(user);
}

export function demoteAdminUser(userId) {
  const actor = requireAdmin();
  const user = requireManageableTarget(
    actor,
    userId,
    'Only the main admin can withdraw admin access.',
  );

  if (user.role !== 'ADMIN') {
    throw new ApiError('That account is not an admin.', {
      status: 409,
      code: 'CONFLICT',
    });
  }

  user.role = 'USER';
  save();
  return publicUser(user);
}

export function banAdminUser(userId) {
  const actor = requireAdmin();
  const user = requireManageableTarget(
    actor,
    userId,
    'Only the main admin can ban another admin.',
  );

  if (user.banned) {
    throw new ApiError('That account is already banned.', {
      status: 409,
      code: 'CONFLICT',
    });
  }

  user.banned = true;
  save();
  return publicUser(user);
}

export function unbanAdminUser(userId) {
  const actor = requireAdmin();
  const user = requireManageableTarget(
    actor,
    userId,
    'Only the main admin can unban another admin.',
  );

  if (!user.banned) {
    throw new ApiError('That account is not banned.', {
      status: 409,
      code: 'CONFLICT',
    });
  }

  user.banned = false;
  save();
  return publicUser(user);
}

export function removeAdminUser(userId) {
  const actor = requireAdmin();
  const user = requireManageableTarget(
    actor,
    userId,
    'Only the main admin can remove another admin.',
  );

  // Disable the account, keep the record for reports.
  user.removed = true;
  user.banned = true;

  // Removing a user cancels their upcoming bookings; past ones stay.
  state.reservations.forEach((reservation) => {
    if (reservation.userId !== user.id) return;
    if (reservation.status !== 'CONFIRMED') return;
    const record = showtimeRecord(reservation.showtimeId);
    if (!record || isShowtimePast(record)) return;
    reservation.status = 'CANCELLED';
  });

  save();
  return publicUser(user);
}
