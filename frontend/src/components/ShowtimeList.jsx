import { Link } from 'react-router-dom';
import { formatPrice, formatTime, isShowtimePast } from '../utils/format.js';

export default function ShowtimeList({ showtimes, emptyLabel = 'No showtimes on this date.' }) {
  if (!showtimes.length) {
    return <p className="muted">{emptyLabel}</p>;
  }

  return (
    <ul className="showtime-list">
      {showtimes.map((showtime) => {
        const past = isShowtimePast(showtime);
        const soldOut = showtime.seatsAvailable === 0;

        return (
          <li
            key={showtime.id}
            className={`showtime${past ? ' showtime--past' : ''}`}
          >
            <span className="showtime__time">{formatTime(showtime.startTime)}</span>
            <span className="showtime__hall">{showtime.hallName}</span>
            <span className="showtime__seats">
              {past
                ? 'Already started'
                : `${showtime.seatsAvailable} of ${showtime.seatsTotal} seats free`}
            </span>
            <span className="showtime__price">{formatPrice(showtime.price)}</span>

            {past ? (
              <span className="showtime__action muted">Started</span>
            ) : soldOut ? (
              <span className="showtime__action muted">Sold out</span>
            ) : (
              <Link
                className="button button--sm showtime__action"
                to={`/showtimes/${showtime.id}`}
                aria-label={`Choose seats for the ${formatTime(showtime.startTime)} showtime in ${showtime.hallName}`}
              >
                Choose seats
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
