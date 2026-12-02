/**
 * Original, in-house decorative scene (pure SVG/CSS, no third-party media):
 * a night road running to the horizon, red tail-light and white head-light
 * trails flowing along it, and the SKH mark glowing above. Replaces the
 * stock background videos. Loops stop for prefers-reduced-motion and when
 * animations are paused site-wide (globals.css → .brand-scene).
 */
export function BrandScene({ className = '' }: { className?: string }) {
  // [lane x at the horizon, lane x at the bottom, colour, delay, duration]
  const trails: [number, number, 'red' | 'white', string, string][] = [
    [792, 420, 'red', '0s', '2.6s'],
    [796, 560, 'red', '1.1s', '3.1s'],
    [798, 680, 'red', '0.5s', '2.2s'],
    [802, 920, 'white', '0.3s', '2.4s'],
    [806, 1040, 'white', '1.6s', '2.9s'],
    [808, 1180, 'white', '0.9s', '2.1s'],
  ];

  return (
    <div className={`brand-scene overflow-hidden bg-canvas ${className}`} aria-hidden>
      <svg
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          <radialGradient id="bs-horizon" cx="50%" cy="46%" r="55%">
            <stop offset="0%" stopColor="#d4101b" stopOpacity="0.45" />
            <stop offset="45%" stopColor="#d4101b" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#07080b" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="bs-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#07080b" />
            <stop offset="100%" stopColor="#12141b" />
          </linearGradient>
          <linearGradient id="bs-road" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#151821" />
            <stop offset="100%" stopColor="#07080b" />
          </linearGradient>
          <linearGradient id="bs-trail-red" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ff8a90" stopOpacity="0" />
            <stop offset="60%" stopColor="#ef4650" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#d4101b" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="bs-trail-white" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="60%" stopColor="#eceef3" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
          <filter id="bs-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>

        {/* Sky + horizon glow */}
        <rect width="1600" height="900" fill="url(#bs-sky)" />
        <ellipse className="bs-pulse" cx="800" cy="420" rx="900" ry="420" fill="url(#bs-horizon)" />

        {/* Distant skyline silhouette */}
        <path
          d="M0 410 L120 410 L120 392 L170 392 L170 404 L260 404 L260 380 L290 380 L290 366 L310 366 L310 400 L420 400 L420 388 L470 388 L470 404 L560 404 L560 372 L600 372 L600 404 L700 404 L700 396 L760 396 L760 410 L840 410 L840 384 L880 384 L880 360 L900 360 L900 404 L1010 404 L1010 390 L1060 390 L1060 376 L1100 376 L1100 404 L1200 404 L1200 386 L1260 386 L1260 404 L1350 404 L1350 368 L1380 368 L1380 404 L1480 404 L1480 394 L1600 394 L1600 410 Z"
          fill="#0f1117"
        />
        <line x1="0" y1="410" x2="1600" y2="410" stroke="#ffffff" strokeOpacity="0.12" />

        {/* Road in perspective */}
        <path d="M770 410 L830 410 L1500 900 L100 900 Z" fill="url(#bs-road)" />
        <path d="M770 410 L100 900 M830 410 L1500 900" stroke="#ffffff" strokeOpacity="0.14" strokeWidth="2" />
        {/* Centre line */}
        <line
          className="bs-dashes"
          x1="800"
          y1="410"
          x2="800"
          y2="900"
          stroke="#ffffff"
          strokeOpacity="0.35"
          strokeWidth="4"
          strokeDasharray="28 36"
        />

        {/* Light trails */}
        {trails.map(([x0, x1, color, delay, dur], i) => (
          <g key={i} filter="url(#bs-glow)">
            <line
              className={`bs-trail bs-trail-${color}`}
              x1={x0}
              y1="412"
              x2={x1}
              y2="900"
              stroke={`url(#bs-trail-${color})`}
              strokeWidth={color === 'red' ? 5 : 4}
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="22 78"
              style={{ animationDelay: delay, animationDuration: dur }}
            />
          </g>
        ))}

        {/* SKH mark, floating above the horizon */}
        <g className="bs-float">
          <image href="/brand/skh-mark-white.svg" x="725" y="250" width="150" height="95" opacity="0.9" />
        </g>
      </svg>
      {/* Soft vignette */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgb(7_8_11/0.85))]" />
    </div>
  );
}
