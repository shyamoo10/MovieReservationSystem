import { useSearchParams } from 'react-router-dom';
import AdminMovies from '../components/admin/AdminMovies.jsx';
import AdminReservations from '../components/admin/AdminReservations.jsx';
import AdminShowtimes from '../components/admin/AdminShowtimes.jsx';
import AdminUsers from '../components/admin/AdminUsers.jsx';

const TABS = [
  { id: 'movies', label: 'Movies' },
  { id: 'showtimes', label: 'Showtimes' },
  { id: 'reservations', label: 'Reservations' },
  { id: 'users', label: 'Users' },
];

export default function AdminPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab = TABS.some((tab) => tab.id === tabParam) ? tabParam : 'movies';

  const selectTab = (tabId) => {
    setSearchParams(tabId === 'movies' ? {} : { tab: tabId }, { replace: true });
  };

  return (
    <div className="page">
      <section className="page-head">
        <p className="eyebrow">Cinema admin</p>
        <h1 className="page-title">Run the cinema</h1>
        <p className="page-subtitle">
          Manage the catalogue, the schedule, every booking and the accounts.
        </p>
      </section>

      <div className="tab-list" role="tablist" aria-label="Admin sections">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={tab.id === activeTab}
            aria-controls={`panel-${tab.id}`}
            className={`chip${tab.id === activeTab ? ' is-selected' : ''}`}
            onClick={() => selectTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <section
        role="tabpanel"
        id={`panel-${activeTab}`}
        aria-labelledby={`tab-${activeTab}`}
        className="tab-panel"
      >
        {activeTab === 'movies' ? <AdminMovies /> : null}
        {activeTab === 'showtimes' ? <AdminShowtimes /> : null}
        {activeTab === 'reservations' ? <AdminReservations /> : null}
        {activeTab === 'users' ? <AdminUsers /> : null}
      </section>
    </div>
  );
}
