import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  UserPlus,
  MessageSquare,
  BookOpen,
  IndianRupee,
  PlusCircle,
  Pencil,
  Copy,
  ExternalLink,
  Check,
  SkipForward
} from 'lucide-react';
import type {
  AppLanguage,
  Customer,
  PaginationMeta,
  UdhaarEntry,
  UdhaarQueueItem
} from '@vyapaarflow/shared';
import { api } from '../lib/api';
import { formatDateTime, formatINR } from '../lib/format';
import { useLanguage } from '../i18n/LanguageContext';
import { useDevice } from '../context/DeviceContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { Modal } from '../components/Modal';
import { PaginationBar } from '../components/PaginationBar';
import { EmptyState } from '../components/EmptyState';
import { CardListSkeleton, ErrorBanner, TableSkeleton } from '../components/Skeletons';

export const UdhaarPage: React.FC = () => {
  const { t, language } = useLanguage();
  const { isPhoneUI } = useDevice();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeTab = searchParams.get('tab') === 'queue' ? 'queue' : 'khata';
  const [queueIndex, setQueueIndex] = useState(0);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [onlyPending, setOnlyPending] = useState(false);
  const [page, setPage] = useState(1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, onlyPending]);

  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [custForm, setCustForm] = useState({
    name: '',
    mobile: '',
    address: '',
    creditLimit: 10000,
    notes: ''
  });

  const [payCustomer, setPayCustomer] = useState<Customer | null>(null);
  const [payForm, setPayForm] = useState({
    amount: '',
    paymentMode: 'UPI' as 'CASH' | 'UPI' | 'CARD',
    note: ''
  });

  const [creditCustomer, setCreditCustomer] = useState<Customer | null>(null);
  const [creditForm, setCreditForm] = useState({ amount: '', note: '' });

  const [ledgerCustomer, setLedgerCustomer] = useState<Customer | null>(null);

  const [reminderState, setReminderState] = useState<{
    customer: Customer | null;
    lang: AppLanguage;
    message: string;
    whatsappUrl: string;
  }>({ customer: null, lang: language, message: '', whatsappUrl: '' });
  const [copied, setCopied] = useState(false);

  const { data: summary } = useQuery({
    queryKey: ['udhaar-summary'],
    queryFn: async () => {
      const res = await api.get('/udhaar/summary');
      return res.data as {
        totalReceivable: number;
        pendingCustomersCount: number;
        totalCustomers: number;
        totalCollected30d: number;
      };
    }
  });

  const { data: queueItems } = useQuery({
    queryKey: ['udhaar-queue'],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: UdhaarQueueItem[] }>('/udhaar/queue');
      return res.data;
    }
  });

  const {
    data: customersRes,
    isLoading,
    isError,
    error,
    refetch
  } = useQuery({
    queryKey: ['customers', debouncedSearch, onlyPending, page],
    queryFn: async ({ signal }) => {
      const res = await api.get<{
        success: boolean;
        data: Customer[];
        pagination?: PaginationMeta;
      }>(
        `/customers?search=${encodeURIComponent(
          debouncedSearch
        )}&onlyWithUdhaar=${onlyPending}&page=${page}&limit=25`,
        { signal }
      );
      return res;
    }
  });
  const customers = customersRes?.data;

  const { data: ledgerData } = useQuery({
    queryKey: ['customer-ledger', ledgerCustomer?._id],
    queryFn: async () => {
      const res = await api.get(`/customers/${ledgerCustomer?._id}/ledger`);
      return res.data as { customer: Customer; entries: UdhaarEntry[] };
    },
    enabled: !!ledgerCustomer
  });

  const riskByCustomerId = useMemo(
    () => new Map((queueItems || []).map((q) => [q.customer._id, q])),
    [queueItems]
  );

  const invalidateAll = () => {
    [
      'customers',
      'customers-list',
      'customers-pending-dash',
      'udhaar-summary',
      'udhaar-queue',
      'customer-ledger',
      'analytics-overview',
      'galla-today'
    ].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
  };

  const saveCustomerMutation = useMutation({
    mutationFn: () => {
      const payload = { ...custForm, creditLimit: Number(custForm.creditLimit) || 10000 };
      return editingCustomer
        ? api.put(`/customers/${editingCustomer._id}`, payload)
        : api.post('/customers', payload);
    },
    onSuccess: () => {
      setErrorMsg(null);
      setCustModalOpen(false);
      setEditingCustomer(null);
      invalidateAll();
    },
    onError: (err: any) => setErrorMsg(err.message)
  });

  const paymentMutation = useMutation({
    mutationFn: () =>
      api.post('/udhaar/payment', {
        customerId: payCustomer!._id,
        amount: Number(payForm.amount),
        paymentMode: payForm.paymentMode,
        note: payForm.note
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setPayCustomer(null);
      setPayForm({ amount: '', paymentMode: 'UPI', note: '' });
      invalidateAll();
    },
    onError: (err: any) => setErrorMsg(err.message)
  });

  const creditMutation = useMutation({
    mutationFn: () =>
      api.post('/udhaar/credit', {
        customerId: creditCustomer!._id,
        amount: Number(creditForm.amount),
        note: creditForm.note
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setCreditCustomer(null);
      setCreditForm({ amount: '', note: '' });
      invalidateAll();
    },
    onError: (err: any) => setErrorMsg(err.message)
  });

  const loadReminder = async (customer: Customer, lang: AppLanguage) => {
    const res = await api.get(`/udhaar/reminder/${customer._id}?lang=${lang}`);
    setCopied(false);
    setReminderState({
      customer,
      lang,
      message: res.data.message,
      whatsappUrl: res.data.whatsappUrl
    });
  };

  const renderRiskBadge = (risk?: UdhaarQueueItem) => {
    if (!risk) return null;
    const style =
      risk.riskLevel === 'OVERDUE'
        ? 'bg-vermilion-soft text-vermilion'
        : risk.riskLevel === 'FOLLOW_UP'
          ? 'bg-ochre-soft text-ochre-dark'
          : 'bg-khata-raised text-ink-secondary';
    const label =
      risk.riskLevel === 'OVERDUE'
        ? t('queue.overdue')
        : risk.riskLevel === 'FOLLOW_UP'
          ? t('queue.followUp')
          : t('queue.prompt');
    return (
      <span className={`inline-flex px-2 py-0.5 rounded text-[11px] font-mono ${style}`}>
        {label} · {risk.daysPending}
        {t('queue.daysPending')}
      </span>
    );
  };

  const queue = queueItems || [];
  const currentQueueItem = queue[queueIndex];

  return (
    <div className="space-y-5">
      {/* Header + Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={`${isPhoneUI ? 'text-2xl' : 'text-[28px]'} leading-[1.15] font-medium text-ink-primary`}>
            {t('udhaar.title')}
          </h1>
          <p className="text-sm text-ink-secondary mt-1">{t('udhaar.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex p-1 rounded-lg bg-khata-raised border border-khata-rule">
            <button
              type="button"
              onClick={() => setSearchParams({})}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                activeTab === 'khata'
                  ? 'bg-khata-card text-ink-primary shadow-khata'
                  : 'text-ink-secondary'
              }`}
            >
              {t('nav.udhaar')}
            </button>
            <button
              type="button"
              onClick={() => {
                setQueueIndex(0);
                setSearchParams({ tab: 'queue' });
              }}
              className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                activeTab === 'queue'
                  ? 'bg-khata-card text-ink-primary shadow-khata'
                  : 'text-ink-secondary'
              }`}
            >
              <span>{t('queue.tab')}</span>
              {queue.length > 0 && (
                <span className="font-mono text-[11px] bg-vermilion-soft text-vermilion px-1.5 rounded">
                  {queue.length}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingCustomer(null);
              setCustForm({ name: '', mobile: '', address: '', creditLimit: 10000, notes: '' });
              setCustModalOpen(true);
            }}
            className="btn-primary h-9 px-3.5 text-xs"
          >
            <UserPlus className="w-4 h-4" strokeWidth={1.5} />
            <span>{t('udhaar.addCustomer')}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 rounded-xl bg-vermilion-soft border border-vermilion/20 text-vermilion text-sm">
          {errorMsg}
        </div>
      )}

      {/* 3 Compact Summary Cards (2-row responsive grid in Phone UI, 3-col on PC) */}
      <div className={`grid gap-3 ${isPhoneUI ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'}`}>
        <div className={`khata-card ${isPhoneUI ? 'p-4 col-span-2' : 'p-5'}`}>
          <div className="text-xs text-ink-secondary">{t('udhaar.totalReceivable')}</div>
          <div className={`mt-1.5 font-medium num text-vermilion ${isPhoneUI ? 'text-2xl' : 'text-[28px] leading-none'}`}>
            {formatINR(summary?.totalReceivable)}
          </div>
        </div>
        <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-5'} min-w-0`}>
          <div className="text-xs text-ink-secondary truncate">{t('udhaar.pendingCustomers')}</div>
          <div className={`mt-1.5 font-medium num text-ink-primary ${isPhoneUI ? 'text-xl' : 'text-[28px] leading-none'}`}>
            {summary?.pendingCustomersCount ?? 0}
          </div>
        </div>
        <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-5'} min-w-0`}>
          <div className="text-xs text-ink-secondary truncate">{t('udhaar.collected30d')}</div>
          <div className={`mt-1.5 font-medium num text-forest truncate ${isPhoneUI ? 'text-xl' : 'text-[28px] leading-none'}`}>
            {formatINR(summary?.totalCollected30d)}
          </div>
        </div>
      </div>

      {activeTab === 'queue' ? (
        /* =============================================================
           MORNING UDHAAR COLLECTION QUEUE (Sequential 1-Tap Round)
           ============================================================= */
        <div className="space-y-5">
          {queue.length === 0 ? (
            <div className="khata-card p-8 text-center text-sm text-forest">
              All customer accounts are settled
            </div>
          ) : !currentQueueItem ? (
            <div className="khata-card p-8 text-center space-y-3">
              <div className="text-base font-medium text-forest">{t('queue.allDone')}</div>
              <button
                type="button"
                onClick={() => setQueueIndex(0)}
                className="btn-secondary"
              >
                Start again
              </button>
            </div>
          ) : (
            <div className="khata-card border-t-2 border-t-ochre p-6 max-w-xl mx-auto space-y-5">
              <div className="flex items-center justify-between text-xs text-ink-muted font-mono">
                <span>
                  {queueIndex + 1} / {queue.length}
                </span>
                {renderRiskBadge(currentQueueItem)}
              </div>

              <div>
                <div className="text-xl font-medium text-ink-primary">
                  {currentQueueItem.customer.name}
                </div>
                <div className="text-sm font-mono text-ink-secondary mt-0.5">
                  {currentQueueItem.customer.mobile}
                </div>
                <div className="mt-4 text-3xl font-mono font-medium text-vermilion">
                  {formatINR(currentQueueItem.customer.udhaarBalance)}
                </div>
                {currentQueueItem.customer.notes && (
                  <p className="text-xs text-ink-muted mt-1">{currentQueueItem.customer.notes}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => loadReminder(currentQueueItem.customer, language)}
                  className="btn-primary h-11 bg-forest hover:bg-[#166534]"
                >
                  <MessageSquare className="w-4 h-4" strokeWidth={1.5} />
                  <span>{t('udhaar.whatsapp')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPayCustomer(currentQueueItem.customer);
                    setPayForm({
                      amount: String(currentQueueItem.customer.udhaarBalance),
                      paymentMode: 'UPI',
                      note: ''
                    });
                  }}
                  className="btn-primary h-11"
                >
                  <IndianRupee className="w-4 h-4" strokeWidth={1.5} />
                  <span>{t('udhaar.receivePayment')}</span>
                </button>
              </div>

              <div className="flex justify-between items-center pt-3 border-t border-khata-rule">
                <button
                  type="button"
                  onClick={() => setLedgerCustomer(currentQueueItem.customer)}
                  className="btn-ghost text-xs"
                >
                  <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>{t('udhaar.viewLedger')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setQueueIndex((i) => i + 1)}
                  className="btn-secondary h-9 px-3.5 text-xs"
                >
                  <span>{t('queue.skipNext')}</span>
                  <SkipForward className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            </div>
          )}

          {/* Full Prioritized Overdue List */}
          {queue.length > 0 && (
            <div className="khata-card divide-y divide-khata-rule">
              {queue.map((item, idx) => (
                <button
                  key={item.customer._id}
                  type="button"
                  onClick={() => setQueueIndex(idx)}
                  className={`w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left transition-colors ${
                    idx === queueIndex ? 'bg-ochre-soft/35' : 'hover:bg-khata-raised/35'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-ink-primary truncate">
                      {item.customer.name}
                    </div>
                    <div className="mt-1">{renderRiskBadge(item)}</div>
                  </div>
                  <span className="num font-medium text-vermilion shrink-0">
                    {formatINR(item.customer.udhaarBalance)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* =============================================================
           CUSTOMER KHATA DIRECTORY (Phone Action Cards vs PC Table)
           ============================================================= */
        <>
          <div className="khata-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search
                className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('common.search')}
                className="khata-input h-9 pl-9"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-sm text-ink-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyPending}
                onChange={(e) => setOnlyPending(e.target.checked)}
                className="rounded border-khata-rule-strong accent-ochre w-4 h-4"
              />
              <span>{t('udhaar.onlyPending')}</span>
            </label>
          </div>

          {isError ? (
            <ErrorBanner
              message={(error as Error)?.message || 'Could not load customer khata'}
              onRetry={() => refetch()}
            />
          ) : isLoading ? (
            isPhoneUI ? <CardListSkeleton count={4} /> : <TableSkeleton rows={6} />
          ) : (customers || []).length === 0 ? (
            <div className="khata-card">
              <EmptyState
                title="No customers found"
                description={
                  debouncedSearch || onlyPending
                    ? 'Try clearing your search or turning off the pending filter.'
                    : 'Add regular shop customers to track Udhaar balances and WhatsApp reminders.'
                }
                actionLabel={
                  debouncedSearch || onlyPending ? 'Reset filter' : t('udhaar.addCustomer')
                }
                onAction={() => {
                  if (debouncedSearch || onlyPending) {
                    setSearch('');
                    setOnlyPending(false);
                  } else {
                    setEditingCustomer(null);
                    setCustForm({ name: '', mobile: '', address: '', creditLimit: 10000, notes: '' });
                    setCustModalOpen(true);
                  }
                }}
              />
            </div>
          ) : isPhoneUI ? (
            /* PHONE UI: Thumb-Friendly Customer Khata Action Cards */
            <div className="space-y-3">
              {(customers || []).map((c) => {
                const risk = riskByCustomerId.get(c._id);
                return (
                  <div key={c._id} className="khata-card p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink-primary">{c.name}</div>
                        <div className="text-xs font-mono text-ink-muted">{c.mobile}</div>
                        {risk && <div className="mt-1">{renderRiskBadge(risk)}</div>}
                      </div>
                      <div className="text-right shrink-0">
                        {c.udhaarBalance > 0 ? (
                          <div className="text-base font-mono font-medium text-vermilion">
                            {formatINR(c.udhaarBalance)}
                          </div>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-forest-soft text-forest text-xs">
                            {t('udhaar.settled')}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-khata-rule">
                      {c.udhaarBalance > 0 ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setPayCustomer(c);
                              setPayForm({
                                amount: String(c.udhaarBalance),
                                paymentMode: 'UPI',
                                note: ''
                              });
                            }}
                            className="btn-primary h-10 text-xs"
                          >
                            <IndianRupee className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>{t('udhaar.receivePayment')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => loadReminder(c, language)}
                            className="btn-secondary h-10 text-xs text-forest border-forest/25"
                          >
                            <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>{t('udhaar.whatsapp')}</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setCreditCustomer(c);
                            setCreditForm({ amount: '', note: '' });
                          }}
                          className="btn-secondary h-10 text-xs col-span-2"
                        >
                          <PlusCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>{t('udhaar.addCredit')}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        type="button"
                        onClick={() => setLedgerCustomer(c)}
                        className="text-ochre font-medium inline-flex items-center gap-1"
                      >
                        <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>{t('udhaar.viewLedger')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCreditCustomer(c);
                          setCreditForm({ amount: '', note: '' });
                        }}
                        className="text-ink-secondary"
                      >
                        + {t('udhaar.addCredit')}
                      </button>
                    </div>
                  </div>
                );
              })}
              <div className="khata-card overflow-hidden">
                <PaginationBar pagination={customersRes?.pagination} onPageChange={setPage} />
              </div>
            </div>
          ) : (
            /* PC UI: Ledger Table with Risk Badges */
            <div className="khata-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-khata-rule bg-khata-raised/50 text-xs text-ink-secondary">
                      <th className="py-3 px-5 font-medium">{t('bill.customer')}</th>
                      <th className="py-3 px-4 font-medium">{t('common.status')}</th>
                      <th className="py-3 px-4 font-medium text-right">{t('udhaar.totalPurchased')}</th>
                      <th className="py-3 px-4 font-medium text-right">{t('udhaar.balance')}</th>
                      <th className="py-3 px-5 font-medium text-right">{t('common.actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-khata-rule">
                    {(customers || []).map((c) => {
                      const risk = riskByCustomerId.get(c._id);
                      return (
                        <tr key={c._id} className="hover:bg-khata-raised/35 transition-colors">
                          <td className="py-3.5 px-5">
                            <div className="font-medium text-ink-primary">{c.name}</div>
                            <div className="text-xs text-ink-muted font-mono mt-0.5">
                              {c.mobile}
                              {c.address ? ` · ${c.address}` : ''}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            {c.udhaarBalance > 0 ? (
                              renderRiskBadge(risk)
                            ) : (
                              <span className="inline-flex px-2 py-0.5 rounded bg-forest-soft text-forest text-xs">
                                {t('udhaar.settled')}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right num text-ink-secondary">
                            {formatINR(c.totalPurchased)}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            {c.udhaarBalance > 0 ? (
                              <span className="inline-flex px-2.5 py-0.5 rounded-md bg-vermilion-soft text-vermilion num font-medium">
                                {formatINR(c.udhaarBalance)}
                              </span>
                            ) : (
                              <span className="num text-ink-muted">₹0</span>
                            )}
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {c.udhaarBalance > 0 && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPayCustomer(c);
                                      setPayForm({
                                        amount: String(c.udhaarBalance),
                                        paymentMode: 'UPI',
                                        note: ''
                                      });
                                    }}
                                    className="btn-primary h-8 px-2.5 text-xs"
                                  >
                                    <IndianRupee className="w-3.5 h-3.5" strokeWidth={1.5} />
                                    <span>{t('udhaar.receivePayment')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => loadReminder(c, language)}
                                    className="btn-secondary h-8 px-2.5 text-xs text-forest border-forest/25"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
                                    <span>{t('udhaar.whatsapp')}</span>
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setCreditCustomer(c);
                                  setCreditForm({ amount: '', note: '' });
                                }}
                                className="btn-secondary h-8 px-2.5 text-xs"
                              >
                                <PlusCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                                <span>{t('udhaar.addCredit')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setLedgerCustomer(c)}
                                className="btn-ghost h-8 px-2.5 text-xs"
                              >
                                <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                                <span>{t('udhaar.viewLedger')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCustomer(c);
                                  setCustForm({
                                    name: c.name,
                                    mobile: c.mobile,
                                    address: c.address || '',
                                    creditLimit: c.creditLimit,
                                    notes: c.notes || ''
                                  });
                                  setCustModalOpen(true);
                                }}
                                className="btn-ghost h-8 px-2"
                                title={t('common.edit')}
                              >
                                <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <PaginationBar pagination={customersRes?.pagination} onPageChange={setPage} />
            </div>
          )}
        </>
      )}

      {/* Add / Edit Customer Modal */}
      <Modal
        open={custModalOpen}
        onClose={() => setCustModalOpen(false)}
        title={editingCustomer ? `${t('common.edit')} — ${editingCustomer.name}` : t('udhaar.addCustomer')}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveCustomerMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs text-ink-secondary mb-1">Customer name</label>
            <input
              type="text"
              required
              value={custForm.name}
              onChange={(e) => setCustForm((f) => ({ ...f, name: e.target.value }))}
              className="khata-input"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">WhatsApp / Mobile number</label>
            <input
              type="tel"
              required
              value={custForm.mobile}
              onChange={(e) => setCustForm((f) => ({ ...f, mobile: e.target.value }))}
              className="khata-input font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">Address</label>
            <input
              type="text"
              value={custForm.address}
              onChange={(e) => setCustForm((f) => ({ ...f, address: e.target.value }))}
              className="khata-input"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">Credit limit (₹)</label>
            <input
              type="number"
              min={0}
              value={custForm.creditLimit}
              onChange={(e) => setCustForm((f) => ({ ...f, creditLimit: Number(e.target.value) }))}
              className="khata-input font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('common.note')}</label>
            <input
              type="text"
              value={custForm.notes}
              onChange={(e) => setCustForm((f) => ({ ...f, notes: e.target.value }))}
              className="khata-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCustModalOpen(false)} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={saveCustomerMutation.isPending} className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Receive Payment Modal */}
      <Modal
        open={!!payCustomer}
        onClose={() => setPayCustomer(null)}
        title={t('udhaar.receivePayment')}
        subtitle={
          payCustomer
            ? `${payCustomer.name} — Pending: ${formatINR(payCustomer.udhaarBalance)}`
            : ''
        }
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            paymentMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('common.amount')} (₹)</label>
            <input
              type="number"
              min={1}
              max={payCustomer?.udhaarBalance}
              step="0.01"
              required
              value={payForm.amount}
              onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))}
              className="khata-input font-mono text-base"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('bill.paymentMode')}</label>
            <div className="grid grid-cols-3 gap-2">
              {(['CASH', 'UPI', 'CARD'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPayForm((f) => ({ ...f, paymentMode: mode }))}
                  className={`h-10 rounded-lg text-xs font-medium border transition-colors ${
                    payForm.paymentMode === mode
                      ? 'bg-ochre text-white border-ochre'
                      : 'bg-khata-raised border-khata-rule text-ink-secondary'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('common.note')}</label>
            <input
              type="text"
              value={payForm.note}
              onChange={(e) => setPayForm((f) => ({ ...f, note: e.target.value }))}
              placeholder="GPay ref, cash at counter"
              className="khata-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPayCustomer(null)} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={paymentMutation.isPending} className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Manual Credit Modal */}
      <Modal
        open={!!creditCustomer}
        onClose={() => setCreditCustomer(null)}
        title={t('udhaar.addCredit')}
        subtitle={creditCustomer?.name}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            creditMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('common.amount')} (₹)</label>
            <input
              type="number"
              min={1}
              step="0.01"
              required
              value={creditForm.amount}
              onChange={(e) => setCreditForm((f) => ({ ...f, amount: e.target.value }))}
              className="khata-input font-mono text-base"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('common.note')}</label>
            <input
              type="text"
              value={creditForm.note}
              onChange={(e) => setCreditForm((f) => ({ ...f, note: e.target.value }))}
              placeholder="Opening balance or counter items"
              className="khata-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreditCustomer(null)} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={creditMutation.isPending} className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Customer Khata Ledger Modal */}
      <Modal
        open={!!ledgerCustomer}
        onClose={() => setLedgerCustomer(null)}
        title={ledgerCustomer ? `${ledgerCustomer.name} — ${t('udhaar.viewLedger')}` : ''}
        subtitle={
          ledgerData?.customer
            ? `Current balance: ${formatINR(ledgerData.customer.udhaarBalance)}`
            : ''
        }
        maxWidth="max-w-xl"
      >
        <div className="divide-y divide-khata-rule">
          {(ledgerData?.entries || []).map((entry) => (
            <div key={entry._id} className="py-3 flex items-center justify-between gap-4 text-sm">
              <div>
                <div className="font-medium text-ink-primary">
                  {entry.type === 'CREDIT' ? 'Credit given' : 'Payment received'}
                  {entry.paymentMode ? ` (${entry.paymentMode})` : ''}
                </div>
                <div className="text-xs text-ink-muted">
                  {entry.note || entry.invoiceNumber} · {formatDateTime(entry.createdAt)}
                </div>
              </div>
              <div className="text-right font-mono">
                <div className={entry.type === 'CREDIT' ? 'text-vermilion' : 'text-forest'}>
                  {entry.type === 'CREDIT' ? '+' : '-'}
                  {formatINR(entry.amount)}
                </div>
                <div className="text-xs text-ink-muted">Bal {formatINR(entry.balanceAfter)}</div>
              </div>
            </div>
          ))}
          {(ledgerData?.entries || []).length === 0 && (
            <div className="py-8 text-center text-sm text-ink-muted">{t('common.empty')}</div>
          )}
        </div>
      </Modal>

      {/* WhatsApp Payment Reminder Modal (EN / HI / MR) */}
      <Modal
        open={!!reminderState.customer}
        onClose={() => setReminderState((r) => ({ ...r, customer: null }))}
        title={t('udhaar.reminderTitle')}
        subtitle={
          reminderState.customer
            ? `${reminderState.customer.name} · ${reminderState.customer.mobile}`
            : ''
        }
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-ink-secondary">Message language</span>
            <div className="inline-flex p-0.5 rounded-lg bg-khata-raised border border-khata-rule">
              {(['en', 'hi', 'mr'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() =>
                    reminderState.customer && loadReminder(reminderState.customer, code)
                  }
                  className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors ${
                    reminderState.lang === code
                      ? 'bg-khata-card text-ink-primary shadow-khata'
                      : 'text-ink-secondary'
                  }`}
                >
                  {code === 'en' ? 'EN' : code === 'hi' ? 'हिन्दी' : 'मराठी'}
                </button>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-khata-raised/70 border border-khata-rule whitespace-pre-wrap text-sm leading-relaxed text-ink-primary">
            {reminderState.message}
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(reminderState.message);
                setCopied(true);
              }}
              className="btn-secondary"
            >
              {copied ? (
                <Check className="w-4 h-4 text-forest" strokeWidth={1.5} />
              ) : (
                <Copy className="w-4 h-4" strokeWidth={1.5} />
              )}
              <span>{copied ? t('udhaar.copied') : t('udhaar.copyMessage')}</span>
            </button>
            <a
              href={reminderState.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary bg-forest hover:bg-[#166534]"
            >
              <ExternalLink className="w-4 h-4" strokeWidth={1.5} />
              <span>{t('udhaar.openWhatsApp')}</span>
            </a>
          </div>
        </div>
      </Modal>
    </div>
  );
};
