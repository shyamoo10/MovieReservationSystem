export const ALL_GENRES = 'All';

export default function GenreFilter({ genres, selectedGenre, onSelect }) {
  const options = [ALL_GENRES, ...genres.filter((genre) => genre !== ALL_GENRES)];

  return (
    <div className="genre-filter" role="group" aria-label="Filter by genre">
      {options.map((genre) => {
        const isSelected = genre === selectedGenre;

        return (
          <button
            key={genre}
            type="button"
            className={`chip${isSelected ? ' is-selected' : ''}`}
            aria-pressed={isSelected}
            onClick={() => onSelect(genre)}
          >
            {genre}
          </button>
        );
      })}
    </div>
  );
}
