import React from 'react';
import { HealthRating } from '../types';

const STYLES: Record<HealthRating, string> = {
  Green: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30',
  Yellow: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400 border-amber-200 dark:border-amber-500/30',
  Red: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400 border-rose-200 dark:border-rose-500/30',
  Unknown: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400 border-stone-200 dark:border-stone-700',
};

const DOTS: Record<HealthRating, string> = {
  Green: 'bg-emerald-500',
  Yellow: 'bg-amber-500',
  Red: 'bg-rose-500 animate-pulse',
  Unknown: 'bg-stone-400',
};

export const HealthBadge: React.FC<{ health: HealthRating }> = ({ health }) => {
  const h = health || 'Unknown';
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${STYLES[h]}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${DOTS[h]}`} />
      {h}
    </span>
  );
};
