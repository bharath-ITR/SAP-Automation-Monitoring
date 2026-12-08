import React, { useEffect, useState } from 'react';
import { CalendarClock, Plus, Trash2, Save, Play, Server, Check } from 'lucide-react';
import api from '../services/api';
import { SapSystem, ScheduleConfig } from '../types';

const DAYS = [
  { label: 'Sun', val: 0 },
  { label: 'Mon', val: 1 },
  { label: 'Tue', val: 2 },
  { label: 'Wed', val: 3 },
  { label: 'Thu', val: 4 },
  { label: 'Fri', val: 5 },
  { label: 'Sat', val: 6 },
];

export const SchedulerPage: React.FC = () => {
  const [cfg, setCfg] = useState<ScheduleConfig | null>(null);
  const [systems, setSystems] = useState<SapSystem[]>([]);
  const [newTime, setNewTime] = useState('12:00');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    Promise.all([api.get('/scheduler'), api.get('/systems')])
      .then(([schedRes, sysRes]) => {
        const loadedCfg: ScheduleConfig = schedRes.data.config;
        setCfg({ ...loadedCfg, systemIds: loadedCfg.systemIds || [] });
        setSystems(sysRes.data.systems || []);
      })
      .catch(() => {
        api.get('/scheduler').then((res) => {
          const loadedCfg: ScheduleConfig = res.data.config;
          setCfg({ ...loadedCfg, systemIds: loadedCfg.systemIds || [] });
        });
      });
  }, []);

  if (!cfg) return <div className="p-6 text-sm text-stone-500">Loading scheduler configuration...</div>;

  const setFrequency = (freq: ScheduleConfig['frequencyType']) => {
    let times = cfg.executionTimes;
    if (freq === 'once_daily') times = ['09:00'];
    else if (freq === 'three_times_daily') times = ['09:00', '13:00', '18:00'];
    setCfg({ ...cfg, frequencyType: freq, executionTimes: times });
  };

  const toggleDay = (d: number) => {
    const exists = cfg.daysOfWeek.includes(d);
    const next = exists ? cfg.daysOfWeek.filter((x) => x !== d) : [...cfg.daysOfWeek, d].sort();
    setCfg({ ...cfg, daysOfWeek: next });
  };

  const addTime = () => {
    if (!newTime || cfg.executionTimes.includes(newTime)) return;
    setCfg({ ...cfg, executionTimes: [...cfg.executionTimes, newTime].sort() });
  };

  const removeTime = (t: string) => {
    setCfg({ ...cfg, executionTimes: cfg.executionTimes.filter((x) => x !== t) });
  };

  const selectedSystems = cfg.systemIds || [];

  const toggleSystem = (systemId: string) => {
    const exists = selectedSystems.includes(systemId);
    const next = exists ? selectedSystems.filter((x) => x !== systemId) : [...selectedSystems, systemId];
    setCfg({ ...cfg, systemIds: next });
  };

  const handleSave = async () => {
    setSaving(true);
    setMsg('');
    try {
      const res = await api.put('/scheduler', { ...cfg, systemIds: selectedSystems });
      setCfg({ ...res.data.config, systemIds: res.data.config.systemIds || [] });
      setMsg('Schedule saved and reloaded successfully.');
    } catch (err: any) {
      setMsg(err.response?.data?.error || 'Failed to save schedule');
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async () => {
    setMsg('');
    try {
      await api.post('/executions/run', {
        tcodes: cfg.selectedTcodes,
        ...(selectedSystems.length ? { systemIds: selectedSystems } : {}),
      });
      setMsg(
        selectedSystems.length
          ? `Manual automation execution triggered for ${selectedSystems.join(', ')}!`
          : 'Manual automation execution triggered!'
      );
    } catch (err: any) {
      setMsg(err.response?.data?.error || 'Failed to trigger automation');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-brand-50 dark:bg-brand-500/15 text-[#f05a28]">
            <CalendarClock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-white">Automation Scheduler</h1>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Persistent node-cron scheduling with overlap protection
            </p>
          </div>
        </div>
        <button
          onClick={handleRunNow}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#f05a28] hover:bg-[#dc4516] active:scale-[0.98] text-white text-xs font-semibold shadow-sm shadow-[#f05a28]/25 transition-all"
        >
          <Play className="w-3.5 h-3.5 fill-current" /> Run Now
        </button>
      </div>

      {msg && (
        <div className="animate-stagger-in p-3 rounded-xl bg-brand-50 dark:bg-brand-500/10 border border-brand-200 dark:border-brand-500/30 text-[#f05a28] text-xs font-medium">
          {msg}
        </div>
      )}

      <div className="animate-stagger-in card-surface p-6 space-y-6" style={{ '--stagger': 1 } as React.CSSProperties}>
        <div className="flex items-center justify-between">
          <div>
            <div className="font-semibold text-sm">Enable Scheduled Automation</div>
            <div className="text-xs text-stone-500">
              Next scheduled run: {cfg.enabled && cfg.nextScheduledAt ? new Date(cfg.nextScheduledAt).toLocaleString() : 'Disabled'}
            </div>
          </div>
          <button
            onClick={() => setCfg({ ...cfg, enabled: !cfg.enabled })}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              cfg.enabled ? 'bg-emerald-600 text-white shadow-sm' : 'bg-stone-200 dark:bg-stone-800 text-stone-600 dark:text-stone-300'
            }`}
          >
            {cfg.enabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-400">
              Target SAP Systems
            </label>
            {systems.length > 0 && (
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setCfg({ ...cfg, systemIds: systems.filter((s) => s.isEnabled !== false).map((s) => s.systemId) })}
                  className="text-[#f05a28] hover:underline font-medium"
                >
                  Select All
                </button>
                <span className="text-stone-300 dark:text-stone-700">|</span>
                <button
                  type="button"
                  onClick={() => setCfg({ ...cfg, systemIds: [] })}
                  className="text-stone-500 hover:text-stone-700 dark:hover:text-stone-300 font-medium"
                >
                  Use Default
                </button>
              </div>
            )}
          </div>
          {systems.length === 0 ? (
            <div className="p-3 rounded-xl border border-dashed border-stone-200 dark:border-stone-800 text-xs text-stone-500">
              No SAP systems registered yet. Add one on the SAP Systems page, or leave unselected to use the default backend configuration.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {systems.map((sys) => {
                const active = selectedSystems.includes(sys.systemId);
                return (
                  <button
                    key={sys._id}
                    type="button"
                    onClick={() => toggleSystem(sys.systemId)}
                    className={`p-3 rounded-xl border text-left transition-all flex items-start justify-between gap-2 ${
                      active
                        ? 'border-[#f05a28] bg-brand-50 dark:bg-brand-500/10 text-[#f05a28]'
                        : 'border-stone-200 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Server className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#f05a28]' : 'text-stone-400'}`} />
                        <span className={`text-xs font-semibold truncate ${active ? 'text-[#f05a28]' : 'text-stone-800 dark:text-stone-100'}`}>
                          {sys.systemId}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400 font-medium">
                          {sys.environment}
                        </span>
                      </div>
                      <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-1">
                        {sys.name} • Client {sys.client}
                      </div>
                    </div>
                    <span
                      className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                        active
                          ? 'bg-[#f05a28] border-[#f05a28] text-white'
                          : 'border-stone-300 dark:border-stone-700'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <p className="mt-1.5 text-[11px] text-stone-400">
            {selectedSystems.length > 0
              ? `Scheduled runs will execute sequentially on: ${selectedSystems.join(', ')}`
              : 'No specific system selected — scheduled runs will use the default SAP system.'}
          </p>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-400 mb-2">Frequency Preset</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { id: 'once_daily', label: 'Once Daily (09:00)' },
              { id: 'three_times_daily', label: 'Three Times Daily (09:00, 13:00, 18:00)' },
              { id: 'custom', label: 'Custom Times' },
            ].map((opt) => (
              <button
                key={opt.id}
                onClick={() => setFrequency(opt.id as ScheduleConfig['frequencyType'])}
                className={`p-3 rounded-xl border text-xs font-medium text-left transition-all ${
                  cfg.frequencyType === opt.id
                    ? 'border-[#f05a28] bg-brand-50 dark:bg-brand-500/10 text-[#f05a28] font-semibold'
                    : 'border-stone-200 dark:border-stone-800 hover:border-stone-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-400 mb-2">Execution Times (24h)</label>
          <div className="flex flex-wrap gap-2 mb-3">
            {cfg.executionTimes.map((t) => (
              <span key={t} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-xs font-mono">
                {t}
                <button onClick={() => removeTime(t)} className="text-rose-500 hover:text-rose-400">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="time"
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs"
            />
            <button onClick={addTime} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-stone-900 dark:bg-stone-800 text-white text-xs font-medium hover:bg-stone-800 transition-colors">
              <Plus className="w-3.5 h-3.5" /> Add Time
            </button>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-400 mb-2">Days of Week</label>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((d) => (
              <button
                key={d.val}
                onClick={() => toggleDay(d.val)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all ${
                  cfg.daysOfWeek.includes(d.val)
                    ? 'bg-[#f05a28] text-white border-[#f05a28] shadow-sm'
                    : 'border-stone-200 dark:border-stone-800 text-stone-500 hover:border-stone-300'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-400 mb-1.5">Start Date (Optional)</label>
            <input
              type="date"
              value={cfg.startDate ? cfg.startDate.slice(0, 10) : ''}
              onChange={(e) => setCfg({ ...cfg, startDate: e.target.value || null })}
              className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-400 mb-1.5">End Date (Optional)</label>
            <input
              type="date"
              value={cfg.endDate ? cfg.endDate.slice(0, 10) : ''}
              onChange={(e) => setCfg({ ...cfg, endDate: e.target.value || null })}
              className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs"
            />
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#f05a28] hover:bg-[#dc4516] active:scale-[0.98] text-white text-xs font-semibold shadow-sm shadow-[#f05a28]/25 transition-all"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Schedule'}
          </button>
        </div>
      </div>
    </div>
  );
};
