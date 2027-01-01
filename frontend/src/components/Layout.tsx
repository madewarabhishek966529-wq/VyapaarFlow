import React, { Suspense, lazy, useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutGrid,
  ReceiptText,
  Package,
  BookOpen,
  Truck,
  BarChart3,
  SlidersHorizontal,
  Plus,
  AlertCircle,
  Mic,
  Wallet,
  Monitor,
  Smartphone,
  Menu,
  X,
  LogOut
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { AppLanguage } from '@vyapaarflow/shared';
import { useLanguage } from '../i18n/LanguageContext';
import { useStore } from '../context/StoreContext';
import { useDevice } from '../context/DeviceContext';
import { api } from '../lib/api';

const VoiceBillModal = lazy(() =>
  import('./VoiceBillModal').then((m) => ({ default: m.VoiceBillModal }))
);

const LANG_OPTIONS: { code: AppLanguage; label: string; short: string }[] = [
  { code: 'en', label: 'EN', short: 'EN' },
  { code: 'hi', label: 'हिन्दी', short: 'हिं' },
  { code: 'mr', label: 'मराठी', short: 'मरा' }
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t, language, setLanguage } = useLanguage();
  const { store, user, logout } = useStore();
  const {
    isPhoneUI,
    isSimulatedPhone,
    isRealDesktopViewport,
    setMode,
    voiceModalOpen,
    openVoiceModal
  } = useDevice();
  const navigate = useNavigate();
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);
  const [tabletDrawerOpen, setTabletDrawerOpen] = useState(false);

  const { data: prodMeta } = useQuery({
    queryKey: ['products-alerts'],
    queryFn: async ({ signal }) => {
      const res = await api.get('/products?limit=1', { signal });
      return res.data;
    },
    staleTime: 30_000
  });

  const alertCount = (prodMeta?.lowStockCount || 0) + (prodMeta?.outOfStockCount || 0);

  // PC Keyboard Shortcuts: F2 -> New Bill, F8 -> Voice Bill Maker
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        navigate('/billing');
      } else if (e.key === 'F8') {
        e.preventDefault();
        openVoiceModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, openVoiceModal]);

  const cycleLanguage = () => {
    const order: AppLanguage[] = ['en', 'hi', 'mr'];
    setLanguage(order[(order.indexOf(language) + 1) % order.length]);
  };

  // =========================================================================
  // PHONE UI: "Pocket Dukaan" One-Handed Mobile Shell (Thumb-Zone + Mic FAB)
  // =========================================================================
  if (isPhoneUI) {
    const moreItems = [
      { to: '/inventory', label: t('nav.inventory'), icon: Package, badge: alertCount > 0 ? alertCount : undefined },
      { to: '/suppliers', label: t('nav.suppliers'), icon: Truck },
      { to: '/galla', label: t('nav.galla'), icon: Wallet },
      { to: '/analytics', label: t('nav.analytics'), icon: BarChart3 },
      { to: '/plans', label: t('nav.plans'), icon: SlidersHorizontal }
    ];

    const phoneShell = (
      <div className="min-h-screen flex flex-col bg-khata-bg text-ink-primary relative overflow-x-clip">
        {/* Compact Mobile Top Bar */}
        <header className="h-14 px-3.5 bg-khata-card border-b border-khata-rule flex items-center justify-between gap-2 sticky top-0 z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-ochre text-white flex items-center justify-center font-mono text-xs font-medium shrink-0">
              VF
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-ink-primary truncate">
                {store?.name || 'VyapaarFlow'}
              </div>
              <div className="text-[11px] text-ink-muted truncate">{t('device.phoneMode')}</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={cycleLanguage}
              className="h-8 px-2.5 rounded-lg bg-khata-raised border border-khata-rule text-xs font-medium text-ink-primary"
              title="Switch language"
            >
              {LANG_OPTIONS.find((l) => l.code === language)?.short}
            </button>
            {isRealDesktopViewport && (
              <button
                type="button"
                onClick={() => setMode('pc')}
                className="h-8 px-2.5 rounded-lg bg-ink-primary text-khata-card text-xs font-medium inline-flex items-center gap-1"
                title="Switch back to PC Counter UI"
              >
                <Monitor className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>PC</span>
              </button>
            )}
          </div>
        </header>

        {/* Pocket Dukaan Content Stream */}
        <main className="flex-1 px-3.5 py-4 pb-24 min-w-0">{children}</main>

        {/* Mobile "More" Bottom Sheet Drawer */}
        {moreDrawerOpen && (
          <div
            className="fixed inset-0 z-50 bg-ink-primary/35 flex items-end justify-center"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setMoreDrawerOpen(false);
            }}
          >
            <div
              className={`w-full ${
                isSimulatedPhone ? 'max-w-[430px]' : ''
              } bg-khata-card rounded-t-2xl border-t border-khata-rule-strong p-5 pb-8 shadow-sheet space-y-4`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-ink-primary">{t('nav.operations')}</span>
                <button
                  type="button"
                  onClick={() => setMoreDrawerOpen(false)}
                  aria-label="Close menu"
                  className="w-8 h-8 rounded-lg bg-khata-raised flex items-center justify-center"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {moreItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMoreDrawerOpen(false)}
                      className={({ isActive }) =>
                        `p-3.5 rounded-xl border flex items-center gap-2.5 text-sm transition-colors ${
                          isActive
                            ? 'bg-ochre-soft/50 border-ochre text-ochre-dark font-medium'
                            : 'bg-khata-bg border-khata-rule text-ink-primary'
                        }`
                      }
                    >
                      <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                      <span className="truncate">{item.label}</span>
                      {item.badge !== undefined && (
                        <span className="ml-auto font-mono text-[11px] bg-vermilion-soft text-vermilion px-1.5 rounded">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>

              {/* Account & Sign Out */}
              <div className="pt-3 border-t border-khata-rule flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-ink-primary truncate">{user?.name}</div>
                  <div className="text-[11px] font-mono text-ink-muted truncate">
                    {user?.role} · {user?.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMoreDrawerOpen(false);
                    logout();
                  }}
                  className="btn-secondary h-9 px-3 text-xs text-vermilion shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>{t('auth.signOut')}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Thumb-Zone Bottom Bar with Center Voice Mic FAB */}
        <nav
          className={`${
            isSimulatedPhone ? 'sticky' : 'fixed'
          } bottom-0 inset-x-0 h-[68px] bg-khata-card border-t border-khata-rule grid grid-cols-5 items-center z-40 px-1`}
        >
          <NavLink
            to="/dashboard"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 h-full text-[11px] ${
                isActive ? 'text-ochre font-medium' : 'text-ink-muted'
              }`
            }
          >
            <LayoutGrid className="w-5 h-5" strokeWidth={1.5} />
            <span className="truncate max-w-full px-1">{t('nav.overview')}</span>
          </NavLink>

          <NavLink
            to="/billing"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 h-full text-[11px] ${
                isActive ? 'text-ochre font-medium' : 'text-ink-muted'
              }`
            }
          >
            <ReceiptText className="w-5 h-5" strokeWidth={1.5} />
            <span className="truncate max-w-full px-1">{t('nav.billing').split(' ')[0]}</span>
          </NavLink>

          {/* Center Floating Voice Bill Maker FAB */}
          <div className="flex flex-col items-center justify-center -mt-5 pb-1">
            <button
              type="button"
              onClick={openVoiceModal}
              className="w-12 h-12 rounded-full bg-ochre hover:bg-ochre-hover active:scale-95 text-white shadow-sheet border-4 border-khata-bg flex items-center justify-center transition-transform"
              aria-label={t('voice.title')}
            >
              <Mic className="w-5 h-5" strokeWidth={1.75} />
            </button>
            <span className="text-[10px] leading-tight font-medium text-ochre-dark mt-0.5">
              {t('voice.shortBtn')}
            </span>
          </div>

          <NavLink
            to="/udhaar"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 h-full text-[11px] ${
                isActive ? 'text-ochre font-medium' : 'text-ink-muted'
              }`
            }
          >
            <BookOpen className="w-5 h-5" strokeWidth={1.5} />
            <span className="truncate max-w-full px-1">{t('common.udhaar')}</span>
          </NavLink>

          <button
            type="button"
            onClick={() => setMoreDrawerOpen(true)}
            className="flex flex-col items-center justify-center gap-1 h-full text-[11px] text-ink-muted"
          >
            <Menu className="w-5 h-5" strokeWidth={1.5} />
            <span>{t('device.more')}</span>
          </button>
        </nav>

        {voiceModalOpen && (
          <Suspense fallback={null}>
            <VoiceBillModal />
          </Suspense>
        )}
      </div>
    );

    if (isSimulatedPhone) {
      return (
        <div className="min-h-screen bg-[#E9E3D8] flex justify-center">
          <div className="w-full max-w-[430px] min-h-screen border-x border-khata-rule-strong shadow-sheet bg-khata-bg">
            {phoneShell}
          </div>
        </div>
      );
    }

    return phoneShell;
  }

  // =========================================================================
  // PC / TABLET UI: "Cash Counter Terminal" Wide Workspace
  // Sidebar collapses to a clean slide-over drawer below lg (1024px)
  // =========================================================================
  const primaryNav = [
    { to: '/dashboard', label: t('nav.overview'), icon: LayoutGrid },
    { to: '/billing', label: t('nav.billing'), icon: ReceiptText },
    { to: '/inventory', label: t('nav.inventory'), icon: Package, badge: alertCount > 0 ? alertCount : undefined },
    { to: '/udhaar', label: t('nav.udhaar'), icon: BookOpen },
    { to: '/suppliers', label: t('nav.suppliers'), icon: Truck },
    { to: '/galla', label: t('nav.galla'), icon: Wallet },
    { to: '/analytics', label: t('nav.analytics'), icon: BarChart3 }
  ];

  const businessNav = [{ to: '/plans', label: t('nav.plans'), icon: SlidersHorizontal }];

  const renderSidebarContent = (onNavigate?: () => void) => (
    <>
      <div className="h-[60px] px-4 flex items-center justify-between gap-2.5 border-b border-khata-rule">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-ochre text-white flex items-center justify-center font-mono text-xs font-medium tracking-tight shrink-0">
            VF
          </div>
          <div className="min-w-0">
            <div className="text-[16px] font-semibold leading-none tracking-tight text-ink-primary">
              VyapaarFlow
            </div>
            <div className="text-[12px] text-ink-muted mt-1 truncate">{t('app.tagline')}</div>
          </div>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Close sidebar"
            className="lg:hidden w-8 h-8 rounded-lg hover:bg-khata-raised flex items-center justify-center text-ink-secondary"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        )}
      </div>

      <div className="flex-1 px-3 py-4 overflow-y-auto">
        <div className="px-2 pb-2 text-[12px] text-ink-muted">{t('nav.operations')}</div>
        <nav className="space-y-1">
          {primaryNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `h-9 px-2.5 rounded-lg flex items-center gap-2.5 text-[14px] transition-colors duration-150 ${
                    isActive
                      ? 'bg-khata-card text-ink-primary font-medium shadow-khata border-l-2 border-ochre rounded-l-none'
                      : 'text-ink-secondary hover:text-ink-primary hover:bg-khata-raised/70'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`w-[18px] h-[18px] shrink-0 ${
                        isActive ? 'text-ochre' : 'text-ink-muted'
                      }`}
                      strokeWidth={1.5}
                    />
                    <span className="truncate">{item.label}</span>
                    {item.badge !== undefined && (
                      <span className="ml-auto font-mono text-[11px] text-vermilion bg-vermilion-soft px-1.5 py-0.5 rounded">
                        {item.badge}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="px-2 pt-6 pb-2 text-[12px] text-ink-muted">{t('nav.account')}</div>
        <nav className="space-y-1">
          {businessNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `h-9 px-2.5 rounded-lg flex items-center gap-2.5 text-[14px] transition-colors duration-150 ${
                    isActive
                      ? 'bg-khata-card text-ink-primary font-medium shadow-khata border-l-2 border-ochre rounded-l-none'
                      : 'text-ink-secondary hover:text-ink-primary hover:bg-khata-raised/70'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`w-[18px] h-[18px] shrink-0 ${
                        isActive ? 'text-ochre' : 'text-ink-muted'
                      }`}
                      strokeWidth={1.5}
                    />
                    <span className="truncate">{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="p-3 border-t border-khata-rule space-y-2">
        <NavLink
          to="/plans"
          onClick={onNavigate}
          className="block p-3 rounded-xl bg-khata-card border border-khata-rule hover:border-khata-rule-strong transition-colors"
        >
          <div className="text-[13px] font-medium text-ink-primary truncate">
            {store?.name || 'VyapaarFlow Store'}
          </div>
          <div className="mt-1 flex items-center justify-between text-[12px] text-ink-muted">
            <span className="truncate">{store?.city || store?.mobile || ''}</span>
            <span className="font-mono text-ochre-dark shrink-0">
              {store?.subscription?.planId || 'FREE'}
            </span>
          </div>
        </NavLink>

        <div className="px-2 py-1.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-ink-primary truncate">{user?.name}</div>
            <div className="text-[10px] font-mono text-ink-muted uppercase">{user?.role}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              logout();
            }}
            className="btn-ghost h-8 px-2 text-xs text-ink-secondary hover:text-vermilion shrink-0"
            title={t('auth.signOut')}
            aria-label={t('auth.signOut')}
          >
            <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex bg-khata-bg text-ink-primary overflow-x-clip">
      {/* Desktop Warm Khata Sidebar (>= 1024px) */}
      <aside className="hidden lg:flex flex-col w-[248px] shrink-0 bg-khata-sidebar border-r border-khata-rule">
        {renderSidebarContent()}
      </aside>

      {/* Tablet Slide-Over Drawer (768px - 1023px) */}
      {tabletDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-ink-primary/35 lg:hidden flex"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setTabletDrawerOpen(false);
          }}
        >
          <aside className="w-[260px] max-w-[82vw] h-full bg-khata-sidebar border-r border-khata-rule flex flex-col shadow-sheet">
            {renderSidebarContent(() => setTabletDrawerOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Desktop / Tablet Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-[60px] px-4 lg:px-8 bg-khata-card border-b border-khata-rule flex items-center justify-between gap-2 sticky top-0 z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setTabletDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden w-9 h-9 rounded-lg bg-khata-raised border border-khata-rule flex items-center justify-center text-ink-primary shrink-0"
            >
              <Menu className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-medium text-ink-primary truncate">
                {store?.name || 'VyapaarFlow'}
              </div>
              {store?.gstin && (
                <div className="hidden sm:block text-[11px] font-mono text-ink-muted truncate">
                  GSTIN {store.gstin}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {alertCount > 0 && (
              <NavLink
                to="/inventory?tab=reorder"
                className="hidden xl:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-vermilion-soft text-vermilion text-xs font-medium"
              >
                <AlertCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span className="num">{alertCount}</span>
                <span>{t('reorder.alertShort')}</span>
              </NavLink>
            )}

            {/* PC vs Phone UI Switcher */}
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-khata-raised border border-khata-rule"
              role="group"
              aria-label="Device layout"
            >
              <button
                type="button"
                onClick={() => setMode('pc')}
                className="h-7 px-2 rounded-md bg-khata-card text-ink-primary shadow-khata text-xs font-medium inline-flex items-center gap-1"
                title={t('device.pcMode')}
              >
                <Monitor className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span className="hidden xl:inline">PC</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('phone')}
                className="h-7 px-2 rounded-md text-ink-secondary hover:text-ink-primary text-xs font-medium inline-flex items-center gap-1"
                title={t('device.phoneMode')}
              >
                <Smartphone className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span className="hidden xl:inline">Phone</span>
              </button>
            </div>

            {/* Multilingual Switcher */}
            <div className="inline-flex items-center p-0.5 rounded-lg bg-khata-raised border border-khata-rule">
              {LANG_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setLanguage(opt.code)}
                  className={`h-7 px-2 lg:px-2.5 rounded-md text-xs font-medium transition-colors ${
                    language === opt.code
                      ? 'bg-khata-card text-ink-primary shadow-khata'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Voice Bill Trigger (F8) */}
            <button
              type="button"
              onClick={openVoiceModal}
              className="btn-secondary h-9 px-2.5 lg:px-3 text-xs"
            >
              <Mic className="w-4 h-4 text-ochre" strokeWidth={1.5} />
              <span className="hidden sm:inline">{t('voice.shortBtn')}</span>
              <span className="hidden xl:inline-flex keycap">F8</span>
            </button>

            {/* Primary CTA (F2) */}
            <NavLink to="/billing" className="btn-primary h-9 px-3 lg:px-3.5">
              <Plus className="w-4 h-4" strokeWidth={1.75} />
              <span>{t('nav.newBill')}</span>
              <span className="hidden xl:inline-flex items-center px-1.5 h-5 rounded text-[11px] font-mono bg-white/15 text-white">
                F2
              </span>
            </NavLink>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-8 py-5 lg:py-6 pb-10 min-w-0">
          {children}
        </main>
      </div>

      {voiceModalOpen && (
        <Suspense fallback={null}>
          <VoiceBillModal />
        </Suspense>
      )}
    </div>
  );
};
