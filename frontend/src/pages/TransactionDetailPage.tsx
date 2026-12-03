import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Download, Image as ImageIcon, FileSpreadsheet, AlertTriangle } from 'lucide-react';
import api, { getAuthMediaUrl } from '../services/api';
import { TransactionExecution, TransactionResult, ScreenshotMeta, ReportMeta } from '../types';
import { HealthBadge } from '../components/HealthBadge';
import { StatusBadge } from '../components/StatusBadge';
import { ScreenshotModal } from '../components/ScreenshotModal';

export const TransactionDetailPage: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [tx, setTx] = useState<TransactionExecution | null>(null);
  const [result, setResult] = useState<TransactionResult | null>(null);
  const [screenshots, setScreenshots] = useState<ScreenshotMeta[]>([]);
  const [csvReports, setCsvReports] = useState<ReportMeta[]>([]);
  const [modalShot, setModalShot] = useState<ScreenshotMeta | null>(null);

  useEffect(() => {
    api.get(`/transactions/${id}`).then((res) => {
      setTx(res.data.transaction);
      setResult(res.data.result);
      setScreenshots(res.data.screenshots || []);
      setCsvReports(res.data.csvReports || []);
    });
  }, [id]);

  if (!tx) return <div className="p-6 text-sm text-stone-500">Loading transaction details...</div>;

  return (
    <div className="space-y-6">
      <button onClick={() => navigate(-1)} className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f05a28] hover:underline">
        <ArrowLeft className="w-3.5 h-3.5" /> Back
      </button>

      {/* Header */}
      <div className="animate-stagger-in card-surface p-6" style={{ '--stagger': 0 } as React.CSSProperties}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <span className="px-3 py-1 rounded-xl bg-[#f05a28] text-white font-mono font-bold text-sm shadow-sm shadow-[#f05a28]/25">{tx.tcode}</span>
              <h1 className="text-xl font-semibold tracking-tight">{tx.tcodeName}</h1>
            </div>
            <p className="text-xs text-stone-500 mt-2">
              System: <strong>{tx.systemId}</strong> • Execution: <strong>{tx.executionCode}</strong> • Started: {new Date(tx.startedAt).toLocaleString()} • Duration: {(tx.durationMs / 1000).toFixed(2)}s
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={tx.status} />
            <HealthBadge health={tx.healthRating} />
          </div>
        </div>

        {tx.cancellationInfo?.isCancelled && (
          <div className="mt-4 p-4 rounded-xl bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/30 text-orange-700 dark:text-orange-400 text-xs">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" /> Transaction Cancelled
            </div>
            <p className="mt-1">Reason: {tx.cancellationInfo.reason} (Source: {tx.cancellationInfo.source})</p>
          </div>
        )}

        {tx.errorMessage && !tx.cancellationInfo?.isCancelled && (
          <div className="mt-4 p-4 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs">
            <div className="font-bold">Error: {tx.errorMessage}</div>
            {tx.possibleExplanation && <div className="mt-1 text-stone-600 dark:text-stone-300">Explanation: {tx.possibleExplanation}</div>}
          </div>
        )}
      </div>

      {/* Findings (with RED highlighting for Recurring & structured SAP Error / Root Cause / Action) */}
      {result?.findings && result.findings.length > 0 && (
        <div className="animate-stagger-in card-surface p-5" style={{ '--stagger': 1 } as React.CSSProperties}>
          <h2 className="text-sm font-semibold mb-3">Health Evaluation &amp; Findings</h2>
          <div className="space-y-2.5">
            {result.findings.map((f, idx) => {
              const isRec = Boolean(f.recurring);
              const act = f.correctiveAction || f.action;
              return (
                <div
                  key={idx}
                  className={`p-3.5 rounded-xl border flex items-start gap-3 text-xs transition-all ${
                    isRec
                      ? 'bg-rose-50 dark:bg-rose-950/35 border-rose-500'
                      : 'bg-stone-50/70 dark:bg-stone-900/60 border-stone-200/80 dark:border-stone-800'
                  }`}
                >
                  <div className="flex flex-col items-start gap-1 shrink-0">
                    <HealthBadge health={isRec ? 'Red' : f.severity} />
                    {isRec && (
                      <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-bold text-[10px] uppercase">
                        Recurring ({f.recurringDays || 3}d)
                      </span>
                    )}
                  </div>
                  <div className="space-y-1 flex-1">
                    <div className={`font-semibold ${isRec ? 'text-rose-700 dark:text-rose-300' : ''}`}>
                      {f.message}
                    </div>
                    {f.errorMessage && f.errorMessage !== f.message && (
                      <div className="text-rose-700 dark:text-rose-300">
                        <strong>SAP Error:</strong> {f.errorMessage}
                      </div>
                    )}
                    {f.rootCause && (
                      <div className="text-stone-600 dark:text-stone-300">
                        <strong>Likely Root Cause:</strong> {f.rootCause}
                      </div>
                    )}
                    {act && (
                      <div className="text-stone-700 dark:text-stone-200">
                        <strong>Recommended Action:</strong> {act}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Screenshots */}
      <div className="animate-stagger-in card-surface p-5" style={{ '--stagger': 2 } as React.CSSProperties}>
        <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
          <ImageIcon className="w-4 h-4 text-[#f05a28]" />
          Captured SAP Screenshots ({screenshots.length})
        </h2>
        {screenshots.length === 0 ? (
          <p className="text-xs text-stone-500">No screenshots captured for this transaction.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {screenshots.map((s) => (
              <div key={s._id} className="group rounded-xl border border-stone-200 dark:border-stone-800 overflow-hidden bg-stone-50 dark:bg-stone-950 transition-all hover:border-[#f05a28]/60 hover:shadow-md">
                <img
                  src={getAuthMediaUrl(`/screenshots/${s._id}`)}
                  alt={s.label}
                  onClick={() => setModalShot(s)}
                  className="w-full h-44 object-cover cursor-pointer group-hover:scale-[1.02] transition-transform duration-300"
                />
                <div className="p-2.5 flex items-center justify-between text-xs">
                  <span className="truncate font-medium">{s.label}</span>
                  <a href={getAuthMediaUrl(`/screenshots/${s._id}`, true)} className="text-[#f05a28] hover:underline shrink-0 ml-2">
                    <Download className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* CSV Downloads */}
      {csvReports.length > 0 && (
        <div className="animate-stagger-in card-surface p-5" style={{ '--stagger': 3 } as React.CSSProperties}>
          <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-500" /> Related CSV Reports
          </h2>
          <div className="flex flex-wrap gap-3">
            {csvReports.map((c) => (
              <a
                key={c._id}
                href={getAuthMediaUrl(`/reports/${c._id}/download`)}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 hover:border-[#f05a28] text-xs font-medium transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-emerald-500" />
                {c.filename}
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Extracted Tables */}
      {result?.tables && result.tables.map((tbl, idx) => (
        <div key={idx} className="card-surface overflow-hidden">
          <div className="px-5 py-3 border-b border-stone-100 dark:border-stone-800/80 text-sm font-semibold">
            {tbl.title} ({tbl.rowCount} rows)
          </div>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50/80 dark:bg-stone-900/60 text-stone-400 uppercase text-[10px] sticky top-0">
                <tr>
                  {tbl.headers.map((h, i) => <th key={i} className="px-3 py-2 whitespace-nowrap">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
                {tbl.rows.slice(0, 200).map((r, rIdx) => (
                  <tr key={rIdx} className="hover:bg-stone-50 dark:hover:bg-stone-800/30">
                    {r.map((cell, cIdx) => <td key={cIdx} className="px-3 py-2 whitespace-nowrap">{String(cell ?? '')}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {/* Raw Screen Text & Execution Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card-surface p-5">
          <h2 className="text-sm font-semibold mb-3">Raw SAP Screen Output</h2>
          <pre className="max-h-72 overflow-auto text-xs font-mono bg-stone-50 dark:bg-stone-950 p-3 rounded-xl border border-stone-200 dark:border-stone-800 whitespace-pre-wrap">
            {result?.rawTexts?.map((r) => `=== ${r.title} ===\n${r.content}`).join('\n\n') || 'No raw text'}
          </pre>
        </div>
        <div className="card-surface p-5">
          <h2 className="text-sm font-semibold mb-3">Execution Logs</h2>
          <pre className="max-h-72 overflow-auto text-xs font-mono bg-stone-50 dark:bg-stone-950 p-3 rounded-xl border border-stone-200 dark:border-stone-800 whitespace-pre-wrap">
            {result?.executionLogs?.join('\n') || 'No execution logs'}
          </pre>
        </div>
      </div>

      <ScreenshotModal
        screenshotId={modalShot?._id || null}
        label={modalShot?.label}
        onClose={() => setModalShot(null)}
      />
    </div>
  );
};
