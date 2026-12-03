import { Link } from 'react-router-dom';
import Poster from './Poster.jsx';
import { formatDuration, formatTime } from '../utils/format.js';

const MAX_TIMES_SHOWN = 3;

export default function MovieCard({ movie, date }) {
  const times = movie.showtimes.map((showtime) => showtime.startTime);
  const visibleTimes = times.slice(0, MAX_TIMES_SHOWN);
  const extraTimes = times.length - visibleTimes.length;
  const detailDate = date || movie.showtimes[0]?.date || '';

  return (
    <article className="movie-card">
      <Link className="movie-card__link" to={`/movies/${movie.id}?date=${detailDate}`}>
        <Poster
          src={movie.posterUrl}
          title={movie.title}
          colors={movie.posterColors}
          className="movie-card__poster"
        />

        <div className="movie-card__body">
          <h3 className="movie-card__title">{movie.title}</h3>

          <p className="movie-card__meta">
            <span className="badge">{movie.genre}</span>
            <span>{formatDuration(movie.durationMinutes)}</span>
            <span className="rating" aria-label={`Rated ${movie.rating} out of 10`}>
              ★ {movie.rating.toFixed(1)}
            </span>
          </p>

          <p className="movie-card__description">{movie.description}</p>

          <p className="movie-card__times">
            {visibleTimes.map((time) => (
              <span key={time} className="time-pill">
                {formatTime(time)}
              </span>
            ))}
            {extraTimes > 0 ? (
              <span className="time-pill time-pill--more">+{extraTimes}</span>
            ) : null}
          </p>
        </div>
      </Link>
    </article>
  );
}
