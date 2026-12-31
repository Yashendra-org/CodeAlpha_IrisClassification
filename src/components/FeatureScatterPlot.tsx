import { useEffect, useMemo, useState } from 'react';
import {
  getClassColor,
  type FeatureSpec,
  type GenericDatasetSample,
  type NearestNeighbor,
} from '../types';

interface FeatureScatterPlotProps {
  samples: GenericDatasetSample[];
  featureSpecs: FeatureSpec[];
  classLabels: string[];
  queryValues: number[];
  nearestNeighbors?: NearestNeighbor[];
  showNeighbors?: boolean;
}

export function FeatureScatterPlot({
  samples,
  featureSpecs,
  classLabels,
  queryValues,
  nearestNeighbors = [],
  showNeighbors = true,
}: FeatureScatterPlotProps) {
  const defaultX = Math.min(featureSpecs.length - 1, featureSpecs.length >= 4 ? 2 : 0);
  const defaultY = Math.min(featureSpecs.length - 1, featureSpecs.length >= 4 ? 3 : 1);

  const [xIdx, setXIdx] = useState(defaultX);
  const [yIdx, setYIdx] = useState(defaultY);
  const [hovered, setHovered] = useState<GenericDatasetSample | null>(null);

  useEffect(() => {
    setXIdx(featureSpecs.length >= 4 ? 2 : 0);
    setYIdx(featureSpecs.length >= 4 ? 3 : Math.min(1, featureSpecs.length - 1));
    setHovered(null);
  }, [featureSpecs]);

  const safeXIdx = Math.min(xIdx, featureSpecs.length - 1);
  const safeYIdx = Math.min(yIdx, featureSpecs.length - 1);
  const xSpec = featureSpecs[safeXIdx];
  const ySpec = featureSpecs[safeYIdx];

  const bounds = useMemo(() => {
    if (!xSpec || !ySpec || samples.length === 0) {
      return { xMin: 0, xMax: 1, yMin: 0, yMax: 1 };
    }
    const xs = samples.map((s) => s.values[safeXIdx]);
    const ys = samples.map((s) => s.values[safeYIdx]);
    const xRawMin = Math.min(...xs);
    const xRawMax = Math.max(...xs);
    const yRawMin = Math.min(...ys);
    const yRawMax = Math.max(...ys);
    const xPad = Math.max(0.2, (xRawMax - xRawMin) * 0.08);
    const yPad = Math.max(0.2, (yRawMax - yRawMin) * 0.08);
    return {
      xMin: xRawMin - xPad,
      xMax: xRawMax + xPad,
      yMin: yRawMin - yPad,
      yMax: yRawMax + yPad,
    };
  }, [samples, safeXIdx, safeYIdx, xSpec, ySpec]);

  if (!xSpec || !ySpec) return null;

  const width = 560;
  const height = 340;
  const pad = { top: 20, right: 20, bottom: 44, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const scaleX = (val: number) =>
    pad.left +
    ((Math.max(bounds.xMin, Math.min(bounds.xMax, val)) - bounds.xMin) /
      Math.max(1e-9, bounds.xMax - bounds.xMin)) *
      plotW;
  const scaleY = (val: number) =>
    pad.top +
    plotH -
    ((Math.max(bounds.yMin, Math.min(bounds.yMax, val)) - bounds.yMin) /
      Math.max(1e-9, bounds.yMax - bounds.yMin)) *
      plotH;

  const xTicks = Array.from({ length: 5 }, (_, i) => bounds.xMin + ((bounds.xMax - bounds.xMin) * i) / 4);
  const yTicks = Array.from({ length: 5 }, (_, i) => bounds.yMin + ((bounds.yMax - bounds.yMin) * i) / 4);

  const neighborIds = new Set(nearestNeighbors.map((n) => n.id));
  const qx = scaleX(queryValues[safeXIdx] ?? xSpec.mean);
  const qy = scaleY(queryValues[safeYIdx] ?? ySpec.mean);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#475569]">
          {classLabels.map((lbl) => (
            <span key={lbl} className="flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: getClassColor(lbl, classLabels) }}
                aria-hidden="true"
              />
              <span className="capitalize">{lbl}</span>
            </span>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 text-[#64748B]">
            <span>X</span>
            <select
              aria-label="Scatter plot X axis feature"
              value={safeXIdx}
              onChange={(e) => setXIdx(Number(e.target.value))}
              className="rounded-md border border-[#CBD5E1] bg-white px-2 py-1 text-xs text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
            >
              {featureSpecs.map((f, i) => (
                <option key={f.key} value={i}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-[#64748B]">
            <span>Y</span>
            <select
              aria-label="Scatter plot Y axis feature"
              value={safeYIdx}
              onChange={(e) => setYIdx(Number(e.target.value))}
              className="rounded-md border border-[#CBD5E1] bg-white px-2 py-1 text-xs text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
            >
              {featureSpecs.map((f, i) => (
                <option key={f.key} value={i}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="relative w-full overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[420px] cursor-crosshair select-none"
          role="img"
          aria-label={`Scatter plot comparing ${xSpec.label} against ${ySpec.label}`}
        >
          {xTicks.map((t, idx) => {
            const x = scaleX(t);
            return (
              <g key={`x-${idx}`}>
                <line x1={x} y1={pad.top} x2={x} y2={pad.top + plotH} stroke="#F1F5F9" strokeWidth={1} />
                <text x={x} y={pad.top + plotH + 16} textAnchor="middle" className="fill-[#64748B] font-mono text-[10px]">
                  {t.toFixed(1)}
                </text>
              </g>
            );
          })}
          {yTicks.map((t, idx) => {
            const y = scaleY(t);
            return (
              <g key={`y-${idx}`}>
                <line x1={pad.left} y1={y} x2={pad.left + plotW} y2={y} stroke="#F1F5F9" strokeWidth={1} />
                <text x={pad.left - 8} y={y + 3} textAnchor="end" className="fill-[#64748B] font-mono text-[10px]">
                  {t.toFixed(1)}
                </text>
              </g>
            );
          })}

          <rect
            x={pad.left}
            y={pad.top}
            width={plotW}
            height={plotH}
            fill="none"
            stroke="#CBD5E1"
            strokeWidth={1}
          />

          {showNeighbors &&
            nearestNeighbors.map((nb) => (
              <line
                key={`nb-${nb.id}`}
                x1={qx}
                y1={qy}
                x2={scaleX(nb.values[safeXIdx] ?? 0)}
                y2={scaleY(nb.values[safeYIdx] ?? 0)}
                stroke="#0F172A"
                strokeOpacity={0.35}
                strokeWidth={1}
                strokeDasharray="3 2"
              />
            ))}

          {samples.map((s) => {
            const cx = scaleX(s.values[safeXIdx] ?? 0);
            const cy = scaleY(s.values[safeYIdx] ?? 0);
            const color = getClassColor(s.label, classLabels);
            const isNeighbor = showNeighbors && neighborIds.has(s.id);
            const isTest = s.split === 'test';
            const isHovered = hovered?.id === s.id;

            return (
              <circle
                key={s.id}
                cx={cx}
                cy={cy}
                r={isHovered ? 6 : isNeighbor ? 4.8 : isTest ? 4 : 3.2}
                fill={isTest ? '#FFFFFF' : color}
                fillOpacity={isTest ? 1 : isNeighbor ? 1 : 0.72}
                stroke={isNeighbor ? '#0F172A' : color}
                strokeWidth={isNeighbor ? 1.8 : isTest ? 1.6 : 0.6}
                onMouseEnter={() => setHovered(s)}
                onMouseLeave={() => setHovered(null)}
              />
            );
          })}

          <line x1={qx} y1={pad.top} x2={qx} y2={pad.top + plotH} stroke="#0F172A" strokeOpacity={0.18} strokeDasharray="2 3" />
          <line x1={pad.left} y1={qy} x2={pad.left + plotW} y2={qy} stroke="#0F172A" strokeOpacity={0.18} strokeDasharray="2 3" />
          <circle cx={qx} cy={qy} r={8} fill="#FFFFFF" stroke="#0F172A" strokeWidth={2} />
          <line x1={qx - 4} y1={qy} x2={qx + 4} y2={qy} stroke="#0F172A" strokeWidth={1.6} />
          <line x1={qx} y1={qy - 4} x2={qx} y2={qy + 4} stroke="#0F172A" strokeWidth={1.6} />

          <text x={pad.left + plotW / 2} y={height - 10} textAnchor="middle" className="fill-[#334155] text-[11px] font-medium">
            {xSpec.label}
          </text>
          <text
            x={14}
            y={pad.top + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
            className="fill-[#334155] text-[11px] font-medium"
          >
            {ySpec.label}
          </text>
        </svg>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] bg-[#F8FAFC] px-4 py-2 text-[11px] text-[#475569]">
          <span className="font-mono tabular-nums">
            {hovered
              ? `#${hovered.id} (${hovered.split}) · ${hovered.label} · (${hovered.values[safeXIdx]}, ${hovered.values[safeYIdx]})`
              : `Solid = train · Hollow = test · Crosshair = input sample`}
          </span>
          {showNeighbors && nearestNeighbors.length > 0 && (
            <span className="text-[#64748B]">Dashed lines show 5 nearest training points</span>
          )}
        </div>
      </div>
    </div>
  );
}
