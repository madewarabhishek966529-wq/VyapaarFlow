import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Search,
  PackagePlus,
  IndianRupee,
  BookOpen,
  Pencil,
  Trash2
} from 'lucide-react';
import type { PaginationMeta, Product, Supplier, SupplierTransaction } from '@vyapaarflow/shared';
import { api } from '../lib/api';
import { formatDateTime, formatINR } from '../lib/format';
import { useLanguage } from '../i18n/LanguageContext';
import { useDevice } from '../context/DeviceContext';
import { useStore } from '../context/StoreContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { Modal } from '../components/Modal';
import { PaginationBar } from '../components/PaginationBar';
import { EmptyState } from '../components/EmptyState';
import { CardListSkeleton, ErrorBanner, TableSkeleton } from '../components/Skeletons';

interface PurchaseLine {
  productId: string;
  quantity: number;
  purchasePrice: number;
}

export const SuppliersPage: React.FC = () => {
  const { t } = useLanguage();
  const { isPhoneUI } = useDevice();
  const { canManage } = useStore();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const [supModalOpen, setSupModalOpen] = useState(false);
  const [editingSup, setEditingSup] = useState<Supplier | null>(null);
  const [supForm, setSupForm] = useState({
    name: '',
    contactPerson: '',
    mobile: '',
    gstin: '',
    address: ''
  });

  const [purchaseSupplier, setPurchaseSupplier] = useState<Supplier | null>(null);
  const [purchaseInvoiceNo, setPurchaseInvoiceNo] = useState('');
  const [purchaseLines, setPurchaseLines] = useState<PurchaseLine[]>([]);
  const [purchasePaid, setPurchasePaid] = useState('0');
  const [purchaseMode, setPurchaseMode] = useState<'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD'>('BANK_TRANSFER');
  const [purchaseNote, setPurchaseNote] = useState('');

  const [paySupplier, setPaySupplier] = useState<Supplier | null>(null);
  const [payForm, setPayForm] = useState({
    amount: '',
    paymentMode: 'UPI' as 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD',
    note: ''
  });

  const [ledgerSupplier, setLedgerSupplier] = useState<Supplier | null>(null);

  const {
    data: supData,
    isLoading,
    isError,
    error,
    refetch
  } = useQuery({
    queryKey: ['suppliers', debouncedSearch, page],
    queryFn: async ({ signal }) => {
      const res = await api.get(
        `/suppliers?search=${encodeURIComponent(debouncedSearch)}&page=${page}&limit=25`,
        { signal }
      );
      return res.data as {
        suppliers: Supplier[];
        totalPayable: number;
        totalPurchased: number;
        pagination?: PaginationMeta;
      };
    }
  });

  const { data: products } = useQuery({
    queryKey: ['products-catalog'],
    queryFn: async ({ signal }) => {
      const res = await api.get('/products?limit=200', { signal });
      return res.data.products as Product[];
    }
  });

  const { data: txData } = useQuery({
    queryKey: ['supplier-transactions', ledgerSupplier?._id],
    queryFn: async ({ signal }) => {
      const res = await api.get(`/suppliers/${ledgerSupplier?._id}/transactions`, { signal });
      return res.data as { supplier: Supplier; transactions: SupplierTransaction[] };
    },
    enabled: !!ledgerSupplier
  });

  const invalidateAll = () => {
    [
      'suppliers',
      'supplier-transactions',
      'products-catalog',
      'products-inventory',
      'products-alerts',
      'analytics-overview',
      'reorder-copilot',
      'galla-today'
    ].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
  };

  const saveSupplierMutation = useMutation({
    mutationFn: () =>
      editingSup
        ? api.put(`/suppliers/${editingSup._id}`, supForm)
        : api.post('/suppliers', supForm),
    onSuccess: () => {
      setErrorMsg(null);
      setSupModalOpen(false);
      setEditingSup(null);
      invalidateAll();
    },
    onError: (err: any) => setErrorMsg(err.message)
  });

  const purchaseMutation = useMutation({
    mutationFn: () =>
      api.post(`/suppliers/${purchaseSupplier!._id}/purchase`, {
        invoiceNo: purchaseInvoiceNo,
        items: purchaseLines.filter((l) => l.productId && l.quantity > 0),
        paidAmount: Number(purchasePaid) || 0,
        paymentMode: purchaseMode,
        note: purchaseNote
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setPurchaseSupplier(null);
      invalidateAll();
    },
    onError: (err: any) => setErrorMsg(err.message)
  });

  const payMutation = useMutation({
    mutationFn: () =>
      api.post(`/suppliers/${paySupplier!._id}/payment`, {
        amount: Number(payForm.amount),
        paymentMode: payForm.paymentMode,
        note: payForm.note
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setPaySupplier(null);
      invalidateAll();
    },
    onError: (err: any) => setErrorMsg(err.message)
  });

  const openPurchaseModal = (sup: Supplier) => {
    const firstProd = products?.[0];
    setPurchaseSupplier(sup);
    setPurchaseInvoiceNo(`PO-${String(Date.now()).slice(-4)}`);
    setPurchaseLines(
      firstProd
        ? [{ productId: firstProd._id, quantity: 10, purchasePrice: firstProd.costPrice }]
        : []
    );
    setPurchasePaid('0');
    setPurchaseMode('BANK_TRANSFER');
    setPurchaseNote('');
  };

  const purchaseTotal = purchaseLines.reduce(
    (sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.purchasePrice) || 0),
    0
  );
  const purchaseBalanceAdded = Math.max(0, purchaseTotal - (Number(purchasePaid) || 0));

  const suppliers = supData?.suppliers || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={`${isPhoneUI ? 'text-2xl' : 'text-[28px]'} leading-[1.15] font-medium text-ink-primary`}>
            {t('sup.title')}
          </h1>
          <p className="text-sm text-ink-secondary mt-1">{t('sup.subtitle')}</p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => {
              setEditingSup(null);
              setSupForm({ name: '', contactPerson: '', mobile: '', gstin: '', address: '' });
              setSupModalOpen(true);
            }}
            className="btn-primary"
          >
            <Plus className="w-4 h-4" strokeWidth={1.75} />
            <span>{t('sup.addSupplier')}</span>
          </button>
        )}
      </div>

      {errorMsg && <ErrorBanner message={errorMsg} />}

      {/* 3 Compact Summary Cards (2-row layout in Phone UI to prevent narrow column clipping) */}
      <div className={`grid ${isPhoneUI ? 'grid-cols-2 gap-3' : 'grid-cols-1 sm:grid-cols-3 gap-4'}`}>
        <div className={`khata-card ${isPhoneUI ? 'p-4 col-span-2' : 'p-5'} min-w-0`}>
          <div className="text-xs text-ink-secondary">{t('sup.totalPayable')}</div>
          <div
            className={`mt-1.5 font-medium num text-ochre-dark truncate ${
              isPhoneUI ? 'text-2xl leading-tight' : 'text-[28px] leading-none mt-2'
            }`}
          >
            {formatINR(supData?.totalPayable)}
          </div>
        </div>
        <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-5'} min-w-0`}>
          <div className="text-xs text-ink-secondary truncate">{t('sup.totalSuppliers')}</div>
          <div
            className={`mt-1.5 font-medium num text-ink-primary ${
              isPhoneUI ? 'text-xl leading-tight' : 'text-[28px] leading-none mt-2'
            }`}
          >
            {supData?.pagination?.total ?? suppliers.length}
          </div>
        </div>
        <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-5'} min-w-0`}>
          <div className="text-xs text-ink-secondary truncate">{t('sup.totalPurchased')}</div>
          <div
            className={`mt-1.5 font-medium num text-ink-primary truncate ${
              isPhoneUI ? 'text-xl leading-tight' : 'text-[28px] leading-none mt-2'
            }`}
          >
            {formatINR(supData?.totalPurchased)}
          </div>
        </div>
      </div>

      {/* Search */}
      <div className="khata-card p-4">
        <div className="relative max-w-md">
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
      </div>

      {/* Suppliers Directory (Phone Action Cards vs PC Table) */}
      {isError ? (
        <ErrorBanner
          message={(error as Error)?.message || 'Could not load suppliers'}
          onRetry={() => refetch()}
        />
      ) : isLoading ? (
        isPhoneUI ? <CardListSkeleton count={4} /> : <TableSkeleton rows={5} />
      ) : suppliers.length === 0 ? (
        <div className="khata-card">
          <EmptyState
            title="No suppliers found"
            description={
              debouncedSearch
                ? 'Try another distributor name, contact person, or phone number.'
                : 'Add your wholesalers to record stock-in bills and track payable balances.'
            }
            actionLabel={
              debouncedSearch ? 'Clear search' : canManage ? t('sup.addSupplier') : undefined
            }
            onAction={() => {
              if (debouncedSearch) {
                setSearch('');
              } else if (canManage) {
                setEditingSup(null);
                setSupForm({ name: '', contactPerson: '', mobile: '', gstin: '', address: '' });
                setSupModalOpen(true);
              }
            }}
          />
        </div>
      ) : isPhoneUI ? (
        <div className="space-y-3">
          {suppliers.map((sup) => (
            <div key={sup._id} className="khata-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-ink-primary">{sup.name}</div>
                  <div className="text-xs font-mono text-ink-muted mt-0.5">
                    {sup.mobile}
                    {sup.contactPerson ? ` · ${sup.contactPerson}` : ''}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  {sup.payableBalance > 0 ? (
                    <div className="text-base font-mono font-medium text-ochre-dark">
                      {formatINR(sup.payableBalance)}
                    </div>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-forest-soft text-forest text-xs">
                      {t('sup.clear')}
                    </span>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-khata-rule">
                {canManage && (
                  <button
                    type="button"
                    onClick={() => openPurchaseModal(sup)}
                    className="btn-secondary h-10 text-xs"
                  >
                    <PackagePlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{t('sup.recordPurchase')}</span>
                  </button>
                )}
                {canManage && sup.payableBalance > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPaySupplier(sup);
                      setPayForm({
                        amount: String(sup.payableBalance),
                        paymentMode: 'UPI',
                        note: ''
                      });
                    }}
                    className="btn-primary h-10 text-xs"
                  >
                    <IndianRupee className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{t('sup.paySupplier')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLedgerSupplier(sup)}
                    className={`btn-secondary h-10 text-xs ${!canManage ? 'col-span-2' : ''}`}
                  >
                    <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{t('sup.viewHistory')}</span>
                  </button>
                )}
              </div>
            </div>
          ))}
          <div className="khata-card overflow-hidden">
            <PaginationBar pagination={supData?.pagination} onPageChange={setPage} />
          </div>
        </div>
      ) : (
      <div className="khata-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-khata-rule bg-khata-raised/50 text-xs text-ink-secondary">
                <th className="py-3 px-5 font-medium">Supplier</th>
                <th className="py-3 px-4 font-medium text-right">{t('sup.totalPurchased')}</th>
                <th className="py-3 px-4 font-medium text-right">{t('sup.payable')}</th>
                <th className="py-3 px-5 font-medium text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khata-rule">
              {suppliers.map((sup) => (
                <tr key={sup._id} className="hover:bg-khata-raised/35 transition-colors">
                  <td className="py-3.5 px-5">
                    <div className="font-medium text-ink-primary">{sup.name}</div>
                    <div className="text-xs text-ink-muted font-mono mt-0.5">
                      {sup.contactPerson ? `${sup.contactPerson} · ` : ''}
                      {sup.mobile}
                      {sup.gstin ? ` · ${sup.gstin}` : ''}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right num text-ink-secondary">
                    {formatINR(sup.totalPurchased)}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    {sup.payableBalance > 0 ? (
                      <span className="inline-flex px-2.5 py-0.5 rounded-md bg-ochre-soft text-ochre-dark num font-medium">
                        {formatINR(sup.payableBalance)}
                      </span>
                    ) : (
                      <span className="inline-flex px-2.5 py-0.5 rounded-md bg-forest-soft text-forest text-xs">
                        {t('sup.clear')}
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => openPurchaseModal(sup)}
                          className="btn-secondary h-8 px-2.5 text-xs"
                        >
                          <PackagePlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>{t('sup.recordPurchase')}</span>
                        </button>
                      )}
                      {canManage && sup.payableBalance > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaySupplier(sup);
                            setPayForm({
                              amount: String(sup.payableBalance),
                              paymentMode: 'UPI',
                              note: ''
                            });
                          }}
                          className="btn-primary h-8 px-2.5 text-xs"
                        >
                          <IndianRupee className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>{t('sup.paySupplier')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setLedgerSupplier(sup)}
                        className="btn-ghost h-8 px-2.5 text-xs"
                      >
                        <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>{t('sup.viewHistory')}</span>
                      </button>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSup(sup);
                            setSupForm({
                              name: sup.name,
                              contactPerson: sup.contactPerson || '',
                              mobile: sup.mobile,
                              gstin: sup.gstin || '',
                              address: sup.address || ''
                            });
                            setSupModalOpen(true);
                          }}
                          className="btn-ghost h-8 px-2"
                          title={t('common.edit')}
                        >
                          <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar pagination={supData?.pagination} onPageChange={setPage} />
      </div>
      )}

      {/* Add / Edit Supplier Modal */}
      <Modal
        open={supModalOpen}
        onClose={() => setSupModalOpen(false)}
        title={editingSup ? `${t('common.edit')} — ${editingSup.name}` : t('sup.addSupplier')}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveSupplierMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs text-ink-secondary mb-1">Supplier / distributor name</label>
            <input
              type="text"
              required
              value={supForm.name}
              onChange={(e) => setSupForm((f) => ({ ...f, name: e.target.value }))}
              className="khata-input"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Contact person</label>
              <input
                type="text"
                value={supForm.contactPerson}
                onChange={(e) => setSupForm((f) => ({ ...f, contactPerson: e.target.value }))}
                className="khata-input"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Mobile</label>
              <input
                type="tel"
                required
                value={supForm.mobile}
                onChange={(e) => setSupForm((f) => ({ ...f, mobile: e.target.value }))}
                className="khata-input font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">GSTIN (optional)</label>
            <input
              type="text"
              value={supForm.gstin}
              onChange={(e) => setSupForm((f) => ({ ...f, gstin: e.target.value }))}
              className="khata-input font-mono uppercase"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">Address</label>
            <input
              type="text"
              value={supForm.address}
              onChange={(e) => setSupForm((f) => ({ ...f, address: e.target.value }))}
              className="khata-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSupModalOpen(false)} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={saveSupplierMutation.isPending} className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Multi-Item Purchase Stock-In Modal */}
      <Modal
        open={!!purchaseSupplier}
        onClose={() => setPurchaseSupplier(null)}
        title={t('sup.recordPurchase')}
        subtitle={purchaseSupplier?.name}
        maxWidth="max-w-2xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            purchaseMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className={`grid gap-3 ${isPhoneUI ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">{t('sup.invoiceNo')}</label>
              <input
                type="text"
                value={purchaseInvoiceNo}
                onChange={(e) => setPurchaseInvoiceNo(e.target.value)}
                className="khata-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">{t('bill.paymentMode')}</label>
              <select
                value={purchaseMode}
                onChange={(e) => setPurchaseMode(e.target.value as any)}
                className="khata-select w-full"
              >
                <option value="BANK_TRANSFER">{t('common.bankTransfer')}</option>
                <option value="UPI">{t('common.upi')}</option>
                <option value="CASH">{t('common.cash')}</option>
                <option value="CARD">{t('common.card')}</option>
              </select>
            </div>
          </div>

          {/* Line Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-ink-secondary">Purchase items</span>
              <button
                type="button"
                onClick={() => {
                  const first = products?.[0];
                  if (!first) return;
                  setPurchaseLines((prev) => [
                    ...prev,
                    { productId: first._id, quantity: 10, purchasePrice: first.costPrice }
                  ]);
                }}
                className="btn-ghost h-8 px-2.5 text-xs text-ochre"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{t('sup.addLine')}</span>
              </button>
            </div>

            {purchaseLines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <select
                  value={line.productId}
                  onChange={(e) => {
                    const p = products?.find((x) => x._id === e.target.value);
                    setPurchaseLines((prev) =>
                      prev.map((row, i) =>
                        i === idx
                          ? {
                              ...row,
                              productId: e.target.value,
                              purchasePrice: p ? p.costPrice : row.purchasePrice
                            }
                          : row
                      )
                    );
                  }}
                  className="khata-select col-span-6 text-xs"
                >
                  {(products || []).map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name} ({p.stock} {p.unit})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={line.quantity}
                  onChange={(e) =>
                    setPurchaseLines((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, quantity: Number(e.target.value) } : row
                      )
                    )
                  }
                  className="khata-input col-span-2 font-mono text-right"
                  placeholder="Qty"
                />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={line.purchasePrice}
                  onChange={(e) =>
                    setPurchaseLines((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, purchasePrice: Number(e.target.value) } : row
                      )
                    )
                  }
                  className="khata-input col-span-3 font-mono text-right"
                  placeholder="Rate"
                />
                <button
                  type="button"
                  disabled={purchaseLines.length <= 1}
                  onClick={() => setPurchaseLines((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 h-10 flex items-center justify-center text-ink-muted hover:text-vermilion disabled:opacity-30"
                >
                  <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
            ))}
          </div>

          {/* Purchase Totals */}
          <div className="p-4 rounded-xl bg-khata-raised/70 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-ink-secondary">Bill total</span>
              <span className="num font-medium">{formatINR(purchaseTotal, 2)}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <label className="text-ink-secondary">{t('sup.paidNow')} (₹)</label>
              <input
                type="number"
                min={0}
                max={purchaseTotal}
                step="0.01"
                value={purchasePaid}
                onChange={(e) => setPurchasePaid(e.target.value)}
                className="khata-input w-36 h-8 text-right font-mono"
              />
            </div>
            <div className="flex justify-between pt-2 border-t border-khata-rule text-ochre-dark font-medium">
              <span>{t('sup.balanceAdded')}</span>
              <span className="num">{formatINR(purchaseBalanceAdded, 2)}</span>
            </div>
          </div>

          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('common.note')}</label>
            <input
              type="text"
              value={purchaseNote}
              onChange={(e) => setPurchaseNote(e.target.value)}
              className="khata-input"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPurchaseSupplier(null)} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={purchaseMutation.isPending || purchaseLines.length === 0}
              className="btn-primary"
            >
              {t('common.save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Supplier Payment Modal */}
      <Modal
        open={!!paySupplier}
        onClose={() => setPaySupplier(null)}
        title={t('sup.paySupplier')}
        subtitle={
          paySupplier
            ? `${paySupplier.name} — Payable: ${formatINR(paySupplier.payableBalance)}`
            : ''
        }
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            payMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('common.amount')} (₹)</label>
            <input
              type="number"
              min={1}
              max={paySupplier?.payableBalance}
              step="0.01"
              required
              value={payForm.amount}
              onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))}
              className="khata-input font-mono text-base"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('bill.paymentMode')}</label>
            <select
              value={payForm.paymentMode}
              onChange={(e) => setPayForm((f) => ({ ...f, paymentMode: e.target.value as any }))}
              className="khata-select w-full"
            >
              <option value="UPI">{t('common.upi')}</option>
              <option value="BANK_TRANSFER">{t('common.bankTransfer')}</option>
              <option value="CASH">{t('common.cash')}</option>
              <option value="CARD">{t('common.card')}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('common.note')}</label>
            <input
              type="text"
              value={payForm.note}
              onChange={(e) => setPayForm((f) => ({ ...f, note: e.target.value }))}
              placeholder="UTR / NEFT reference"
              className="khata-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPaySupplier(null)} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={payMutation.isPending} className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Supplier Transaction Ledger Modal */}
      <Modal
        open={!!ledgerSupplier}
        onClose={() => setLedgerSupplier(null)}
        title={ledgerSupplier ? `${ledgerSupplier.name} — ${t('sup.viewHistory')}` : ''}
        subtitle={
          txData?.supplier
            ? `Payable balance: ${formatINR(txData.supplier.payableBalance)}`
            : ''
        }
        maxWidth="max-w-xl"
      >
        <div className="divide-y divide-khata-rule">
          {(txData?.transactions || []).map((tx) => (
            <div key={tx._id} className="py-3.5 space-y-1.5 text-sm">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="font-medium text-ink-primary">
                    {tx.type === 'PURCHASE' ? `Purchase ${tx.invoiceNo}` : `Payment ${tx.invoiceNo}`}
                  </div>
                  <div className="text-xs text-ink-muted">
                    {tx.paymentMode} · {formatDateTime(tx.createdAt)}
                    {tx.note ? ` · ${tx.note}` : ''}
                  </div>
                </div>
                <div className="text-right font-mono">
                  {tx.type === 'PURCHASE' ? (
                    <div className="text-ink-primary">
                      Bill {formatINR(tx.totalAmount)} · Paid {formatINR(tx.paidAmount)}
                    </div>
                  ) : (
                    <div className="text-forest">-{formatINR(tx.paidAmount)}</div>
                  )}
                  <div className="text-xs text-ink-muted">Payable {formatINR(tx.balanceAfter)}</div>
                </div>
              </div>
              {tx.items.length > 0 && (
                <div className="pl-3 border-l border-khata-rule-strong space-y-0.5 text-xs text-ink-secondary">
                  {tx.items.map((item, i) => (
                    <div key={i} className="flex justify-between">
                      <span>
                        {item.productName} × {item.quantity} {item.unit}
                      </span>
                      <span className="num">{formatINR(item.lineTotal)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          {(txData?.transactions || []).length === 0 && (
            <div className="py-8 text-center text-sm text-ink-muted">{t('common.empty')}</div>
          )}
        </div>
      </Modal>
    </div>
  );
};
