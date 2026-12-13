const RADIUS = 46
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

/** The goal ring: `fraction` is how much of the goal is done (1 is all of it). The circle stops at full; the number goes on counting. */
export function Ring({ fraction }: { fraction: number }) {
  const share = Number.isFinite(fraction) ? Math.max(0, fraction) : 0
  const percent = Math.round(share * 100)
  const filled = Math.min(1, share)
  return (
    <svg className="ring" width="96" height="96" viewBox="0 0 112 112" role="img" aria-label={`Daily goal: ${percent} percent`}>
      <circle cx="56" cy="56" r={RADIUS} fill="none" stroke="var(--track)" strokeWidth="12" />
      <circle
        cx="56"
        cy="56"
        r={RADIUS}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="12"
        strokeLinecap="round"
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={CIRCUMFERENCE * (1 - filled)}
        transform="rotate(-90 56 56)"
      />
      <text x="56" y="62" textAnchor="middle" fontSize="20" fontWeight="700" fill="var(--text)" fontFamily="inherit">
        {percent}%
      </text>
    </svg>
  )
}
