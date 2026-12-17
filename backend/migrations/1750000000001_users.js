/* Migration 1: users and roles. */
export const up = (pgm) => {
  pgm.createType('user_role', ['USER', 'ADMIN']);

  pgm.createTable('users', {
    id: { type: 'uuid', primaryKey: true, default: pgm.func('gen_random_uuid()') },
    name: { type: 'text', notNull: true },
    email: { type: 'text', notNull: true, unique: true },
    password_hash: { type: 'text', notNull: true },
    role: { type: 'user_role', notNull: true, default: 'USER' },
    banned: { type: 'boolean', notNull: true, default: false },
    removed: { type: 'boolean', notNull: true, default: false },
    is_main_admin: { type: 'boolean', notNull: true, default: false },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  pgm.addConstraint('users', 'users_email_lowercase_check', {
    check: 'email = lower(email)',
  });
  pgm.addConstraint('users', 'users_name_not_blank_check', {
    check: "length(btrim(name)) > 0",
  });
  pgm.createIndex('users', 'role');
};

export const down = (pgm) => {
  pgm.dropTable('users');
  pgm.dropType('user_role');
};
