import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  AlertTriangle,
  Clock,
  Calendar,
  ArrowUpRight,
  Layers,
  ShieldAlert,
  CheckCircle2,
  ChevronRight,
} from 'lucide-react';
import api from '../services/api';
import { RootState } from '../store';
import { HealthBadge } from '../components/HealthBadge';
import { StatusBadge } from '../components/StatusBadge';
import { SparklineKpiCard } from '../components/SparklineKpiCard';
import { HealthTrendFlowRow } from '../components/HealthTrendFlowRow';
import { ActivityMatrixCard } from '../components/ActivityMatrixCard';
import { ActivityDetailDrawer } from '../components/ActivityDetailDrawer';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { AutomationExecution, SapSystem, TransactionExecution, RecurringIssue } from '../types';

interface OverviewResponse {
  kpis: {
    totalSystems: number;
    totalExecutions: number;
    totalTransactions: number;
    successfulTransactions: number;
    failedTransactions: number;
    cancelledTransactions: number;
    totalWarnings?: number;
    greenSystems: number;
    yellowSystems: number;
    redSystems: number;
    lastExecutionAt: string | null;
    lastExecutionStatus: string;
    lastExecutionDurationMs: number;
    nextScheduledAt: string | null;
    overallHealthPercent: number;
  };
  systems: SapSystem[];
  latestExecution: AutomationExecution | null;
  latestTransactions: TransactionExecution[];
  recentExecutions: AutomationExecution[];
  recentTransactions?: TransactionExecution[];
  tcodeHealth: Array<{ _id: string; green: number; yellow: number; red: number; cancelled: number }>;
  topRecurringIssues?: RecurringIssue[];
}

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [periodTab, setPeriodTab] = useState<'Quarter' | 'Month' | 'Week' | 'All'>('Week');
  const [healthTab, setHealthTab] = useState<'All' | 'Recurring' | 'Critical'>('All');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const liveRunning = useSelector((s: RootState) => s.execution.isRunning);
  const liveCompletedCount = useSelector((s: RootState) => s.execution.completedCount);
  const prevRunningRef = useRef(liveRunning);

  const fetchOverview = useCallback(async () => {
    try {
      const res = await api.get<OverviewResponse>('/dashboard/overview');
      setData(res.data);
      setError('');
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to load dashboard overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
    const timer = setInterval(fetchOverview, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [fetchOverview]);

  useEffect(() => {
    if (prevRunningRef.current && !liveRunning) {
      fetchOverview();
    } else if (liveRunning && liveCompletedCount > 0) {
      fetchOverview();
    }
    prevRunningRef.current = liveRunning;
  }, [liveRunning, liveCompletedCount, fetchOverview]);

  const filteredExecutions = useMemo(() => {
    const all = data?.recentExecutions || [];
    if (periodTab === 'All') return all;
    const days = periodTab === 'Week' ? 7 : periodTab === 'Month' ? 30 : 90;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    cutoff.setHours(0, 0, 0, 0);
    return all.filter((e) => new Date(e.startedAt).getTime() >= cutoff.getTime());
  }, [data, periodTab]);

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-10 w-64 rounded-xl bg-stone-200/70 dark:bg-stone-800 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-white dark:bg-[#161618] border border-stone-200/70 dark:border-stone-800 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-white dark:bg-[#161618] border border-stone-200/70 dark:border-stone-800 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 text-sm">
        {error || 'No dashboard data available.'}
      </div>
    );
  }

  const { kpis, systems, latestExecution, latestTransactions, tcodeHealth, topRecurringIssues = [] } = data;

  // Sparkline points derived strictly from real executions (no fake placeholders)
  const txnSpark = filteredExecutions.length
    ? filteredExecutions.map((e) => e.totalTransactions || 0)
    : [kpis.totalTransactions || 0];
  const healthSpark = filteredExecutions.length
    ? filteredExecutions.map((e) => e.healthScorePercent ?? 0)
    : [kpis.overallHealthPercent || 0];
  const durSpark = filteredExecutions.length
    ? filteredExecutions.map((e) => Math.max(1, Math.round((e.durationMs || 0) / 1000)))
    : [Math.round((kpis.lastExecutionDurationMs || 0) / 1000)];

  const warningsTotal = kpis.totalWarnings ?? latestExecution?.warningsCount ?? 0;
  const avgDurationSec = Math.round((kpis.lastExecutionDurationMs || 0) / 1000);

  // Transaction suite category segmentation (real counts from tcodeHealth)
  const catGroups = [
    { name: 'OS & Buffers', codes: ['ST06', 'ST02', 'SICK', 'DBACOCKPIT'], color: 'bg-stone-900 dark:bg-stone-100' },
    { name: 'Logs & Dumps', codes: ['SM21', 'ST22'], color: 'bg-[#f05a28]' },
    { name: 'Jobs & Locks', codes: ['SM37', 'SM12', 'SM13', 'SM50', 'SM51', 'SM66'], color: 'bg-brand-300' },
    { name: 'Queues & IDocs', codes: ['SP01', 'SMQ1', 'SMQ2', 'SM58', 'WE02'], color: 'bg-stone-300 dark:bg-stone-700' },
  ];
  const catCounts = catGroups.map((g) => {
    const matched = tcodeHealth.filter((t) => g.codes.includes(t._id));
    const total = matched.reduce((acc, t) => acc + t.green + t.yellow + t.red + t.cancelled, 0);
    return { ...g, total };
  });
  const catSum = Math.max(1, catCounts.reduce((acc, c) => acc + c.total, 0));

  // Real weekday totals from filteredExecutions (Mon=0..Sun=6), highlighting actual today
  const todayWeekdayIdx = (new Date().getDay() + 6) % 7;
  const weekdayTotals = [0, 0, 0, 0, 0, 0, 0];
  for (const ex of filteredExecutions) {
    const idx = (new Date(ex.startedAt).getDay() + 6) % 7;
    weekdayTotals[idx] += ex.totalTransactions || 0;
  }
  const dailyBars = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, idx) => ({
    day: d,
    val: weekdayTotals[idx],
    isToday: idx === todayWeekdayIdx,
  }));
  const maxBar = Math.max(1, ...dailyBars.map((b) => b.val));

  const successRate = kpis.totalTransactions
    ? Math.round((kpis.successfulTransactions / kpis.totalTransactions) * 100)
    : 0;
  const zeroFailRate = kpis.totalTransactions
    ? Math.max(0, Math.round(((kpis.totalTransactions - kpis.failedTransactions - kpis.cancelledTransactions) / kpis.totalTransactions) * 100))
    : 100;

  return (
    <div className="space-y-6">
      {/* Page Title & Timeframe Switcher (matching video header) */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900 dark:text-white">
            Analytics
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            Health, utilization &amp; recurring SAP anomaly tracking across {kpis.totalSystems} landscape(s) • 17 core transactions
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden md:flex items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#161618] border border-stone-200/80 dark:border-stone-800">
              <Clock className="w-3.5 h-3.5 text-[#f05a28]" />
              {kpis.lastExecutionAt ? new Date(kpis.lastExecutionAt).toLocaleString() : 'Never run'}
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#161618] border border-stone-200/80 dark:border-stone-800">
              <Calendar className="w-3.5 h-3.5 text-emerald-500" />
              Next: {kpis.nextScheduledAt ? new Date(kpis.nextScheduledAt).toLocaleDateString() : 'Manual'}
            </span>
          </div>

          <div className="inline-flex p-1 rounded-xl bg-stone-200/60 dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 text-xs font-medium">
            {(['Quarter', 'Month', 'Week', 'All'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setPeriodTab(tab)}
                className={`px-3 py-1 rounded-lg transition-all duration-200 ${
                  periodTab === tab
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-sm font-semibold'
                    : 'text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Top 5 Recurring Problems Alert Section (Last 7 Days - 3+ Different Days - Highlighted in RED) */}
      {topRecurringIssues.length > 0 && (
        <div
          className="animate-stagger-in rounded-2xl bg-rose-50/90 dark:bg-rose-950/35 border-2 border-rose-500 p-5 shadow-sm"
          style={{ '--stagger': 0 } as React.CSSProperties}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-rose-600 text-white shadow-sm">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-rose-700 dark:text-rose-300">
                  Top {topRecurringIssues.length} Recurring Problems (Last 7 Days — 3+ Different Days)
                </h2>
                <p className="text-[11px] text-rose-600/80 dark:text-rose-400">
                  Escalated to RED priority automatically with root cause and corrective actions
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-600 text-white uppercase tracking-wider animate-pulse">
              Recurring Alert
            </span>
          </div>

          <div className="space-y-2.5">
            {topRecurringIssues.map((issue, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-xl bg-white dark:bg-[#161618] border border-rose-200 dark:border-rose-800/80 text-xs transition-all duration-200 hover:border-rose-400"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-rose-600">#{idx + 1}</span>
                    <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-bold text-[10px]">
                      RECURRING ({issue.distinctDays} days)
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-stone-900 dark:bg-stone-800 text-white font-mono font-bold text-[10px]">
                      {issue.tcode}
                    </span>
                    <span className="font-semibold text-rose-700 dark:text-rose-300">{issue.message}</span>
                  </div>
                  <span className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold tabular-nums">
                    {issue.totalOccurrences} occurrence(s)
                  </span>
                </div>
                {issue.errorMessage && issue.errorMessage !== issue.message && (
                  <div className="mt-1.5 text-rose-700 dark:text-rose-300">
                    <strong>SAP Error:</strong> {issue.errorMessage}
                  </div>
                )}
                {issue.rootCause && (
                  <div className="mt-1 text-stone-600 dark:text-stone-300">
                    <strong>Likely Root Cause:</strong> {issue.rootCause}
                  </div>
                )}
                {(issue.correctiveAction || issue.action) && (
                  <div className="mt-1 text-stone-800 dark:text-stone-200">
                    <strong>Corrective Action:</strong> {issue.correctiveAction || issue.action}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Row 1: Top 3 Sparkline KPI Cards (matching Billable hours / Utilization / Avg. response) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <SparklineKpiCard
          title="Transactions Monitored"
          value={kpis.totalTransactions}
          delta={`${kpis.totalExecutions} runs`}
          deltaPositive={true}
          subtitle={`${kpis.successfulTransactions} completed • ${kpis.failedTransactions + kpis.cancelledTransactions} issues`}
          points={txnSpark}
          strokeColor="#f05a28"
          delayIndex={0}
          onClick={() => navigate('/transactions')}
        />
        <SparklineKpiCard
          title="System Health Rate"
          value={kpis.overallHealthPercent}
          suffix="%"
          delta={kpis.lastExecutionStatus}
          deltaPositive={kpis.overallHealthPercent >= 75}
          subtitle={`Green: ${kpis.greenSystems} • Yellow: ${kpis.yellowSystems} • Red: ${kpis.redSystems}`}
          points={healthSpark}
          strokeColor="#f05a28"
          delayIndex={1}
          onClick={() => navigate('/systems')}
        />
        <SparklineKpiCard
          title="Last Run Duration"
          value={avgDurationSec}
          suffix="s"
          delta={`${kpis.cancelledTransactions} cancelled`}
          deltaPositive={kpis.cancelledTransactions === 0}
          subtitle="Full SAP GUI sweep runtime"
          points={durSpark}
          strokeColor="#f05a28"
          delayIndex={2}
          onClick={() => navigate('/executions')}
        />
      </div>

      {/* Row 2: Dual-Line Trend + Transaction Health Flow Ribbon */}
      <HealthTrendFlowRow
        recentExecutions={filteredExecutions}
        totalTransactions={kpis.totalTransactions}
        successfulTransactions={kpis.successfulTransactions}
        failedTransactions={kpis.failedTransactions}
        cancelledTransactions={kpis.cancelledTransactions}
        warningsCount={warningsTotal}
        overallHealthPercent={kpis.overallHealthPercent}
        onNavigateReports={() => navigate('/reports')}
      />

      {/* Row 3: Operational Trio (matching Delivery & team row in the video!) */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-stone-900 dark:text-white">Operations &amp; activity</h2>
            <span className="text-xs text-stone-400">
              {kpis.totalSystems} active system(s) • 17 transaction checks
            </span>
          </div>
          <button
            onClick={() => setDrawerOpen(true)}
            className="text-xs font-medium text-[#f05a28] hover:underline inline-flex items-center gap-1"
          >
            Open 3D Activity Explorer <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Card 1: Transaction Mix & Daily Pulse (inspired by Billable hours card) */}
          <div className="card-surface p-5 flex flex-col justify-between animate-stagger-in" style={{ '--stagger': 5 } as React.CSSProperties}>
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-stone-500 dark:text-stone-400">
                  Transaction Suite Coverage
                </span>
                <span className="text-[11px] font-semibold text-emerald-600">100% active</span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-3xl font-semibold tracking-tight text-stone-900 dark:text-white">
                  <AnimatedNumber value={kpis.totalTransactions} />
                </span>
                <span className="text-xs text-stone-400">checks logged</span>
              </div>

              {/* Segmented category bar */}
              <div className="mt-4 flex h-2 w-full rounded-full overflow-hidden gap-0.5 bg-stone-100 dark:bg-stone-800">
                {catCounts.map((c) => (
                  <div
                    key={c.name}
                    className={`${c.color} h-full animate-grow-x transition-all`}
                    style={{ width: `${Math.max(8, Math.round((c.total / catSum) * 100))}%` }}
                    title={`${c.name}: ${c.total} executions`}
                  />
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-stone-500">
                {catCounts.map((c) => (
                  <span key={c.name} className="inline-flex items-center gap-1">
                    <span className={`w-2 h-2 rounded-full ${c.color}`} />
                    {c.name}
                  </span>
                ))}
              </div>
            </div>

            {/* Bottom 7-day miniature bars highlighting actual today */}
            <div className="mt-5 pt-4 border-t border-stone-100 dark:border-stone-800/80">
              <div className="h-20 flex items-end justify-between gap-2">
                {dailyBars.map((b) => (
                  <div key={b.day} className="flex-1 flex flex-col items-center gap-1 h-full justify-end" title={`${b.day}: ${b.val} txns`}>
                    <div
                      className={`w-full rounded-md animate-grow-y transition-all duration-300 ${
                        b.val === 0
                          ? 'bg-stone-100 dark:bg-stone-800/50'
                          : b.isToday
                          ? 'bg-[#f05a28] shadow-sm shadow-[#f05a28]/40'
                          : 'bg-brand-300/80 dark:bg-brand-600/60 hover:bg-brand-400'
                      }`}
                      style={{ height: `${b.val === 0 ? 8 : Math.max(20, Math.round((b.val / maxBar) * 100))}%` }}
                    />
                    <span className={`text-[10px] ${b.isToday ? 'font-bold text-[#f05a28]' : 'text-stone-400'}`}>
                      {b.day}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Card 2: Real Executed Transactions Dot Matrix + 3D Isometric Card */}
          <ActivityMatrixCard
            recentExecutions={data.recentExecutions}
            recentTransactions={data.recentTransactions || latestTransactions}
            onOpenDrawer={() => setDrawerOpen(true)}
            onSelectTransaction={(id) => navigate(`/transactions/${id}`)}
          />

          {/* Card 3: System & Recurring Health (inspired by Delivery health card) */}
          <div className="card-surface p-5 flex flex-col justify-between animate-stagger-in" style={{ '--stagger': 7 } as React.CSSProperties}>
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-stone-500 dark:text-stone-400">
                  Delivery &amp; System Health
                </span>
                <div className="inline-flex p-0.5 rounded-lg bg-stone-100 dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 text-[10px]">
                  {(['All', 'Recurring', 'Critical'] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setHealthTab(t)}
                      className={`px-2 py-0.5 rounded-md transition-all ${
                        healthTab === t
                          ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-white font-semibold shadow-sm'
                          : 'text-stone-400'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 space-y-3.5">
                {healthTab === 'All' && (
                  <>
                    <div>
                      <div className="flex justify-between text-xs">
                        <span className="text-stone-700 dark:text-stone-300 font-medium">Transaction Success</span>
                        <span className="font-semibold tabular-nums">{successRate}%</span>
                      </div>
                      <div className="text-[10px] text-stone-400 mb-1">
                        {kpis.successfulTransactions} of {kpis.totalTransactions} completed cleanly
                      </div>
                      <div className="h-1.5 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-500 animate-grow-x" style={{ width: `${successRate}%` }} />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-xs">
                        <span className="text-stone-700 dark:text-stone-300 font-medium">Zero-Failure Stability</span>
                        <span className="font-semibold tabular-nums">{zeroFailRate}%</span>
                      </div>
                      <div className="text-[10px] text-stone-400 mb-1">
                        {kpis.failedTransactions + kpis.cancelledTransactions} failed or cancelled runs
                      </div>
                      <div className="h-1.5 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                        <div className="h-full rounded-full bg-[#f05a28] animate-grow-x" style={{ width: `${zeroFailRate}%` }} />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-xs">
                        <span className="text-stone-700 dark:text-stone-300 font-medium">Recurring Issues (3+ days)</span>
                        <span className={`font-semibold tabular-nums ${topRecurringIssues.length ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {topRecurringIssues.length} active
                        </span>
                      </div>
                      <div className="text-[10px] text-stone-400 mb-1">
                        Tracked across rolling 7-day history
                      </div>
                      <div className="h-1.5 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full animate-grow-x ${topRecurringIssues.length ? 'bg-rose-500' : 'bg-emerald-500'}`}
                          style={{ width: `${Math.min(100, Math.max(8, topRecurringIssues.length * 20))}%` }}
                        />
                      </div>
                    </div>
                  </>
                )}

                {healthTab === 'Recurring' && (
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {topRecurringIssues.length === 0 ? (
                      <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        No recurring issues across 3+ different days.
                      </div>
                    ) : (
                      topRecurringIssues.map((r, i) => (
                        <div key={i} className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-800 text-xs">
                          <div className="flex items-center justify-between font-semibold text-rose-700 dark:text-rose-300">
                            <span>{r.tcode}</span>
                            <span>{r.distinctDays} days</span>
                          </div>
                          <div className="text-[11px] text-rose-600 dark:text-rose-400 truncate mt-0.5">{r.message}</div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {healthTab === 'Critical' && (
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {latestTransactions.filter((t) => t.healthRating === 'Red' || t.status !== 'Completed').length === 0 ? (
                      <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        Zero critical Red transactions in latest run.
                      </div>
                    ) : (
                      latestTransactions
                        .filter((t) => t.healthRating === 'Red' || t.status !== 'Completed')
                        .slice(0, 4)
                        .map((tx) => (
                          <div
                            key={tx._id}
                            onClick={() => navigate(`/transactions/${tx._id}`)}
                            className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-800 text-xs cursor-pointer hover:border-rose-400 transition-colors"
                          >
                            <div className="flex items-center justify-between font-semibold text-rose-700 dark:text-rose-300">
                              <span className="inline-flex items-center gap-1">
                                <ShieldAlert className="w-3.5 h-3.5" /> {tx.tcode}
                              </span>
                              <HealthBadge health={tx.healthRating} />
                            </div>
                            <div className="text-[11px] text-stone-600 dark:text-stone-300 truncate mt-0.5">
                              {tx.errorMessage || tx.summaryText}
                            </div>
                          </div>
                        ))
                    )}
                  </div>
                )}
              </div>
            </div>

            <button
              onClick={() => navigate('/cancelled')}
              className="mt-4 pt-3 border-t border-stone-100 dark:border-stone-800/80 flex items-center justify-between text-[11px] font-semibold text-stone-500 hover:text-[#f05a28] transition-colors"
            >
              <span>Inspect cancelled jobs &amp; dumps</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Monitored SAP Systems */}
      <div className="card-surface p-5 animate-stagger-in" style={{ '--stagger': 8 } as React.CSSProperties}>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#f05a28]" />
            <h2 className="text-sm font-semibold text-stone-900 dark:text-white">Monitored SAP Systems</h2>
          </div>
          <button onClick={() => navigate('/systems')} className="text-xs font-medium text-[#f05a28] hover:underline">
            View all systems &rarr;
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {systems.map((sys) => (
            <div
              key={sys._id}
              onClick={() => navigate(`/systems/${sys._id}`)}
              className="p-4 rounded-xl border border-stone-200/80 dark:border-stone-800 hover:border-[#f05a28]/60 hover:bg-stone-50/70 dark:hover:bg-stone-900/40 cursor-pointer transition-all duration-200 group"
            >
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-sm group-hover:text-[#f05a28] transition-colors">
                    {sys.name} ({sys.systemId})
                  </div>
                  <div className="text-xs text-stone-400">{sys.environment} • Client {sys.client}</div>
                </div>
                <HealthBadge health={sys.overallHealth} />
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-stone-500">
                <StatusBadge status={sys.connectionStatus} />
                <span className="tabular-nums">
                  {sys.lastStats ? `${sys.lastStats.successfulTransactions}/${sys.lastStats.totalTransactions} ok` : 'No runs yet'}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Latest Execution Transactions */}
      <div className="card-surface overflow-hidden animate-stagger-in" style={{ '--stagger': 9 } as React.CSSProperties}>
        <div className="px-5 py-4 border-b border-stone-100 dark:border-stone-800/80 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-stone-900 dark:text-white">Latest Execution Transaction Breakdown</h2>
          <button onClick={() => navigate('/transactions')} className="text-xs font-medium text-[#f05a28] hover:underline">
            Inspect all transactions &rarr;
          </button>
        </div>
        {latestTransactions.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500">
            No automation executions recorded yet. Click <strong>Run Now</strong> in the top bar to execute your first SAP health check.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50/80 dark:bg-stone-900/60 text-stone-400 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="px-5 py-3">T-Code</th>
                  <th className="px-4 py-3">Transaction Name</th>
                  <th className="px-4 py-3">System</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Health</th>
                  <th className="px-4 py-3">Duration</th>
                  <th className="px-4 py-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
                {latestTransactions.map((tx) => (
                  <tr
                    key={tx._id}
                    onClick={() => navigate(`/transactions/${tx._id}`)}
                    className="hover:bg-brand-50/40 dark:hover:bg-stone-800/40 cursor-pointer transition-colors group"
                  >
                    <td className="px-5 py-3 font-mono font-bold text-[#f05a28] group-hover:translate-x-0.5 transition-transform">
                      {tx.tcode}
                    </td>
                    <td className="px-4 py-3 font-medium text-stone-800 dark:text-stone-200">{tx.tcodeName}</td>
                    <td className="px-4 py-3 text-stone-500">{tx.systemId}</td>
                    <td className="px-4 py-3"><StatusBadge status={tx.status} /></td>
                    <td className="px-4 py-3"><HealthBadge health={tx.healthRating} /></td>
                    <td className="px-4 py-3 tabular-nums text-stone-500">{(tx.durationMs / 1000).toFixed(1)}s</td>
                    <td className="px-4 py-3 max-w-md truncate text-stone-500 dark:text-stone-400">
                      {tx.cancellationInfo?.isCancelled ? `CANCELLED: ${tx.cancellationInfo.reason}` : tx.summaryText || tx.errorMessage}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Right-side Slide-Over 3D Activity Drawer */}
      <ActivityDetailDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        recentExecutions={data.recentExecutions}
        recentTransactions={data.recentTransactions || latestTransactions}
        latestTransactions={latestTransactions}
        onSelectTransaction={(id) => navigate(`/transactions/${id}`)}
      />
    </div>
  );
};
