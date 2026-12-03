import React from 'react';
import { LucideIcon } from 'lucide-react';
import { AnimatedNumber } from './AnimatedNumber';

interface KpiCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  accent?: 'indigo' | 'brand' | 'emerald' | 'amber' | 'rose' | 'orange' | 'slate';
  delayIndex?: number;
  onClick?: () => void;
}

const ACCENTS = {
  brand: 'text-[#f05a28] bg-[#f05a28]/10 border-[#f05a28]/20',
  indigo: 'text-[#f05a28] bg-[#f05a28]/10 border-[#f05a28]/20',
  emerald: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  amber: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/20',
  rose: 'text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/20',
  orange: 'text-orange-600 dark:text-orange-400 bg-orange-500/10 border-orange-500/20',
  slate: 'text-stone-500 dark:text-stone-400 bg-stone-500/10 border-stone-500/20',
};

export const KpiCard: React.FC<KpiCardProps> = ({
  title,
  value,
  subtitle,
  icon: Icon,
  accent = 'brand',
  delayIndex = 0,
  onClick,
}) => {
  const numericVal = typeof value === 'number' ? value : null;

  return (
    <div
      onClick={onClick}
      style={{ '--stagger': delayIndex } as React.CSSProperties}
      className={`animate-stagger-in p-4 ${
        onClick ? 'card-interactive' : 'card-surface hover:-translate-y-0.5 hover:shadow-md'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-stone-400 dark:text-stone-500">{title}</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-stone-900 dark:text-white tabular-nums">
            {numericVal !== null ? <AnimatedNumber value={numericVal} /> : value}
          </p>
          {subtitle && <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">{subtitle}</p>}
        </div>
        <div className={`p-2.5 rounded-xl border transition-transform duration-300 group-hover:scale-105 ${ACCENTS[accent]}`}>
          <Icon className="w-4 h-4" />
        </div>
      </div>
    </div>
  );
};
