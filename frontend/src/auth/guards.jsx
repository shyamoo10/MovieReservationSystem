import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider.jsx';
import StatusMessage from '../components/StatusMessage.jsx';

function SessionCheck() {
  return (
    <div className="page">
      <p className="muted">Checking your session…</p>
    </div>
  );
}

function loginPathFor(location) {
  const redirect = `${location.pathname}${location.search}`;
  return `/login?redirect=${encodeURIComponent(redirect)}`;
}

export function RequireAuth({ children }) {
  const { user, ready } = useAuth();
  const location = useLocation();

  if (!ready) return <SessionCheck />;
  if (!user) return <Navigate to={loginPathFor(location)} replace />;
  return children;
}

export function RequireAdmin({ children }) {
  const { user, ready } = useAuth();
  const location = useLocation();

  if (!ready) return <SessionCheck />;
  if (!user) return <Navigate to={loginPathFor(location)} replace />;

  if (user.role !== 'ADMIN') {
    return (
      <div className="page">
        <StatusMessage tone="empty" title="Admins only">
          This page manages the cinema, and your account does not have admin access.
          Ask an admin to promote you, or head back to the movies.
        </StatusMessage>
        <p>
          <Link className="button button--secondary" to="/">
            Browse movies
          </Link>
        </p>
      </div>
    );
  }

  return children;
}
