import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { AutomationExecution } from '../types';
import { StatusBadge } from '../components/StatusBadge';
import { HealthBadge } from '../components/HealthBadge';

export const ExecutionHistoryPage: React.FC = () => {
  const navigate = useNavigate();
  const [executions, setExecutions] = useState<AutomationExecution[]>([]);
  const [status, setStatus] = useState('');
  const [health, setHealth] = useState('');
  const [tcode, setTcode] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(async () => {
    const res = await api.get('/executions', {
      params: {
        status: status || undefined,
        health: health || undefined,
        tcode: tcode || undefined,
        from: from || undefined,
        to: to || undefined,
        limit: 50,
      },
    });
    setExecutions(res.data.executions || []);
  }, [status, health, tcode, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-white">Automation Execution History</h1>
        <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
          Inspect any historical automation run and drill into every transaction executed during that run
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-3 py-2 rounded-xl bg-white dark:bg-[#161618] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:border-[#f05a28]" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-3 py-2 rounded-xl bg-white dark:bg-[#161618] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:border-[#f05a28]" />
        <input placeholder="Filter T-Code (e.g. ST22)" value={tcode} onChange={(e) => setTcode(e.target.value)} className="px-3 py-2 rounded-xl bg-white dark:bg-[#161618] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:border-[#f05a28]" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="px-3 py-2 rounded-xl bg-white dark:bg-[#161618] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:border-[#f05a28]">
          <option value="">All Statuses</option>
          <option value="Completed">Completed</option>
          <option value="Running">Running</option>
          <option value="Failed">Failed</option>
          <option value="Cancelled">Cancelled</option>
        </select>
        <select value={health} onChange={(e) => setHealth(e.target.value)} className="px-3 py-2 rounded-xl bg-white dark:bg-[#161618] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:border-[#f05a28]">
          <option value="">All Health</option>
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
                <th className="px-4 py-3">Execution ID</th>
                <th className="px-4 py-3">System</th>
                <th className="px-4 py-3">Trigger</th>
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3">Duration</th>
                <th className="px-4 py-3">Txns (OK/Fail/Cancel)</th>
                <th className="px-4 py-3">Warnings</th>
                <th className="px-4 py-3">Health</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {executions.map((ex) => (
                <tr key={ex._id} onClick={() => navigate(`/executions/${ex._id}`)} className="hover:bg-brand-50/40 dark:hover:bg-stone-800/40 cursor-pointer transition-colors">
                  <td className="px-4 py-3 font-mono font-semibold text-[#f05a28]">{ex.executionCode}</td>
                  <td className="px-4 py-3">{ex.systemId}</td>
                  <td className="px-4 py-3 capitalize">{ex.triggerType}</td>
                  <td className="px-4 py-3 text-stone-500">{new Date(ex.startedAt).toLocaleString()}</td>
                  <td className="px-4 py-3 tabular-nums">{Math.round((ex.durationMs || 0) / 1000)}s</td>
                  <td className="px-4 py-3 tabular-nums">{ex.successfulTransactions} / {ex.failedTransactions} / {ex.cancelledTransactions}</td>
                  <td className="px-4 py-3 tabular-nums">{ex.warningsCount}</td>
                  <td className="px-4 py-3"><HealthBadge health={ex.overallHealth} /></td>
                  <td className="px-4 py-3"><StatusBadge status={ex.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
