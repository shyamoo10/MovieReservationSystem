// Accessible seat grid: booked and taken seats are disabled, available seats
// toggle their selected state.

export default function SeatMap({
  rows,
  seatsPerRow,
  seats,
  selectedSeats,
  onToggle,
  disabled = false,
}) {
  const seatsByLabel = new Map(seats.map((seat) => [seat.label, seat]));
  const selectedSet = new Set(selectedSeats);

  return (
    <div className="seat-map">
      <div className="seat-map__screen" aria-hidden="true">
        <span>Screen</span>
      </div>

      <div className="seat-map__rows">
        {rows.map((row) => (
          <div className="seat-map__row" key={row}>
            <span className="seat-map__row-label" aria-hidden="true">
              {row}
            </span>

            {Array.from({ length: seatsPerRow }, (_, index) => {
              const label = `${row}${index + 1}`;
              const seat = seatsByLabel.get(label) || { label, status: 'AVAILABLE' };
              const isSelected = selectedSet.has(label);
              const isAvailable = seat.status === 'AVAILABLE';
              const statusText =
                seat.status === 'BOOKED'
                  ? 'already booked'
                  : seat.status === 'MINE'
                    ? 'booked by you'
                    : isSelected
                      ? 'selected'
                      : 'available';

              return (
                <button
                  key={label}
                  type="button"
                  className={`seat seat--${seat.status.toLowerCase()}${
                    isSelected ? ' is-selected' : ''
                  }`}
                  disabled={!isAvailable || disabled}
                  aria-pressed={isAvailable ? isSelected : undefined}
                  aria-label={`Seat ${label}, ${statusText}`}
                  onClick={() => onToggle(label)}
                >
                  {index + 1}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <ul className="seat-map__legend">
        <li>
          <span className="seat-dot seat-dot--available" aria-hidden="true" />
          Available
        </li>
        <li>
          <span className="seat-dot seat-dot--selected" aria-hidden="true" />
          Selected
        </li>
        <li>
          <span className="seat-dot seat-dot--booked" aria-hidden="true" />
          Booked
        </li>
        <li>
          <span className="seat-dot seat-dot--mine" aria-hidden="true" />
          Yours
        </li>
      </ul>
    </div>
  );
}
