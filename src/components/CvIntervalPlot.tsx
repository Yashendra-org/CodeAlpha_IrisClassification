import type { ModelId } from '../types';

export interface CvPlotRow {
  id: ModelId;
  name: string;
  pipeline: string;
  cvMean: number;
  cvStd: number;
  selected: boolean;
}

interface CvIntervalPlotProps {
  rows: CvPlotRow[];
  caption: string;
}

export function CvIntervalPlot({ rows, caption }: CvIntervalPlotProps) {
  const minX = 0.88;
  const maxX = 1.01;
  const width = 640;
  const leftPad = 158;
  const rightPad = 112;
  const plotW = width - leftPad - rightPad;
  const rowHeight = 52;
  const topPad = 24;
  const bottomPad = 38;
  const height = topPad + rows.length * rowHeight + bottomPad;

  const scaleX = (val: number) =>
    leftPad + ((Math.max(minX, Math.min(maxX, val)) - minX) / (maxX - minX)) * plotW;

  const ticks = [0.88, 0.9, 0.92, 0.94, 0.96, 0.98, 1.0];

  const means = rows.map((r) => r.cvMean);
  const spreadMin = Math.min(...means);
  const spreadMax = Math.max(...means);

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-w-[520px] select-none"
        role="img"
        aria-label={caption}
      >
        {/* Subtle band showing the narrow spread across all four model means */}
        <rect
          x={scaleX(spreadMin)}
          y={topPad - 6}
          width={Math.max(2, scaleX(spreadMax) - scaleX(spreadMin))}
          height={rows.length * rowHeight + 4}
          fill="#0F766E"
          opacity={0.07}
        />

        {/* Vertical grid lines */}
        {ticks.map((t) => {
          const x = scaleX(t);
          return (
            <g key={t}>
              <line
                x1={x}
                y1={topPad - 6}
                x2={x}
                y2={topPad + rows.length * rowHeight}
                stroke="#E2E8F0"
                strokeWidth={1}
                strokeDasharray={t === 1.0 ? undefined : '2 3'}
              />
              <text
                x={x}
                y={topPad + rows.length * rowHeight + 20}
                textAnchor="middle"
                className="fill-[#64748B] font-mono text-[10px]"
              >
                {t.toFixed(2)}
              </text>
            </g>
          );
        })}

        {/* Rows */}
        {rows.map((row, idx) => {
          const y = topPad + idx * rowHeight + rowHeight / 2;
          const xMean = scaleX(row.cvMean);
          const xLo = scaleX(row.cvMean - row.cvStd);
          const xHi = scaleX(Math.min(1.0, row.cvMean + row.cvStd));
          const stroke = row.selected ? '#0F766E' : '#475569';

          return (
            <g key={row.id}>
              {idx > 0 && (
                <line
                  x1={0}
                  y1={topPad + idx * rowHeight}
                  x2={width}
                  y2={topPad + idx * rowHeight}
                  stroke="#F1F5F9"
                  strokeWidth={1}
                />
              )}

              <text
                x={0}
                y={y - 3}
                className={`text-[12px] ${
                  row.selected ? 'fill-[#0F172A] font-semibold' : 'fill-[#334155] font-medium'
                }`}
              >
                {row.name}
              </text>
              <text x={0} y={y + 12} className="fill-[#64748B] text-[10px]">
                {row.selected ? 'Selected on CV' : 'Candidate pipeline'}
              </text>

              {/* ±1 SD error interval */}
              <line x1={xLo} y1={y} x2={xHi} y2={y} stroke={stroke} strokeWidth={2} />
              <line x1={xLo} y1={y - 6} x2={xLo} y2={y + 6} stroke={stroke} strokeWidth={1.5} />
              <line x1={xHi} y1={y - 6} x2={xHi} y2={y + 6} stroke={stroke} strokeWidth={1.5} />

              {/* Mean marker */}
              <circle
                cx={xMean}
                cy={y}
                r={row.selected ? 5.5 : 4.5}
                fill={row.selected ? '#0F766E' : '#FFFFFF'}
                stroke={stroke}
                strokeWidth={2}
              />

              {/* Tabular numeric readout */}
              <text
                x={width - 2}
                y={y + 4}
                textAnchor="end"
                className={`font-mono text-[11px] ${
                  row.selected ? 'fill-[#0F766E] font-semibold' : 'fill-[#334155]'
                }`}
              >
                {row.cvMean.toFixed(3)} ± {row.cvStd.toFixed(3)}
              </text>
            </g>
          );
        })}

        <text
          x={leftPad + plotW / 2}
          y={height - 4}
          textAnchor="middle"
          className="fill-[#64748B] text-[10px]"
        >
          Stratified 5-fold cross-validation accuracy (mean ± 1 SD)
        </text>
      </svg>
    </div>
  );
}
