import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { USING_MOCK_API } from '../api.js';
import { useAuth } from '../auth/AuthProvider.jsx';

export default function Header() {
  const { user, ready, logout } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/');
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link className="brand" to="/">
          <span className="brand__mark" aria-hidden="true">
            ●●
          </span>
          <span className="brand__name">Reelhouse</span>
        </Link>

        <nav className="site-nav" aria-label="Main">
          <NavLink to="/" end className="site-nav__link">
            Movies
          </NavLink>
          {user ? (
            <NavLink to="/reservations" className="site-nav__link">
              My reservations
            </NavLink>
          ) : null}
          {user?.role === 'ADMIN' ? (
            <NavLink to="/admin" className="site-nav__link">
              Admin
            </NavLink>
          ) : null}
        </nav>

        {USING_MOCK_API ? (
          <span className="badge badge--mock" title="Reading from the in-browser mock API">
            mock data
          </span>
        ) : null}

        {!ready ? null : user ? (
          <div className="account-menu">
            <span className="account-menu__name" title={user.email}>
              {user.name}
              {user.role === 'ADMIN' ? <span className="badge badge--admin">admin</span> : null}
            </span>
            <button
              type="button"
              className="button button--secondary button--sm"
              onClick={handleLogout}
              disabled={loggingOut}
            >
              {loggingOut ? 'Logging out…' : 'Log out'}
            </button>
          </div>
        ) : (
          <div className="header-auth">
            <Link className="site-nav__link" to="/login">
              Log in
            </Link>
            <Link className="button button--sm" to="/signup">
              Sign up
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
