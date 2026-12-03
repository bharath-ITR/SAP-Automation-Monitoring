import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Download, Archive, AlertTriangle } from 'lucide-react';
import api, { getAuthMediaUrl } from '../services/api';
import { AutomationExecution, TransactionExecution, ReportMeta, ScreenshotMeta } from '../types';
import { HealthBadge } from '../components/HealthBadge';
import { StatusBadge } from '../components/StatusBadge';
import { ScreenshotModal } from '../components/ScreenshotModal';

export const ExecutionDetailPage: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [execution, setExecution] = useState<AutomationExecution | null>(null);
  const [transactions, setTransactions] = useState<TransactionExecution[]>([]);
  const [reports, setReports] = useState<ReportMeta[]>([]);
  const [screenshots, setScreenshots] = useState<ScreenshotMeta[]>([]);
  const [modalShot, setModalShot] = useState<ScreenshotMeta | null>(null);

  useEffect(() => {
    api.get(`/executions/${id}`).then((res) => {
      setExecution(res.data.execution);
      setTransactions(res.data.transactions || []);
      setReports(res.data.reports || []);
      setScreenshots(res.data.screenshots || []);
    });
  }, [id]);

  if (!execution) return <div className="p-6 text-sm text-stone-500">Loading execution details...</div>;

  return (
    <div className="space-y-6">
      <button onClick={() => navigate('/executions')} className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f05a28] hover:underline">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Execution History
      </button>

      <div className="animate-stagger-in card-surface p-6 flex flex-wrap items-center justify-between gap-4" style={{ '--stagger': 0 } as React.CSSProperties}>
        <div>
          <h1 className="text-2xl font-bold font-mono">{execution.executionCode}</h1>
          <p className="text-xs text-stone-500 mt-1">
            System: {execution.systemId} • Started: {new Date(execution.startedAt).toLocaleString()} • Duration: {Math.round((execution.durationMs || 0) / 1000)}s • Score: {execution.healthScorePercent}%
          </p>
        </div>
        <div className="flex items-center gap-3">
          <StatusBadge status={execution.status} />
          <HealthBadge health={execution.overallHealth} />
          <a
            href={getAuthMediaUrl(`/reports/execution/${execution._id}/zip`)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#f05a28] hover:bg-[#dc4516] text-white text-xs font-semibold shadow-sm shadow-[#f05a28]/25 transition-colors"
          >
            <Archive className="w-3.5 h-3.5" /> Download All (ZIP)
          </a>
        </div>
      </div>

      {/* Top 5 Recurring Problems (Last 7 Days) */}
      {execution.topRecurringIssues && execution.topRecurringIssues.length > 0 && (
        <div className="animate-stagger-in rounded-2xl bg-rose-50 dark:bg-rose-950/30 border-2 border-rose-500 p-5" style={{ '--stagger': 1 } as React.CSSProperties}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-rose-700 dark:text-rose-400 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600" />
              Top {execution.topRecurringIssues.length} Recurring Problems (Last 7 Days — 3+ Different Days)
            </h2>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-600 text-white uppercase">
              Recurring
            </span>
          </div>
          <div className="space-y-2.5">
            {execution.topRecurringIssues.map((issue, idx) => (
              <div key={idx} className="p-3 rounded-xl bg-white dark:bg-[#161618] border border-rose-300 dark:border-rose-800 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-rose-600">#{idx + 1}</span>
                    <span className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold text-[10px]">
                      RECURRING ({issue.distinctDays}d)
                    </span>
                    <span className="px-2 py-0.5 rounded bg-stone-900 text-white font-mono font-bold text-[10px]">
                      {issue.tcode}
                    </span>
                    <span className="font-semibold text-rose-700 dark:text-rose-300">{issue.message}</span>
                  </div>
                  <span className="text-[11px] font-semibold text-rose-600 tabular-nums">
                    {issue.totalOccurrences} hits
                  </span>
                </div>
                {issue.errorMessage && issue.errorMessage !== issue.message && (
                  <div className="mt-1 text-rose-700 dark:text-rose-300"><strong>SAP Error:</strong> {issue.errorMessage}</div>
                )}
                {issue.rootCause && (
                  <div className="mt-0.5 text-stone-600 dark:text-stone-300"><strong>Likely Root Cause:</strong> {issue.rootCause}</div>
                )}
                {(issue.correctiveAction || issue.action) && (
                  <div className="mt-0.5 text-stone-700 dark:text-stone-200"><strong>Corrective Action:</strong> {issue.correctiveAction || issue.action}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Reports */}
      {reports.length > 0 && (
        <div className="animate-stagger-in card-surface p-5" style={{ '--stagger': 2 } as React.CSSProperties}>
          <h2 className="text-sm font-semibold mb-3">Generated Reports ({reports.length})</h2>
          <div className="flex flex-wrap gap-2.5">
            {reports.map((r) => (
              <a
                key={r._id}
                href={getAuthMediaUrl(`/reports/${r._id}/download`)}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 hover:border-[#f05a28] text-xs transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-[#f05a28]" />
                <span className="font-mono uppercase text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800">{r.reportType}</span>
                <span>{r.filename}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Transactions */}
      <div className="animate-stagger-in card-surface overflow-hidden" style={{ '--stagger': 3 } as React.CSSProperties}>
        <div className="px-5 py-3 border-b border-stone-100 dark:border-stone-800/80 font-semibold text-sm">
          Transactions Executed ({transactions.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50/80 dark:bg-stone-900/60 text-stone-400 uppercase text-[10px] tracking-wider">
              <tr>
                <th className="px-4 py-3">T-Code</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Health</th>
                <th className="px-4 py-3">Duration</th>
                <th className="px-4 py-3">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {transactions.map((tx) => (
                <tr key={tx._id} onClick={() => navigate(`/transactions/${tx._id}`)} className="hover:bg-brand-50/40 dark:hover:bg-stone-800/40 cursor-pointer transition-colors">
                  <td className="px-4 py-3 font-mono font-bold text-[#f05a28]">{tx.tcode}</td>
                  <td className="px-4 py-3">{tx.tcodeName}</td>
                  <td className="px-4 py-3"><StatusBadge status={tx.status} /></td>
                  <td className="px-4 py-3"><HealthBadge health={tx.healthRating} /></td>
                  <td className="px-4 py-3 tabular-nums">{(tx.durationMs / 1000).toFixed(1)}s</td>
                  <td className="px-4 py-3 max-w-md truncate text-stone-500">{tx.summaryText || tx.errorMessage}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Screenshots Preview */}
      {screenshots.length > 0 && (
        <div className="card-surface p-5">
          <h2 className="text-sm font-semibold mb-3">All Screenshots ({screenshots.length})</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
            {screenshots.map((s) => (
              <div key={s._id} className="group rounded-xl border border-stone-200 dark:border-stone-800 overflow-hidden cursor-pointer hover:border-[#f05a28]" onClick={() => setModalShot(s)}>
                <img src={getAuthMediaUrl(`/screenshots/${s._id}`)} alt={s.label} className="w-full h-28 object-cover group-hover:scale-105 transition-transform duration-300" />
                <div className="p-1.5 text-[11px] truncate font-mono">{s.tcode}: {s.label}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <ScreenshotModal screenshotId={modalShot?._id || null} label={modalShot?.label} onClose={() => setModalShot(null)} />
    </div>
  );
};
