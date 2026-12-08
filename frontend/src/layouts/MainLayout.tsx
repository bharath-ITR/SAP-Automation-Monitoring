import React, { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  LayoutDashboard,
  Server,
  ListChecks,
  Ban,
  CalendarClock,
  History,
  FileSpreadsheet,
  Settings,
  Sun,
  Moon,
  LogOut,
  Play,
  Menu,
  X,
  ChevronRight,
  Activity,
} from 'lucide-react';
import { RootState } from '../store';
import { toggleTheme } from '../store/themeSlice';
import { logout } from '../store/authSlice';
import api from '../services/api';
import { useRealtimeExecution } from '../hooks/useRealtimeExecution';
import { LiveExecutionBanner } from '../components/LiveExecutionBanner';

const NAV_GROUPS = [
  {
    title: 'WORKSPACE',
    items: [
      { to: '/', label: 'Analytics', icon: LayoutDashboard },
      { to: '/systems', label: 'SAP Systems', icon: Server },
      { to: '/transactions', label: 'Transactions', icon: ListChecks },
      { to: '/cancelled', label: 'Cancelled Txns', icon: Ban },
    ],
  },
  {
    title: 'OPERATIONS',
    items: [
      { to: '/scheduler', label: 'Scheduler', icon: CalendarClock },
      { to: '/executions', label: 'Executions', icon: History },
      { to: '/reports', label: 'Reports & Files', icon: FileSpreadsheet },
    ],
  },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Analytics',
  '/systems': 'SAP Systems',
  '/transactions': 'Transactions',
  '/cancelled': 'Cancelled Txns',
  '/scheduler': 'Scheduler',
  '/executions': 'Execution History',
  '/reports': 'Reports & Files',
  '/settings': 'Settings',
};

export const MainLayout: React.FC = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const dark = useSelector((s: RootState) => s.theme.dark);
  const user = useSelector((s: RootState) => s.auth.user);
  const isRunning = useSelector((s: RootState) => s.execution.isRunning);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [healthQuota, setHealthQuota] = useState<number>(85);

  useRealtimeExecution();

  useEffect(() => {
    api
      .get('/dashboard/overview')
      .then((res) => {
        const pct = res.data?.kpis?.overallHealthPercent;
        if (typeof pct === 'number') setHealthQuota(pct);
      })
      .catch(() => {});
  }, [location.pathname]);

  const handleRunNow = async () => {
    setTriggering(true);
    try {
      await api.post('/executions/run', {});
      setToast('SAP Automation execution started!');
      setTimeout(() => setToast(null), 4000);
    } catch (err: any) {
      setToast(err.response?.data?.error || 'Failed to start automation');
      setTimeout(() => setToast(null), 4000);
    } finally {
      setTriggering(false);
    }
  };

  const handleLogout = () => {
    dispatch(logout());
    navigate('/login');
  };

  const baseRoute = '/' + (location.pathname.split('/')[1] || '');
  const currentTitle = ROUTE_TITLES[baseRoute] || 'Details';

  return (
    <div className="h-screen overflow-hidden flex bg-[#f7f7f6] dark:bg-[#0e0e10] text-stone-900 dark:text-stone-100 transition-colors duration-300">
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-xs lg:hidden animate-backdrop-in"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar matching reference video */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 bg-[#fcfcfb] dark:bg-[#131315] border-r border-stone-200/80 dark:border-stone-800/80 transform transition-transform duration-300 ease-out lg:translate-x-0 lg:static lg:h-full flex flex-col shrink-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 shrink-0 flex items-center justify-between px-4 border-b border-stone-200/70 dark:border-stone-800/80">
          <div
            onClick={() => navigate('/')}
            className="flex items-center gap-2.5 cursor-pointer group"
          >
            <div className="w-7 h-7 rounded-lg bg-stone-900 dark:bg-[#f05a28] flex items-center justify-center text-white font-bold text-xs shadow-sm group-hover:bg-[#f05a28] transition-colors duration-300">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[13px] font-bold tracking-tight text-stone-900 dark:text-white leading-none">
                sapmonitor.io
              </div>
              <div className="text-[10px] text-stone-400 mt-0.5">Enterprise SAP</div>
            </div>
          </div>
          <button className="lg:hidden p-1 text-stone-500" onClick={() => setMobileOpen(false)}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                {group.title}
              </div>
              <div className="space-y-0.5">
                {group.items.map(({ to, label, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === '/'}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `group flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] transition-all duration-200 ${
                        isActive
                          ? 'bg-white dark:bg-stone-800/90 text-stone-900 dark:text-white font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.06)] border border-stone-200/80 dark:border-stone-700/70'
                          : 'text-stone-500 dark:text-stone-400 font-medium hover:bg-stone-100/80 dark:hover:bg-stone-800/40 hover:text-stone-900 dark:hover:text-white border border-transparent'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={`w-4 h-4 shrink-0 transition-colors duration-200 ${
                            isActive
                              ? 'text-[#f05a28]'
                              : 'text-stone-400 group-hover:text-stone-700 dark:group-hover:text-stone-200'
                          }`}
                        />
                        <span className="truncate">{label}</span>
                        {isActive && (
                          <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[#f05a28]" />
                        )}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}

          {/* Bottom-grouped Settings link */}
          <div>
            <div className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
              SYSTEM
            </div>
            <NavLink
              to="/settings"
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `group flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] transition-all duration-200 ${
                  isActive
                    ? 'bg-white dark:bg-stone-800/90 text-stone-900 dark:text-white font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.06)] border border-stone-200/80 dark:border-stone-700/70'
                    : 'text-stone-500 dark:text-stone-400 font-medium hover:bg-stone-100/80 dark:hover:bg-stone-800/40 hover:text-stone-900 dark:hover:text-white border border-transparent'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Settings
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[#f05a28]' : 'text-stone-400 group-hover:text-stone-700'
                    }`}
                  />
                  <span>Settings</span>
                  {isActive && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[#f05a28]" />}
                </>
              )}
            </NavLink>
          </div>
        </nav>

        {/* Bottom Health Quota Widget (inspired by Storage bar in video) */}
        <div className="p-3 border-t border-stone-200/70 dark:border-stone-800/80 space-y-2.5">
          <div className="p-3 rounded-xl bg-white dark:bg-[#1a1a1d] border border-stone-200/80 dark:border-stone-800">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-stone-700 dark:text-stone-300">System Health</span>
              <span className="font-semibold text-stone-900 dark:text-white tabular-nums">{healthQuota}%</span>
            </div>
            <div className="mt-2 h-1.5 w-full rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#f05a28] to-[#ff8559] transition-all duration-700"
                style={{ width: `${Math.min(100, Math.max(5, healthQuota))}%` }}
              />
            </div>
            <div className="mt-1.5 text-[10px] text-stone-400">
              17 core SAP transactions monitored
            </div>
          </div>

          <div className="flex items-center justify-between px-2 py-1">
            <div className="min-w-0">
              <div className="text-xs font-medium text-stone-800 dark:text-stone-200 truncate">
                {user?.name || 'Administrator'}
              </div>
              <div className="text-[10px] text-stone-400 truncate">{user?.email}</div>
            </div>
            <button
              onClick={handleLogout}
              title="Sign Out"
              className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-y-auto">
        <header className="h-16 shrink-0 bg-[#f7f7f6]/85 dark:bg-[#0e0e10]/85 backdrop-blur-md border-b border-stone-200/70 dark:border-stone-800/80 px-4 lg:px-8 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              className="lg:hidden p-1.5 rounded-lg hover:bg-stone-200/60 dark:hover:bg-stone-800"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1.5 text-xs">
              <span
                onClick={() => navigate('/')}
                className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer transition-colors"
              >
                Workspace
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-stone-300 dark:text-stone-600" />
              <span className="font-semibold text-stone-800 dark:text-stone-100">{currentTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={handleRunNow}
              disabled={isRunning || triggering}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#f05a28] hover:bg-[#dc4516] active:scale-[0.98] disabled:opacity-50 text-white text-xs font-semibold shadow-sm shadow-[#f05a28]/25 transition-all duration-200"
            >
              <Play className={`w-3 h-3 fill-current ${isRunning ? 'animate-spin' : ''}`} />
              {isRunning ? 'Running...' : triggering ? 'Starting...' : 'Run Now'}
            </button>
            <button
              onClick={() => dispatch(toggleTheme())}
              className="p-2 rounded-xl bg-white dark:bg-[#161618] border border-stone-200/80 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 transition-colors"
              title="Toggle Light / Dark Mode"
            >
              {dark ? (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-stone-600" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 lg:px-8 max-w-[1440px] w-full mx-auto">
          {toast && (
            <div className="animate-page-enter mb-4 px-4 py-2.5 rounded-xl bg-stone-900 dark:bg-white text-white dark:text-stone-900 text-xs font-medium shadow-lg flex items-center justify-between">
              <span>{toast}</span>
              <span className="w-2 h-2 rounded-full bg-[#f05a28] animate-ping" />
            </div>
          )}
          <LiveExecutionBanner />
          <div key={location.pathname} className="animate-page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
