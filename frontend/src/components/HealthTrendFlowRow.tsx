import React, { useState, useMemo } from 'react';
import { AutomationExecution } from '../types';
import { AnimatedNumber } from './AnimatedNumber';

interface HealthTrendFlowRowProps {
  recentExecutions: AutomationExecution[];
  totalTransactions: number;
  successfulTransactions: number;
  failedTransactions: number;
  cancelledTransactions: number;
  warningsCount: number;
  overallHealthPercent: number;
  onNavigateReports?: () => void;
}

export const HealthTrendFlowRow: React.FC<HealthTrendFlowRowProps> = ({
  recentExecutions,
  totalTransactions,
  successfulTransactions,
  failedTransactions,
  cancelledTransactions,
  warningsCount,
  overallHealthPercent,
  onNavigateReports,
}) => {
  const [range, setRange] = useState<'7D' | '14D' | 'ALL'>('14D');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverStage, setHoverStage] = useState<number | null>(null);

  const series = useMemo(() => {
    const sliceLen = range === '7D' ? 7 : range === '14D' ? 14 : recentExecutions.length;
    const raw = recentExecutions.slice(-sliceLen);
    if (raw.length === 0) return [];
    const avgScore = Math.round(raw.reduce((s, e) => s + (e.healthScorePercent ?? 0), 0) / raw.length);
    return raw.map((e) => ({
      label: new Date(e.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      code: e.executionCode,
      score: e.healthScorePercent ?? 0,
      baseline: avgScore,
      ok: e.successfulTransactions,
      fail: e.failedTransactions + e.cancelledTransactions,
    }));
  }, [recentExecutions, range]);

  const svgW = 600;
  const svgH = 210;
  const padL = 16;
  const padR = 16;
  const padT = 22;
  const padB = 28;
  const innerW = svgW - padL - padR;
  const innerH = svgH - padT - padB;

  const coords = series.map((pt, i) => {
    const x = series.length === 1 ? padL + innerW / 2 : padL + (i / (series.length - 1)) * innerW;
    const yMain = padT + innerH - (Math.min(100, Math.max(0, pt.score)) / 100) * innerH;
    const yBase = padT + innerH - (Math.min(100, Math.max(0, pt.baseline)) / 100) * innerH;
    return { ...pt, x, yMain, yBase };
  });

  const makeCurve = (pts: Array<{ x: number; y: number }>) => {
    if (pts.length < 2) return '';
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  };

  const mainLine = makeCurve(coords.map((c) => ({ x: c.x, y: c.yMain })));
  const baseLine = makeCurve(coords.map((c) => ({ x: c.x, y: c.yBase })));
  const areaPath =
    coords.length >= 2
      ? `${mainLine} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : '';

  const activePoint = hoverIdx !== null ? coords[hoverIdx] : coords[coords.length - 1];
  const latestDelta = series.length >= 2 ? series[series.length - 1].score - series[0].score : 0;

  // Accurate Transaction Health Flow percentages (real counts, no fake clamping on labels)
  const totalSafe = Math.max(1, totalTransactions);
  const healthyCount = Math.max(0, successfulTransactions);
  const warnCount = Math.max(0, warningsCount);
  const badCount = Math.max(0, failedTransactions + cancelledTransactions);

  const stages = [
    {
      label: 'Executed',
      count: totalTransactions,
      pct: totalTransactions > 0 ? 100 : 0,
    },
    {
      label: 'Completed',
      count: healthyCount,
      pct: totalTransactions > 0 ? Math.round((healthyCount / totalSafe) * 100) : 0,
    },
    {
      label: 'Warnings',
      count: warnCount,
      pct: totalTransactions > 0 ? Math.round((warnCount / totalSafe) * 100) : 0,
    },
    {
      label: 'Fail / Cancel',
      count: badCount,
      pct: totalTransactions > 0 ? Math.round((badCount / totalSafe) * 100) : 0,
    },
  ];

  const fw = 480;
  const fh = 155;
  const colW = fw / 4;
  const bandHeights = [
    108,
    Math.max(24, (Math.min(100, stages[1].pct) / 100) * 104),
    Math.max(22, (Math.min(100, stages[2].pct) / 100) * 96),
    Math.max(22, (Math.min(100, stages[3].pct) / 100) * 96),
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left 7 cols: Real Dual-Line Health Comparison Chart */}
      <div className="lg:col-span-7 card-surface p-5 animate-stagger-in" style={{ '--stagger': 3 } as React.CSSProperties}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[12px] font-medium text-stone-500 dark:text-stone-400">
              SAP Health Score Trend
            </div>
            <div className="mt-1.5 flex items-baseline gap-2.5">
              <span className="text-3xl font-semibold tracking-tight text-stone-900 dark:text-white">
                <AnimatedNumber value={overallHealthPercent} suffix="%" />
              </span>
              {series.length >= 2 && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    latestDelta >= 0
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                  }`}
                >
                  {latestDelta >= 0 ? `+${latestDelta}%` : `${latestDelta}%`} vs window start
                </span>
              )}
            </div>
          </div>

          <div className="inline-flex items-center p-1 rounded-xl bg-stone-100 dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 text-[11px] font-medium">
            {(['7D', '14D', 'ALL'] as const).map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`px-2.5 py-1 rounded-lg transition-all duration-200 ${
                  range === r
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-sm font-semibold'
                    : 'text-stone-500 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-2 flex items-center justify-end gap-4 text-[11px] text-stone-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 rounded bg-[#f05a28]" /> Run Health Score
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 rounded border-t border-dashed border-stone-400" /> Period Average
          </span>
        </div>

        <div className="relative mt-2 select-none">
          {coords.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-stone-400">
              No execution history available in this range yet.
            </div>
          ) : (
            <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-52 overflow-visible">
              <defs>
                <linearGradient id="coralAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f05a28" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#f05a28" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {[0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padT + innerH * (1 - frac);
                return (
                  <line
                    key={frac}
                    x1={padL}
                    y1={y}
                    x2={svgW - padR}
                    y2={y}
                    stroke="currentColor"
                    className="text-stone-200/70 dark:text-stone-800"
                    strokeWidth="1"
                  />
                );
              })}

              {areaPath && <path d={areaPath} fill="url(#coralAreaGrad)" />}
              {baseLine && (
                <path
                  d={baseLine}
                  fill="none"
                  stroke="#a8a29e"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                  opacity="0.7"
                />
              )}
              {mainLine && (
                <path
                  d={mainLine}
                  fill="none"
                  stroke="#f05a28"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  className="animate-draw-stroke"
                />
              )}

              {activePoint && (
                <line
                  x1={activePoint.x}
                  y1={padT}
                  x2={activePoint.x}
                  y2={padT + innerH}
                  stroke="#f05a28"
                  strokeOpacity="0.25"
                  strokeWidth="1"
                />
              )}

              {coords.map((pt, i) => {
                const isActive = hoverIdx === i || (hoverIdx === null && i === coords.length - 1);
                return (
                  <g key={i}>
                    <rect
                      x={pt.x - Math.max(14, innerW / Math.max(1, coords.length) / 2)}
                      y={padT}
                      width={Math.max(28, innerW / Math.max(1, coords.length))}
                      height={innerH + padB}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHoverIdx(i)}
                      onMouseLeave={() => setHoverIdx(null)}
                    />
                    {isActive && (
                      <>
                        <circle cx={pt.x} cy={pt.yBase} r="3.5" fill="#fff" stroke="#a8a29e" strokeWidth="2" />
                        <circle cx={pt.x} cy={pt.yMain} r="7" fill="#f05a28" opacity="0.18" />
                        <circle cx={pt.x} cy={pt.yMain} r="4" fill="#fff" stroke="#f05a28" strokeWidth="2.5" />
                      </>
                    )}
                    {(coords.length <= 8 || i % Math.ceil(coords.length / 7) === 0 || i === coords.length - 1) && (
                      <text x={pt.x} y={svgH - 4} textAnchor="middle" className="fill-stone-400 text-[10px]">
                        {pt.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          )}

          {activePoint && (
            <div
              className="pointer-events-none hidden sm:block absolute top-3 px-3.5 py-2.5 rounded-xl bg-white/95 dark:bg-stone-900/95 border border-stone-200 dark:border-stone-700 shadow-xl backdrop-blur-md text-[11px] transition-all duration-200"
              style={{
                left: `${Math.min(72, Math.max(8, (activePoint.x / svgW) * 100 - 12))}%`,
              }}
            >
              <div className="flex items-center justify-between gap-4 border-b border-stone-200/70 dark:border-stone-800 pb-1.5 mb-1.5">
                <span className="font-semibold text-stone-900 dark:text-white">{activePoint.label}</span>
                <span className="font-mono text-[10px] text-stone-400">{activePoint.code}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-1.5 text-stone-500">
                  <span className="w-2 h-2 rounded-full bg-[#f05a28]" /> Health
                </span>
                <span className="font-bold text-stone-900 dark:text-white tabular-nums">{activePoint.score}%</span>
              </div>
              <div className="flex items-center justify-between gap-4 mt-1">
                <span className="inline-flex items-center gap-1.5 text-stone-500">
                  <span className="w-2 h-2 rounded-full bg-stone-400" /> Txns OK / Issue
                </span>
                <span className="font-mono text-stone-700 dark:text-stone-300 tabular-nums">
                  {activePoint.ok} / {activePoint.fail}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right 5 cols: Transaction Health Flow Ribbon */}
      <div className="lg:col-span-5 card-surface p-5 flex flex-col justify-between animate-stagger-in" style={{ '--stagger': 4 } as React.CSSProperties}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[12px] font-medium text-stone-500 dark:text-stone-400">
              Transaction Health Flow
            </div>
            <div className="text-[11px] text-stone-400 mt-0.5">
              All-time execution breakdown ({totalTransactions} total runs)
            </div>
          </div>
          {onNavigateReports && (
            <button onClick={onNavigateReports} className="text-[11px] font-semibold text-[#f05a28] hover:underline">
              {stages[1].pct}% pass rate &rarr;
            </button>
          )}
        </div>

        <div className="my-4 relative">
          <svg viewBox={`0 0 ${fw} ${fh}`} className="w-full h-36 overflow-visible">
            <defs>
              <linearGradient id="flowBand0" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#ea580c" />
                <stop offset="100%" stopColor="#f97316" />
              </linearGradient>
              <linearGradient id="flowBand1" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#f97316" />
                <stop offset="100%" stopColor="#fb923c" />
              </linearGradient>
              <linearGradient id="flowBand2" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#fb923c" />
                <stop offset="100%" stopColor="#fdba74" />
              </linearGradient>
              <linearGradient id="flowBand3" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#fdba74" />
                <stop offset="100%" stopColor="#fed7aa" />
              </linearGradient>
            </defs>

            {[0, 1, 2, 3].map((i) => {
              const x0 = i * colW;
              const x1 = (i + 1) * colW;
              const hLeft = bandHeights[i];
              const hRight = bandHeights[Math.min(3, i + 1)];
              const midX = (x0 + x1) / 2;
              const cy = fh / 2;
              const y0T = cy - hLeft / 2;
              const y0B = cy + hLeft / 2;
              const y1T = cy - hRight / 2;
              const y1B = cy + hRight / 2;

              const pathD = `M ${x0} ${y0T} C ${midX} ${y0T}, ${midX} ${y1T}, ${x1} ${y1T} L ${x1} ${y1B} C ${midX} ${y1B}, ${midX} ${y0B}, ${x0} ${y0B} Z`;
              const isHovered = hoverStage === i;

              return (
                <g
                  key={i}
                  onMouseEnter={() => setHoverStage(i)}
                  onMouseLeave={() => setHoverStage(null)}
                  className="cursor-pointer transition-opacity duration-200"
                  style={{ opacity: hoverStage !== null && !isHovered ? 0.65 : 1 }}
                >
                  <path d={pathD} fill={`url(#flowBand${i})`} />
                  {i > 0 && (
                    <line x1={x0} y1={12} x2={x0} y2={fh - 12} stroke="rgba(255,255,255,0.65)" strokeWidth="1.5" />
                  )}
                  <text
                    x={(x0 + x1) / 2}
                    y={cy + 4}
                    textAnchor="middle"
                    className={`text-[12px] font-semibold tabular-nums ${
                      i <= 1 ? 'fill-white' : 'fill-stone-800'
                    }`}
                  >
                    {stages[i].count}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="grid grid-cols-4 gap-2 pt-2 border-t border-stone-100 dark:border-stone-800/80">
          {stages.map((st, idx) => (
            <div
              key={st.label}
              onMouseEnter={() => setHoverStage(idx)}
              onMouseLeave={() => setHoverStage(null)}
              className={`text-center p-1.5 rounded-lg transition-colors cursor-pointer ${
                hoverStage === idx ? 'bg-brand-50 dark:bg-brand-500/10' : ''
              }`}
            >
              <div className="text-[11px] font-semibold text-stone-800 dark:text-stone-200 tabular-nums">
                {st.label === 'Warnings' ? `${st.count} warn` : `${st.pct}%`}
              </div>
              <div className="text-[10px] text-stone-400 truncate">{st.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
