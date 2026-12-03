import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { cancelReservation, getMyReservations } from '../api.js';
import Poster from '../components/Poster.jsx';
import StatusMessage from '../components/StatusMessage.jsx';
import {
  formatDateTime,
  formatLongDate,
  formatPrice,
  formatTime,
} from '../utils/format.js';

const STATUS_LABELS = {
  CONFIRMED: 'Confirmed',
  PAST: 'Past',
  CANCELLED: 'Cancelled',
};

const SECTIONS = [
  {
    id: 'upcoming',
    label: 'Upcoming',
    status: 'CONFIRMED',
    emptyTitle: 'No upcoming bookings',
    emptyText:
      'Pick a movie and a showtime, then reserve seats — upcoming bookings show up here.',
  },
  {
    id: 'cancelled',
    label: 'Cancelled',
    status: 'CANCELLED',
    emptyTitle: 'No cancelled bookings',
    emptyText: 'Cancelling an upcoming booking keeps the record here and frees its seats.',
  },
  {
    id: 'past',
    label: 'Past',
    status: 'PAST',
    emptyTitle: 'No past bookings',
    emptyText: 'Bookings move here once their showtime has started.',
  },
];

export default function MyReservationsPage() {
  const [reservations, setReservations] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [confirmId, setConfirmId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);
  const [cancelError, setCancelError] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setError(null);

    getMyReservations({ signal: controller.signal })
      .then((list) => {
        if (controller.signal.aborted) return;
        setReservations(list);
        setStatus('ready');
      })
      .catch((loadError) => {
        if (controller.signal.aborted || loadError.name === 'AbortError') return;
        setError(loadError);
        setStatus('error');
      });

    return () => controller.abort();
  }, [reloadToken]);

  const handleCancel = async (reservationId) => {
    setCancellingId(reservationId);
    setCancelError(null);

    try {
      await cancelReservation(reservationId);
      setConfirmId(null);
      setReloadToken((token) => token + 1);
    } catch (cancelErrorValue) {
      setCancelError(cancelErrorValue.message);
    } finally {
      setCancellingId(null);
    }
  };

  const retry = () => setReloadToken((token) => token + 1);

  const renderCard = (reservation) => {
    const canCancel = reservation.status === 'CONFIRMED';
    const confirming = confirmId === reservation.id;
    const cancelling = cancellingId === reservation.id;

    return (
      <li key={reservation.id} className="reservation-card">
        <Poster
          src={reservation.posterUrl}
          title={reservation.movieTitle}
          colors={reservation.posterColors}
          className="reservation-card__poster"
        />

        <div className="reservation-card__body">
          <div className="reservation-card__title-row">
            <h3 className="reservation-card__title">{reservation.movieTitle}</h3>
            <span className={`status-badge status-badge--${reservation.status.toLowerCase()}`}>
              {STATUS_LABELS[reservation.status] ?? reservation.status}
            </span>
          </div>

          <p className="reservation-card__meta">
            {formatLongDate(reservation.date)} · {formatTime(reservation.startTime)} ·{' '}
            {reservation.hallName}
          </p>

          <dl className="reservation-card__facts">
            <div>
              <dt>Seats</dt>
              <dd>{reservation.seats.join(', ')}</dd>
            </div>
            <div>
              <dt>Total</dt>
              <dd>{formatPrice(reservation.totalPrice)}</dd>
            </div>
            <div>
              <dt>Booked</dt>
              <dd>{formatDateTime(reservation.createdAt)}</dd>
            </div>
          </dl>

          <div className="reservation-card__actions">
            <Link
              className="button button--secondary button--sm"
              to={`/movies/${reservation.movieId}?date=${reservation.date}`}
            >
              Showtimes
            </Link>

            {canCancel && !confirming ? (
              <button
                type="button"
                className="button button--danger button--sm"
                onClick={() => {
                  setCancelError(null);
                  setConfirmId(reservation.id);
                }}
              >
                Cancel reservation
              </button>
            ) : null}

            {canCancel && confirming ? (
              <span className="confirm-row">
                <span className="confirm-row__text">Cancel this booking?</span>
                <button
                  type="button"
                  className="button button--danger button--sm"
                  onClick={() => handleCancel(reservation.id)}
                  disabled={cancelling}
                >
                  {cancelling ? 'Cancelling…' : 'Yes, cancel'}
                </button>
                <button
                  type="button"
                  className="button button--secondary button--sm"
                  onClick={() => setConfirmId(null)}
                  disabled={cancelling}
                >
                  Keep it
                </button>
              </span>
            ) : null}
          </div>
        </div>
      </li>
    );
  };

  return (
    <div className="page">
      <section className="page-head">
        <p className="eyebrow">Your bookings</p>
        <h1 className="page-title">My reservations</h1>
        <p className="page-subtitle">
          Upcoming bookings stay cancellable until their showtime starts. Cancelled
          bookings keep their record and release their seats.
        </p>
      </section>

      {cancelError ? (
        <StatusMessage tone="error" title="Could not cancel that booking" actionLabel="Reload" onAction={retry}>
          {cancelError}
        </StatusMessage>
      ) : null}

      {status === 'loading' ? (
        <div className="reservation-list" aria-busy="true">
          {[0, 1].map((row) => (
            <div key={row} className="reservation-card reservation-card--skeleton">
              <div className="skeleton skeleton--poster reservation-card__poster" />
              <div className="reservation-card__body">
                <div className="skeleton skeleton--line skeleton--line-lg" />
                <div className="skeleton skeleton--line" />
                <div className="skeleton skeleton--line skeleton--line-sm" />
              </div>
            </div>
          ))}
          <p className="visually-hidden">Loading your reservations…</p>
        </div>
      ) : null}

      {status === 'error' ? (
        <StatusMessage
          tone="error"
          title="We could not load your reservations"
          actionLabel="Try again"
          onAction={retry}
        >
          {error?.message}
        </StatusMessage>
      ) : null}

      {status === 'ready' ? (
        <div className="reservation-groups">
          {SECTIONS.map((section) => {
            const items = reservations.filter(
              (reservation) => reservation.status === section.status,
            );

            return (
              <section
                key={section.id}
                className="reservation-group"
                aria-labelledby={`reservation-group-${section.id}`}
              >
                <div className="reservation-group__head">
                  <h2 className="reservation-group__title" id={`reservation-group-${section.id}`}>
                    {section.label}
                  </h2>
                  <span className="reservation-group__count">
                    {items.length} {items.length === 1 ? 'booking' : 'bookings'}
                  </span>
                </div>

                {items.length === 0 ? (
                  <StatusMessage tone="empty" title={section.emptyTitle}>
                    {section.emptyText}
                  </StatusMessage>
                ) : (
                  <ul className="reservation-list">{items.map(renderCard)}</ul>
                )}
              </section>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
