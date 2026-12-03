import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <div className="page">
      <section className="status-message status-message--empty" role="status">
        <p className="status-message__title">That page is not on the marquee</p>
        <p className="status-message__text">
          The link may be old, or the movie may have left. Head back to what is showing now.
        </p>
        <Link className="button button--secondary" to="/">
          Browse movies
        </Link>
      </section>
    </div>
  );
}
