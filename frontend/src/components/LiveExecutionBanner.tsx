import React, { useState } from 'react';
import { useSelector } from 'react-redux';
import { Activity, ChevronDown, ChevronUp, Terminal } from 'lucide-react';
import { RootState } from '../store';

export const LiveExecutionBanner: React.FC = () => {
  const live = useSelector((state: RootState) => state.execution);
  const [expanded, setExpanded] = useState(false);

  if (!live.isRunning) return null;

  return (
    <div className="animate-page-enter mb-6 rounded-2xl bg-stone-950 text-white border border-brand-500/40 p-4 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-[#f05a28]/20">
            <Activity className="w-5 h-5 text-[#f05a28] animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">Automation Running: {live.executionCode}</span>
              <span className="px-2 py-0.5 text-xs rounded-md bg-[#f05a28]/25 text-brand-200 font-mono">
                {live.currentTcode || 'INIT'}
              </span>
            </div>
            <p className="text-xs text-stone-400 mt-0.5 tabular-nums">
              System: {live.systemId} • Completed {live.completedCount} of {live.totalCount} transactions ({live.progressPercent}%)
            </p>
          </div>
        </div>
        <button
          onClick={() => setExpanded(!expanded)}
          className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl bg-stone-800 hover:bg-stone-700 transition-colors"
        >
          <Terminal className="w-3.5 h-3.5 text-[#f05a28]" />
          Live Logs
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      <div className="mt-3 w-full bg-stone-800 rounded-full h-2 overflow-hidden">
        <div
          className="bg-gradient-to-r from-[#f05a28] to-[#ff8559] h-2 transition-all duration-500 ease-out"
          style={{ width: `${Math.max(4, live.progressPercent)}%` }}
        />
      </div>

      {expanded && (
        <div className="animate-stagger-in mt-3 max-h-48 overflow-y-auto rounded-xl bg-black/60 p-3 font-mono text-xs space-y-1 border border-stone-800">
          {live.logs.slice(-40).map((l, idx) => (
            <div key={idx} className={l.level === 'error' ? 'text-rose-400' : 'text-stone-300'}>
              <span className="text-stone-500">[{new Date(l.timestamp).toLocaleTimeString()}]</span>{' '}
              <span className="text-[#f05a28]">[{l.tcode}]</span> {l.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
