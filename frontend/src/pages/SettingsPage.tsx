import React, { useEffect, useState } from 'react';
import { Mail, Save, Shield } from 'lucide-react';
import api from '../services/api';
import { StatusBadge } from '../components/StatusBadge';

export const SettingsPage: React.FC = () => {
  const [recipients, setRecipients] = useState('');
  const [mailMode, setMailMode] = useState<'graph'>('graph');
  const [mailEnabled, setMailEnabled] = useState(true);
  const [sapSummary, setSapSummary] = useState<any>({});
  const [emailHistory, setEmailHistory] = useState<any[]>([]);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api.get('/settings').then((res) => {
      const cfg = res.data.config;
      if (cfg) {
        setRecipients((cfg.mailRecipients || []).join('; '));
        setMailMode('graph');
        setMailEnabled(cfg.mailEnabled ?? true);
      }
      setSapSummary(res.data.sapConfigSummary || {});
      setEmailHistory(res.data.emailHistory || []);
    });
  }, []);

  const handleSave = async () => {
    const list = recipients.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
    await api.put('/scheduler', { mailRecipients: list, mailMode, mailEnabled });
    setMsg('Notification settings saved.');
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-white">Settings &amp; Email Notifications</h1>
        <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
          Configure report recipients and review SAP environment status (credentials are secured on the backend)
        </p>
      </div>

      {msg && (
        <div className="animate-stagger-in p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs font-medium">
          {msg}
        </div>
      )}

      <div className="animate-stagger-in card-surface p-6 space-y-4" style={{ '--stagger': 0 } as React.CSSProperties}>
        <div className="flex items-center gap-2 font-semibold text-sm">
          <Mail className="w-4 h-4 text-[#f05a28]" /> Email Notification Settings
        </div>

        <div className="flex items-center justify-between text-xs">
          <span>Send email report after each execution</span>
          <input type="checkbox" checked={mailEnabled} onChange={(e) => setMailEnabled(e.target.checked)} className="w-4 h-4 accent-[#f05a28]" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] font-medium text-stone-500 mb-1">Email Provider</label>
            <input
              value="Microsoft Graph API (noreply@itradiant.com)"
              readOnly
              className="w-full px-3 py-2 rounded-xl bg-stone-100 dark:bg-stone-900/70 border border-stone-200 dark:border-stone-700 text-xs text-stone-600 dark:text-stone-300"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-stone-500 mb-1">Recipients (semicolon separated)</label>
            <input value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="a@company.com; b@company.com" className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs focus:outline-none focus:border-[#f05a28]" />
          </div>
        </div>

        <button onClick={handleSave} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#f05a28] hover:bg-[#dc4516] active:scale-[0.98] text-white text-xs font-semibold shadow-sm shadow-[#f05a28]/25 transition-all">
          <Save className="w-3.5 h-3.5" /> Save Settings
        </button>
      </div>

      <div className="animate-stagger-in card-surface p-6 space-y-2 text-xs" style={{ '--stagger': 1 } as React.CSSProperties}>
        <div className="flex items-center gap-2 font-semibold text-sm mb-2">
          <Shield className="w-4 h-4 text-emerald-500" /> SAP Connection Configuration (Read-Only)
        </div>
        <div>Logon Entry: <strong>{sapSummary.logonEntry || 'N/A'}</strong></div>
        <div>Client: <strong>{sapSummary.client || 'N/A'}</strong> • Language: <strong>{sapSummary.language || 'EN'}</strong></div>
        <div>Auto Login: <strong>{sapSummary.autoLogin ? 'Enabled' : 'Disabled'}</strong></div>
      </div>

      <div className="animate-stagger-in card-surface overflow-hidden" style={{ '--stagger': 2 } as React.CSSProperties}>
        <div className="px-5 py-3 border-b border-stone-100 dark:border-stone-800/80 text-sm font-semibold">
          Email Notification Audit Log
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50/80 dark:bg-stone-900/60 text-stone-400 uppercase text-[10px] tracking-wider">
              <tr>
                <th className="px-4 py-3">Sent At</th>
                <th className="px-4 py-3">Mode</th>
                <th className="px-4 py-3">Recipients</th>
                <th className="px-4 py-3">Subject</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {emailHistory.map((m) => (
                <tr key={m._id} className="hover:bg-stone-50 dark:hover:bg-stone-800/40 transition-colors">
                  <td className="px-4 py-3 text-stone-500">{new Date(m.sentAt).toLocaleString()}</td>
                  <td className="px-4 py-3 uppercase font-mono text-[#f05a28] font-semibold">{m.mode}</td>
                  <td className="px-4 py-3">{(m.recipients || []).join(', ')}</td>
                  <td className="px-4 py-3 max-w-xs truncate">{m.subject}</td>
                  <td className="px-4 py-3"><StatusBadge status={m.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
