import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import api from '../services/api';
import { AutomationExecution, SapSystem } from '../types';
import { HealthBadge } from '../components/HealthBadge';
import { StatusBadge } from '../components/StatusBadge';

export const SystemDetailPage: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [system, setSystem] = useState<SapSystem | null>(null);
  const [history, setHistory] = useState<AutomationExecution[]>([]);

  useEffect(() => {
    api.get(`/systems/${id}`).then((res) => {
      setSystem(res.data.system);
      setHistory(res.data.history || []);
    });
  }, [id]);

  if (!system) return <div className="p-6 text-sm text-stone-500">Loading system details...</div>;

  return (
    <div className="space-y-6">
      <button onClick={() => navigate('/systems')} className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f05a28] hover:underline">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to SAP Systems
      </button>

      <div className="animate-stagger-in card-surface p-6 flex flex-wrap items-center justify-between gap-4" style={{ '--stagger': 0 } as React.CSSProperties}>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{system.name} ({system.systemId})</h1>
          <p className="text-xs text-stone-500 mt-1">
            Environment: {system.environment} • Client: {system.client} • Logon Entry: {system.logonEntry || 'N/A'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <StatusBadge status={system.connectionStatus} />
          <HealthBadge health={system.overallHealth} />
        </div>
      </div>

      <div className="animate-stagger-in card-surface overflow-hidden" style={{ '--stagger': 1 } as React.CSSProperties}>
        <div className="px-5 py-4 border-b border-stone-100 dark:border-stone-800/80 font-semibold text-sm">
          Monitoring History
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50/80 dark:bg-stone-900/60 text-stone-400 uppercase text-[10px] tracking-wider">
              <tr>
                <th className="px-4 py-3">Execution ID</th>
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3">Duration</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Health</th>
                <th className="px-4 py-3">Txns (OK/Fail/Cancel)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {history.map((h) => (
                <tr key={h._id} onClick={() => navigate(`/executions/${h._id}`)} className="hover:bg-brand-50/40 dark:hover:bg-stone-800/40 cursor-pointer transition-colors">
                  <td className="px-4 py-3 font-mono font-semibold text-[#f05a28]">{h.executionCode}</td>
                  <td className="px-4 py-3">{new Date(h.startedAt).toLocaleString()}</td>
                  <td className="px-4 py-3 tabular-nums">{Math.round((h.durationMs || 0) / 1000)}s</td>
                  <td className="px-4 py-3"><StatusBadge status={h.status} /></td>
                  <td className="px-4 py-3"><HealthBadge health={h.overallHealth} /></td>
                  <td className="px-4 py-3 tabular-nums">
                    {h.successfulTransactions} / {h.failedTransactions} / {h.cancelledTransactions}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
