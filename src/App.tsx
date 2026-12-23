import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { User } from './types';
import { StorageService } from './lib/storage';
import { syncDocumentBranding } from './lib/branding';
import {
  restoreLocalVaultIfEmpty,
  scheduleLocalVaultBackup,
  getPendingUpsertCount,
} from './lib/localVault';
import { Header } from './components/layout/Header';
import { Sidebar } from './components/layout/Sidebar';
import { LoginView } from './components/auth/LoginView';
import { SplashScreen } from './components/auth/SplashScreen';
import { ExecutiveDashboard } from './components/dashboard/ExecutiveDashboard';
import { InputDataSales } from './components/sales/InputDataSales';
import { TabelRekapDaily } from './components/sales/TabelRekapDaily';
import { PerformanceDashboard } from './components/sales/PerformanceDashboard';
import { PenjualanBaking } from './components/sales/PenjualanBaking';
import { KPISummary } from './components/sales/KPISummary';
import { GoogleSlideKPI } from './components/sales/GoogleSlideKPI';
import { RekapOkupansi } from './components/occupancy/RekapOkupansi';
import { MarketIntelligence } from './components/occupancy/MarketIntelligence';
import { HistoryRekapFilm } from './components/occupancy/HistoryRekapFilm';
import { ToiletInspection } from './components/inspection/ToiletInspection';
import { ToiletDamageHistoryView } from './components/inspection/ToiletDamageHistoryView';
import { ToiletAssetSlideView } from './components/inspection/ToiletAssetSlideView';
import { BopoView } from './components/accounting/BopoView';
import { UserOutletManagement } from './components/admin/UserOutletManagement';
import { EmployeesView } from './components/hc/EmployeesView';
import { KpiKaryawanView } from './components/hc/KpiKaryawanView';
import { LostAndFoundView } from './components/lost_found/LostAndFoundView';
import { CashierPerformanceInput } from './components/sdm/CashierPerformanceInput';
import { CashierLeaderboard } from './components/sdm/CashierLeaderboard';
import { CashierBeverageCategoryView } from './components/sdm/CashierBeverageCategoryView';
import { MaintenanceScheduleView } from './components/maintenance/MaintenanceScheduleView';
import { GoogleReviewView } from './components/reviews/GoogleReviewView';
import { SettingsModal } from './components/settings/SettingsModal';

class MenuErrorBoundary extends React.Component<
  { menuKey: string; onRecover: () => void; children: React.ReactNode },
  { hasError: boolean; errorMsg: string }
> {
  constructor(props: { menuKey: string; onRecover: () => void; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMsg: error?.message || 'Terjadi kendala saat memuat tampilan.' };
  }

  componentDidUpdate(prevProps: { menuKey: string }) {
    if (prevProps.menuKey !== this.props.menuKey && this.state.hasError) {
      this.setState({ hasError: false, errorMsg: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 rounded-2xl bg-white border border-rose-200 max-w-lg mx-auto my-8 text-center space-y-3">
          <h3 className="text-base font-extrabold text-slate-900">Tampilan Mengalami Kendala</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Sebagian data lokal tidak sesuai format. Klik tombol di bawah untuk memuat ulang halaman.
          </p>
          {this.state.errorMsg && (
            <p className="text-[11px] text-rose-700 font-mono break-all bg-rose-50 p-2 rounded-lg">
              {this.state.errorMsg}
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, errorMsg: '' });
              this.props.onRecover();
            }}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer transition"
          >
            Muat Ulang Tampilan
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getDefaultMenuForRole(user?: User | null): string {
  if (user?.role === 'cleaner') return 'inspection_form';
  if (user?.role === 'quality_control') return 'inspection_dashboard';
  if (
    Array.isArray(user?.allowedMenuGroups) &&
    user.allowedMenuGroups.length > 0 &&
    !user.allowedMenuGroups.includes('dashboard')
  ) {
    if (user.allowedMenuGroups.includes('inspection')) return 'inspection_dashboard';
    if (user.allowedMenuGroups.includes('maintenance')) return 'maintenance_kursi';
    if (user.allowedMenuGroups.includes('sales')) return 'sales_performance';
    if (user.allowedMenuGroups.includes('sdm')) return 'sdm_input';
    if (user.allowedMenuGroups.includes('occupancy')) return 'occupancy_rekap';
    if (user.allowedMenuGroups.includes('accounting')) return 'accounting_bopo';
    if (user.allowedMenuGroups.includes('hc')) return 'hc_employees';
    if (user.allowedMenuGroups.includes('lost_and_found')) return 'lost_and_found';
    if (user.allowedMenuGroups.includes('google_review')) return 'google_review';
    if (user.allowedMenuGroups.includes('admin')) return 'admin_users_outlets';
  }
  return 'dashboard';
}

function isMenuAllowedForUser(user: User | null, menu: string): boolean {
  if (!user) return false;
  if (user.role === 'cleaner') {
    return menu === 'inspection_dashboard' || menu === 'inspection_form';
  }
  if (user.role === 'quality_control') {
    return menu.startsWith('inspection_') || menu.startsWith('maintenance_');
  }
  if (Array.isArray(user.allowedMenuGroups) && user.allowedMenuGroups.length > 0) {
    return user.allowedMenuGroups.some((grp) =>
      grp === 'dashboard' || grp === 'lost_and_found' || grp === 'google_review'
        ? menu === grp
        : menu.startsWith(`${grp}_`)
    );
  }
  return true;
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    return StorageService.getCurrentUser();
  });
  const [showSplash, setShowSplash] = useState(false);
  const [selectedDate, setSelectedDate] = useState(() => getTodayDateString());
  const [activeMenu, setActiveMenu] = useState(() =>
    getDefaultMenuForRole(StorageService.getCurrentUser())
  );
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isMapsQuotaExceeded, setIsMapsQuotaExceeded] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cinema_xxi_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('cinema_xxi_sidebar_collapsed', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Auto-collapse sidebar on smaller or zoomed viewports (< 1024px)
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 1024) {
        setCollapsed(true);
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Guard for restricted roles (cleaner, quality_control, & group-restricted accounts)
  useEffect(() => {
    if (currentUser && !isMenuAllowedForUser(currentUser, activeMenu)) {
      setActiveMenu(getDefaultMenuForRole(currentUser));
    }
  }, [currentUser, activeMenu]);

  // Auto-rollover tanggal aktif (selectedDate) jika tab browser HP dibiarkan terbuka melewati tengah malam (pergantian hari)
  const lastKnownTodayRef = React.useRef<string>(getTodayDateString());
  useEffect(() => {
    const checkDateRollover = () => {
      const currentToday = getTodayDateString();
      const prevToday = lastKnownTodayRef.current;
      if (currentToday !== prevToday) {
        lastKnownTodayRef.current = currentToday;
        setSelectedDate((prevSelected) => {
          if (prevSelected === prevToday || currentUser?.role === 'cleaner') {
            return currentToday;
          }
          return prevSelected;
        });
      }
    };

    const interval = setInterval(checkDateRollover, 30000);
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkDateRollover();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [currentUser?.role]);

  // Safe initialization + Anti-Blank IndexedDB Vault Restore + Auto-Flush Pending Queue
  useEffect(() => {
    try {
      localStorage.setItem('cinema_xxi_clean_v1', 'true');
    } catch {
      // ignore
    }

    let cancelled = false;
    restoreLocalVaultIfEmpty()
      .then((restored) => {
        if (!cancelled && restored) {
          StorageService.broadcastChange('vault-restored');
        }
      })
      .finally(() => {
        if (!cancelled) {
          scheduleLocalVaultBackup();
        }
      });

    const tryFlushOfflineQueue = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (getPendingUpsertCount() === 0) return;
      import('./lib/supabase')
        .then((m) => {
          if (!m.isWorkerRateLimited()) {
            return m.flushUniversalPendingUpserts(false);
          }
          return null;
        })
        .catch(() => {});
    };

    const queueTimer = setInterval(tryFlushOfflineQueue, 60000);
    const onOnlineOrVisible = () => {
      if (document.visibilityState === 'visible') {
        tryFlushOfflineQueue();
      }
    };
    window.addEventListener('online', onOnlineOrVisible);
    document.addEventListener('visibilitychange', onOnlineOrVisible);

    return () => {
      cancelled = true;
      clearInterval(queueTimer);
      window.removeEventListener('online', onOnlineOrVisible);
      document.removeEventListener('visibilitychange', onOnlineOrVisible);
    };
  }, []);

  const [, setGlobalSyncTick] = useState(0);

  const [realtimeConfigRev, setRealtimeConfigRev] = useState(0);

  // Sync listener across windows / components & Supabase Realtime
  useEffect(() => {
    const handleStorageUpdate = (e: any) => {
      const type = e?.detail?.type;
      if (type === 'auth' || type === 'all-reset') {
        setCurrentUser(StorageService.getCurrentUser());
      }
      if (type === 'config') {
        setRealtimeConfigRev((r) => r + 1);
      }
      setGlobalSyncTick((t) => t + 1);
    };
    window.addEventListener('cinema-xxi-storage-update', handleStorageUpdate);
    window.addEventListener('storage', handleStorageUpdate);

    let cleanupSupabase: (() => void) | null = null;
    let cancelled = false;
    const isOutletScoped =
      currentUser?.role === 'manager' || currentUser?.role === 'cleaner';
    import('./lib/supabase')
      .then((m) => {
        if (cancelled) return;
        cleanupSupabase = m.setupSupabaseRealtimeSync({
          outletId: currentUser?.outletId,
          isOutletScoped,
          isAuthenticated: Boolean(currentUser),
          userRole: currentUser?.role,
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      window.removeEventListener('cinema-xxi-storage-update', handleStorageUpdate);
      window.removeEventListener('storage', handleStorageUpdate);
      if (cleanupSupabase) cleanupSupabase();
    };
  }, [currentUser?.outletId, currentUser?.role, realtimeConfigRev]);

  useEffect(() => {
    syncDocumentBranding(currentUser);
  }, [currentUser]);

  useEffect(() => {
    const handleQuotaExceeded = () => setIsMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  const handleLogout = () => {
    StorageService.resetSession();
    setShowSplash(false);
    setCurrentUser(null);
  };

  const handleMenuChange = (newMenu: string) => {
    if (currentUser && !isMenuAllowedForUser(currentUser, newMenu)) {
      return;
    }
    setActiveMenu(newMenu);
    setSelectedDate(getTodayDateString());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // If not logged in, show Cinema XXI VIP Login Screen
  if (!currentUser) {
    return (
      <LoginView
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          setSelectedDate(getTodayDateString());
          setActiveMenu(getDefaultMenuForRole(user));
          setShowSplash(true);
        }}
      />
    );
  }

  const handleOpenSettings = () => {
    if (currentUser?.role === 'admin') {
      setIsSettingsOpen(true);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col font-sans bg-[#F8F9FC] text-[#374151] antialiased">
      {/* Cinema XXI VIP Premiere Splash Screen after Login */}
      {showSplash && (
        <SplashScreen
          user={currentUser}
          onComplete={() => setShowSplash(false)}
        />
      )}

      {/* Google Maps Platform Case A Quota Exceeded Banner */}
      {isMapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Top Header */}
      <Header
        currentUser={currentUser}
        selectedDate={selectedDate}
        onDateChange={setSelectedDate}
        onLogout={handleLogout}
        onOpenSettings={handleOpenSettings}
        collapsed={collapsed}
        onToggleSidebar={handleToggleCollapse}
      />

      {/* Main Body Shell */}
      <div className="flex-1 w-full flex min-h-0 min-w-0">
        {/* Sidebar */}
        <Sidebar
          currentUser={currentUser}
          activeMenu={activeMenu}
          setActiveMenu={handleMenuChange}
          onOpenSettings={handleOpenSettings}
          collapsed={collapsed}
          onToggleCollapse={handleToggleCollapse}
        />

        {/* Content Area */}
        <main
          className={`relative flex-1 w-full max-w-full min-w-0 overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-4 bg-[#F8F9FC] transition-[margin] duration-400 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            collapsed ? 'ml-[72px]' : 'ml-[260px]'
          }`}
        >
          {/* Dramatic Cinema XXI Golden Spotlight Sweep Bar on Menu Switch */}
          <motion.div
            key={`sweep-${activeMenu}`}
            initial={{ scaleX: 0, opacity: 1 }}
            animate={{ scaleX: 1, opacity: 0 }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none fixed top-[56px] left-0 right-0 h-[3px] origin-left z-50 bg-gradient-to-r from-[#581c87] via-[#FACC15] to-[#f59e0b] shadow-[0_0_12px_rgba(250,204,21,0.8)]"
          />

          <AnimatePresence mode="wait">
            <motion.div
              key={activeMenu}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{
                duration: 0.25,
                ease: [0.16, 1, 0.3, 1],
              }}
              className="w-full max-w-full"
            >
              <MenuErrorBoundary
                menuKey={activeMenu}
                onRecover={() => window.location.reload()}
              >
              {/* Dashboard */}
              {activeMenu === 'dashboard' && isMenuAllowedForUser(currentUser, 'dashboard') && (
                <ExecutiveDashboard
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onNavigate={handleMenuChange}
                  onDateChange={setSelectedDate}
                />
              )}

              {/* Sales System Submenus */}
              {activeMenu === 'sales_input' && isMenuAllowedForUser(currentUser, 'sales_input') && (
                <InputDataSales
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                />
              )}

              {activeMenu === 'sales_rekap_daily' && isMenuAllowedForUser(currentUser, 'sales_rekap_daily') && (
                <TabelRekapDaily
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                />
              )}

              {activeMenu === 'sales_performance' && isMenuAllowedForUser(currentUser, 'sales_performance') && (
                <PerformanceDashboard
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                />
              )}

              {activeMenu === 'sales_baking' && isMenuAllowedForUser(currentUser, 'sales_baking') && (
                <PenjualanBaking
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                />
              )}

              {activeMenu === 'sales_kpi_summary' && isMenuAllowedForUser(currentUser, 'sales_kpi_summary') && (
                <KPISummary
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                />
              )}

              {activeMenu === 'sales_google_slide' && isMenuAllowedForUser(currentUser, 'sales_google_slide') && (
                <GoogleSlideKPI
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                />
              )}

              {/* Performance SDM Submenus */}
              {activeMenu === 'sdm_input' && isMenuAllowedForUser(currentUser, 'sdm_input') && (
                <CashierPerformanceInput
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                  onNavigateToLeaderboard={() => handleMenuChange('sdm_leaderboard')}
                />
              )}

              {activeMenu === 'sdm_leaderboard' && isMenuAllowedForUser(currentUser, 'sdm_leaderboard') && (
                <CashierLeaderboard
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                  onNavigateToInput={() => handleMenuChange('sdm_input')}
                />
              )}

              {activeMenu === 'sdm_beverage_category' && isMenuAllowedForUser(currentUser, 'sdm_beverage_category') && (
                <CashierBeverageCategoryView
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                  onNavigateToInput={() => handleMenuChange('sdm_input')}
                />
              )}

              {/* Okupansi Rate Submenus */}
              {activeMenu === 'occupancy_rekap' && isMenuAllowedForUser(currentUser, 'occupancy_rekap') && (
                <RekapOkupansi
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                />
              )}

              {activeMenu === 'occupancy_market_intel' && isMenuAllowedForUser(currentUser, 'occupancy_market_intel') && (
                <MarketIntelligence currentUser={currentUser} />
              )}

              {activeMenu === 'occupancy_movie_history' && isMenuAllowedForUser(currentUser, 'occupancy_movie_history') && (
                <HistoryRekapFilm currentUser={currentUser} />
              )}

              {/* Card Inspection Submenus */}
              {activeMenu === 'inspection_dashboard' && isMenuAllowedForUser(currentUser, 'inspection_dashboard') && (
                <ToiletInspection
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                  initialMode="dashboard"
                  onNavigateToForm={() => handleMenuChange('inspection_form')}
                  onNavigateToDashboard={() => handleMenuChange('inspection_dashboard')}
                />
              )}

              {activeMenu === 'inspection_form' && isMenuAllowedForUser(currentUser, 'inspection_form') && (
                <ToiletInspection
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                  initialMode="form"
                  onNavigateToForm={() => handleMenuChange('inspection_form')}
                  onNavigateToDashboard={() => handleMenuChange('inspection_dashboard')}
                />
              )}

              {activeMenu === 'inspection_assets' && isMenuAllowedForUser(currentUser, 'inspection_assets') && (
                <ToiletInspection
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onDateChange={setSelectedDate}
                  initialMode="assets"
                  onNavigateToForm={() => handleMenuChange('inspection_form')}
                  onNavigateToDashboard={() => handleMenuChange('inspection_dashboard')}
                />
              )}

              {activeMenu === 'inspection_damage_history' && isMenuAllowedForUser(currentUser, 'inspection_damage_history') && (
                <ToiletDamageHistoryView
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                  onNavigateToInspectionForm={() => handleMenuChange('inspection_form')}
                />
              )}

              {activeMenu === 'inspection_slide' && isMenuAllowedForUser(currentUser, 'inspection_slide') && (
                <ToiletAssetSlideView
                  currentUser={currentUser}
                  onNavigateToAssets={(areaId?: string, outletSearch?: string) => {
                    try {
                      if (areaId !== undefined) {
                        sessionStorage.setItem('cinema_xxi_assets_jump_area', areaId);
                      } else {
                        sessionStorage.removeItem('cinema_xxi_assets_jump_area');
                      }
                      if (outletSearch) {
                        sessionStorage.setItem('cinema_xxi_assets_jump_search', outletSearch);
                      } else {
                        sessionStorage.removeItem('cinema_xxi_assets_jump_search');
                      }
                    } catch {
                      // ignore
                    }
                    handleMenuChange('inspection_assets');
                  }}
                  onNavigateToDamageHistory={(areaId?: string, status?: 'all' | 'OPEN' | 'FIXED') => {
                    try {
                      if (areaId !== undefined) {
                        sessionStorage.setItem('cinema_xxi_damage_jump_area', areaId);
                      } else {
                        sessionStorage.removeItem('cinema_xxi_damage_jump_area');
                      }
                      if (status) {
                        sessionStorage.setItem('cinema_xxi_damage_jump_status', status);
                      } else {
                        sessionStorage.removeItem('cinema_xxi_damage_jump_status');
                      }
                    } catch {
                      // ignore
                    }
                    handleMenuChange('inspection_damage_history');
                  }}
                  onNavigateToInspectionForm={() => handleMenuChange('inspection_form')}
                />
              )}

              {/* Accounting Submenus */}
              {activeMenu === 'accounting_bopo' && isMenuAllowedForUser(currentUser, 'accounting_bopo') && (
                <BopoView
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                />
              )}

              {/* HC Area Submenus */}
              {activeMenu === 'hc_employees' && isMenuAllowedForUser(currentUser, 'hc_employees') && (
                <EmployeesView
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                />
              )}

              {activeMenu === 'hc_kpi' && isMenuAllowedForUser(currentUser, 'hc_kpi') && (
                <KpiKaryawanView
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                />
              )}

              {/* Maintenance Submenus */}
              {activeMenu.startsWith('maintenance_') && isMenuAllowedForUser(currentUser, activeMenu) && (
                <MaintenanceScheduleView
                  currentUser={currentUser}
                  activeMenu={activeMenu}
                />
              )}

              {activeMenu === 'lost_and_found' && isMenuAllowedForUser(currentUser, 'lost_and_found') && (
                <LostAndFoundView
                  currentUser={currentUser}
                  selectedDate={selectedDate}
                />
              )}

              {activeMenu === 'google_review' && isMenuAllowedForUser(currentUser, 'google_review') && (
                <GoogleReviewView currentUser={currentUser} />
              )}

              {/* Admin Management */}
              {activeMenu === 'admin_users_outlets' && isMenuAllowedForUser(currentUser, 'admin_users_outlets') && (
                <UserOutletManagement
                  currentUser={currentUser}
                  onSessionReset={handleLogout}
                />
              )}
              </MenuErrorBoundary>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Cloud DB & OCR Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
      />
    </div>
  );
}
