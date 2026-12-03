import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.jsx';
import StatusMessage from '../components/StatusMessage.jsx';
import TextField from '../components/TextField.jsx';

export default function SignupPage() {
  const { user, ready, signup } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get('redirect') || '/';
  const loginPath = `/login?redirect=${encodeURIComponent(redirect)}`;

  const [name, setName] = useState('');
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
      await signup({ name, email, password });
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
        <section className="auth__card" aria-labelledby="signup-heading">
          <p className="eyebrow">First visit</p>
          <h1 className="page-title" id="signup-heading">
            Create an account
          </h1>
          <p className="page-subtitle">
            An account lets you reserve seats and see your bookings later.
          </p>

          {error ? (
            <StatusMessage tone="error" title="Could not create your account">
              {error.message}
            </StatusMessage>
          ) : null}

          <form className="form" onSubmit={handleSubmit} noValidate>
            <TextField
              id="signup-name"
              label="Name"
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={fieldErrors.name}
              required
            />
            <TextField
              id="signup-email"
              label="Email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={fieldErrors.email}
              required
            />
            <TextField
              id="signup-password"
              label="Password"
              type="password"
              autoComplete="new-password"
              hint="At least 8 characters."
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              error={fieldErrors.password}
              required
            />
            <button className="button" type="submit" disabled={submitting}>
              {submitting ? 'Creating account…' : 'Create account'}
            </button>
          </form>

          <p className="auth__switch">
            Already have an account? <Link to={loginPath}>Log in</Link>
          </p>
        </section>
      </div>
    </div>
  );
}
