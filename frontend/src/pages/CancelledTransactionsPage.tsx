import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ban, ExternalLink } from 'lucide-react';
import api from '../services/api';
import { TransactionExecution } from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { HealthBadge } from '../components/HealthBadge';

export const CancelledTransactionsPage: React.FC = () => {
  const navigate = useNavigate();
  const [rows, setRows] = useState<TransactionExecution[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/transactions', { params: { cancelledOnly: 'true', limit: 100 } })
      .then((res) => setRows(res.data.transactions || []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-brand-50 dark:bg-brand-500/15 text-[#f05a28]">
          <Ban className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-white">Cancelled Transactions &amp; Jobs</h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Dedicated tracking of aborted SAP transactions, cancelled SM37 background jobs, and cancelled SM13 updates
          </p>
        </div>
      </div>

      <div className="card-surface overflow-hidden animate-stagger-in" style={{ '--stagger': 1 } as React.CSSProperties}>
        {loading ? (
          <div className="p-8 text-center text-sm text-stone-500">Loading cancelled records...</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500">
            No cancelled transactions or cancelled SAP jobs/updates detected.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50/80 dark:bg-stone-900/60 text-stone-400 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="px-4 py-3">T-Code</th>
                  <th className="px-4 py-3">System</th>
                  <th className="px-4 py-3">Execution</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Health</th>
                  <th className="px-4 py-3">Cancellation Reason / Items</th>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
                {rows.map((tx) => (
                  <tr key={tx._id} className="hover:bg-brand-50/40 dark:hover:bg-stone-800/40 transition-colors">
                    <td className="px-4 py-3 font-mono font-bold text-[#f05a28]">{tx.tcode}</td>
                    <td className="px-4 py-3">{tx.systemId}</td>
                    <td className="px-4 py-3 font-mono text-stone-400">{tx.executionCode}</td>
                    <td className="px-4 py-3"><StatusBadge status={tx.status} /></td>
                    <td className="px-4 py-3"><HealthBadge health={tx.healthRating} /></td>
                    <td className="px-4 py-3 max-w-md">
                      {tx.cancellationInfo?.isCancelled ? (
                        <span className="text-orange-600 dark:text-orange-400 font-medium">{tx.cancellationInfo.reason}</span>
                      ) : (
                        <span>
                          {tx.cancellationInfo?.cancelledItemsCount || 0} cancelled SAP item(s) detected
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-stone-500">{new Date(tx.startedAt).toLocaleString()}</td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => navigate(`/transactions/${tx._id}`)}
                        className="inline-flex items-center gap-1 text-[#f05a28] hover:underline font-semibold"
                      >
                        Inspect <ExternalLink className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
