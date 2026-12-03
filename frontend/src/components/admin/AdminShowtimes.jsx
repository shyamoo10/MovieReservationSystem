import { useEffect, useState } from 'react';
import {
  adminCreateShowtime,
  adminDeleteShowtime,
  adminGetHalls,
  adminGetMovies,
  adminGetShowtimes,
} from '../../api.js';
import StatusMessage from '../StatusMessage.jsx';
import TextField from '../TextField.jsx';
import { formatLongDate, formatTime } from '../../utils/format.js';

function todayISO() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate(),
  ).padStart(2, '0')}`;
}

export default function AdminShowtimes() {
  const [showtimes, setShowtimes] = useState([]);
  const [movies, setMovies] = useState([]);
  const [halls, setHalls] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [form, setForm] = useState({
    movieId: '',
    hallId: '',
    date: todayISO(),
    startTime: '18:00',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setError(null);

    Promise.all([
      adminGetShowtimes({ signal: controller.signal }),
      adminGetMovies({ signal: controller.signal }),
      adminGetHalls({ signal: controller.signal }),
    ])
      .then(([showtimeList, movieList, hallList]) => {
        if (controller.signal.aborted) return;
        setShowtimes(showtimeList);
        setMovies(movieList);
        setHalls(hallList);
        setForm((current) => ({
          ...current,
          movieId: current.movieId || movieList[0]?.id || '',
          hallId: current.hallId || hallList[0]?.id || '',
        }));
        setStatus('ready');
      })
      .catch((loadError) => {
        if (controller.signal.aborted || loadError.name === 'AbortError') return;
        setError(loadError);
        setStatus('error');
      });

    return () => controller.abort();
  }, [reloadToken]);

  const update = (key) => (event) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    setNotice('');

    try {
      await adminCreateShowtime(form);
      setNotice('Showtime added.');
      setFieldErrors({});
      setReloadToken((token) => token + 1);
    } catch (saveError) {
      setFormError(saveError.message);
      setFieldErrors(saveError.details?.fields || {});
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (showtimeId) => {
    setDeletingId(showtimeId);
    setFormError(null);

    try {
      await adminDeleteShowtime(showtimeId);
      setConfirmDeleteId(null);
      setNotice('Showtime removed.');
      setReloadToken((token) => token + 1);
    } catch (deleteError) {
      setFormError(deleteError.message);
    } finally {
      setDeletingId(null);
    }
  };

  const upcoming = showtimes.filter((showtime) => !showtime.isPast);
  const past = showtimes.filter((showtime) => showtime.isPast);

  return (
    <div className="admin-section">
      <div className="admin-section__head">
        <h2 className="panel__title">Showtimes</h2>
      </div>

      {notice ? (
        <p className="inline-note inline-note--success" role="status">
          {notice}
        </p>
      ) : null}

      {formError ? (
        <p className="inline-note inline-note--error" role="alert">
          {formError}
        </p>
      ) : null}

      <form className="panel form" onSubmit={handleSubmit} noValidate>
        <h3 className="panel__title">Add a showtime</h3>

        <div className="form-grid">
          <TextField
            id="showtime-movie"
            label="Movie"
            as="select"
            value={form.movieId}
            onChange={update('movieId')}
            error={fieldErrors.movieId}
          >
            {movies.map((movie) => (
              <option key={movie.id} value={movie.id}>
                {movie.title}
              </option>
            ))}
          </TextField>

          <TextField
            id="showtime-hall"
            label="Hall"
            as="select"
            value={form.hallId}
            onChange={update('hallId')}
            error={fieldErrors.hallId}
          >
            {halls.map((hall) => (
              <option key={hall.id} value={hall.id}>
                {hall.name}
              </option>
            ))}
          </TextField>

          <TextField
            id="showtime-date"
            label="Date"
            type="date"
            min={todayISO()}
            value={form.date}
            onChange={update('date')}
            error={fieldErrors.date}
            required
          />

          <TextField
            id="showtime-start"
            label="Start time"
            type="time"
            step="900"
            value={form.startTime}
            onChange={update('startTime')}
            error={fieldErrors.startTime}
            hint="A showtime keeps its hall busy for its runtime plus 15 minutes of cleanup."
            required
          />
        </div>

        <button className="button" type="submit" disabled={saving}>
          {saving ? 'Adding…' : 'Add showtime'}
        </button>
      </form>

      {status === 'loading' ? <p className="muted">Loading showtimes…</p> : null}

      {status === 'error' ? (
        <StatusMessage
          tone="error"
          title="Could not load the showtimes"
          actionLabel="Try again"
          onAction={() => setReloadToken((token) => token + 1)}
        >
          {error?.message}
        </StatusMessage>
      ) : null}

      {status === 'ready' ? (
        <>
          <h3 className="admin-section__subtitle">
            Upcoming <span className="muted">({upcoming.length})</span>
          </h3>

          {upcoming.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Movie</th>
                    <th scope="col">Date</th>
                    <th scope="col">Time</th>
                    <th scope="col">Hall</th>
                    <th scope="col">Seats sold</th>
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {upcoming.map((showtime) => (
                    <tr key={showtime.id}>
                      <td>{showtime.movieTitle}</td>
                      <td>{formatLongDate(showtime.date)}</td>
                      <td>{formatTime(showtime.startTime)}</td>
                      <td>{showtime.hallName}</td>
                      <td>
                        {showtime.seatsSold} / {showtime.seatsTotal}
                      </td>
                      <td>
                        <span className="row-actions row-actions--end">
                          {confirmDeleteId === showtime.id ? (
                            <>
                              <button
                                type="button"
                                className="button button--danger button--sm"
                                onClick={() => handleDelete(showtime.id)}
                                disabled={deletingId === showtime.id}
                              >
                                {deletingId === showtime.id ? 'Deleting…' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                className="button button--secondary button--sm"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Keep
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="button button--danger button--sm"
                              onClick={() => {
                                setFormError(null);
                                setConfirmDeleteId(showtime.id);
                              }}
                              disabled={showtime.reservationCount > 0}
                              title={
                                showtime.reservationCount > 0
                                  ? 'This showtime has reservations.'
                                  : undefined
                              }
                            >
                              Delete
                            </button>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">No upcoming showtimes. Add one above.</p>
          )}

          {past.length ? (
            <>
              <h3 className="admin-section__subtitle">
                Past <span className="muted">({past.length})</span>
              </h3>
              <p className="muted">
                Past showtimes are kept for reports and cannot be deleted.
              </p>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
