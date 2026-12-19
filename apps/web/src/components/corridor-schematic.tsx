'use client';

import { useI18n } from './i18n-provider';

const cities = [
  { name: 'Rotterdam', x: 76, y: 118 },
  { name: 'Hamburg', x: 245, y: 94 },
  { name: 'Munich', x: 292, y: 222 },
  { name: 'Milan', x: 337, y: 303 },
  { name: 'Istanbul', x: 565, y: 340 },
];

export function CorridorSchematic() {
  const { t } = useI18n();
  return (
    <figure className="s2-corridor" aria-label={t.corridor.figureAria}>
      <div className="s2-corridor-top">
        <span>{t.corridor.topLeft}</span>
        <span>{t.corridor.topRight}</span>
      </div>
      <svg viewBox="0 0 640 405" role="img" aria-label={t.corridor.svgAria}>
        <defs>
          <pattern id="s2dots" width="22" height="22" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.8" fill="#42605e" />
          </pattern>
        </defs>
        <rect width="640" height="405" fill="url(#s2dots)" />
        <path className="s2-corridor-ghost" d="M76 118 L245 94 L292 222 L337 303 L565 340" />
        <path className="s2-corridor-active" d="M76 118 L245 94 L292 222 L337 303 L565 340" />
        {cities.map((city, index) => (
          <g key={city.name}>
            <circle cx={city.x} cy={city.y} r="8" fill="#101b1f" stroke={index === 4 ? '#e9a23b' : '#32d6a0'} strokeWidth="2" />
            <circle cx={city.x} cy={city.y} r="2" fill={index === 4 ? '#e9a23b' : '#32d6a0'} />
            <text x={city.x + 14} y={city.y - 12} className="s2-city-label">{city.name}</text>
          </g>
        ))}
      </svg>
      <div className="s2-corridor-bottom">
        <span>{t.corridor.bottomLeft}</span>
        <span>{t.corridor.bottomRight}</span>
      </div>
    </figure>
  );
}
