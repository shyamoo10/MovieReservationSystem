/* Migration 4: soft delete for movies and showtimes.
 *
 * Rows stay in the database so past reservations keep their history.
 * Deleted rows are hidden from the API and do not block a hall's time slot.
 */
export const up = (pgm) => {
  pgm.addColumns('movies', {
    deleted_at: { type: 'timestamptz' },
  });
  pgm.addColumns('showtimes', {
    deleted_at: { type: 'timestamptz' },
  });

  // Rebuild the overlap rule so it only covers showtimes that are not deleted.
  pgm.sql('ALTER TABLE showtimes DROP CONSTRAINT showtimes_hall_no_overlap');
  pgm.sql(`
    ALTER TABLE showtimes
      ADD CONSTRAINT showtimes_hall_no_overlap
      EXCLUDE USING gist (hall_id WITH =, tsrange(starts_at, ends_at) WITH &&)
      WHERE (deleted_at IS NULL)
  `);

  pgm.createIndex('showtimes', ['movie_id', 'starts_at'], {
    name: 'showtimes_active_movie_start_idx',
    where: 'deleted_at IS NULL',
  });
};

export const down = (pgm) => {
  pgm.sql('DROP INDEX IF EXISTS showtimes_active_movie_start_idx');
  pgm.sql('ALTER TABLE showtimes DROP CONSTRAINT showtimes_hall_no_overlap');
  pgm.sql(`
    ALTER TABLE showtimes
      ADD CONSTRAINT showtimes_hall_no_overlap
      EXCLUDE USING gist (hall_id WITH =, tsrange(starts_at, ends_at) WITH &&)
  `);
  pgm.dropColumns('showtimes', ['deleted_at']);
  pgm.dropColumns('movies', ['deleted_at']);
};
