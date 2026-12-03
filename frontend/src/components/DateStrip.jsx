import { formatDateChip, formatShortDate } from '../utils/format.js';

export default function DateStrip({ dates, selectedDate, onSelect, label = 'Choose a date' }) {
  if (!dates.length) return null;

  return (
    <div className="date-strip" role="group" aria-label={label}>
      {dates.map((date) => {
        const isSelected = date === selectedDate;
        const chip = formatDateChip(date);

        return (
          <button
            key={date}
            type="button"
            className={`date-chip${isSelected ? ' is-selected' : ''}`}
            aria-pressed={isSelected}
            aria-label={formatShortDate(date)}
            onClick={() => onSelect(date)}
          >
            <span className="date-chip__weekday" aria-hidden="true">
              {chip.weekday}
            </span>
            <span className="date-chip__day" aria-hidden="true">
              {chip.day}
            </span>
            <span className="date-chip__month" aria-hidden="true">
              {chip.month}
            </span>
          </button>
        );
      })}
    </div>
  );
}
