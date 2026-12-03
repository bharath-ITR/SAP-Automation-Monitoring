import React, { useEffect, useState } from 'react';
import { Download, Eye } from 'lucide-react';
import api, { getAuthMediaUrl } from '../services/api';
import { ReportMeta } from '../types';

export const ReportsPage: React.FC = () => {
  const [reports, setReports] = useState<ReportMeta[]>([]);
  const [typeFilter, setTypeFilter] = useState('');

  useEffect(() => {
    api.get('/reports', { params: { reportType: typeFilter || undefined, limit: 100 } }).then((res) => {
      setReports(res.data.reports || []);
    });
  }, [typeFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-white">Reports &amp; Downloads</h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            Historical Word (DOCX), HTML, TXT, CSV tables, and ZIP archives preserved per execution
          </p>
        </div>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="px-3 py-2 rounded-xl bg-white dark:bg-[#161618] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:border-[#f05a28]">
          <option value="">All Report Types</option>
          <option value="docx">Word (DOCX)</option>
          <option value="html">HTML Report</option>
          <option value="txt">Text Report</option>
          <option value="csv">Transaction CSV</option>
          <option value="csv_summary">Summary CSV</option>
          <option value="zip">ZIP Archive</option>
        </select>
      </div>

      <div className="card-surface overflow-hidden animate-stagger-in" style={{ '--stagger': 1 } as React.CSSProperties}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50/80 dark:bg-stone-900/60 text-stone-400 uppercase text-[10px] tracking-wider">
              <tr>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Filename</th>
                <th className="px-4 py-3">System</th>
                <th className="px-4 py-3">T-Code</th>
                <th className="px-4 py-3">Size</th>
                <th className="px-4 py-3">Generated</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {reports.map((r) => (
                <tr key={r._id} className="hover:bg-brand-50/40 dark:hover:bg-stone-800/40 transition-colors">
                  <td className="px-4 py-3 font-mono uppercase font-semibold text-[#f05a28]">{r.reportType}</td>
                  <td className="px-4 py-3 font-medium">{r.filename}</td>
                  <td className="px-4 py-3">{r.systemId}</td>
                  <td className="px-4 py-3 font-mono">{r.tcode}</td>
                  <td className="px-4 py-3 tabular-nums">{(r.sizeBytes / 1024).toFixed(1)} KB</td>
                  <td className="px-4 py-3 text-stone-500">{new Date(r.generatedAt).toLocaleString()}</td>
                  <td className="px-4 py-3 flex items-center gap-3">
                    {['html', 'txt'].includes(r.reportType) && (
                      <a href={getAuthMediaUrl(`/reports/${r._id}/view`)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-stone-500 hover:text-[#f05a28] transition-colors">
                        <Eye className="w-3.5 h-3.5" /> View
                      </a>
                    )}
                    <a href={getAuthMediaUrl(`/reports/${r._id}/download`)} className="inline-flex items-center gap-1 text-[#f05a28] hover:underline font-medium">
                      <Download className="w-3.5 h-3.5" /> Download
                    </a>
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
