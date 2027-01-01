import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from 'recharts';
import { Download, Plus, Trash2 } from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  type AnalyticsOverview,
  type Expense,
  type ExpenseCategory,
  type PaginationMeta
} from '@vyapaarflow/shared';
import { api } from '../lib/api';
import { formatDate, formatINR, formatShortDay } from '../lib/format';
import { useLanguage } from '../i18n/LanguageContext';
import { useStore } from '../context/StoreContext';
import { useDevice } from '../context/DeviceContext';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { PaginationBar } from '../components/PaginationBar';
import { EmptyState } from '../components/EmptyState';
import { DashboardSkeleton, ErrorBanner, TableSkeleton } from '../components/Skeletons';

export const AnalyticsPage: React.FC = () => {
  const { t } = useLanguage();
  const { canManage } = useStore();
  const { isPhoneUI } = useDevice();
  const queryClient = useQueryClient();

  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [tab, setTab] = useState<'profit' | 'gst' | 'expenses'>('profit');
  const [expCategoryFilter, setExpCategoryFilter] = useState('All');
  const [expensePage, setExpensePage] = useState(1);
  const [addExpenseOpen, setAddExpenseOpen] = useState(false);
  const [deleteTargetExpense, setDeleteTargetExpense] = useState<Expense | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expForm, setExpForm] = useState({
    category: 'Electricity' as ExpenseCategory,
    title: '',
    amount: '',
    paymentMode: 'UPI' as 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD',
    date: new Date().toISOString().slice(0, 10),
    note: ''
  });

  useEffect(() => {
    setExpensePage(1);
  }, [expCategoryFilter]);

  const useCustomRange = Boolean(fromDate && toDate && fromDate <= toDate);
  const rangeQuery = useCustomRange
    ? `from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`
    : `days=${days}`;

  const {
    data: overview,
    isLoading,
    isError,
    error,
    refetch
  } = useQuery({
    queryKey: ['analytics-overview', days, fromDate, toDate],
    queryFn: async ({ signal }) => {
      const res = await api.get<{ success: boolean; data: AnalyticsOverview }>(
        `/analytics/overview?${rangeQuery}`,
        { signal }
      );
      return res.data;
    }
  });

  const {
    data: expenseData,
    isLoading: expensesLoading
  } = useQuery({
    queryKey: ['expenses', expCategoryFilter, expensePage],
    queryFn: async ({ signal }) => {
      const res = await api.get(
        `/expenses?category=${encodeURIComponent(expCategoryFilter)}&page=${expensePage}&limit=25`,
        { signal }
      );
      return res.data as {
        expenses: Expense[];
        totalAmount: number;
        pagination?: PaginationMeta;
      };
    }
  });

  const addExpenseMutation = useMutation({
    mutationFn: () =>
      api.post('/expenses', {
        ...expForm,
        amount: Number(expForm.amount)
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setAddExpenseOpen(false);
      setExpForm({
        category: 'Electricity',
        title: '',
        amount: '',
        paymentMode: 'UPI',
        date: new Date().toISOString().slice(0, 10),
        note: ''
      });
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['analytics-overview'] });
      queryClient.invalidateQueries({ queryKey: ['galla-today'] });
    },
    onError: (err: any) => setErrorMsg(err.message || 'Could not save expense')
  });

  const deleteExpenseMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/expenses/${id}`),
    onSuccess: () => {
      setErrorMsg(null);
      setDeleteTargetExpense(null);
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['analytics-overview'] });
      queryClient.invalidateQueries({ queryKey: ['galla-today'] });
    },
    onError: (err: any) => {
      setDeleteTargetExpense(null);
      setErrorMsg(err.message || 'Could not delete expense');
    }
  });

  const chartData = (overview?.dailySeries || []).slice(-14).map((d) => ({
    ...d,
    label: formatShortDay(d.date)
  }));

  const maxPayment = Math.max(
    1,
    ...(overview?.paymentBreakdown || []).map((p) => p.amount)
  );

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1
            className={`${
              isPhoneUI ? 'text-2xl' : 'text-[28px]'
            } leading-[1.15] font-medium text-ink-primary`}
          >
            {t('ana.title')}
          </h1>
          <p className="text-sm text-ink-secondary mt-1">{t('ana.subtitle')}</p>
        </div>

        <div className={`flex flex-wrap items-center gap-2 ${isPhoneUI ? 'w-full' : ''}`}>
          <div className="inline-flex p-0.5 rounded-lg bg-khata-raised border border-khata-rule">
            {(['7', '30', '90'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                  setDays(d);
                }}
                className={`h-8 px-3 rounded-md text-xs font-mono font-medium transition-colors ${
                  !useCustomRange && days === d
                    ? 'bg-khata-card text-ink-primary shadow-khata'
                    : 'text-ink-secondary'
                }`}
              >
                {d}D
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={exportingCsv}
            onClick={async () => {
              setErrorMsg(null);
              setExportingCsv(true);
              try {
                const suffix = useCustomRange ? `${fromDate}_to_${toDate}` : `${days}d`;
                await api.downloadCsv(
                  `/analytics/export-csv?${rangeQuery}`,
                  `vyapaarflow-sales-${suffix}.csv`
                );
              } catch (err: any) {
                setErrorMsg(err.message || 'Could not export CSV');
              } finally {
                setExportingCsv(false);
              }
            }}
            className="btn-secondary h-9 px-3.5 text-xs ml-auto"
          >
            <Download className="w-4 h-4" strokeWidth={1.5} />
            <span>{exportingCsv ? 'Exporting...' : t('ana.exportCsv')}</span>
          </button>

          <div className={`flex items-center gap-1.5 ${isPhoneUI ? 'w-full' : ''}`}>
            <input
              type="date"
              aria-label={t('ana.fromDate')}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className={`khata-input h-9 text-xs font-mono px-2 ${
                isPhoneUI ? 'flex-1 min-w-0' : 'w-[136px]'
              }`}
            />
            <span className="text-xs text-ink-muted shrink-0">–</span>
            <input
              type="date"
              aria-label={t('ana.toDate')}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className={`khata-input h-9 text-xs font-mono px-2 ${
                isPhoneUI ? 'flex-1 min-w-0' : 'w-[136px]'
              }`}
            />
          </div>
        </div>
      </div>

      {fromDate && toDate && fromDate > toDate && (
        <ErrorBanner message="Start date must be on or before end date." />
      )}
      {errorMsg && <ErrorBanner message={errorMsg} />}
      {isError && (
        <ErrorBanner
          message={(error as Error)?.message || 'Could not load sales & profit analytics'}
          onRetry={() => refetch()}
        />
      )}

      {/* 4 Reconciled P&L Cards (2x2 grid in Phone UI, 4-col on wide PC) */}
      <div
        className={`grid ${
          isPhoneUI ? 'grid-cols-2 gap-3' : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4'
        }`}
      >
        <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-5'} min-w-0`}>
          <div className="text-xs text-ink-secondary truncate">{t('ana.revenue')}</div>
          <div
            className={`mt-1.5 font-medium num text-ink-primary truncate ${
              isPhoneUI ? 'text-xl leading-tight' : 'mt-2 text-[28px] leading-none'
            }`}
          >
            {formatINR(overview?.periodRevenue)}
          </div>
          <div className="mt-1.5 text-xs text-ink-muted num">{overview?.periodBills ?? 0} bills</div>
        </div>

        <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-5'} min-w-0`}>
          <div className="text-xs text-ink-secondary truncate">{t('ana.grossProfit')}</div>
          <div
            className={`mt-1.5 font-medium num text-ink-primary truncate ${
              isPhoneUI ? 'text-xl leading-tight' : 'mt-2 text-[28px] leading-none'
            }`}
          >
            {formatINR(overview?.grossProfit)}
          </div>
          <div className="mt-1.5 text-xs text-ink-muted num truncate">
            {t('ana.cogs')}: {formatINR(overview?.periodCogs)}
          </div>
        </div>

        <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-5'} min-w-0`}>
          <div className="text-xs text-ink-secondary truncate">{t('ana.expenses')}</div>
          <div
            className={`mt-1.5 font-medium num text-ochre-dark truncate ${
              isPhoneUI ? 'text-xl leading-tight' : 'mt-2 text-[28px] leading-none'
            }`}
          >
            {formatINR(overview?.periodExpenses)}
          </div>
          <div className="mt-1.5 text-xs text-ink-muted truncate">Rent, power, wages & misc</div>
        </div>

        <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-5'} min-w-0`}>
          <div className="text-xs text-ink-secondary truncate">{t('ana.netProfit')}</div>
          <div
            className={`mt-1.5 font-medium num truncate ${
              isPhoneUI ? 'text-xl leading-tight' : 'mt-2 text-[28px] leading-none'
            } ${(overview?.netProfit ?? 0) >= 0 ? 'text-forest' : 'text-vermilion'}`}
          >
            {formatINR(overview?.netProfit)}
          </div>
          <div className="mt-1.5 text-xs text-ink-muted num">
            {overview?.profitMarginPercent ?? 0}% {t('dash.margin')}
          </div>
        </div>
      </div>

      {/* Report Tabs */}
      <div
        className={`inline-flex p-1 rounded-lg bg-khata-raised border border-khata-rule ${
          isPhoneUI ? 'w-full grid grid-cols-3' : ''
        }`}
      >
        {[
          { id: 'profit', label: t('ana.tabProfit') },
          { id: 'gst', label: t('ana.tabGst') },
          { id: 'expenses', label: t('ana.tabExpenses') }
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as any)}
            className={`h-8 ${
              isPhoneUI ? 'px-2' : 'px-4'
            } rounded-md text-xs font-medium truncate transition-colors ${
              tab === item.id ? 'bg-khata-card text-ink-primary shadow-khata' : 'text-ink-secondary'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {isLoading || !overview ? (
        <DashboardSkeleton />
      ) : tab === 'profit' ? (
        <div
          className={`grid ${isPhoneUI ? 'grid-cols-1 gap-4' : 'grid-cols-1 xl:grid-cols-3 gap-6'}`}
        >
          {/* Primary Chart (full width on Phone, 2/3 width on PC) */}
          <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-6 xl:col-span-2'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-base font-medium text-ink-primary">{t('dash.revenueChart')}</h2>
              <div className="flex items-center gap-3 text-xs text-ink-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-ochre" />
                  Revenue
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-forest" />
                  Gross profit
                </span>
              </div>
            </div>
            <div className={isPhoneUI ? 'h-[230px]' : 'h-[320px]'}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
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
                      name === 'sales' ? 'Revenue' : 'Gross profit'
                    ]}
                  />
                  <Bar dataKey="sales" fill="#B45309" radius={[4, 4, 0, 0]} maxBarSize={26} />
                  <Bar dataKey="profit" fill="#15803D" radius={[4, 4, 0, 0]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Right 1/3 (stacked below chart in Phone UI): Payment Mix + Top Products */}
          <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-6'} space-y-6`}>
            <div>
              <h3 className="text-sm font-medium text-ink-primary mb-3">{t('ana.paymentMix')}</h3>
              <div className="space-y-3">
                {overview.paymentBreakdown.map((row) => (
                  <div key={row.mode} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-ink-primary">
                        {row.mode}{' '}
                        <span className="text-ink-muted font-mono">({row.count})</span>
                      </span>
                      <span className="num font-medium">{formatINR(row.amount)}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-khata-raised overflow-hidden">
                      <div
                        className="h-full rounded-full bg-ochre"
                        style={{ width: `${Math.round((row.amount / maxPayment) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-khata-rule">
              <h3 className="text-sm font-medium text-ink-primary mb-3">{t('ana.topProducts')}</h3>
              <div className="divide-y divide-khata-rule">
                {overview.topProducts.map((p) => (
                  <div key={p.productName} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <span className="text-ink-primary truncate">{p.productName}</span>
                    <span className="shrink-0 font-mono text-ink-secondary">
                      {p.quantity} · {formatINR(p.revenue)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : tab === 'gst' ? (
        isPhoneUI ? (
          <div className="space-y-3">
            {overview.gstSummary.map((slab) => (
              <div key={slab.gstRate} className="khata-card p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-medium text-ink-primary">
                    {slab.gstRate}% GST
                  </span>
                  <span className="num text-sm font-medium text-ink-primary">
                    {formatINR(slab.grossValue, 2)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-khata-rule text-xs">
                  <div className="min-w-0">
                    <div className="text-ink-muted">{t('ana.taxableValue')}</div>
                    <div className="num text-ink-secondary truncate">
                      {formatINR(slab.taxableValue, 2)}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-ink-muted">CGST / SGST</div>
                    <div className="num text-ink-secondary truncate">
                      {formatINR(slab.cgst, 2)}
                    </div>
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="text-ink-muted">{t('ana.totalTax')}</div>
                    <div className="num font-medium text-ochre-dark truncate">
                      {formatINR(slab.totalTax, 2)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
        <div className="khata-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-khata-rule bg-khata-raised/50 text-xs text-ink-secondary">
                  <th className="py-3 px-6 font-medium">{t('ana.gstSlab')}</th>
                  <th className="py-3 px-4 font-medium text-right">{t('ana.taxableValue')}</th>
                  <th className="py-3 px-4 font-medium text-right">{t('ana.cgst')}</th>
                  <th className="py-3 px-4 font-medium text-right">{t('ana.sgst')}</th>
                  <th className="py-3 px-4 font-medium text-right">{t('ana.totalTax')}</th>
                  <th className="py-3 px-6 font-medium text-right">{t('ana.grossSales')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-khata-rule num">
                {overview.gstSummary.map((slab) => (
                  <tr key={slab.gstRate} className="hover:bg-khata-raised/35">
                    <td className="py-3.5 px-6 font-medium">{slab.gstRate}% GST</td>
                    <td className="py-3.5 px-4 text-right">{formatINR(slab.taxableValue, 2)}</td>
                    <td className="py-3.5 px-4 text-right text-ink-secondary">
                      {formatINR(slab.cgst, 2)}
                    </td>
                    <td className="py-3.5 px-4 text-right text-ink-secondary">
                      {formatINR(slab.sgst, 2)}
                    </td>
                    <td className="py-3.5 px-4 text-right text-ochre-dark font-medium">
                      {formatINR(slab.totalTax, 2)}
                    </td>
                    <td className="py-3.5 px-6 text-right font-medium">
                      {formatINR(slab.grossValue, 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        )
      ) : (
        <div className="space-y-4">
          <div className="khata-card p-4 flex flex-wrap items-center justify-between gap-3">
            <select
              value={expCategoryFilter}
              onChange={(e) => setExpCategoryFilter(e.target.value)}
              className="khata-select h-9 text-xs"
            >
              <option value="All">{t('common.all')}</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setAddExpenseOpen(true)}
              className="btn-primary h-9 px-3.5 text-xs"
            >
              <Plus className="w-4 h-4" strokeWidth={1.75} />
              <span>{t('ana.addExpense')}</span>
            </button>
          </div>

          {expensesLoading ? (
            <TableSkeleton rows={5} />
          ) : (expenseData?.expenses || []).length === 0 ? (
            <div className="khata-card">
              <EmptyState
                title="No operating expenses logged"
                description="Record shop rent, electricity, helper wages, or transport expenses to calculate true net profit."
                actionLabel={t('ana.addExpense')}
                onAction={() => setAddExpenseOpen(true)}
              />
            </div>
          ) : isPhoneUI ? (
            <div className="space-y-3">
              {(expenseData?.expenses || []).map((exp) => (
                <div key={exp._id} className="khata-card p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-ink-primary">{exp.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                      <span className="px-2 py-0.5 rounded bg-khata-raised text-ink-secondary">
                        {exp.category}
                      </span>
                      <span>{formatDate(exp.date)}</span>
                    </div>
                    {exp.note && <div className="text-xs text-ink-muted mt-1">{exp.note}</div>}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="num text-sm font-medium text-vermilion">
                      {formatINR(exp.amount)}
                    </span>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => setDeleteTargetExpense(exp)}
                        className="btn-ghost h-8 px-2 text-ink-muted hover:text-vermilion"
                        aria-label="Delete expense"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              <div className="khata-card overflow-hidden">
                <PaginationBar pagination={expenseData?.pagination} onPageChange={setExpensePage} />
              </div>
            </div>
          ) : (
            <div className="khata-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-khata-rule bg-khata-raised/50 text-xs text-ink-secondary">
                      <th className="py-3 px-5 font-medium">Expense</th>
                      <th className="py-3 px-4 font-medium">Category</th>
                      <th className="py-3 px-4 font-medium">{t('common.date')}</th>
                      <th className="py-3 px-4 font-medium text-right">{t('common.amount')}</th>
                      <th className="py-3 px-5 font-medium text-right">{t('common.actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-khata-rule">
                    {(expenseData?.expenses || []).map((exp) => (
                      <tr key={exp._id} className="hover:bg-khata-raised/35">
                        <td className="py-3 px-5">
                          <div className="font-medium text-ink-primary">{exp.title}</div>
                          {exp.note && <div className="text-xs text-ink-muted">{exp.note}</div>}
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded bg-khata-raised text-xs text-ink-secondary">
                            {exp.category}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-ink-muted">{formatDate(exp.date)}</td>
                        <td className="py-3 px-4 text-right num font-medium text-vermilion">
                          {formatINR(exp.amount)}
                        </td>
                        <td className="py-3 px-5 text-right">
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => setDeleteTargetExpense(exp)}
                              className="btn-ghost h-8 px-2 text-ink-muted hover:text-vermilion"
                              aria-label="Delete expense"
                            >
                              <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar pagination={expenseData?.pagination} onPageChange={setExpensePage} />
            </div>
          )}
        </div>
      )}

      {/* Add Expense Modal */}
      <Modal
        open={addExpenseOpen}
        onClose={() => setAddExpenseOpen(false)}
        title={t('ana.addExpense')}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addExpenseMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs text-ink-secondary mb-1">Category</label>
            <select
              value={expForm.category}
              onChange={(e) => setExpForm((f) => ({ ...f, category: e.target.value as ExpenseCategory }))}
              className="khata-select w-full"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">Title</label>
            <input
              type="text"
              required
              value={expForm.title}
              onChange={(e) => setExpForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Shop rent, power bill, helper wage"
              className="khata-input"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-ink-secondary mb-1">{t('common.amount')} (₹)</label>
              <input
                type="number"
                min={1}
                step="0.01"
                required
                value={expForm.amount}
                onChange={(e) => setExpForm((f) => ({ ...f, amount: e.target.value }))}
                className="khata-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">{t('common.date')}</label>
              <input
                type="date"
                value={expForm.date}
                onChange={(e) => setExpForm((f) => ({ ...f, date: e.target.value }))}
                className="khata-input font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('common.note')}</label>
            <input
              type="text"
              value={expForm.note}
              onChange={(e) => setExpForm((f) => ({ ...f, note: e.target.value }))}
              className="khata-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddExpenseOpen(false)} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={addExpenseMutation.isPending} className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </form>
      </Modal>
      <ConfirmModal
        open={!!deleteTargetExpense}
        title="Delete operating expense"
        description={
          deleteTargetExpense
            ? `Remove "${deleteTargetExpense.title}" (${formatINR(deleteTargetExpense.amount)}) from your expense ledger?`
            : ''
        }
        confirmLabel={t('common.delete')}
        destructive
        isLoading={deleteExpenseMutation.isPending}
        onConfirm={() => deleteTargetExpense && deleteExpenseMutation.mutate(deleteTargetExpense._id)}
        onCancel={() => setDeleteTargetExpense(null)}
      />
    </div>
  );
};
