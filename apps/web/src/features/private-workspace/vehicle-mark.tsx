import type { Space, Vehicle } from '@freightos/contracts';

// Decorative silhouettes next to existing accessible class names. No dimensions are inferred.
export function VehicleMark({ type, body }: { type: Vehicle['type']; body?: Space['body'] }) {
  const cab = type !== 'TRAILER';
  const van = type === 'VAN' && (!body || body === 'PANEL');
  const long = type === 'TRAILER';
  const tractor = type === 'TRACTOR';
  const wheels = van ? [19, 72] : long ? [63, 75, 87] : tractor ? [38, 67, 80] : [15, 69, 82];
  return (
    <svg
      aria-hidden="true"
      width="72"
      height="32"
      viewBox="0 0 100 44"
      style={{ verticalAlign: 'middle', marginInlineEnd: 6, color: 'var(--fos-text-secondary)' }}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    >
      <path strokeWidth="1" opacity=".3" d="M4 42h92" />
      {van ? (
        <>
          <path fill="currentColor" fillOpacity=".16" d="M6 34V24Q6 21 18 19L28 7Q30 5 35 5H81Q87 5 87 10V34Z" />
          <path fill="#4485df" d="M23 19l9-10h8v10z" />
          <path d="M43 7v25m5-21h31v10H48zM34 23h4M7 28h5M83 23h4" />
        </>
      ) : (
        <>
          {cab && (
            <g transform={tractor ? 'translate(23 0)' : undefined}>
              <path fill="currentColor" fillOpacity=".16" d="M4 34V20L9 9Q10 7 13 7H29V34Z" />
              <path fill="#4485df" d="M8 20l4-10h11v10z" />
              <path d="M5 29h6m9-5h4M13 8l4-4h12v5" />
            </g>
          )}
          {tractor ? (
            <path d="M51 31h38v4H51m11-4v-4h16v4" />
          ) : (
            <g transform={long ? 'translate(-37 0) scale(1.4 1)' : undefined}>
              <path
                fill="currentColor"
                fillOpacity=".12"
                d={body === 'OPEN' ? 'M33 31V22H94V31Z' : 'M33 31V4H94V31Z'}
              />
              <path d="M31 35h63m-6-5V23M39 30v-7" />
              {body === 'CURTAIN' && <path d="M43 6v22M53 6v22M63 6v22M73 6v22M83 6v22" />}
              {body === 'REEFER' && <path stroke="#4485df" d="M61 8v17m-7-13l14 9m0-9l-14 9" />}
              {long && <path d="M42 35v5m-3 0h6" />}
            </g>
          )}
        </>
      )}
      {wheels.map((x) => (
        <g key={x}>
          <circle cx={x} cy={35} r="5.4" fill="var(--fos-bg-subtle)" />
          <circle cx={x} cy={35} r="2" fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}
