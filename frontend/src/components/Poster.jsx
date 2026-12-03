import { useState } from 'react';
import { initialsOf } from '../utils/format.js';

const DEFAULT_COLORS = ['#1b2130', '#3e4a68'];

export default function Poster({ src, title, colors, className = '' }) {
  const [failed, setFailed] = useState(false);
  const palette = colors && colors.length >= 2 ? colors : DEFAULT_COLORS;
  const showImage = Boolean(src) && !failed;

  return (
    <div
      className={`poster ${className}`.trim()}
      style={
        showImage
          ? undefined
          : {
              backgroundImage: `linear-gradient(155deg, ${palette[0]} 0%, ${palette[1]} 100%)`,
            }
      }
    >
      {showImage ? (
        <img
          src={src}
          alt={`${title} poster`}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="poster__fallback" aria-hidden="true">
          {initialsOf(title)}
        </span>
      )}
    </div>
  );
}
