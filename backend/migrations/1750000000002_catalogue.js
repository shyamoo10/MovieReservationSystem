/* Migration 2: genres, halls, movies and showtimes. */
export const up = (pgm) => {
  // btree_gist lets an exclusion constraint compare a uuid column (hall_id) with =.
  pgm.sql('CREATE EXTENSION IF NOT EXISTS btree_gist');

  pgm.createTable('genres', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'text', notNull: true, unique: true },
  });
  pgm.addConstraint('genres', 'genres_name_not_blank_check', {
    check: "length(btrim(name)) > 0",
  });

  pgm.createTable('halls', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'text', notNull: true, unique: true },
    rows_count: { type: 'integer', notNull: true },
    seats_per_row: { type: 'integer', notNull: true },
  });
  pgm.addConstraint('halls', 'halls_rows_count_check', { check: 'rows_count > 0' });
  pgm.addConstraint('halls', 'halls_seats_per_row_check', { check: 'seats_per_row > 0' });

  pgm.createTable('movies', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    title: { type: 'text', notNull: true },
    description: { type: 'text', notNull: true },
    genre_id: {
      type: 'uuid',
      notNull: true,
      references: 'genres',
      onDelete: 'RESTRICT',
    },
    poster_url: { type: 'text' },
    duration_minutes: { type: 'integer', notNull: true },
    rating: { type: 'numeric(3,1)', notNull: true },
    release_year: { type: 'integer', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('movies', 'movies_duration_check', {
    check: 'duration_minutes BETWEEN 1 AND 600',
  });
  pgm.addConstraint('movies', 'movies_rating_check', {
    check: 'rating >= 0 AND rating <= 10',
  });
  pgm.addConstraint('movies', 'movies_release_year_check', {
    check: 'release_year BETWEEN 1888 AND 2100',
  });
  pgm.addConstraint('movies', 'movies_title_not_blank_check', {
    check: "length(btrim(title)) > 0",
  });
  pgm.createIndex('movies', 'genre_id');
  pgm.createIndex('movies', 'title');

  pgm.createTable('showtimes', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    movie_id: {
      type: 'uuid',
      notNull: true,
      references: 'movies',
      onDelete: 'RESTRICT',
    },
    hall_id: {
      type: 'uuid',
      notNull: true,
      references: 'halls',
      onDelete: 'RESTRICT',
    },
    // Local cinema time as "timestamp without time zone": a showtime is a date
    // plus a wall-clock time, not a single point on the UTC timeline.
    starts_at: { type: 'timestamp', notNull: true },
    ends_at: { type: 'timestamp', notNull: true },
    price: { type: 'numeric(10,2)', notNull: true },
    seats_total: { type: 'integer', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('showtimes', 'showtimes_time_order_check', {
    check: 'ends_at > starts_at',
  });
  pgm.addConstraint('showtimes', 'showtimes_price_check', { check: 'price >= 0' });
  pgm.addConstraint('showtimes', 'showtimes_seats_total_check', {
    check: 'seats_total > 0',
  });

  // The database rejects two overlapping showtimes in the same hall.
  // Ranges are half-open [starts_at, ends_at), so back-to-back showtimes are allowed.
  pgm.sql(`
    ALTER TABLE showtimes
      ADD CONSTRAINT showtimes_hall_no_overlap
      EXCLUDE USING gist (hall_id WITH =, tsrange(starts_at, ends_at) WITH &&)
  `);

  pgm.createIndex('showtimes', ['movie_id', 'starts_at']);
  pgm.createIndex('showtimes', 'starts_at');
  pgm.createIndex('showtimes', 'hall_id');
};

export const down = (pgm) => {
  pgm.dropTable('showtimes');
  pgm.dropTable('movies');
  pgm.dropTable('halls');
  pgm.dropTable('genres');
};
