import React, { useState, useMemo } from 'react';
import { Maximize2, Box, Grid } from 'lucide-react';
import { AutomationExecution, TransactionExecution } from '../types';
import { AnimatedNumber } from './AnimatedNumber';

export interface MatrixCell {
  id: string;
  transactionId?: string;
  tcode?: string;
  dateKey: string;
  rowLabel: string;
  colLabel: string;
  value: number;
  severity: 'Green' | 'Yellow' | 'Red' | 'Empty';
  durationSec: number;
  issuesCount: number;
  runsCount: number;
  okCount: number;
  failCount: number;
  maxValue: number;
  label: string;
  sublabel: string;
  isToday: boolean;
}

interface ActivityMatrixCardProps {
  recentExecutions: AutomationExecution[];
  recentTransactions?: TransactionExecution[];
  onOpenDrawer: () => void;
  onSelectTransaction?: (id: string) => void;
}

function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Build a real per-transaction matrix from recent TransactionExecution rows (one cell per actual SAP transaction executed),
 * OR a 10-week calendar matrix from AutomationExecution rows.
 */
export function buildTransactionMatrix(
  recentTransactions: TransactionExecution[] = [],
  recentExecutions: AutomationExecution[] = []
): {
  cells: MatrixCell[];
  totalCount: number;
  redCount: number;
  peakSec: number;
  avgSec: number;
  runsCount: number;
} {
  const todayKey = toLocalDateKey(new Date());
  const txList = recentTransactions.slice(-70); // up to last 70 real transaction executions

  if (!txList.length) {
    return {
      cells: [],
      totalCount: 0,
      redCount: 0,
      peakSec: 0,
      avgSec: 0,
      runsCount: recentExecutions.length,
    };
  }

  let peakSec = 0;
  let sumSec = 0;
  let redCount = 0;

  const cells: MatrixCell[] = txList.map((tx) => {
    const durSec = Math.max(1, Math.round((tx.durationMs || 0) / 1000));
    const issues = (tx.errorsCount || 0) + (tx.warningsCount || 0);
    const isRed = tx.healthRating === 'Red' || tx.status === 'Failed' || tx.status === 'Cancelled';
    const isYellow = !isRed && tx.healthRating === 'Yellow';
    if (isRed) redCount++;
    if (durSec > peakSec) peakSec = durSec;
    sumSec += durSec;

    // Height/intensity weight combines duration and issue severity
    const severityScore = isRed ? 45 + (tx.errorsCount || 1) * 8 : isYellow ? 22 + (tx.warningsCount || 1) * 4 : 10;
    const value = severityScore + Math.min(40, durSec);
    const dateKey = tx.startedAt ? toLocalDateKey(new Date(tx.startedAt)) : todayKey;

    return {
      id: tx._id,
      transactionId: tx._id,
      tcode: tx.tcode,
      dateKey,
      rowLabel: tx.tcode,
      colLabel: tx.executionCode,
      value,
      severity: isRed ? 'Red' : isYellow ? 'Yellow' : 'Green',
      durationSec: durSec,
      issuesCount: issues,
      runsCount: 1,
      okCount: isRed ? 0 : 1,
      failCount: isRed ? 1 : 0,
      maxValue: 0,
      label: `${tx.tcode} — ${tx.tcodeName}`,
      sublabel: `${tx.executionCode} • ${tx.status}/${tx.healthRating} • ${durSec}s${
        issues ? ` • ${tx.errorsCount || 0} err / ${tx.warningsCount || 0} warn` : ''
      }`,
      isToday: dateKey === todayKey,
    };
  });

  const maxVal = Math.max(1, ...cells.map((c) => c.value));
  for (const c of cells) c.maxValue = maxVal;

  return {
    cells,
    totalCount: txList.length,
    redCount,
    peakSec,
    avgSec: Math.round(sumSec / txList.length),
    runsCount: new Set(txList.map((t) => t.executionId)).size || recentExecutions.length,
  };
}

export function buildCalendarMatrix(recentExecutions: AutomationExecution[]): {
  cells: MatrixCell[];
  rows: string[];
  totalEvents: number;
  totalRuns: number;
  activeDays: number;
  peakValue: number;
  avgValue: number;
} {
  const rowLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const numCols = 10;

  const byDate = new Map<string, AutomationExecution[]>();
  for (const ex of recentExecutions) {
    if (!ex.startedAt) continue;
    const key = toLocalDateKey(new Date(ex.startedAt));
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key)!.push(ex);
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = toLocalDateKey(today);
  const todayWeekdayIdx = (today.getDay() + 6) % 7;
  const currentWeekMonday = new Date(today);
  currentWeekMonday.setDate(today.getDate() - todayWeekdayIdx);

  const gridStartMonday = new Date(currentWeekMonday);
  gridStartMonday.setDate(currentWeekMonday.getDate() - (numCols - 1) * 7);

  const cells: MatrixCell[] = [];
  let maxVal = 0;
  let totalEvents = 0;
  let totalRuns = 0;
  let activeDays = 0;

  for (let r = 0; r < rowLabels.length; r++) {
    for (let c = 0; c < numCols; c++) {
      const cellDate = new Date(gridStartMonday);
      cellDate.setDate(gridStartMonday.getDate() + c * 7 + r);
      const dateKey = toLocalDateKey(cellDate);
      const dayRuns = byDate.get(dateKey) || [];

      const txSum = dayRuns.reduce((sum, ex) => sum + (ex.totalTransactions || 0), 0);
      const okSum = dayRuns.reduce((sum, ex) => sum + (ex.successfulTransactions || 0), 0);
      const failSum = dayRuns.reduce(
        (sum, ex) => sum + (ex.failedTransactions || 0) + (ex.cancelledTransactions || 0),
        0
      );
      const avgHealth = dayRuns.length
        ? Math.round(dayRuns.reduce((sum, ex) => sum + (ex.healthScorePercent || 0), 0) / dayRuns.length)
        : 0;

      if (txSum > maxVal) maxVal = txSum;
      if (dayRuns.length > 0) {
        activeDays++;
        totalEvents += txSum;
        totalRuns += dayRuns.length;
      }

      cells.push({
        id: dateKey,
        dateKey,
        rowLabel: rowLabels[r],
        colLabel: `W${c + 1}`,
        value: txSum,
        severity: dayRuns.length === 0 ? 'Empty' : failSum > 0 ? 'Red' : 'Green',
        durationSec: 0,
        issuesCount: failSum,
        runsCount: dayRuns.length,
        okCount: okSum,
        failCount: failSum,
        maxValue: 0,
        label: cellDate.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
        sublabel:
          dayRuns.length === 0
            ? 'No executions recorded'
            : `${dayRuns.length} run(s) • ${okSum} OK / ${failSum} Failed/Cancelled • ${avgHealth}% health`,
        isToday: dateKey === todayKey,
      });
    }
  }

  const safeMax = Math.max(1, maxVal);
  for (const cell of cells) cell.maxValue = safeMax;

  return {
    cells,
    rows: rowLabels,
    totalEvents,
    totalRuns,
    activeDays,
    peakValue: maxVal,
    avgValue: activeDays > 0 ? Math.round(totalEvents / activeDays) : 0,
  };
}

export const ActivityMatrixCard: React.FC<ActivityMatrixCardProps> = ({
  recentExecutions,
  recentTransactions = [],
  onOpenDrawer,
  onSelectTransaction,
}) => {
  const [hoveredCell, setHoveredCell] = useState<MatrixCell | null>(null);
  const [miniMode, setMiniMode] = useState<'grid' | '3d'>('grid');

  const txMatrix = useMemo(
    () => buildTransactionMatrix(recentTransactions, recentExecutions),
    [recentTransactions, recentExecutions]
  );

  const getCellPalette = (cell: MatrixCell) => {
    if (cell.severity === 'Red') {
      return {
        dot: 'bg-[#f05a28] shadow-[0_0_8px_rgba(240,90,40,0.45)]',
        top: 'bg-[#ff794b]',
        front: 'bg-[#f05a28]',
        left: 'bg-[#c43d12]',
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
      dot: 'bg-brand-100 dark:bg-stone-700',
      top: 'bg-brand-100 dark:bg-stone-600',
      front: 'bg-brand-200 dark:bg-stone-700',
      left: 'bg-brand-300 dark:bg-stone-800',
    };
  };

  const colsClass = txMatrix.cells.length <= 17 ? 'grid-cols-6' : 'grid-cols-10';

  return (
    <div
      className="card-surface p-5 flex flex-col justify-between animate-stagger-in hover:border-stone-300 dark:hover:border-stone-700"
      style={{ '--stagger': 6 } as React.CSSProperties}
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-[12px] font-medium text-stone-500 dark:text-stone-400">
              Execution &amp; Issue Matrix
            </span>
            <span className="ml-2 text-[10px] text-stone-400">
              Last {txMatrix.runsCount} run(s)
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="inline-flex p-0.5 rounded-lg bg-stone-100 dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 text-[10px]">
              <button
                onClick={() => setMiniMode('grid')}
                className={`p-1 rounded-md transition-all ${
                  miniMode === 'grid'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-sm'
                    : 'text-stone-400'
                }`}
                title="2D Transaction Grid"
              >
                <Grid className="w-3 h-3" />
              </button>
              <button
                onClick={() => setMiniMode('3d')}
                className={`p-1 rounded-md transition-all ${
                  miniMode === '3d'
                    ? 'bg-white dark:bg-stone-800 text-[#f05a28] shadow-sm'
                    : 'text-stone-400'
                }`}
                title="3D Isometric View"
              >
                <Box className="w-3 h-3" />
              </button>
            </div>
            <button
              onClick={onOpenDrawer}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold text-stone-600 dark:text-stone-300 bg-stone-100 hover:bg-brand-50 hover:text-[#f05a28] dark:bg-stone-800 dark:hover:bg-brand-500/20 transition-colors"
              title="Open full interactive 3D inspector"
            >
              <span>Inspect</span>
              <Maximize2 className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>

        <div className="mt-2 flex items-end justify-between">
          <div>
            <div className="text-3xl font-semibold tracking-tight text-stone-900 dark:text-white">
              <AnimatedNumber value={txMatrix.totalCount} />
            </div>
            <div className="text-[10px] text-stone-400 mt-0.5">
              real transactions • {txMatrix.redCount} Red/Cancelled
            </div>
          </div>
          <div className="flex gap-4 text-right text-[11px]">
            <div>
              <div className="text-stone-400">Peak</div>
              <div className="font-semibold text-stone-800 dark:text-stone-200 tabular-nums">{txMatrix.peakSec}s</div>
            </div>
            <div>
              <div className="text-stone-400">Avg</div>
              <div className="font-semibold text-stone-800 dark:text-stone-200 tabular-nums">{txMatrix.avgSec}s</div>
            </div>
          </div>
        </div>
      </div>

      {/* Real Executed Transactions Dot Grid OR Mini 3D Isometric Bars */}
      <div className="relative mt-4 min-h-[152px] flex items-center justify-center" onClick={onOpenDrawer}>
        {txMatrix.cells.length === 0 ? (
          <div className="text-xs text-stone-400 text-center">No transaction executions recorded yet.</div>
        ) : miniMode === 'grid' ? (
          <div className="w-full cursor-pointer">
            <div className={`grid ${colsClass} gap-1.5`}>
              {txMatrix.cells.map((cell) => {
                const pal = getCellPalette(cell);
                return (
                  <div
                    key={cell.id}
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      setHoveredCell(cell);
                    }}
                    onMouseLeave={() => setHoveredCell(null)}
                    onClick={(e) => {
                      if (cell.transactionId && onSelectTransaction) {
                        e.stopPropagation();
                        onSelectTransaction(cell.transactionId);
                      }
                    }}
                    className={`aspect-square rounded-full transition-all duration-200 hover:scale-125 ${pal.dot}`}
                  />
                );
              })}
            </div>
            <div className="mt-3 flex items-center justify-between text-[10px] text-stone-400">
              <span>Oldest shown</span>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-brand-100" /> OK</span>
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-brand-300" /> Warn</span>
                <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#f05a28]" /> Red</span>
              </div>
              <span>Latest</span>
            </div>
          </div>
        ) : (
          <div className="w-full h-36 flex items-center justify-center overflow-hidden cursor-pointer iso-stage">
            <div className="iso-plane grid grid-cols-10 gap-1 w-44">
              {txMatrix.cells.map((cell) => {
                const hPx = Math.max(6, Math.round((cell.value / Math.max(1, cell.maxValue)) * 34));
                const pal = getCellPalette(cell);
                return (
                  <div
                    key={cell.id}
                    className="iso-cell"
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      setHoveredCell(cell);
                    }}
                    onMouseLeave={() => setHoveredCell(null)}
                    style={{ '--h': `${hPx}px` } as React.CSSProperties}
                  >
                    <div className="iso-pillar">
                      <div className={`iso-face iso-top rounded-[1px] ${pal.top}`} />
                      <div className={`iso-face iso-front ${pal.front}`} />
                      <div className={`iso-face iso-left ${pal.left}`} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {hoveredCell && (
          <div className="pointer-events-none animate-pop-tooltip absolute -top-4 left-1/2 z-20 px-3 py-2 rounded-xl bg-stone-950 text-white shadow-2xl border border-stone-800 text-[11px] whitespace-nowrap">
            <div className="font-semibold text-stone-100">{hoveredCell.label}</div>
            <div className="flex items-center gap-1.5 mt-0.5 text-brand-300 font-bold tabular-nums">
              <span
                className={`w-2 h-2 rounded-full ${
                  hoveredCell.severity === 'Red'
                    ? 'bg-rose-500'
                    : hoveredCell.severity === 'Yellow'
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
                }`}
              />
              {hoveredCell.severity} • {hoveredCell.durationSec}s
            </div>
            <div className="text-[10px] text-stone-400 mt-0.5">{hoveredCell.sublabel}</div>
          </div>
        )}
      </div>
    </div>
  );
};
