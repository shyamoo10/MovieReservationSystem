import { useEffect, useState } from 'react';
import {
  adminCreateMovie,
  adminDeleteMovie,
  adminGetMovies,
  adminUpdateMovie,
} from '../../api.js';
import StatusMessage from '../StatusMessage.jsx';
import TextField from '../TextField.jsx';
import { formatDuration } from '../../utils/format.js';

const GENRE_OPTIONS = [
  'Action',
  'Animation',
  'Comedy',
  'Drama',
  'Horror',
  'Romance',
  'Sci-Fi',
  'Thriller',
];

function emptyForm() {
  return {
    title: '',
    genre: 'Action',
    description: '',
    durationMinutes: 120,
    rating: 7.5,
    releaseYear: new Date().getFullYear(),
    posterUrl: '',
  };
}

export default function AdminMovies() {
  const [movies, setMovies] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [editing, setEditing] = useState(null); // null | 'new' | movie
  const [form, setForm] = useState(emptyForm);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setError(null);

    adminGetMovies({ signal: controller.signal })
      .then((list) => {
        if (controller.signal.aborted) return;
        setMovies(list);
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

  const startCreate = () => {
    setEditing('new');
    setForm(emptyForm());
    setFieldErrors({});
    setFormError(null);
  };

  const startEdit = (movie) => {
    setEditing(movie);
    setForm({
      title: movie.title,
      genre: movie.genre,
      description: movie.description,
      durationMinutes: movie.durationMinutes,
      rating: movie.rating,
      releaseYear: movie.releaseYear,
      posterUrl: movie.posterUrl ?? '',
    });
    setFieldErrors({});
    setFormError(null);
  };

  const closeForm = () => {
    setEditing(null);
    setFieldErrors({});
    setFormError(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});

    const payload = {
      title: form.title,
      genre: form.genre,
      description: form.description,
      posterUrl: form.posterUrl,
      durationMinutes: Number(form.durationMinutes),
      rating: Number(form.rating),
      releaseYear: Number(form.releaseYear),
    };

    try {
      if (editing === 'new') await adminCreateMovie(payload);
      else await adminUpdateMovie(editing.id, payload);

      closeForm();
      setNotice(editing === 'new' ? 'Movie added.' : 'Movie updated.');
      setReloadToken((token) => token + 1);
    } catch (saveError) {
      setFormError(saveError.message);
      setFieldErrors(saveError.details?.fields || {});
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (movieId) => {
    setDeletingId(movieId);
    setFormError(null);

    try {
      await adminDeleteMovie(movieId);
      setConfirmDeleteId(null);
      setNotice('Movie removed.');
      setReloadToken((token) => token + 1);
    } catch (deleteError) {
      setFormError(deleteError.message);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="admin-section">
      <div className="admin-section__head">
        <h2 className="panel__title">Movies</h2>
        {editing ? null : (
          <button type="button" className="button button--sm" onClick={startCreate}>
            Add movie
          </button>
        )}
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

      {editing ? (
        <form className="panel form" onSubmit={handleSubmit} noValidate>
          <div className="panel__head">
            <h3 className="panel__title">
              {editing === 'new' ? 'New movie' : `Edit ${editing.title}`}
            </h3>
            <button
              type="button"
              className="button button--secondary button--sm"
              onClick={closeForm}
            >
              Close
            </button>
          </div>

          <div className="form-grid">
            <TextField
              id="movie-title"
              label="Title"
              value={form.title}
              onChange={update('title')}
              error={fieldErrors.title}
              required
            />
            <TextField
              id="movie-genre"
              label="Genre"
              as="select"
              value={form.genre}
              onChange={update('genre')}
              error={fieldErrors.genre}
            >
              {GENRE_OPTIONS.map((genre) => (
                <option key={genre} value={genre}>
                  {genre}
                </option>
              ))}
            </TextField>
            <TextField
              id="movie-duration"
              label="Runtime (minutes)"
              type="number"
              min="30"
              max="400"
              step="1"
              value={form.durationMinutes}
              onChange={update('durationMinutes')}
              error={fieldErrors.durationMinutes}
              required
            />
            <TextField
              id="movie-rating"
              label="Rating (0–10)"
              type="number"
              min="0"
              max="10"
              step="0.1"
              value={form.rating}
              onChange={update('rating')}
              error={fieldErrors.rating}
              required
            />
            <TextField
              id="movie-year"
              label="Release year"
              type="number"
              min="1888"
              step="1"
              value={form.releaseYear}
              onChange={update('releaseYear')}
              error={fieldErrors.releaseYear}
              required
            />
            <TextField
              id="movie-poster"
              label="Poster URL (optional)"
              type="url"
              placeholder="https://… or /posters/name.jpg"
              value={form.posterUrl}
              onChange={update('posterUrl')}
              error={fieldErrors.posterUrl}
            />
          </div>

          <TextField
            id="movie-description"
            label="Description"
            as="textarea"
            rows="3"
            value={form.description}
            onChange={update('description')}
            error={fieldErrors.description}
            required
          />

          <button className="button" type="submit" disabled={saving}>
            {saving ? 'Saving…' : editing === 'new' ? 'Add movie' : 'Save changes'}
          </button>
        </form>
      ) : null}

      {status === 'loading' ? <p className="muted">Loading movies…</p> : null}

      {status === 'error' ? (
        <StatusMessage
          tone="error"
          title="Could not load the movies"
          actionLabel="Try again"
          onAction={() => setReloadToken((token) => token + 1)}
        >
          {error?.message}
        </StatusMessage>
      ) : null}

      {status === 'ready' ? (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Genre</th>
                <th scope="col">Runtime</th>
                <th scope="col">Rating</th>
                <th scope="col">Showtimes</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {movies.map((movie) => (
                <tr key={movie.id}>
                  <td>{movie.title}</td>
                  <td>{movie.genre}</td>
                  <td>{formatDuration(movie.durationMinutes)}</td>
                  <td>★ {Number(movie.rating).toFixed(1)}</td>
                  <td>
                    {movie.showtimeCount ?? 0}
                    {movie.futureShowtimeCount ? (
                      <span className="muted"> ({movie.futureShowtimeCount} upcoming)</span>
                    ) : null}
                  </td>
                  <td>
                    <span className="row-actions row-actions--end">
                      <button
                        type="button"
                        className="button button--secondary button--sm"
                        onClick={() => startEdit(movie)}
                      >
                        Edit
                      </button>
                      {confirmDeleteId === movie.id ? (
                        <>
                          <button
                            type="button"
                            className="button button--danger button--sm"
                            onClick={() => handleDelete(movie.id)}
                            disabled={deletingId === movie.id}
                          >
                            {deletingId === movie.id ? 'Deleting…' : 'Confirm'}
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
                            setConfirmDeleteId(movie.id);
                          }}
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
      ) : null}
    </div>
  );
}
