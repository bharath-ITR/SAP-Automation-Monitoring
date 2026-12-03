import React, { useState, useMemo } from 'react';
import { X, Box, Grid, ArrowUpRight, Activity } from 'lucide-react';
import { AutomationExecution, TransactionExecution } from '../types';
import { buildTransactionMatrix, buildCalendarMatrix, MatrixCell } from './ActivityMatrixCard';
import { AnimatedNumber } from './AnimatedNumber';

interface ActivityDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  recentExecutions: AutomationExecution[];
  recentTransactions?: TransactionExecution[];
  latestTransactions: TransactionExecution[];
  onSelectTransaction: (id: string) => void;
}

export const ActivityDetailDrawer: React.FC<ActivityDetailDrawerProps> = ({
  open,
  onClose,
  recentExecutions,
  recentTransactions = [],
  latestTransactions,
  onSelectTransaction,
}) => {
  const [viewMode, setViewMode] = useState<'3d' | 'grid'>('3d');
  const [sourceMode, setSourceMode] = useState<'transactions' | 'calendar'>('transactions');
  const [hoveredCell, setHoveredCell] = useState<MatrixCell | null>(null);

  const txMatrix = useMemo(
    () => buildTransactionMatrix(recentTransactions, recentExecutions),
    [recentTransactions, recentExecutions]
  );
  const calMatrix = useMemo(() => buildCalendarMatrix(recentExecutions), [recentExecutions]);

  if (!open) return null;

  const activeCells = sourceMode === 'transactions' ? txMatrix.cells : calMatrix.cells;

  // Real weekday totals from actual executions
  const weekdayStats = calMatrix.rows.map((day) => {
    const dayCells = calMatrix.cells.filter((c) => c.rowLabel === day);
    const total = dayCells.reduce((sum, c) => sum + c.value, 0);
    return { day, total };
  });
  const peakDayVal = Math.max(0, ...weekdayStats.map((w) => w.total));

  const throughputPts = recentExecutions.map((e) => e.healthScorePercent ?? 0);

  const getCellPalette = (cell: MatrixCell) => {
    if (cell.severity === 'Empty') {
      return {
        dot: 'bg-stone-100 dark:bg-stone-800/70',
        top: 'bg-stone-200 dark:bg-stone-700',
        front: 'bg-stone-300 dark:bg-stone-800',
        left: 'bg-stone-300/90 dark:bg-stone-800',
      };
    }
    if (cell.severity === 'Red') {
      return {
        dot: 'bg-[#f05a28]',
        top: 'bg-[#ff8559]',
        front: 'bg-[#f05a28]',
        left: 'bg-[#bf390e]',
      };
    }
    if (cell.severity === 'Yellow') {
      return {
        dot: 'bg-brand-300 dark:bg-brand-500/70',
        top: 'bg-brand-200',
        front: 'bg-brand-300',
        left: 'bg-brand-400',
      };
    }
    return {
      dot: 'bg-brand-100 dark:bg-stone-600',
      top: 'bg-brand-100 dark:bg-stone-500',
      front: 'bg-brand-200 dark:bg-stone-600',
      left: 'bg-brand-300 dark:bg-stone-700',
    };
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        onClick={onClose}
        className="animate-backdrop-in fixed inset-0 bg-stone-950/35 backdrop-blur-[2px]"
      />

      <div className="animate-drawer-in relative z-10 w-full max-w-2xl h-full bg-white dark:bg-[#141416] border-l border-stone-200 dark:border-stone-800 shadow-2xl flex flex-col overflow-y-auto">
        <div className="px-6 py-5 border-b border-stone-100 dark:border-stone-800 flex flex-wrap items-center justify-between gap-3 sticky top-0 bg-white/95 dark:bg-[#141416]/95 backdrop-blur z-20">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-stone-900 dark:text-white">
                SAP Execution &amp; Issue Activity
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-50 text-[#f05a28] dark:bg-brand-500/15">
                {sourceMode === 'transactions' ? `${txMatrix.totalCount} Txns` : '10 Weeks'}
              </span>
            </div>
            <p className="text-xs text-stone-400 mt-0.5">
              Hover or click any 3D pillar or dot to inspect actual SAP transaction telemetry
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Data Scope Toggle: Per-Transaction vs Calendar */}
            <div className="inline-flex p-1 rounded-xl bg-stone-100 dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 text-[11px] font-medium">
              <button
                onClick={() => setSourceMode('transactions')}
                className={`px-2.5 py-1 rounded-lg transition-all ${
                  sourceMode === 'transactions'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-sm font-semibold'
                    : 'text-stone-500'
                }`}
              >
                Transactions
              </button>
              <button
                onClick={() => setSourceMode('calendar')}
                className={`px-2.5 py-1 rounded-lg transition-all ${
                  sourceMode === 'calendar'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-sm font-semibold'
                    : 'text-stone-500'
                }`}
              >
                Calendar
              </button>
            </div>

            {/* 3D | Grid Switcher */}
            <div className="inline-flex p-1 rounded-xl bg-stone-100 dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 text-xs font-medium">
              <button
                onClick={() => setViewMode('3d')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all duration-200 ${
                  viewMode === '3d'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-sm font-semibold'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                <Box className="w-3.5 h-3.5 text-[#f05a28]" /> 3D
              </button>
              <button
                onClick={() => setViewMode('grid')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all duration-200 ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-sm font-semibold'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                <Grid className="w-3.5 h-3.5 text-[#f05a28]" /> Grid
              </button>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-xl text-stone-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          <div className="grid grid-cols-4 gap-4 pb-5 border-b border-stone-100 dark:border-stone-800">
            <div>
              <div className="text-2xl font-semibold text-stone-900 dark:text-white">
                <AnimatedNumber value={txMatrix.totalCount} />
              </div>
              <div className="text-[11px] text-stone-400 mt-0.5">Logged txns</div>
            </div>
            <div>
              <div className="text-2xl font-semibold text-rose-600">
                <AnimatedNumber value={txMatrix.redCount} />
              </div>
              <div className="text-[11px] text-stone-400 mt-0.5">Red / Cancelled</div>
            </div>
            <div>
              <div className="text-2xl font-semibold text-stone-900 dark:text-white">
                <AnimatedNumber value={txMatrix.peakSec} suffix="s" />
              </div>
              <div className="text-[11px] text-stone-400 mt-0.5">Peak txn time</div>
            </div>
            <div>
              <div className="text-2xl font-semibold text-[#f05a28]">
                <AnimatedNumber value={txMatrix.runsCount} />
              </div>
              <div className="text-[11px] text-stone-400 mt-0.5">Automation runs</div>
            </div>
          </div>

          {/* 3D Isometric Stage OR 2D Grid Stage */}
          <div className="relative rounded-2xl bg-stone-50/70 dark:bg-stone-900/50 border border-stone-200/70 dark:border-stone-800 px-6 pt-14 pb-8 min-h-[290px] flex items-center justify-center overflow-hidden">
            {viewMode === '3d' ? (
              <div className="iso-stage w-full h-56 flex items-center justify-center">
                <div className="iso-plane grid grid-cols-10 gap-2 w-72">
                  {activeCells.map((cell) => {
                    const heightPx =
                      cell.value === 0
                        ? 3
                        : Math.max(12, Math.round((cell.value / Math.max(1, cell.maxValue)) * 58));
                    const isSel = hoveredCell?.id === cell.id;
                    const pal = getCellPalette(cell);
                    return (
                      <div
                        key={cell.id}
                        className={`iso-cell cursor-pointer ${isSel ? 'is-selected' : ''}`}
                        onMouseEnter={() => setHoveredCell(cell)}
                        onMouseLeave={() => setHoveredCell(null)}
                        onClick={() => {
                          if (cell.transactionId) {
                            onClose();
                            onSelectTransaction(cell.transactionId);
                          }
                        }}
                        style={{
                          '--h': `${isSel ? heightPx + 8 : heightPx}px`,
                        } as React.CSSProperties}
                      >
                        <div className="iso-pillar">
                          <div className={`iso-face iso-top rounded-[2px] ${pal.top}`} />
                          <div className={`iso-face iso-front ${pal.front}`} />
                          <div className={`iso-face iso-left ${pal.left}`} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="w-full max-w-lg">
                <div className="grid grid-cols-10 gap-2.5">
                  {activeCells.map((cell) => {
                    const pal = getCellPalette(cell);
                    return (
                      <div
                        key={cell.id}
                        onMouseEnter={() => setHoveredCell(cell)}
                        onMouseLeave={() => setHoveredCell(null)}
                        onClick={() => {
                          if (cell.transactionId) {
                            onClose();
                            onSelectTransaction(cell.transactionId);
                          }
                        }}
                        className={`aspect-square rounded-full cursor-pointer transition-all duration-200 hover:scale-125 ${pal.dot} ${
                          cell.isToday && sourceMode === 'calendar'
                            ? 'ring-2 ring-[#f05a28] ring-offset-2 dark:ring-offset-stone-900'
                            : ''
                        }`}
                      />
                    );
                  })}
                </div>
                <div className="mt-3 flex justify-between text-[11px] text-stone-400">
                  <span>{sourceMode === 'transactions' ? 'Oldest transaction' : '10 weeks ago'}</span>
                  <span>{sourceMode === 'transactions' ? 'Latest transaction' : 'This week'}</span>
                </div>
              </div>
            )}

            {hoveredCell && (
              <div className="animate-pop-tooltip pointer-events-none absolute top-3 left-1/2 z-30 px-4 py-2.5 rounded-xl bg-stone-950 text-white shadow-2xl border border-stone-800 text-xs min-w-[220px]">
                <div className="font-semibold">{hoveredCell.label}</div>
                <div className="flex items-center gap-2 mt-1 text-brand-300 font-bold tabular-nums">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      hoveredCell.severity === 'Red'
                        ? 'bg-rose-500'
                        : hoveredCell.severity === 'Yellow'
                        ? 'bg-amber-400'
                        : hoveredCell.severity === 'Green'
                        ? 'bg-emerald-400'
                        : 'bg-stone-500'
                    }`}
                  />
                  {sourceMode === 'transactions'
                    ? `${hoveredCell.severity} • ${hoveredCell.durationSec}s`
                    : `${hoveredCell.value} transactions executed`}
                </div>
                <div className="text-[11px] text-stone-400 mt-0.5">{hoveredCell.sublabel}</div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-stone-200/80 dark:border-stone-800 p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-stone-800 dark:text-stone-200">Weekday rhythm</span>
                <span className="text-[11px] text-stone-400">Real txns by weekday</span>
              </div>
              <div className="h-24 flex items-end justify-between gap-2 pt-2">
                {weekdayStats.map((w) => {
                  const pct = w.total === 0 ? 6 : Math.max(16, Math.round((w.total / Math.max(1, peakDayVal)) * 100));
                  const isMax = peakDayVal > 0 && w.total === peakDayVal;
                  return (
                    <div key={w.day} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end" title={`${w.day}: ${w.total} txns`}>
                      <div
                        className={`w-full rounded-t-md animate-grow-y transition-all ${
                          w.total === 0
                            ? 'bg-stone-100 dark:bg-stone-800/60'
                            : isMax
                            ? 'bg-[#f05a28]'
                            : 'bg-brand-300 dark:bg-brand-600/70'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                      <span className="text-[10px] text-stone-400">{w.day}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-stone-200/80 dark:border-stone-800 p-4 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-stone-800 dark:text-stone-200">Health throughput</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-500">
                  <Activity className="w-3 h-3 text-[#f05a28]" /> {throughputPts.length} runs
                </span>
              </div>
              {throughputPts.length >= 2 ? (
                <svg viewBox="0 0 220 68" className="w-full h-20 my-2 overflow-visible">
                  <polyline
                    fill="none"
                    stroke="#f05a28"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="animate-draw-stroke"
                    points={throughputPts
                      .map((v, i) => {
                        const x = (i / Math.max(1, throughputPts.length - 1)) * 210 + 5;
                        const y = 60 - (Math.min(100, Math.max(0, v)) / 100) * 50;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                </svg>
              ) : (
                <div className="h-20 flex items-center justify-center text-xs text-stone-400">
                  {throughputPts.length === 1 ? `Single run recorded (${throughputPts[0]}% health)` : 'No runs recorded yet'}
                </div>
              )}
              <div className="text-[11px] text-stone-400">Latest {throughputPts.length} automation cycle(s)</div>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-400 mb-3">
              Latest Transaction Performance
            </h3>
            <div className="space-y-2">
              {latestTransactions.slice(0, 6).map((tx) => {
                const durSec = Math.max(1, Math.round((tx.durationMs || 0) / 1000));
                const barPct = Math.min(100, Math.max(10, Math.round((durSec / 60) * 100)));
                const barColor =
                  tx.healthRating === 'Red'
                    ? 'bg-rose-500'
                    : tx.healthRating === 'Yellow'
                    ? 'bg-amber-500'
                    : 'bg-[#f05a28]';
                return (
                  <div
                    key={tx._id}
                    onClick={() => {
                      onClose();
                      onSelectTransaction(tx._id);
                    }}
                    className="group p-3 rounded-xl border border-stone-200/70 dark:border-stone-800 hover:border-brand-300 dark:hover:border-brand-600 flex items-center justify-between gap-4 cursor-pointer transition-all hover:bg-stone-50 dark:hover:bg-stone-900/50"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="px-2 py-1 rounded-lg bg-stone-100 dark:bg-stone-800 font-mono text-[11px] font-bold text-stone-800 dark:text-stone-200">
                        {tx.tcode}
                      </span>
                      <div className="truncate">
                        <div className="text-xs font-medium text-stone-900 dark:text-white truncate">{tx.tcodeName}</div>
                        <div className="text-[11px] text-stone-400">{tx.healthRating} • {durSec}s</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="w-24 h-1.5 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                        <div className={`h-full rounded-full ${barColor} animate-grow-x`} style={{ width: `${barPct}%` }} />
                      </div>
                      <ArrowUpRight className="w-3.5 h-3.5 text-stone-400 group-hover:text-[#f05a28] transition-colors" />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
