import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { getDates, getMovie, getShowtimes } from '../api.js';
import DateStrip from '../components/DateStrip.jsx';
import Poster from '../components/Poster.jsx';
import ShowtimeList from '../components/ShowtimeList.jsx';
import StatusMessage from '../components/StatusMessage.jsx';
import { formatDuration, formatLongDate } from '../utils/format.js';

export default function MovieDetailsPage() {
  const { movieId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const dateFromUrl = searchParams.get('date') || '';

  const [dates, setDates] = useState([]);
  const [movie, setMovie] = useState(null);
  const [showtimes, setShowtimes] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const selectedDate = dateFromUrl;

  // Dates: default to the first one when the URL has no (or a stale) date.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    getDates({ signal: controller.signal })
      .then((dateList) => {
        if (!active) return;
        setDates(dateList);
        if (!dateFromUrl && dateList.length) {
          setSearchParams({ date: dateList[0] }, { replace: true });
        }
      })
      .catch(() => {
        if (!active) return;
        // Dates failing is not fatal here; the movie request reports errors.
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [dateFromUrl, setSearchParams]);

  // Movie + its showtimes for the selected date.
  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setError(null);

    Promise.all([
      getMovie(movieId, { signal: controller.signal }),
      selectedDate
        ? getShowtimes(movieId, selectedDate, { signal: controller.signal })
        : Promise.resolve([]),
    ])
      .then(([movieData, showtimeList]) => {
        if (controller.signal.aborted) return;
        setMovie(movieData);
        setShowtimes(showtimeList);
        setStatus('ready');
      })
      .catch((loadError) => {
        if (controller.signal.aborted || loadError.name === 'AbortError') return;
        setError(loadError);
        setStatus('error');
      });

    return () => controller.abort();
  }, [movieId, selectedDate, reloadToken]);

  const selectDate = (date) => {
    setSearchParams({ date }, { replace: true });
  };

  const retry = () => setReloadToken((token) => token + 1);

  if (status === 'loading') {
    return (
      <div className="page">
        <Link className="back-link" to="/">
          ← All movies
        </Link>
        <div className="details" aria-busy="true">
          <div className="skeleton skeleton--poster details__poster" />
          <div className="details__info">
            <div className="skeleton skeleton--line skeleton--line-lg" />
            <div className="skeleton skeleton--line" />
            <div className="skeleton skeleton--line skeleton--line-sm" />
          </div>
        </div>
        <p className="visually-hidden">Loading movie details…</p>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="page">
        <Link className="back-link" to="/">
          ← All movies
        </Link>
        <StatusMessage
          tone="error"
          title="We could not load this movie"
          actionLabel="Try again"
          onAction={retry}
        >
          {error?.message}
        </StatusMessage>
      </div>
    );
  }

  return (
    <div className="page">
      <Link className="back-link" to={`/?date=${selectedDate}`}>
        ← All movies
      </Link>

      <article className="details">
        <Poster
          src={movie.posterUrl}
          title={movie.title}
          colors={movie.posterColors}
          className="details__poster"
        />

        <div className="details__info">
          <h1 className="details__title">{movie.title}</h1>

          <p className="details__meta">
            <span className="badge">{movie.genre}</span>
            <span>{movie.releaseYear}</span>
            <span>{formatDuration(movie.durationMinutes)}</span>
            <span className="rating" aria-label={`Rated ${movie.rating} out of 10`}>
              ★ {movie.rating.toFixed(1)}
            </span>
          </p>

          <p className="details__description">{movie.description}</p>
        </div>
      </article>

      <section className="panel" aria-labelledby="showtimes-heading">
        <div className="panel__head">
          <h2 id="showtimes-heading" className="panel__title">
            Showtimes
          </h2>
          <p className="panel__hint">
            {selectedDate ? formatLongDate(selectedDate) : 'Choose a date'}
          </p>
        </div>

        <DateStrip dates={dates} selectedDate={selectedDate} onSelect={selectDate} />

        <ShowtimeList
          showtimes={showtimes}
          emptyLabel="No showtimes for this movie on that date. Try another day."
        />

        <p className="panel__note">
          Choose a showtime to pick seats. Booked seats cannot be selected.
        </p>
      </section>
    </div>
  );
}
