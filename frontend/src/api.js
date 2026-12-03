// Every network call in the app lives in this file.
// While the backend is being built it reads from src/data/mockStore.js instead.
// See API.md for the contract.

import { ApiError } from './apiError.js';
import * as store from './data/mockStore.js';

export { ApiError };

const RAW_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';
const BASE_URL = RAW_BASE_URL.replace(/\/+$/, '');

export const USING_MOCK_API = import.meta.env.VITE_USE_MOCK !== 'false';
const SIMULATE_API_ERROR = import.meta.env.VITE_SIMULATE_API_ERROR === 'true';

const MOCK_LATENCY_MS = 320;
const TOKEN_KEY = 'reelhouse.token';

// Pages subscribe so a banned or removed account is signed out on its next call.
const sessionListeners = new Set();

export function onSessionInvalid(handler) {
  sessionListeners.add(handler);
  return () => sessionListeners.delete(handler);
}

function notifySessionInvalid(error) {
  const blocked =
    error?.code === 'ACCOUNT_BANNED' || error?.code === 'ACCOUNT_DISABLED';
  if (!blocked) return;

  saveToken(null);
  sessionListeners.forEach((handler) => handler(error));
}

const NETWORK_MESSAGE =
  'Could not reach the server. Check your connection and try again.';
const GENERIC_MESSAGE = 'Something went wrong while loading this. Please try again.';

function readToken() {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function saveToken(token) {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage unavailable; the session still lives for this page view.
  }
}

function toQueryString(params) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    search.set(key, String(value));
  });
  const query = search.toString();
  return query ? `?${query}` : '';
}

async function request(path, { method = 'GET', body, signal } = {}) {
  let response;
  const token = readToken();

  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      signal,
      credentials: 'include',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError(NETWORK_MESSAGE, { code: 'NETWORK' });
  }

  if (response.status === 204) return null;

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const error = new ApiError(payload?.message || GENERIC_MESSAGE, {
      status: response.status,
      code: payload?.error || 'HTTP_ERROR',
      details: payload,
    });
    notifySessionInvalid(error);
    throw error;
  }

  return payload;
}

async function mock(resolve, signal, latency = MOCK_LATENCY_MS) {
  await new Promise((done) => setTimeout(done, latency));
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  if (SIMULATE_API_ERROR) {
    throw new ApiError(
      'The mock API is set to fail (VITE_SIMULATE_API_ERROR). Turn it off in .env.',
      { code: 'SIMULATED' },
    );
  }

  try {
    return resolve();
  } catch (error) {
    notifySessionInvalid(error);
    throw error;
  }
}

/* ---------- Stage 2: browse movies and showtimes ---------- */

export async function getDates({ signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.listDates(), signal);
  const payload = await request('/api/dates', { signal });
  return payload.data;
}

export async function getGenres({ signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.listGenres(), signal);
  const payload = await request('/api/genres', { signal });
  return payload.data;
}

export async function getMovies({ date, genre, signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.listMovies({ date, genre }), signal);
  const payload = await request(`/api/movies${toQueryString({ date, genre })}`, { signal });
  return payload.data;
}

export async function getMovie(movieId, { signal } = {}) {
  if (USING_MOCK_API) {
    return mock(() => {
      const movie = store.findMovie(movieId);
      if (!movie) {
        throw new ApiError('That movie was not found.', {
          status: 404,
          code: 'NOT_FOUND',
        });
      }
      return movie;
    }, signal);
  }

  const payload = await request(`/api/movies/${encodeURIComponent(movieId)}`, { signal });
  return payload.data;
}

export async function getShowtimes(movieId, date, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.listShowtimes(movieId, date), signal);

  const payload = await request(
    `/api/movies/${encodeURIComponent(movieId)}/showtimes${toQueryString({ date })}`,
    { signal },
  );
  return payload.data;
}

/* ---------- Stage 3: seats and booking ---------- */

export async function getShowtime(showtimeId, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.findShowtime(showtimeId), signal);

  const payload = await request(`/api/showtimes/${encodeURIComponent(showtimeId)}`, { signal });
  return payload.data;
}

export async function getSeats(showtimeId, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.listSeats(showtimeId), signal);

  const payload = await request(
    `/api/showtimes/${encodeURIComponent(showtimeId)}/seats`,
    { signal },
  );
  return payload.data;
}

export async function createReservation({ showtimeId, seats }, { signal } = {}) {
  if (USING_MOCK_API) {
    return mock(() => store.createReservation({ showtimeId, seats }), signal);
  }

  const payload = await request('/api/reservations', {
    method: 'POST',
    body: { showtimeId, seats },
    signal,
  });
  return payload.data;
}

/* ---------- Stage 4: my reservations ---------- */

export async function getMyReservations({ signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.listMyReservations(), signal);

  const payload = await request('/api/reservations/mine', { signal });
  return payload.data;
}

export async function cancelReservation(reservationId, { signal } = {}) {
  if (USING_MOCK_API) {
    return mock(() => store.cancelReservation(reservationId), signal);
  }

  await request(`/api/reservations/${encodeURIComponent(reservationId)}`, {
    method: 'DELETE',
    signal,
  });
  return null;
}

/* ---------- Stage 5: auth ---------- */

export async function getMe({ signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.getCurrentUser(), signal, 60);

  try {
    const payload = await request('/api/auth/me', { signal });
    return payload.data;
  } catch (error) {
    if (error.code === 'UNAUTHORIZED' || error.status === 401) return null;
    throw error;
  }
}

export async function signup({ name, email, password }, { signal } = {}) {
  if (USING_MOCK_API) {
    return mock(() => store.signup({ name, email, password }), signal);
  }

  const payload = await request('/api/auth/signup', {
    method: 'POST',
    body: { name, email, password },
    signal,
  });
  saveToken(payload.data?.token);
  return payload.data.user;
}

export async function login({ email, password }, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.login({ email, password }), signal);

  const payload = await request('/api/auth/login', {
    method: 'POST',
    body: { email, password },
    signal,
  });
  saveToken(payload.data?.token);
  return payload.data.user;
}

export async function logout({ signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.logout(), signal, 80);

  try {
    await request('/api/auth/logout', { method: 'POST', signal });
  } finally {
    saveToken(null);
  }
  return null;
}

/* ---------- Stage 6: admin ---------- */

export async function adminGetMovies({ signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.listAdminMovies(), signal);

  const payload = await request('/api/admin/movies', { signal });
  return payload.data;
}

export async function adminCreateMovie(movie, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.createAdminMovie(movie), signal);

  const payload = await request('/api/admin/movies', {
    method: 'POST',
    body: movie,
    signal,
  });
  return payload.data;
}

export async function adminUpdateMovie(movieId, movie, { signal } = {}) {
  if (USING_MOCK_API) {
    return mock(() => store.updateAdminMovie(movieId, movie), signal);
  }

  const payload = await request(`/api/admin/movies/${encodeURIComponent(movieId)}`, {
    method: 'PUT',
    body: movie,
    signal,
  });
  return payload.data;
}

export async function adminDeleteMovie(movieId, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.deleteAdminMovie(movieId), signal);

  await request(`/api/admin/movies/${encodeURIComponent(movieId)}`, {
    method: 'DELETE',
    signal,
  });
  return null;
}

export async function adminGetHalls({ signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.listHalls(), signal);

  const payload = await request('/api/admin/halls', { signal });
  return payload.data;
}

export async function adminGetShowtimes({ signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.listAdminShowtimes(), signal);

  const payload = await request('/api/admin/showtimes', { signal });
  return payload.data;
}

export async function adminCreateShowtime(showtime, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.createAdminShowtime(showtime), signal);

  const payload = await request('/api/admin/showtimes', {
    method: 'POST',
    body: showtime,
    signal,
  });
  return payload.data;
}

export async function adminDeleteShowtime(showtimeId, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.deleteAdminShowtime(showtimeId), signal);

  await request(`/api/admin/showtimes/${encodeURIComponent(showtimeId)}`, {
    method: 'DELETE',
    signal,
  });
  return null;
}

export async function adminGetReservations({ signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.listAdminReservations(), signal);

  const payload = await request('/api/admin/reservations', { signal });
  const report = await request('/api/admin/reports', { signal }).catch(() => null);

  return {
    reservations: payload.data,
    summary: {
      reservationCount: report?.data?.reservationCount ?? payload.data.length,
      seatsSold: report?.data?.seatsSold ?? 0,
      revenue: report?.data?.revenue ?? 0,
    },
  };
}

export async function adminGetUsers({ signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.listAdminUsers(), signal);

  const payload = await request('/api/admin/users', { signal });
  return payload.data;
}

export async function adminPromoteUser(userId, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.promoteAdminUser(userId), signal);

  const payload = await request(`/api/admin/users/${encodeURIComponent(userId)}/role`, {
    method: 'PATCH',
    body: { role: 'ADMIN' },
    signal,
  });
  return payload.data;
}

export async function adminDemoteUser(userId, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.demoteAdminUser(userId), signal);

  const payload = await request(`/api/admin/users/${encodeURIComponent(userId)}/role`, {
    method: 'PATCH',
    body: { role: 'USER' },
    signal,
  });
  return payload.data;
}

export async function adminBanUser(userId, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.banAdminUser(userId), signal);

  const payload = await request(`/api/admin/users/${encodeURIComponent(userId)}/ban`, {
    method: 'POST',
    signal,
  });
  return payload.data;
}

export async function adminUnbanUser(userId, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.unbanAdminUser(userId), signal);

  const payload = await request(`/api/admin/users/${encodeURIComponent(userId)}/ban`, {
    method: 'DELETE',
    signal,
  });
  return payload.data;
}

export async function adminRemoveUser(userId, { signal } = {}) {
  if (USING_MOCK_API) return mock(() => store.removeAdminUser(userId), signal);

  await request(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    signal,
  });
  return null;
}
