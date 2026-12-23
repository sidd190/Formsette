/** The ground colour breaks into printed dots and is gone, so one section runs into the next. */
export function Dissolve({ up = false }: { up?: boolean }) {
  const rows = Array.from({ length: 12 }, (_, i) => 9.6 * (1 - (i + 0.5) / 12) ** 0.8);
  return (
    <svg className="dissolve" width="100%" height="132" aria-hidden="true" style={up ? { transform: "scaleY(-1)" } : undefined}>
      {rows.map((r, i) => (
        <g key={i}>
          <pattern id={`dot-${up}-${i}`} width="14" height="22" patternUnits="userSpaceOnUse" y={i * 11 - 11} x={(i % 2) * 7}>
            <circle cx="7" cy="11" r={r} fill="var(--brand)" />
          </pattern>
          <rect width="100%" height="22" y={i * 11 - 11} fill={`url(#dot-${up}-${i})`} />
        </g>
      ))}
    </svg>
  );
}
