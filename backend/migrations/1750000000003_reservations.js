/* Migration 3: reservations and reserved seats. */
export const up = (pgm) => {
  pgm.createTable('reservations', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    user_id: {
      type: 'uuid',
      notNull: true,
      references: 'users',
      onDelete: 'RESTRICT',
    },
    showtime_id: {
      type: 'uuid',
      notNull: true,
      references: 'showtimes',
      onDelete: 'RESTRICT',
    },
    status: { type: 'text', notNull: true, default: 'CONFIRMED' },
    total_price: { type: 'numeric(10,2)', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    cancelled_at: { type: 'timestamptz' },
  });
  pgm.addConstraint('reservations', 'reservations_status_check', {
    check: "status IN ('CONFIRMED', 'CANCELLED')",
  });
  pgm.addConstraint('reservations', 'reservations_total_price_check', {
    check: 'total_price >= 0',
  });
  pgm.addConstraint('reservations', 'reservations_cancelled_fields_check', {
    check: "(status = 'CANCELLED') = (cancelled_at IS NOT NULL)",
  });
  pgm.createIndex('reservations', 'user_id');
  pgm.createIndex('reservations', 'showtime_id');
  pgm.createIndex('reservations', ['showtime_id', 'status']);

  pgm.createTable('reservation_seats', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    reservation_id: {
      type: 'uuid',
      notNull: true,
      references: 'reservations',
      onDelete: 'CASCADE',
    },
    showtime_id: {
      type: 'uuid',
      notNull: true,
      references: 'showtimes',
      onDelete: 'RESTRICT',
    },
    seat_label: { type: 'text', notNull: true },
    // NULL means the seat is still booked. Cancelling sets released_at, which
    // frees the seat but keeps the seat list of the cancelled reservation.
    released_at: { type: 'timestamptz' },
  });
  pgm.addConstraint('reservation_seats', 'reservation_seats_label_not_blank_check', {
    check: "length(btrim(seat_label)) > 0",
  });
  pgm.addConstraint('reservation_seats', 'reservation_seats_reservation_seat_unique', {
    unique: ['reservation_id', 'seat_label'],
  });

  // One active booking per seat in a showtime. This is the hard guarantee
  // against double booking, even when two requests race.
  pgm.sql(`
    CREATE UNIQUE INDEX reservation_seats_active_seat_uidx
      ON reservation_seats (showtime_id, seat_label)
      WHERE released_at IS NULL
  `);
  pgm.sql(`
    CREATE INDEX reservation_seats_showtime_active_idx
      ON reservation_seats (showtime_id)
      WHERE released_at IS NULL
  `);
  pgm.createIndex('reservation_seats', 'reservation_id');
};

export const down = (pgm) => {
  pgm.dropTable('reservation_seats');
  pgm.dropTable('reservations');
};
