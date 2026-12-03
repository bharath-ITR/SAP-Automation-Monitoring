import React from 'react';

const STYLES: Record<string, string> = {
  Completed: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30',
  Running: 'bg-brand-50 text-[#f05a28] dark:bg-brand-500/15 dark:text-brand-300 border-brand-200 dark:border-brand-500/30 animate-pulse',
  'In Progress': 'bg-brand-50 text-[#f05a28] dark:bg-brand-500/15 dark:text-brand-300 border-brand-200 dark:border-brand-500/30 animate-pulse',
  Failed: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400 border-rose-200 dark:border-rose-500/30',
  Cancelled: 'bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-400 border-orange-200 dark:border-orange-500/30',
  Skipped: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400 border-stone-200 dark:border-stone-700',
  Partial: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400 border-amber-200 dark:border-amber-500/30',
  Connected: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30',
  Disconnected: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400 border-stone-200 dark:border-stone-700',
  Error: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400 border-rose-200 dark:border-rose-500/30',
  Sent: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30',
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const cls = STYLES[status] || 'bg-stone-100 text-stone-600 border-stone-200';
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${cls}`}>
      {status}
    </span>
  );
};
