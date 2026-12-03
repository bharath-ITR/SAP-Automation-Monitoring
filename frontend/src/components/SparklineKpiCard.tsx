import React from 'react';
import { AnimatedNumber } from './AnimatedNumber';

interface SparklineKpiCardProps {
  title: string;
  value: number;
  decimals?: number;
  suffix?: string;
  delta?: string;
  deltaPositive?: boolean;
  subtitle?: string;
  points: number[];
  strokeColor?: string;
  delayIndex?: number;
  onClick?: () => void;
}

function buildSmoothPath(pts: number[], w: number, h: number): { line: string; lastX: number; lastY: number } {
  const safePts = pts.length >= 2 ? pts : [pts[0] ?? 50, pts[0] ?? 50];
  const min = Math.min(...safePts);
  const max = Math.max(...safePts);
  const range = max - min || 1;
  const padX = 4;
  const padY = 6;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const coords = safePts.map((v, i) => ({
    x: padX + (i / (safePts.length - 1)) * innerW,
    y: padY + innerH - ((v - min) / range) * innerH,
  }));

  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }

  const last = coords[coords.length - 1];
  return { line: d, lastX: last.x, lastY: last.y };
}

export const SparklineKpiCard: React.FC<SparklineKpiCardProps> = ({
  title,
  value,
  decimals = 0,
  suffix = '',
  delta,
  deltaPositive = true,
  subtitle,
  points,
  strokeColor = '#f05a28',
  delayIndex = 0,
  onClick,
}) => {
  const width = 128;
  const height = 46;
  const { line, lastX, lastY } = buildSmoothPath(points, width, height);

  return (
    <div
      onClick={onClick}
      style={{ '--stagger': delayIndex } as React.CSSProperties}
      className={`animate-stagger-in group p-5 ${onClick ? 'card-interactive' : 'card-surface hover:-translate-y-0.5 hover:shadow-md'}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-stone-500 dark:text-stone-400">{title}</span>
        {delta && (
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
              deltaPositive
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
            }`}
          >
            {delta}
          </span>
        )}
      </div>

      <div className="mt-3 flex items-end justify-between gap-3">
        <div>
          <div className="text-3xl font-semibold tracking-tight text-stone-900 dark:text-white leading-none">
            <AnimatedNumber value={value} decimals={decimals} suffix={suffix} />
          </div>
          {subtitle && (
            <div className="mt-1.5 text-[11px] text-stone-400 dark:text-stone-500 truncate max-w-[160px]">
              {subtitle}
            </div>
          )}
        </div>

        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="overflow-visible shrink-0 transition-transform duration-300 group-hover:scale-105"
        >
          <path
            d={line}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.2"
            strokeLinecap="round"
            className="animate-draw-stroke"
          />
          <circle cx={lastX} cy={lastY} r="3.5" fill={strokeColor} className="opacity-25 animate-ping" />
          <circle cx={lastX} cy={lastY} r="3" fill={strokeColor} />
        </svg>
      </div>
    </div>
  );
};
