import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from 'recharts';
import {
  MessageSquare,
  ArrowRight,
  ReceiptText,
  Mic,
  ScanBarcode,
  Wallet,
  BookOpen
} from 'lucide-react';
import type { AnalyticsOverview, Customer, Sale, StoreProfile } from '@vyapaarflow/shared';
import { api } from '../lib/api';
import { formatDateTime, formatINR, formatShortDay } from '../lib/format';
import { useLanguage } from '../i18n/LanguageContext';
import { useDevice } from '../context/DeviceContext';
import { ReceiptModal } from '../components/ReceiptModal';
import { DashboardSkeleton, ErrorBanner } from '../components/Skeletons';
import { EmptyState } from '../components/EmptyState';

export const DashboardPage: React.FC = () => {
  const { t, language } = useLanguage();
  const { isPhoneUI, openVoiceModal } = useDevice();
  const navigate = useNavigate();
  const [actionError, setActionError] = useState<string | null>(null);
  const [receiptState, setReceiptState] = useState<{
    open: boolean;
    sale: Sale | null;
    store: StoreProfile | null;
    receiptText: string;
    upiLink: string;
  }>({ open: false, sale: null, store: null, receiptText: '', upiLink: '' });

  const {
    data: overview,
    isLoading,
    isError,
    error,
    refetch
  } = useQuery({
    queryKey: ['analytics-overview', '14'],
    queryFn: async ({ signal }) => {
      const res = await api.get<{ success: boolean; data: AnalyticsOverview }>(
        '/analytics/overview?days=14',
        { signal }
      );
      return res.data;
    }
  });

  const { data: pendingCustomers } = useQuery({
    queryKey: ['customers-pending-dash'],
    queryFn: async ({ signal }) => {
      const res = await api.get<{ success: boolean; data: Customer[] }>(
        '/customers?onlyWithUdhaar=true&limit=10',
        { signal }
      );
      return res.data;
    }
  });

  const openReceipt = async (saleId: string) => {
    try {
      setActionError(null);
      const res = await api.get(`/sales/${saleId}/receipt`);
      setReceiptState({
        open: true,
        sale: res.data.sale,
        store: res.data.store,
        receiptText: res.data.receiptText,
        upiLink: res.data.upiLink
      });
    } catch (err: any) {
      setActionError(err.message || 'Could not load receipt');
    }
  };

  const handleQuickRemind = async (customerId: string) => {
    try {
      setActionError(null);
      const res = await api.get(`/udhaar/reminder/${customerId}?lang=${language}`);
      if (res.data?.whatsappUrl) {
        window.open(res.data.whatsappUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err: any) {
      setActionError(err.message || 'Could not prepare reminder');
    }
  };

  if (isLoading) {
    return <DashboardSkeleton />;
  }

  if (isError || !overview) {
    return (
      <ErrorBanner
        message={(error as Error)?.message || 'Failed to load daily shop ledger'}
        onRetry={() => refetch()}
      />
    );
  }

  // =========================================================================
  // PHONE UI: "Pocket Dukaan" Home — Today's Galla Card + 2x2 Thumb Actions
  // =========================================================================
  if (isPhoneUI) {
    return (
      <div className="space-y-4">
        {/* Compact Today's Galla Hero Card */}
        <div className="khata-card border-t-2 border-t-ochre p-5 space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-xs text-ink-secondary">{t('dash.todaySales')}</div>
              <div className="mt-1 text-3xl font-mono font-medium text-ink-primary">
                {formatINR(overview.todaySales)}
              </div>
              <div className="mt-1 text-xs text-ink-muted num">
                {overview.todayBills} {t('dash.billsCount')}
              </div>
            </div>
            <Link
              to="/galla"
              className="btn-secondary h-8 px-2.5 text-xs shrink-0"
            >
              <Wallet className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{t('nav.galla')}</span>
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-khata-rule">
            <div className="min-w-0">
              <div className="text-[11px] text-ink-muted truncate">{t('ana.netProfit')}</div>
              <div className="text-sm font-mono font-medium text-forest mt-0.5 truncate">
                {formatINR(overview.netProfit)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] text-ink-muted truncate">{t('dash.pendingUdhaar')}</div>
              <div className="text-sm font-mono font-medium text-ochre-dark mt-0.5 truncate">
                {formatINR(overview.totalUdhaarDue)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] text-ink-muted truncate">{t('dash.lowStock')}</div>
              <div className="text-sm font-mono font-medium text-vermilion mt-0.5">
                {overview.lowStockCount}
              </div>
            </div>
          </div>
        </div>

        {/* 2x2 Thumb-Zone Quick Action Grid */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={openVoiceModal}
            className="khata-card p-4 text-left flex flex-col gap-2 active:scale-[0.98] bg-ochre text-white border-ochre"
          >
            <Mic className="w-5 h-5" strokeWidth={1.75} />
            <div className="text-sm font-medium">{t('voice.shortBtn')}</div>
            <div className="text-[11px] opacity-85">Speak EN / हिं / मरा</div>
          </button>

          <Link
            to="/billing"
            className="khata-card p-4 text-left flex flex-col gap-2 active:scale-[0.98]"
          >
            <ScanBarcode className="w-5 h-5 text-ochre" strokeWidth={1.5} />
            <div className="text-sm font-medium text-ink-primary">{t('nav.newBill')}</div>
            <div className="text-[11px] text-ink-muted">Scan, tap & UPI QR</div>
          </Link>

          <Link
            to="/udhaar?tab=queue"
            className="khata-card p-4 text-left flex flex-col gap-2 active:scale-[0.98]"
          >
            <BookOpen className="w-5 h-5 text-vermilion" strokeWidth={1.5} />
            <div className="text-sm font-medium text-ink-primary">{t('queue.tab')}</div>
            <div className="text-[11px] text-ink-muted num">
              {overview.udhaarCustomerCount} {t('dash.customersDue')}
            </div>
          </Link>

          <Link
            to="/inventory?tab=reorder"
            className="khata-card p-4 text-left flex flex-col gap-2 active:scale-[0.98]"
          >
            <Wallet className="w-5 h-5 text-forest" strokeWidth={1.5} />
            <div className="text-sm font-medium text-ink-primary">{t('reorder.tab')}</div>
            <div className="text-[11px] text-ink-muted num">
              {overview.lowStockCount} {t('dash.lowStock')}
            </div>
          </Link>
        </div>

        {/* Mobile Pending Udhaar Action Cards */}
        {(pendingCustomers || []).length > 0 && (
          <div className="khata-card p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium text-ink-primary">{t('dash.pendingUdhaar')}</h2>
              <Link to="/udhaar?tab=queue" className="text-xs text-ochre">
                {t('queue.tab')}
              </Link>
            </div>
            <div className="divide-y divide-khata-rule">
              {(pendingCustomers || []).slice(0, 3).map((cust) => (
                <div key={cust._id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-ink-primary truncate">{cust.name}</div>
                    <div className="text-xs font-mono text-vermilion">
                      {formatINR(cust.udhaarBalance)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleQuickRemind(cust._id)}
                    className="btn-secondary h-9 px-3 text-xs text-forest"
                  >
                    <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{t('dash.remind')}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Mobile Recent Bills Cards */}
        <div className="khata-card p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-ink-primary">{t('dash.recentBills')}</h2>
            <Link to="/billing" className="text-xs text-ochre">
              {t('bill.tabHistory')}
            </Link>
          </div>
          {overview.recentSales.length === 0 ? (
            <EmptyState
              title="No bills recorded yet"
              description="Create your first counter bill or use Bol-ke Bill to start tracking sales."
              actionLabel={t('nav.newBill')}
              onAction={() => navigate('/billing')}
            />
          ) : (
            <div className="divide-y divide-khata-rule">
              {overview.recentSales.slice(0, 5).map((sale) => (
                <button
                  key={sale._id}
                  type="button"
                  onClick={() => openReceipt(sale._id)}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left"
                >
                  <div className="min-w-0">
                    <div className="text-sm text-ink-primary truncate">{sale.customerName}</div>
                    <div className="text-xs text-ink-muted font-mono">
                      {sale.invoiceNumber} · {sale.paymentMode}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-mono font-medium text-ink-primary">
                      {formatINR(sale.grandTotal)}
                    </div>
                    <div className="text-[11px] text-ochre">{t('dash.viewReceipt')}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <ReceiptModal
          open={receiptState.open}
          onClose={() => setReceiptState((s) => ({ ...s, open: false }))}
          sale={receiptState.sale}
          store={receiptState.store}
          receiptText={receiptState.receiptText}
          upiLink={receiptState.upiLink}
        />
      </div>
    );
  }

  // =========================================================================
  // PC / DESKTOP UI: Wide Counter Ledger Overview
  // =========================================================================
  const chartData = overview.dailySeries.map((d) => ({
    ...d,
    label: formatShortDay(d.date)
  }));

  return (
    <div className="space-y-6">
      {actionError && <ErrorBanner message={actionError} />}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-[1.15] font-medium text-ink-primary">
            {t('dash.title')}
          </h1>
          <p className="text-sm text-ink-secondary mt-1">{t('dash.subtitle')}</p>
        </div>
        <div className="flex items-center gap-4 text-xs text-ink-muted font-mono">
          <span>
            {t('dash.supplierPayable')}:{' '}
            <span className="text-ink-primary font-medium">
              {formatINR(overview.totalSupplierPayable)}
            </span>
          </span>
          <Link to="/galla" className="btn-secondary h-8 px-3 text-xs font-sans">
            <Wallet className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>{t('nav.galla')}</span>
          </Link>
        </div>
      </div>

      {/* 4 Compact Equal-Height Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="khata-card p-5">
          <div className="text-xs text-ink-secondary">{t('dash.todaySales')}</div>
          <div className="mt-2 text-[28px] leading-none font-medium num text-ink-primary">
            {formatINR(overview.todaySales)}
          </div>
          <div className="mt-2.5 text-xs text-ink-muted num">
            {overview.todayBills} {t('dash.billsCount')}
          </div>
        </div>

        <div className="khata-card p-5">
          <div className="text-xs text-ink-secondary">{t('dash.netProfit30d')}</div>
          <div
            className={`mt-2 text-[28px] leading-none font-medium num ${
              overview.netProfit >= 0 ? 'text-forest' : 'text-vermilion'
            }`}
          >
            {formatINR(overview.netProfit)}
          </div>
          <div className="mt-2.5 text-xs text-ink-muted num">
            {overview.profitMarginPercent}% {t('dash.margin')}
          </div>
        </div>

        <div className="khata-card p-5">
          <div className="text-xs text-ink-secondary">{t('dash.pendingUdhaar')}</div>
          <div className="mt-2 text-[28px] leading-none font-medium num text-ochre-dark">
            {formatINR(overview.totalUdhaarDue)}
          </div>
          <div className="mt-2.5 text-xs text-ink-muted num">
            {overview.udhaarCustomerCount} {t('dash.customersDue')}
          </div>
        </div>

        <div className="khata-card p-5">
          <div className="text-xs text-ink-secondary">{t('dash.lowStock')}</div>
          <div
            className={`mt-2 text-[28px] leading-none font-medium num ${
              overview.lowStockCount > 0 ? 'text-vermilion' : 'text-ink-primary'
            }`}
          >
            {overview.lowStockCount}
          </div>
          <div className="mt-2.5 text-xs text-ink-muted num">
            {overview.outOfStockCount} {t('dash.outOfStock')}
          </div>
        </div>
      </div>

      {/* Asymmetric Main Row: 2/3 Chart + 1/3 Action Ledger */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="khata-card p-6 xl:col-span-2 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-medium text-ink-primary">{t('dash.revenueChart')}</h2>
              <p className="text-xs text-ink-muted mt-0.5">{t('dash.last14Days')}</p>
            </div>
            <div className="flex items-center gap-4 text-xs text-ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-ochre" />
                Sales
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-forest" />
                Gross profit
              </span>
            </div>
          </div>

          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <defs>
                  <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#B45309" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#B45309" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(31,27,22,0.07)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#7B7266', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#7B7266', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `₹${v}`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FDFBF7',
                    borderColor: 'rgba(31,27,22,0.14)',
                    borderRadius: 10,
                    fontSize: 12,
                    fontFamily: 'JetBrains Mono'
                  }}
                  formatter={(value: any, name: string) => [
                    formatINR(Number(value)),
                    name === 'sales' ? 'Sales' : 'Gross profit'
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey="sales"
                  stroke="#B45309"
                  strokeWidth={2}
                  fill="url(#salesFill)"
                />
                <Area
                  type="monotone"
                  dataKey="profit"
                  stroke="#15803D"
                  strokeWidth={1.75}
                  fillOpacity={0}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right 1/3: Needs Attention + Smart Reorder & Morning Queue Links */}
        <div className="khata-card p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-medium text-ink-primary">{t('dash.attentionList')}</h2>
              <Link
                to="/inventory?tab=reorder"
                className="text-xs text-ochre hover:text-ochre-hover inline-flex items-center gap-1"
              >
                <span>{t('reorder.tab')}</span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </Link>
            </div>

            <div className="divide-y divide-khata-rule">
              {overview.lowStockProducts.slice(0, 4).map((prod) => (
                <div key={prod._id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm text-ink-primary truncate">{prod.name}</div>
                    <div className="text-xs text-ink-muted font-mono">
                      Min {prod.minStock} {prod.unit}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded text-xs font-mono ${
                      prod.stock === 0
                        ? 'bg-vermilion-soft text-vermilion'
                        : 'bg-ochre-soft text-ochre-dark'
                    }`}
                  >
                    {prod.stock} {prod.unit}
                  </span>
                </div>
              ))}
              {overview.lowStockProducts.length === 0 && (
                <div className="py-4 text-xs text-ink-muted">All shelf items are above minimum stock</div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-khata-rule">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-medium text-ink-primary">{t('dash.pendingUdhaar')}</h3>
              <Link to="/udhaar?tab=queue" className="text-xs text-ochre hover:text-ochre-hover">
                {t('queue.tab')}
              </Link>
            </div>
            <div className="divide-y divide-khata-rule">
              {(pendingCustomers || []).slice(0, 3).map((cust) => (
                <div key={cust._id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm text-ink-primary truncate">{cust.name}</div>
                    <div className="text-xs font-mono text-vermilion">
                      {formatINR(cust.udhaarBalance)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleQuickRemind(cust._id)}
                    className="btn-secondary h-8 px-2.5 text-xs shrink-0"
                  >
                    <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{t('dash.remind')}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Bills Table */}
      <div className="khata-card overflow-hidden">
        <div className="px-6 py-4 border-b border-khata-rule flex items-center justify-between">
          <h2 className="text-base font-medium text-ink-primary">{t('dash.recentBills')}</h2>
          <Link to="/billing" className="text-xs text-ochre hover:text-ochre-hover">
            {t('bill.tabHistory')}
          </Link>
        </div>

        {overview.recentSales.length === 0 ? (
          <EmptyState
            title="No bills recorded yet"
            description="Generate your first counter invoice or use Bol-ke Bill to see daily sales here."
            actionLabel={t('nav.newBill')}
            onAction={() => navigate('/billing')}
          />
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-khata-rule bg-khata-raised/50 text-xs text-ink-secondary">
                <th className="py-3 px-6 font-medium">Bill</th>
                <th className="py-3 px-4 font-medium">{t('bill.customer')}</th>
                <th className="py-3 px-4 font-medium">{t('bill.paymentMode')}</th>
                <th className="py-3 px-4 font-medium">{t('common.date')}</th>
                <th className="py-3 px-4 font-medium text-right">{t('common.amount')}</th>
                <th className="py-3 px-6 font-medium text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khata-rule">
              {overview.recentSales.map((sale) => (
                <tr key={sale._id} className="hover:bg-khata-raised/35 transition-colors">
                  <td className="py-3 px-6 font-mono text-xs text-ink-primary">
                    {sale.invoiceNumber}
                  </td>
                  <td className="py-3 px-4 text-ink-primary">{sale.customerName}</td>
                  <td className="py-3 px-4">
                    <span className="inline-flex px-2 py-0.5 rounded bg-khata-raised text-xs text-ink-secondary">
                      {sale.paymentMode}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs text-ink-muted">{formatDateTime(sale.createdAt)}</td>
                  <td className="py-3 px-4 text-right num font-medium text-ink-primary">
                    {formatINR(sale.grandTotal)}
                  </td>
                  <td className="py-3 px-6 text-right">
                    <button
                      type="button"
                      onClick={() => openReceipt(sale._id)}
                      className="btn-ghost h-8 px-2.5 text-xs"
                    >
                      <ReceiptText className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>{t('dash.viewReceipt')}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </div>

      <ReceiptModal
        open={receiptState.open}
        onClose={() => setReceiptState((s) => ({ ...s, open: false }))}
        sale={receiptState.sale}
        store={receiptState.store}
        receiptText={receiptState.receiptText}
        upiLink={receiptState.upiLink}
      />
    </div>
  );
};
