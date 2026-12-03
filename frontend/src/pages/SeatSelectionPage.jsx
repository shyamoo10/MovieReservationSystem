import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { createReservation, getSeats, getShowtime } from '../api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import SeatMap from '../components/SeatMap.jsx';
import StatusMessage from '../components/StatusMessage.jsx';
import {
  formatDuration,
  formatLongDate,
  formatPrice,
  formatTime,
  isShowtimePast,
} from '../utils/format.js';

const MAX_SEATS_PER_BOOKING = 8;

function compareSeatLabels(a, b) {
  const rowCompare = a.slice(0, 1).localeCompare(b.slice(0, 1));
  if (rowCompare !== 0) return rowCompare;
  return Number(a.slice(1)) - Number(b.slice(1));
}

export default function SeatSelectionPage() {
  const { showtimeId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [showtime, setShowtime] = useState(null);
  const [seatMap, setSeatMap] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [selectedSeats, setSelectedSeats] = useState([]);
  const [selectionNote, setSelectionNote] = useState('');
  const [bookingError, setBookingError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [reservation, setReservation] = useState(null);

  const loginHref = `/login?redirect=${encodeURIComponent(location.pathname)}`;

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setError(null);

    Promise.all([
      getShowtime(showtimeId, { signal: controller.signal }),
      getSeats(showtimeId, { signal: controller.signal }),
    ])
      .then(([showtimeData, seatData]) => {
        if (controller.signal.aborted) return;
        setShowtime(showtimeData);
        setSeatMap(seatData);
        // Keep only picks that are still free after a refresh.
        setSelectedSeats((current) =>
          current.filter(
            (label) =>
              seatData.seats.find((seat) => seat.label === label)?.status === 'AVAILABLE',
          ),
        );
        setStatus('ready');
      })
      .catch((loadError) => {
        if (controller.signal.aborted || loadError.name === 'AbortError') return;
        setError(loadError);
        setStatus('error');
      });

    return () => controller.abort();
  }, [showtimeId, reloadToken]);

  const past = showtime ? isShowtimePast(showtime) : false;

  const toggleSeat = (label) => {
    setBookingError(null);
    setSelectionNote('');

    if (selectedSeats.includes(label)) {
      setSelectedSeats(selectedSeats.filter((seat) => seat !== label));
      return;
    }

    if (selectedSeats.length >= MAX_SEATS_PER_BOOKING) {
      setSelectionNote(
        `You can reserve at most ${MAX_SEATS_PER_BOOKING} seats in one booking.`,
      );
      return;
    }

    setSelectedSeats([...selectedSeats, label].sort(compareSeatLabels));
  };

  const handleReserve = async () => {
    setSubmitting(true);
    setBookingError(null);

    try {
      const created = await createReservation({ showtimeId, seats: selectedSeats });
      setReservation(created);
      setSelectedSeats([]);
      setReloadToken((token) => token + 1);
    } catch (submitError) {
      if (submitError.code === 'UNAUTHORIZED') {
        navigate(loginHref);
        return;
      }
      if (submitError.code === 'SEATS_TAKEN') {
        setSelectedSeats([]);
        setBookingError(`${submitError.message} The seat map has been refreshed.`);
        setReloadToken((token) => token + 1);
        return;
      }
      setBookingError(submitError.message);
      if (submitError.code === 'SHOWTIME_PAST') setReloadToken((token) => token + 1);
    } finally {
      setSubmitting(false);
    }
  };

  if (status === 'loading') {
    return (
      <div className="page">
        <Link className="back-link" to="/">
          ← All movies
        </Link>
        <div className="booking-skeleton" aria-busy="true">
          <div className="skeleton skeleton--line skeleton--line-lg" />
          <div className="skeleton skeleton--line skeleton--line-sm" />
          <div className="skeleton skeleton--map" />
        </div>
        <p className="visually-hidden">Loading seats…</p>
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
          title="We could not load this showtime"
          actionLabel="Try again"
          onAction={() => setReloadToken((token) => token + 1)}
        >
          {error?.message}
        </StatusMessage>
      </div>
    );
  }

  if (reservation) {
    return (
      <div className="page">
        <section className="panel booking-success" role="status">
          <p className="eyebrow">Booking confirmed</p>
          <h1 className="page-title">{reservation.movieTitle}</h1>
          <p className="page-subtitle">
            {formatLongDate(reservation.date)} · {formatTime(reservation.startTime)} ·{' '}
            {reservation.hallName}
          </p>

          <dl className="summary-list">
            <div>
              <dt>Seats</dt>
              <dd>{reservation.seats.join(', ')}</dd>
            </div>
            <div>
              <dt>Total</dt>
              <dd>{formatPrice(reservation.totalPrice)}</dd>
            </div>
            <div>
              <dt>Reservation</dt>
              <dd>
                <code>{reservation.id}</code>
              </dd>
            </div>
          </dl>

          <div className="row-actions">
            <Link className="button" to="/reservations">
              My reservations
            </Link>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => setReservation(null)}
            >
              Book more seats
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      <Link className="back-link" to={`/movies/${showtime.movieId}?date=${showtime.date}`}>
        ← Back to showtimes
      </Link>

      <section className="page-head">
        <p className="eyebrow">Choose your seats</p>
        <h1 className="page-title">{showtime.movieTitle}</h1>
        <p className="page-subtitle">
          {formatLongDate(showtime.date)} · {formatTime(showtime.startTime)} ·{' '}
          {showtime.hallName} · {formatDuration(showtime.durationMinutes)}
        </p>
      </section>

      {past ? (
        <StatusMessage tone="empty" title="This showtime has already started">
          Pick a later showtime to choose seats.
        </StatusMessage>
      ) : null}

      {bookingError ? (
        <p className="inline-note inline-note--error" role="alert">
          {bookingError}
        </p>
      ) : null}

      <div className="booking-layout">
        <section className="panel booking-stage" aria-labelledby="seat-map-heading">
          <div className="panel__head">
            <h2 className="panel__title" id="seat-map-heading">
              Seat map
            </h2>
            <p className="panel__hint">{formatPrice(seatMap.price)} per seat</p>
          </div>

          <SeatMap
            rows={seatMap.rows}
            seatsPerRow={seatMap.seatsPerRow}
            seats={seatMap.seats}
            selectedSeats={selectedSeats}
            onToggle={toggleSeat}
            disabled={past}
          />

          <p className="panel__note">
            Booked seats cannot be selected. Up to {MAX_SEATS_PER_BOOKING} seats per
            booking. Seats are only held once you reserve them.
          </p>
        </section>

        <aside className="panel booking-summary" aria-labelledby="summary-heading">
          <div className="panel__head">
            <h2 className="panel__title" id="summary-heading">
              Your booking
            </h2>
          </div>

          {selectedSeats.length ? (
            <>
              <p className="booking-summary__seats">{selectedSeats.join(', ')}</p>
              <dl className="summary-list">
                <div>
                  <dt>Seats</dt>
                  <dd>
                    {selectedSeats.length} × {formatPrice(seatMap.price)}
                  </dd>
                </div>
                <div>
                  <dt>Total</dt>
                  <dd className="booking-summary__total">
                    {formatPrice(selectedSeats.length * seatMap.price)}
                  </dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="muted">Tap an available seat on the map to start.</p>
          )}

          {selectionNote ? (
            <p className="inline-note inline-note--warn" role="status">
              {selectionNote}
            </p>
          ) : null}

          {user ? (
            <button
              type="button"
              className="button"
              onClick={handleReserve}
              disabled={!selectedSeats.length || submitting || past}
            >
              {submitting
                ? 'Reserving…'
                : selectedSeats.length
                  ? `Reserve ${selectedSeats.length} seat${selectedSeats.length === 1 ? '' : 's'}`
                  : 'Reserve seats'}
            </button>
          ) : past ? null : (
            <>
              <Link className="button" to={loginHref}>
                Log in to reserve
              </Link>
              <p className="booking-summary__hint">
                Log in or sign up first; your picks are kept while you do.
              </p>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
