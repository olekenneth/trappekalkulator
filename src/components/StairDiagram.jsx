// The stair from the side, to scale: the steps, the stringer's underside, the floors and the main measurements.
export function StairDiagram({ d, f, t }) {
  const W = 800;
  const H = 520;
  const m = { left: 95, right: 70, top: 45, bottom: 70 };
  const run = Math.max(d.run, 1);
  const rise = Math.max(d.height, 1);
  const scale = Math.min((W - m.left - m.right) / run, (H - m.top - m.bottom) / rise);
  const x0 = m.left;
  const y0 = H - m.bottom;
  const X = (mm) => x0 + mm * scale;
  const Y = (mm) => y0 - mm * scale;

  // The outline of the steps: up one riser, along one going.
  const pts = [[0, 0]];
  for (let i = 0; i < d.risers; i++) {
    pts.push([i * d.going, (i + 1) * d.riser]);
    if (i < d.goings) pts.push([(i + 1) * d.going, (i + 1) * d.riser]);
  }
  const steps = pts.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(' ');

  // The underside of the stringer: parallel to the pitch, `throat` below the inner corners of the notches.
  const { step, throat } = d.stringer;
  let under = null;
  if (step > 0 && throat > 0 && d.going > 0) {
    const ox = (d.riser / step) * throat;
    const oy = (-d.going / step) * throat;
    const slope = d.riser / d.going;
    // y = oy + (x - ox) * slope; from the floor (y = 0) to the end of the stair.
    const xa = ox - oy / slope;
    const xb = d.run;
    const yb = oy + (xb - ox) * slope;
    under = { x1: X(xa), y1: Y(0), x2: X(xb), y2: Y(yb) };
  }

  const mid = Math.max(0, Math.floor(d.risers / 2) - 1);
  const op = d.opening;
  const dim = { stroke: '#64748b', strokeWidth: 1 };

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="stair-diagram" role="img" aria-label={t('drawing')} xmlns="http://www.w3.org/2000/svg">
      <defs>
        <marker id="arr" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto-start-reverse">
          <path d="M0,1 L7,4 L0,7 z" fill="#64748b" />
        </marker>
      </defs>

      {/* The floor above, and the hole in it when a ceiling height is given */}
      {op ? (
        <>
          <rect x={X(0) - 60} y={Y(d.height)} width={Math.max(0, X(op.from) - X(0) + 60)} height={Math.max(2, op.slab * scale)} fill="#e2e8f0" stroke="#94a3b8" />
          {op.needed && (
            <>
              <line x1={X(op.from)} y1={Y(d.height) - 14} x2={X(d.run)} y2={Y(d.height) - 14} {...dim} markerStart="url(#arr)" markerEnd="url(#arr)" />
              <text x={(X(op.from) + X(d.run)) / 2} y={Y(d.height) - 20} textAnchor="middle" className="dim">
                {t('openingTitle')}: {f.len(op.length)}
              </text>
            </>
          )}
        </>
      ) : null}
      <line x1={X(d.run)} y1={Y(d.height)} x2={W - 10} y2={Y(d.height)} stroke="#334155" strokeWidth="3" />
      <text x={W - 12} y={Y(d.height) - 8} textAnchor="end" className="note">
        {t('floorAbove')}
      </text>

      {/* The floor below */}
      <line x1={10} y1={Y(0)} x2={W - 10} y2={Y(0)} stroke="#334155" strokeWidth="3" />

      {/* Stringer underside and steps */}
      {under && <line {...under} stroke="#b45309" strokeWidth="1.5" strokeDasharray="6 4" />}
      <polyline points={steps} fill="none" stroke="#0f172a" strokeWidth="2.5" strokeLinejoin="round" />

      {/* Height */}
      <line x1={x0 - 30} y1={Y(0)} x2={x0 - 30} y2={Y(d.height)} {...dim} markerStart="url(#arr)" markerEnd="url(#arr)" />
      <text x={x0 - 38} y={(Y(0) + Y(d.height)) / 2} textAnchor="middle" className="dim" transform={`rotate(-90 ${x0 - 38} ${(Y(0) + Y(d.height)) / 2})`}>
        {f.len(d.height)}
      </text>

      {/* Run */}
      <line x1={X(0)} y1={y0 + 28} x2={X(d.run)} y2={y0 + 28} {...dim} markerStart="url(#arr)" markerEnd="url(#arr)" />
      <text x={(X(0) + X(d.run)) / 2} y={y0 + 48} textAnchor="middle" className="dim">
        {f.len(d.run)}
      </text>

      {/* One riser and one going, on a step in the middle */}
      {d.goings > 0 && (
        <>
          <text x={X(mid * d.going) - 8} y={Y((mid + 0.5) * d.riser) - 6} textAnchor="end" className="dim small">
            ↔ {f.mm(d.going)}
          </text>
          <text x={X(mid * d.going) - 8} y={Y((mid + 0.5) * d.riser) + 11} textAnchor="end" className="dim small">
            ↕ {f.mm(d.riser)}
          </text>
        </>
      )}

      {/* Pitch */}
      <text x={X(d.run * 0.72)} y={Y(d.height * 0.3)} className="dim">
        {f.deg(d.angle)}
      </text>
    </svg>
  );
}
