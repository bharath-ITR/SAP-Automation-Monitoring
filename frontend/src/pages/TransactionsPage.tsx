import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import api from '../services/api';
import { TransactionExecution } from '../types';
import { HealthBadge } from '../components/HealthBadge';
import { StatusBadge } from '../components/StatusBadge';

export const TransactionsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [rows, setRows] = useState<TransactionExecution[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || '');
  const [healthFilter, setHealthFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api.get('/transactions', {
      params: {
        page,
        limit: 25,
        search: search || undefined,
        status: statusFilter || undefined,
        health: healthFilter || undefined,
      },
    });
    setRows(res.data.transactions || []);
    setTotal(res.data.total || 0);
    setPages(res.data.pages || 1);
  }, [page, search, statusFilter, healthFilter]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-white">Transaction-Level Monitoring</h1>
        <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
          Every SAP transaction executed has its own independent record, metrics, screenshots, CSV, and logs ({total} total)
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
          <input
            placeholder="Search T-Code, name, or summary..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-[#161618] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:border-[#f05a28] transition-colors"
          />
        </div>
        <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="px-3 py-2 rounded-xl bg-white dark:bg-[#161618] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:border-[#f05a28]">
          <option value="">All Statuses</option>
          <option value="Completed">Completed</option>
          <option value="Failed">Failed</option>
          <option value="Cancelled">Cancelled</option>
          <option value="In Progress">In Progress</option>
          <option value="Skipped">Skipped</option>
        </select>
        <select value={healthFilter} onChange={(e) => { setHealthFilter(e.target.value); setPage(1); }} className="px-3 py-2 rounded-xl bg-white dark:bg-[#161618] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:border-[#f05a28]">
          <option value="">All Health Ratings</option>
          <option value="Green">Green</option>
          <option value="Yellow">Yellow</option>
          <option value="Red">Red</option>
        </select>
      </div>

      <div className="card-surface overflow-hidden animate-stagger-in" style={{ '--stagger': 1 } as React.CSSProperties}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50/80 dark:bg-stone-900/60 text-stone-400 uppercase text-[10px] tracking-wider">
              <tr>
                <th className="px-3 py-3 w-8"></th>
                <th className="px-4 py-3">T-Code</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">System</th>
                <th className="px-4 py-3">Execution</th>
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3">Duration</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Health</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {rows.map((tx) => {
                const isExp = expandedId === tx._id;
                return (
                  <React.Fragment key={tx._id}>
                    <tr className="hover:bg-brand-50/40 dark:hover:bg-stone-800/40 transition-colors">
                      <td className="px-3 py-3 cursor-pointer text-stone-400 hover:text-[#f05a28]" onClick={() => setExpandedId(isExp ? null : tx._id)}>
                        {isExp ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-[#f05a28]">{tx.tcode}</td>
                      <td className="px-4 py-3 font-medium">{tx.tcodeName}</td>
                      <td className="px-4 py-3 text-stone-500">{tx.systemId}</td>
                      <td className="px-4 py-3 font-mono text-stone-400">{tx.executionCode}</td>
                      <td className="px-4 py-3 text-stone-500">{new Date(tx.startedAt).toLocaleString()}</td>
                      <td className="px-4 py-3 tabular-nums">{(tx.durationMs / 1000).toFixed(1)}s</td>
                      <td className="px-4 py-3"><StatusBadge status={tx.status} /></td>
                      <td className="px-4 py-3"><HealthBadge health={tx.healthRating} /></td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => navigate(`/transactions/${tx._id}`)}
                          className="inline-flex items-center gap-1 text-[#f05a28] hover:underline font-semibold"
                        >
                          Open <ExternalLink className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                    {isExp && (
                      <tr className="bg-stone-50/70 dark:bg-stone-900/40 animate-page-enter">
                        <td colSpan={10} className="px-6 py-4">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                            <div>
                              <div className="font-semibold mb-1">Summary / Findings</div>
                              <pre className="whitespace-pre-wrap font-mono bg-white dark:bg-[#111113] p-3 rounded-xl border border-stone-200 dark:border-stone-800">
                                {tx.summaryText || tx.errorMessage || 'No summary text'}
                              </pre>
                            </div>
                            <div className="space-y-2">
                              <div><strong>Warnings:</strong> {tx.warningsCount} • <strong>Errors:</strong> {tx.errorsCount}</div>
                              <div><strong>Screenshots:</strong> {tx.screenshotIds?.length || 0} • <strong>CSVs:</strong> {tx.csvReportIds?.length || 0}</div>
                              {tx.cancellationInfo?.isCancelled && (
                                <div className="p-2.5 rounded-xl bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/30 text-orange-600 dark:text-orange-400">
                                  <strong>Cancelled:</strong> {tx.cancellationInfo.reason}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-stone-100 dark:border-stone-800/80 flex items-center justify-between text-xs">
          <span className="text-stone-500">Page {page} of {pages}</span>
          <div className="flex gap-2">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-3 py-1 rounded-lg border border-stone-200 dark:border-stone-700 disabled:opacity-40 hover:border-[#f05a28] transition-colors">Prev</button>
            <button disabled={page >= pages} onClick={() => setPage(page + 1)} className="px-3 py-1 rounded-lg border border-stone-200 dark:border-stone-700 disabled:opacity-40 hover:border-[#f05a28] transition-colors">Next</button>
          </div>
        </div>
      </div>
    </div>
  );
};
