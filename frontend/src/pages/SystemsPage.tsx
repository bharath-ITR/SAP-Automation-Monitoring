import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Server, Plus, Play, Pencil, Trash2, KeyRound, Eye, EyeOff, AlertCircle, CheckCircle2 } from 'lucide-react';
import api from '../services/api';
import { SapSystem } from '../types';
import { HealthBadge } from '../components/HealthBadge';
import { StatusBadge } from '../components/StatusBadge';
import { AnimatedNumber } from '../components/AnimatedNumber';

const EMPTY_FORM = {
  systemId: '',
  name: '',
  environment: 'Sandbox' as SapSystem['environment'],
  logonEntry: '',
  connectionString: '',
  client: '800',
  language: 'EN',
  sapUser: '',
  sapPassword: '',
  clearCredentials: false,
};

export const SystemsPage: React.FC = () => {
  const navigate = useNavigate();
  const [systems, setSystems] = useState<SapSystem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingSystem, setEditingSystem] = useState<SapSystem | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get('/systems');
      setSystems(res.data.systems || []);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to load SAP systems.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openAddForm = () => {
    setEditingSystem(null);
    setForm(EMPTY_FORM);
    setShowPassword(false);
    setError('');
    setShowForm(true);
  };

  const openEditForm = (e: React.MouseEvent, sys: SapSystem) => {
    e.stopPropagation();
    setEditingSystem(sys);
    setForm({
      systemId: sys.systemId,
      name: sys.name,
      environment: sys.environment,
      logonEntry: sys.logonEntry || '',
      connectionString: sys.connectionString || '',
      client: sys.client || '800',
      language: sys.language || 'EN',
      sapUser: '',
      sapPassword: '',
      clearCredentials: false,
    });
    setShowPassword(false);
    setError('');
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setSaving(true);
    try {
      await api.post('/systems', form);
      setShowForm(false);
      setEditingSystem(null);
      setForm(EMPTY_FORM);
      setSuccessMsg(
        editingSystem
          ? `Updated SAP system ${form.systemId.toUpperCase()} successfully.`
          : `Added SAP system ${form.systemId.toUpperCase()} successfully.`
      );
      await load();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to save SAP system.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (e: React.MouseEvent, sys: SapSystem) => {
    e.stopPropagation();
    if (!window.confirm(`Remove SAP system ${sys.name} (${sys.systemId})? Historical logs will remain in Execution History.`)) {
      return;
    }
    setError('');
    setSuccessMsg('');
    try {
      await api.delete(`/systems/${sys._id}`);
      setSuccessMsg(`Removed SAP system ${sys.systemId}.`);
      await load();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to remove SAP system.');
    }
  };

  const triggerSystemRun = async (e: React.MouseEvent, systemId: string) => {
    e.stopPropagation();
    setError('');
    setSuccessMsg('');
    try {
      await api.post('/executions/run', { systemId });
      setSuccessMsg(`Started health check execution for ${systemId}.`);
    } catch (err: any) {
      setError(err.response?.data?.error || `Failed to start execution for ${systemId}.`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-white">SAP Systems</h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            Configure multiple SAP landscapes, logon entries, and per-system SAP credentials (encrypted on backend)
          </p>
        </div>
        <button
          onClick={() => (showForm && !editingSystem ? setShowForm(false) : openAddForm())}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#f05a28] hover:bg-[#dc4516] active:scale-[0.98] text-white text-xs font-semibold shadow-sm shadow-[#f05a28]/25 transition-all"
        >
          <Plus className="w-4 h-4" />
          Add SAP System
        </button>
      </div>

      {error && (
        <div className="animate-stagger-in p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="animate-stagger-in p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSave} className="animate-stagger-in card-surface p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-stone-100 dark:border-stone-800 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-stone-900 dark:text-white">
                {editingSystem ? `Edit SAP System (${editingSystem.systemId})` : 'Add New SAP System'}
              </h2>
              <p className="text-[11px] text-stone-400 mt-0.5">
                Provide either the SAP Logon Pad entry name or a connection string, plus optional per-system SAP login credentials.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] font-medium text-stone-500 mb-1">System ID *</label>
              <input
                required
                disabled={Boolean(editingSystem)}
                placeholder="e.g. PRD, QAS, DEV"
                value={form.systemId}
                onChange={(e) => setForm({ ...form, systemId: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs disabled:opacity-60 focus:outline-none focus:border-[#f05a28]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-stone-500 mb-1">Display Name *</label>
              <input
                required
                placeholder="e.g. Production ECC"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs focus:outline-none focus:border-[#f05a28]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-stone-500 mb-1">Environment</label>
              <select
                value={form.environment}
                onChange={(e) => setForm({ ...form, environment: e.target.value as SapSystem['environment'] })}
                className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs focus:outline-none focus:border-[#f05a28]"
              >
                <option value="Production">Production</option>
                <option value="QA">QA</option>
                <option value="Development">Development</option>
                <option value="Sandbox">Sandbox</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-500 mb-1">SAP Logon Entry Name</label>
              <input
                placeholder="Exact name in SAP Logon Pad"
                value={form.logonEntry}
                onChange={(e) => setForm({ ...form, logonEntry: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs focus:outline-none focus:border-[#f05a28]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-stone-500 mb-1">Connection String (Optional)</label>
              <input
                placeholder="/H/host/S/3200 (if no Logon Entry)"
                value={form.connectionString}
                onChange={(e) => setForm({ ...form, connectionString: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs focus:outline-none focus:border-[#f05a28]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-stone-500 mb-1">Client</label>
                <input
                  placeholder="800"
                  value={form.client}
                  onChange={(e) => setForm({ ...form, client: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs focus:outline-none focus:border-[#f05a28]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-stone-500 mb-1">Language</label>
                <input
                  placeholder="EN"
                  value={form.language}
                  onChange={(e) => setForm({ ...form, language: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs focus:outline-none focus:border-[#f05a28]"
                />
              </div>
            </div>
          </div>

          {/* Per-System SAP Credentials Section */}
          <div className="pt-4 border-t border-stone-100 dark:border-stone-800">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-800 dark:text-stone-200">
                <KeyRound className="w-3.5 h-3.5 text-[#f05a28]" />
                SAP System Credentials (Encrypted at rest, never returned to browser)
              </div>
              {editingSystem?.hasCredentials && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  Saved user: {editingSystem.sapUserMasked}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-medium text-stone-500 mb-1">
                  SAP Username {editingSystem?.hasCustomUser ? `(leave blank to keep ${editingSystem.sapUserMasked})` : '(optional, defaults to .env)'}
                </label>
                <input
                  autoComplete="off"
                  placeholder="e.g. SAP_MONITOR_USR"
                  value={form.sapUser}
                  disabled={form.clearCredentials}
                  onChange={(e) => setForm({ ...form, sapUser: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs disabled:opacity-50 focus:outline-none focus:border-[#f05a28]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-stone-500 mb-1">
                  SAP Password {editingSystem?.hasCredentials ? '(leave blank to keep existing)' : '(optional, defaults to .env)'}
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Enter SAP password"
                    value={form.sapPassword}
                    disabled={form.clearCredentials}
                    onChange={(e) => setForm({ ...form, sapPassword: e.target.value })}
                    className="w-full pl-3 pr-9 py-2 rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-xs disabled:opacity-50 focus:outline-none focus:border-[#f05a28]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            {editingSystem && (editingSystem.hasCredentials || editingSystem.hasCustomUser) && (
              <label className="mt-3 inline-flex items-center gap-2 text-xs text-stone-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.clearCredentials}
                  onChange={(e) => setForm({ ...form, clearCredentials: e.target.checked })}
                  className="accent-[#f05a28]"
                />
                Clear saved custom credentials and fall back to backend `.env` defaults
              </label>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingSystem(null);
              }}
              className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-medium transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#f05a28] hover:bg-[#dc4516] disabled:opacity-50 text-white text-xs font-semibold shadow-sm shadow-[#f05a28]/25 transition-all"
            >
              {saving ? 'Saving...' : editingSystem ? 'Update System' : 'Save System'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-44 rounded-2xl bg-white dark:bg-[#161618] border border-stone-200/70 dark:border-stone-800 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {systems.map((sys, idx) => (
            <div
              key={sys._id}
              onClick={() => navigate(`/systems/${sys._id}`)}
              style={{ '--stagger': idx } as React.CSSProperties}
              className="animate-stagger-in card-interactive group p-5"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-brand-50 dark:bg-brand-500/15 text-[#f05a28] transition-transform duration-300 group-hover:scale-105">
                    <Server className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-base group-hover:text-[#f05a28] transition-colors">{sys.name}</h3>
                    <p className="text-xs text-stone-500">
                      {sys.systemId} • {sys.environment} • Client {sys.client}
                    </p>
                  </div>
                </div>
                <HealthBadge health={sys.overallHealth} />
              </div>

              <div className="mt-3 flex items-center gap-1.5 text-[11px]">
                <KeyRound className={`w-3 h-3 ${sys.hasCredentials ? 'text-emerald-600' : 'text-stone-400'}`} />
                <span className={sys.hasCredentials ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-stone-400'}>
                  {sys.hasCredentials
                    ? `Custom SAP login (${sys.sapUserMasked})`
                    : 'Using default .env credentials'}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 text-center bg-stone-50 dark:bg-stone-900/60 rounded-xl p-3 text-xs">
                <div>
                  <div className="text-stone-400">Executed</div>
                  <div className="font-semibold text-sm mt-0.5"><AnimatedNumber value={sys.lastStats?.totalTransactions ?? 0} /></div>
                </div>
                <div>
                  <div className="text-stone-400">Success</div>
                  <div className="font-semibold text-sm text-emerald-600 mt-0.5"><AnimatedNumber value={sys.lastStats?.successfulTransactions ?? 0} /></div>
                </div>
                <div>
                  <div className="text-stone-400">Failed/Cancel</div>
                  <div className="font-semibold text-sm text-rose-600 mt-0.5">
                    <AnimatedNumber value={(sys.lastStats?.failedTransactions ?? 0) + (sys.lastStats?.cancelledTransactions ?? 0)} />
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between text-xs text-stone-500">
                <StatusBadge status={sys.connectionStatus} />
                <div className="flex items-center gap-1.5">
                  <span className="mr-1 text-[11px]">{sys.lastExecutionAt ? new Date(sys.lastExecutionAt).toLocaleDateString() : 'Never run'}</span>
                  <button
                    onClick={(e) => openEditForm(e, sys)}
                    className="p-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-500 hover:text-stone-900 dark:hover:text-white transition-colors"
                    title="Edit system & credentials"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={(e) => handleDelete(e, sys)}
                    className="p-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-500 hover:text-rose-600 transition-colors"
                    title="Remove system"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={(e) => triggerSystemRun(e, sys.systemId)}
                    className="p-1.5 rounded-xl bg-brand-50 dark:bg-brand-500/15 text-[#f05a28] hover:bg-[#f05a28] hover:text-white transition-colors"
                    title="Run check on this system"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
