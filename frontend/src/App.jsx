import { Route, Routes } from 'react-router-dom';
import Header from './components/Header.jsx';
import { RequireAdmin, RequireAuth } from './auth/guards.jsx';
import AdminPage from './pages/AdminPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import MovieDetailsPage from './pages/MovieDetailsPage.jsx';
import MoviesPage from './pages/MoviesPage.jsx';
import MyReservationsPage from './pages/MyReservationsPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import SeatSelectionPage from './pages/SeatSelectionPage.jsx';
import SignupPage from './pages/SignupPage.jsx';

export default function App() {
  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <Header />

      <main id="main" className="main" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<MoviesPage />} />
          <Route path="/movies/:movieId" element={<MovieDetailsPage />} />
          <Route path="/showtimes/:showtimeId" element={<SeatSelectionPage />} />
          <Route
            path="/reservations"
            element={
              <RequireAuth>
                <MyReservationsPage />
              </RequireAuth>
            }
          />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route
            path="/admin"
            element={
              <RequireAdmin>
                <AdminPage />
              </RequireAdmin>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>

      <footer className="site-footer">
        <p>Reelhouse · demo cinema booking UI</p>
      </footer>
    </div>
  );
}
