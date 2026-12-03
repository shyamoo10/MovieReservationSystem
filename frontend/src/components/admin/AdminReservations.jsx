import { useEffect, useState } from 'react';
import { adminGetReservations } from '../../api.js';
import StatusMessage from '../StatusMessage.jsx';
import { formatLongDate, formatPrice, formatTime } from '../../utils/format.js';

const STATUS_LABELS = {
  CONFIRMED: 'Confirmed',
  PAST: 'Past',
  CANCELLED: 'Cancelled',
};

export default function AdminReservations() {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setError(null);

    adminGetReservations({ signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setStatus('ready');
      })
      .catch((loadError) => {
        if (controller.signal.aborted || loadError.name === 'AbortError') return;
        setError(loadError);
        setStatus('error');
      });

    return () => controller.abort();
  }, [reloadToken]);

  return (
    <div className="admin-section">
      <div className="admin-section__head">
        <h2 className="panel__title">Reservations</h2>
        <button
          type="button"
          className="button button--secondary button--sm"
          onClick={() => setReloadToken((token) => token + 1)}
        >
          Refresh
        </button>
      </div>

      {status === 'loading' ? <p className="muted">Loading reservations…</p> : null}

      {status === 'error' ? (
        <StatusMessage
          tone="error"
          title="Could not load reservations"
          actionLabel="Try again"
          onAction={() => setReloadToken((token) => token + 1)}
        >
          {error?.message}
        </StatusMessage>
      ) : null}

      {status === 'ready' && data ? (
        <>
          <dl className="kpi-grid">
            <div className="kpi">
              <dt className="kpi__label">Reservations</dt>
              <dd className="kpi__value">{data.summary.reservationCount}</dd>
            </div>
            <div className="kpi">
              <dt className="kpi__label">Seats sold</dt>
              <dd className="kpi__value">{data.summary.seatsSold}</dd>
            </div>
            <div className="kpi">
              <dt className="kpi__label">Revenue</dt>
              <dd className="kpi__value">{formatPrice(data.summary.revenue)}</dd>
            </div>
          </dl>

          {data.reservations.length === 0 ? (
            <p className="muted">No reservations yet.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Customer</th>
                    <th scope="col">Movie</th>
                    <th scope="col">Showtime</th>
                    <th scope="col">Hall</th>
                    <th scope="col">Seats</th>
                    <th scope="col">Total</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.reservations.map((reservation) => (
                    <tr key={reservation.id}>
                      <td>
                        <span className="cell-stack">
                          <span>{reservation.user.name}</span>
                          <span className="muted">{reservation.user.email}</span>
                        </span>
                      </td>
                      <td>{reservation.movieTitle}</td>
                      <td>
                        {formatLongDate(reservation.date)} ·{' '}
                        {formatTime(reservation.startTime)}
                      </td>
                      <td>{reservation.hallName}</td>
                      <td>{reservation.seats.join(', ')}</td>
                      <td>{formatPrice(reservation.totalPrice)}</td>
                      <td>
                        <span
                          className={`status-badge status-badge--${reservation.status.toLowerCase()}`}
                        >
                          {STATUS_LABELS[reservation.status] ?? reservation.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
