import { useEffect, useState } from 'react';
import { getDates, getGenres, getMovies } from '../api.js';
import DateStrip from '../components/DateStrip.jsx';
import GenreFilter, { ALL_GENRES } from '../components/GenreFilter.jsx';
import MovieCard from '../components/MovieCard.jsx';
import StatusMessage from '../components/StatusMessage.jsx';
import { formatLongDate } from '../utils/format.js';

const SKELETON_CARDS = [0, 1, 2, 3];

function CardSkeleton() {
  return (
    <div className="movie-card movie-card--skeleton" aria-hidden="true">
      <div className="skeleton skeleton--poster" />
      <div className="movie-card__body">
        <div className="skeleton skeleton--line skeleton--line-lg" />
        <div className="skeleton skeleton--line" />
        <div className="skeleton skeleton--line skeleton--line-sm" />
      </div>
    </div>
  );
}

export default function MoviesPage() {
  const [dates, setDates] = useState([]);
  const [genres, setGenres] = useState([]);
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedGenre, setSelectedGenre] = useState(ALL_GENRES);
  const [movies, setMovies] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  // Load the dates and genres once (again on retry).
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    (async () => {
      try {
        const [dateList, genreList] = await Promise.all([
          getDates({ signal: controller.signal }),
          getGenres({ signal: controller.signal }),
        ]);
        if (!active) return;
        setDates(dateList);
        setGenres(genreList);
        setSelectedDate((current) => current || dateList[0] || '');
      } catch (loadError) {
        if (!active || controller.signal.aborted) return;
        setError(loadError);
        setStatus('error');
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadToken]);

  // Load the movies for the chosen date and genre.
  useEffect(() => {
    if (!selectedDate) return undefined;

    const controller = new AbortController();
    setStatus('loading');
    setError(null);

    getMovies({ date: selectedDate, genre: selectedGenre, signal: controller.signal })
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
  }, [selectedDate, selectedGenre, reloadToken]);

  const retry = () => setReloadToken((token) => token + 1);
  const clearFilters = () => setSelectedGenre(ALL_GENRES);
  const isFiltering = selectedGenre !== ALL_GENRES;

  return (
    <div className="page">
      <section className="page-head">
        <p className="eyebrow">Now showing</p>
        <h1 className="page-title">Pick a day, a film and a showtime</h1>
        <p className="page-subtitle">
          {selectedDate
            ? `Screenings on ${formatLongDate(selectedDate)}.`
            : 'Loading the schedule…'}
        </p>
      </section>

      <section className="toolbar" aria-label="Browse filters">
        <DateStrip
          dates={dates}
          selectedDate={selectedDate}
          onSelect={setSelectedDate}
        />
        <GenreFilter
          genres={genres}
          selectedGenre={selectedGenre}
          onSelect={setSelectedGenre}
        />
      </section>

      <section aria-busy={status === 'loading'} aria-live="polite">
        <h2 className="visually-hidden">Movies</h2>

        {status === 'loading' ? (
          <>
            <p className="visually-hidden">Loading movies…</p>
            <div className="movie-grid">
              {SKELETON_CARDS.map((card) => (
                <CardSkeleton key={card} />
              ))}
            </div>
          </>
        ) : null}

        {status === 'error' ? (
          <StatusMessage
            tone="error"
            title="We could not load the movies"
            actionLabel="Try again"
            onAction={retry}
          >
            {error?.message}
          </StatusMessage>
        ) : null}

        {status === 'ready' && movies.length === 0 ? (
          <StatusMessage
            tone="empty"
            title="Nothing matches that filter"
            actionLabel={isFiltering ? 'Show all genres' : undefined}
            onAction={isFiltering ? clearFilters : undefined}
          >
            {isFiltering
              ? `No ${selectedGenre} titles have showtimes on this date. Try another genre or day.`
              : 'No movies have showtimes left on this date. Try another day.'}
          </StatusMessage>
        ) : null}

        {status === 'ready' && movies.length > 0 ? (
          <>
            <p className="result-count">
              {movies.length} {movies.length === 1 ? 'movie' : 'movies'}
              {isFiltering ? ` in ${selectedGenre}` : ''}
            </p>
            <div className="movie-grid">
              {movies.map((movie) => (
                <MovieCard key={movie.id} movie={movie} date={selectedDate} />
              ))}
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}
