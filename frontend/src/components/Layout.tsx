import React, { useEffect } from 'react';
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
  AlertCircle
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { AppLanguage } from '@vyapaarflow/shared';
import { useLanguage } from '../i18n/LanguageContext';
import { useStore } from '../context/StoreContext';
import { api } from '../lib/api';

const LANG_OPTIONS: { code: AppLanguage; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'mr', label: 'मराठी' }
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t, language, setLanguage } = useLanguage();
  const { store } = useStore();
  const navigate = useNavigate();

  const { data: prodMeta } = useQuery({
    queryKey: ['products-alerts'],
    queryFn: async () => {
      const res = await api.get('/products');
      return res.data;
    },
    staleTime: 30_000
  });

  const alertCount = (prodMeta?.lowStockCount || 0) + (prodMeta?.outOfStockCount || 0);

  // Global F2 shortcut for instant billing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        navigate('/billing');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  const primaryNav = [
    { to: '/dashboard', label: t('nav.overview'), icon: LayoutGrid },
    { to: '/billing', label: t('nav.billing'), icon: ReceiptText },
    { to: '/inventory', label: t('nav.inventory'), icon: Package, badge: alertCount > 0 ? alertCount : undefined },
    { to: '/udhaar', label: t('nav.udhaar'), icon: BookOpen },
    { to: '/suppliers', label: t('nav.suppliers'), icon: Truck },
    { to: '/analytics', label: t('nav.analytics'), icon: BarChart3 }
  ];

  const businessNav = [{ to: '/plans', label: t('nav.plans'), icon: SlidersHorizontal }];

  const mobileTabs = [
    { to: '/dashboard', label: t('nav.overview'), icon: LayoutGrid },
    { to: '/billing', label: t('nav.billing'), icon: ReceiptText },
    { to: '/inventory', label: t('nav.inventory'), icon: Package },
    { to: '/udhaar', label: t('nav.udhaar'), icon: BookOpen },
    { to: '/suppliers', label: t('nav.suppliers'), icon: Truck }
  ];

  return (
    <div className="min-h-screen flex bg-khata-bg text-ink-primary">
      {/* Desktop Warm Khata Sidebar */}
      <aside className="hidden lg:flex flex-col w-[248px] shrink-0 bg-khata-sidebar border-r border-khata-rule">
        {/* Flat crafted brand mark */}
        <div className="h-[60px] px-4 flex items-center gap-2.5 border-b border-khata-rule">
          <div className="w-8 h-8 rounded-lg bg-ochre text-white flex items-center justify-center font-mono text-xs font-medium tracking-tight">
            VF
          </div>
          <div className="min-w-0">
            <div className="text-[16px] font-semibold leading-none tracking-tight text-ink-primary">
              VyapaarFlow
            </div>
            <div className="text-[12px] text-ink-muted mt-1 truncate">{t('app.tagline')}</div>
          </div>
        </div>

        {/* Navigation groups */}
        <div className="flex-1 px-3 py-4 overflow-y-auto">
          <div className="px-2 pb-2 text-[12px] text-ink-muted">{t('nav.operations')}</div>
          <nav className="space-y-1">
            {primaryNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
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

        {/* Store & Subscription footer */}
        <div className="p-3 border-t border-khata-rule">
          <NavLink
            to="/plans"
            className="block p-3 rounded-xl bg-khata-card border border-khata-rule hover:border-khata-rule-strong transition-colors"
          >
            <div className="text-[13px] font-medium text-ink-primary truncate">
              {store?.name || 'VyapaarFlow Store'}
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[12px] text-ink-muted">
              <span>{store?.city || 'Pune'}</span>
              <span className="font-mono text-ochre-dark">
                {store?.subscription?.planId || 'PRO'}
              </span>
            </div>
          </NavLink>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar (60px) */}
        <header className="h-[60px] px-4 lg:px-8 bg-khata-card border-b border-khata-rule flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden w-8 h-8 rounded-lg bg-ochre text-white flex items-center justify-center font-mono text-xs font-medium shrink-0">
              VF
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-ink-primary truncate">
                {store?.name || 'VyapaarFlow'}
              </div>
              {store?.gstin && (
                <div className="text-[11px] font-mono text-ink-muted hidden sm:block">
                  GSTIN {store.gstin}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {alertCount > 0 && (
              <NavLink
                to="/inventory?filter=low"
                className="hidden md:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-vermilion-soft text-vermilion text-xs font-medium hover:opacity-90 transition-opacity"
              >
                <AlertCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span className="num">{alertCount}</span>
                <span>{t('inv.filterLow')}</span>
              </NavLink>
            )}

            {/* Multilingual Switcher (EN / HI / MR) */}
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-khata-raised border border-khata-rule"
              role="group"
              aria-label="Language"
            >
              {LANG_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setLanguage(opt.code)}
                  className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors ${
                    language === opt.code
                      ? 'bg-khata-card text-ink-primary shadow-khata'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Primary CTA */}
            <NavLink to="/billing" className="btn-primary h-9 px-3.5">
              <Plus className="w-4 h-4" strokeWidth={1.75} />
              <span className="hidden sm:inline">{t('nav.newBill')}</span>
              <span className="hidden md:inline-flex items-center px-1.5 h-5 rounded text-[11px] font-mono bg-white/15 text-white">
                F2
              </span>
            </NavLink>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation (44px+ touch targets) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 h-16 bg-khata-card border-t border-khata-rule grid grid-cols-5 z-40">
        {mobileTabs.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-1 text-[11px] transition-colors ${
                  isActive ? 'text-ochre font-medium' : 'text-ink-muted'
                }`
              }
            >
              <Icon className="w-[18px] h-[18px]" strokeWidth={1.5} />
              <span className="truncate max-w-[64px]">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
};
