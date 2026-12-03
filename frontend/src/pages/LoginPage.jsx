import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { USING_MOCK_API } from '../api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import StatusMessage from '../components/StatusMessage.jsx';
import TextField from '../components/TextField.jsx';

export default function LoginPage() {
  const { user, ready, login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get('redirect') || '/';
  const signupPath = `/signup?redirect=${encodeURIComponent(redirect)}`;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (ready && user) navigate(redirect, { replace: true });
  }, [ready, user, redirect, navigate]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setFieldErrors({});

    try {
      await login({ email, password });
      navigate(redirect, { replace: true });
    } catch (submitError) {
      setError(submitError);
      setFieldErrors(submitError.details?.fields || {});
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page">
      <div className="auth">
        <section className="auth__card" aria-labelledby="login-heading">
          <p className="eyebrow">Welcome back</p>
          <h1 className="page-title" id="login-heading">
            Log in
          </h1>
          <p className="page-subtitle">
            Log in to reserve seats and manage your bookings.
          </p>

          {error ? (
            <StatusMessage tone="error" title="Could not log you in">
              {error.message}
            </StatusMessage>
          ) : null}

          <form className="form" onSubmit={handleSubmit} noValidate>
            <TextField
              id="login-email"
              label="Email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={fieldErrors.email}
              required
            />
            <TextField
              id="login-password"
              label="Password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              error={fieldErrors.password}
              required
            />
            <button className="button" type="submit" disabled={submitting}>
              {submitting ? 'Logging in…' : 'Log in'}
            </button>
          </form>

          <p className="auth__switch">
            New here? <Link to={signupPath}>Create an account</Link>
          </p>

          {USING_MOCK_API ? (
            <div className="auth__demo">
              <p className="auth__demo-title">Demo accounts (mock data)</p>
              <ul>
                <li>
                  <code>admin@reelhouse.test</code> / <code>Admin12345!</code> — admin
                </li>
                <li>
                  <code>ada@example.com</code> / <code>correct-horse-9</code> — regular user
                </li>
              </ul>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
