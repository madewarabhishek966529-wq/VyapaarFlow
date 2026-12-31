import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  ArrowUpDown,
  History,
  Pencil,
  Trash2,
  ExternalLink,
  Copy,
  Check,
  ScanBarcode
} from 'lucide-react';
import {
  GST_SLABS,
  PRODUCT_CATEGORIES,
  UNITS,
  type PaginationMeta,
  type Product,
  type ReorderCopilotData,
  type StockMovement
} from '@vyapaarflow/shared';
import { api } from '../lib/api';
import { formatDateTime, formatINR } from '../lib/format';
import { useLanguage } from '../i18n/LanguageContext';
import { useDevice } from '../context/DeviceContext';
import { useStore } from '../context/StoreContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { PaginationBar } from '../components/PaginationBar';
import { EmptyState } from '../components/EmptyState';
import { CardListSkeleton, ErrorBanner, TableSkeleton } from '../components/Skeletons';
import {
  BarcodeScannerModal,
  INDIAN_AUTOFILL_SAMPLES
} from '../components/BarcodeScannerModal';

const emptyForm = {
  name: '',
  sku: '',
  barcode: '',
  category: PRODUCT_CATEGORIES[0] as string,
  unit: 'pcs',
  costPrice: 0,
  sellingPrice: 0,
  mrp: 0,
  gstRate: 5,
  stock: 10,
  minStock: 5
};

export const InventoryPage: React.FC = () => {
  const { t, language } = useLanguage();
  const { isPhoneUI } = useDevice();
  const { canManage } = useStore();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeTab = searchParams.get('tab') === 'reorder' ? 'reorder' : 'catalog';
  const stockFilter = (searchParams.get('filter') as 'all' | 'low' | 'out') || 'all';
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [category, setCategory] = useState('All');
  const [page, setPage] = useState(1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSupId, setCopiedSupId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, category, stockFilter]);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lookupBanner, setLookupBanner] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);

  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjustForm, setAdjustForm] = useState({
    type: 'ADJUST_IN' as 'ADJUST_IN' | 'ADJUST_OUT',
    quantity: 5,
    note: ''
  });

  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);

  const inventoryQueryKey = ['products-inventory', debouncedSearch, category, stockFilter, page] as const;

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: inventoryQueryKey,
    queryFn: async ({ signal }) => {
      const res = await api.get(
        `/products?search=${encodeURIComponent(debouncedSearch)}&category=${encodeURIComponent(
          category
        )}&stockFilter=${stockFilter}&page=${page}&limit=25`,
        { signal }
      );
      return res.data as {
        products: Product[];
        totalCount: number;
        lowStockCount: number;
        outOfStockCount: number;
        pagination?: PaginationMeta;
      };
    }
  });

  const {
    data: reorderData,
    isLoading: reorderLoading,
    isError: reorderError,
    refetch: refetchReorder
  } = useQuery({
    queryKey: ['reorder-copilot', language],
    queryFn: async ({ signal }) => {
      const res = await api.get<{ success: boolean; data: ReorderCopilotData }>(
        `/analytics/reorder?lang=${language}`,
        { signal }
      );
      return res.data;
    },
    enabled: activeTab === 'reorder'
  });

  const { data: movements } = useQuery({
    queryKey: ['product-movements', historyProduct?._id],
    queryFn: async ({ signal }) => {
      const res = await api.get(`/products/${historyProduct?._id}/movements`, { signal });
      return res.data as StockMovement[];
    },
    enabled: !!historyProduct
  });

  const invalidateAll = () => {
    [
      'products-inventory',
      'products-catalog',
      'products-alerts',
      'analytics-overview',
      'reorder-copilot',
      'store-profile'
    ].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        ...form,
        costPrice: Number(form.costPrice) || 0,
        sellingPrice: Number(form.sellingPrice) || 0,
        mrp: Number(form.mrp) || 0,
        gstRate: Number(form.gstRate) || 0,
        stock: Number(form.stock) || 0,
        minStock: Number(form.minStock) || 0
      };
      return editing
        ? api.put(`/products/${editing._id}`, payload)
        : api.post('/products', payload);
    },
    onSuccess: () => {
      setErrorMsg(null);
      setFormOpen(false);
      setEditing(null);
      invalidateAll();
    },
    onError: (err: any) => setErrorMsg(err.message)
  });

  // Optimistic shelf-count adjustment with automatic rollback on server error
  const adjustMutation = useMutation({
    mutationFn: (vars?: { id: string; type: 'ADJUST_IN' | 'ADJUST_OUT'; quantity: number; note?: string }) => {
      const targetId = vars?.id || adjustProduct!._id;
      const body = vars
        ? { type: vars.type, quantity: vars.quantity, note: vars.note || 'Quick shelf count' }
        : { type: adjustForm.type, quantity: Number(adjustForm.quantity) || 1, note: adjustForm.note };
      return api.post(`/products/${targetId}/adjust`, body);
    },
    onMutate: async (vars) => {
      const targetId = vars?.id || adjustProduct?._id;
      if (!targetId) return {};
      const delta =
        (vars ? vars.type : adjustForm.type) === 'ADJUST_IN'
          ? vars
            ? vars.quantity
            : Number(adjustForm.quantity) || 1
          : -(vars ? vars.quantity : Number(adjustForm.quantity) || 1);

      await queryClient.cancelQueries({ queryKey: inventoryQueryKey });
      const previous = queryClient.getQueryData<typeof data>(inventoryQueryKey);
      if (previous) {
        queryClient.setQueryData(inventoryQueryKey, {
          ...previous,
          products: previous.products.map((p) =>
            p._id === targetId ? { ...p, stock: Math.max(0, p.stock + delta) } : p
          )
        });
      }
      return { previous };
    },
    onError: (err: any, _vars, ctx: any) => {
      if (ctx?.previous) {
        queryClient.setQueryData(inventoryQueryKey, ctx.previous);
      }
      setErrorMsg(err.message);
    },
    onSuccess: () => {
      setErrorMsg(null);
      setAdjustProduct(null);
    },
    onSettled: () => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ['product-movements'] });
    }
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/products/${id}`),
    onSuccess: () => {
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err: any) => {
      setDeleteTarget(null);
      setErrorMsg(err.message);
    }
  });

  const openAdd = () => {
    setErrorMsg(null);
    setLookupBanner(null);
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
  };

  const openEdit = (p: Product) => {
    setErrorMsg(null);
    setLookupBanner(null);
    setEditing(p);
    setForm({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode || '',
      category: p.category,
      unit: p.unit,
      costPrice: p.costPrice,
      sellingPrice: p.sellingPrice,
      mrp: p.mrp,
      gstRate: p.gstRate,
      stock: p.stock,
      minStock: p.minStock
    });
    setFormOpen(true);
  };

  const handleBarcodeLookup = async (code: string) => {
    setErrorMsg(null);
    setIsLookingUp(true);
    try {
      const res = await api.get(`/products/lookup-external/${encodeURIComponent(code)}`);
      const info = res.data;
      if (info.foundInShop && info.product) {
        const p: Product = info.product;
        setEditing(p);
        setForm({
          name: p.name,
          sku: p.sku,
          barcode: p.barcode || code,
          category: p.category,
          unit: p.unit,
          costPrice: p.costPrice,
          sellingPrice: p.sellingPrice,
          mrp: p.mrp,
          gstRate: p.gstRate,
          stock: p.stock,
          minStock: p.minStock
        });
        setLookupBanner('Already in your shop catalog — edit stock or details below');
      } else {
        setEditing(null);
        setForm({
          name: info.suggestion.name || '',
          sku: info.suggestion.sku || '',
          barcode: info.suggestion.barcode || code,
          category: info.suggestion.category || PRODUCT_CATEGORIES[0],
          unit: info.suggestion.unit || 'pcs',
          costPrice: info.suggestion.costPrice || 0,
          sellingPrice: info.suggestion.sellingPrice || 0,
          mrp: info.suggestion.mrp || 0,
          gstRate: info.suggestion.gstRate ?? 5,
          stock: info.suggestion.stock || 10,
          minStock: info.suggestion.minStock || 5
        });
        setLookupBanner(info.sourceLabel || 'Product details auto-filled from barcode');
      }
      setFormOpen(true);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not look up barcode');
    } finally {
      setIsLookingUp(false);
    }
  };

  const products = data?.products || [];
  const lowTotal = (data?.lowStockCount ?? 0) + (data?.outOfStockCount ?? 0);

  return (
    <div className="space-y-5">
      {/* Header + Main Tab Switcher */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={`${isPhoneUI ? 'text-2xl' : 'text-[28px]'} leading-[1.15] font-medium text-ink-primary`}>
            {t('inv.title')}
          </h1>
          <p className="text-sm text-ink-secondary mt-1">{t('inv.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex p-1 rounded-lg bg-khata-raised border border-khata-rule">
            <button
              type="button"
              onClick={() => setSearchParams({})}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                activeTab === 'catalog'
                  ? 'bg-khata-card text-ink-primary shadow-khata'
                  : 'text-ink-secondary'
              }`}
            >
              {t('inv.filterAll')}
            </button>
            <button
              type="button"
              onClick={() => setSearchParams({ tab: 'reorder' })}
              className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                activeTab === 'reorder'
                  ? 'bg-khata-card text-ink-primary shadow-khata'
                  : 'text-ink-secondary'
              }`}
            >
              <span>{t('reorder.tab')}</span>
              {lowTotal > 0 && (
                <span className="font-mono text-[11px] bg-vermilion-soft text-vermilion px-1.5 rounded">
                  {lowTotal}
                </span>
              )}
            </button>
          </div>

          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                disabled={isLookingUp}
                className="btn-secondary h-9 px-3.5 text-xs"
              >
                <ScanBarcode className="w-4 h-4 text-ochre" strokeWidth={1.5} />
                <span>{isLookingUp ? t('scan.lookingUp') : t('inv.scanToAdd')}</span>
              </button>

              <button type="button" onClick={openAdd} className="btn-primary h-9 px-3.5 text-xs">
                <Plus className="w-4 h-4" strokeWidth={1.75} />
                <span>{t('inv.addProduct')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 rounded-xl bg-vermilion-soft border border-vermilion/20 text-vermilion text-sm flex flex-wrap items-center justify-between gap-2">
          <span>{errorMsg}</span>
          {errorMsg.toLowerCase().includes('upgrade') && (
            <Link to="/plans" className="underline font-medium">
              {t('nav.plans')}
            </Link>
          )}
        </div>
      )}

      {activeTab === 'reorder' ? (
        /* =============================================================
           SMART REORDER COPILOT + WHATSAPP SUPPLIER POs + DEAD STOCK
           ============================================================= */
        <div className="space-y-6">
          {reorderError ? (
            <ErrorBanner message="Could not compute reorder recommendations" onRetry={() => refetchReorder()} />
          ) : reorderLoading || !reorderData ? (
            <CardListSkeleton count={3} />
          ) : (
            <>
              {/* Grouped Supplier Purchase Order Cards */}
              <div className="space-y-4">
                {reorderData.supplierGroups.length === 0 ? (
                  <div className="khata-card p-8 text-center text-sm text-ink-muted">
                    Every shelf item has healthy stock coverage right now
                  </div>
                ) : (
                  reorderData.supplierGroups.map((group) => (
                    <div key={group.supplierId} className="khata-card overflow-hidden">
                      <div className="px-5 py-4 border-b border-khata-rule bg-khata-raised/40 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="text-base font-medium text-ink-primary">
                            {group.supplierName}
                          </div>
                          <div className="text-xs font-mono text-ink-muted mt-0.5">
                            {group.supplierMobile || 'No phone saved'} · Est. order{' '}
                            <span className="text-ink-primary font-medium">
                              {formatINR(group.estimatedTotal)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await navigator.clipboard.writeText(group.whatsappMessage);
                              setCopiedSupId(group.supplierId);
                              setTimeout(() => setCopiedSupId(null), 2000);
                            }}
                            className="btn-secondary h-9 px-3 text-xs"
                          >
                            {copiedSupId === group.supplierId ? (
                              <Check className="w-3.5 h-3.5 text-forest" strokeWidth={1.5} />
                            ) : (
                              <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                            )}
                            <span>{copiedSupId === group.supplierId ? t('udhaar.copied') : 'Copy'}</span>
                          </button>
                          <a
                            href={group.whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-primary h-9 px-3.5 text-xs bg-forest hover:bg-[#166534]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>{t('reorder.sendPo')}</span>
                          </a>
                        </div>
                      </div>

                      <div className="divide-y divide-khata-rule">
                        {group.items.map((item) => (
                          <div
                            key={item.productId}
                            className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-ink-primary">{item.productName}</div>
                              <div className="text-xs font-mono text-ink-muted mt-0.5">
                                Stock {item.currentStock} {item.unit} (Min {item.minStock})
                                {item.avgDailySales > 0 ? ` · ${item.avgDailySales}/day` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <span
                                className={`px-2 py-0.5 rounded text-xs font-mono ${
                                  item.currentStock === 0
                                    ? 'bg-vermilion-soft text-vermilion'
                                    : 'bg-ochre-soft text-ochre-dark'
                                }`}
                              >
                                {item.currentStock === 0
                                  ? t('bill.outBadge')
                                  : item.daysLeft !== null
                                    ? `${t('reorder.runsOutIn')} ${item.daysLeft} ${t('reorder.days')}`
                                    : t('inv.filterLow')}
                              </span>
                              <div className="text-right font-mono">
                                <div className="text-sm font-medium text-ink-primary">
                                  Order {item.suggestedQty} {item.unit}
                                </div>
                                <div className="text-xs text-ink-muted">
                                  {formatINR(item.estimatedCost)}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Dead / Slow-Moving Stock Panel */}
              {reorderData.deadStock.length > 0 && (
                <div className="khata-card overflow-hidden">
                  <div className="px-5 py-4 border-b border-khata-rule flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-medium text-ink-primary">
                        {t('reorder.deadStock')}
                      </h2>
                      <p className="text-xs text-ink-muted mt-0.5">{t('reorder.deadStockHint')}</p>
                    </div>
                    <span className="font-mono text-sm font-medium text-ochre-dark">
                      {formatINR(reorderData.totalDeadStockValue)} tied up
                    </span>
                  </div>
                  <div className="divide-y divide-khata-rule">
                    {reorderData.deadStock.map((d) => (
                      <div
                        key={d.productId}
                        className="px-5 py-3 flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="text-ink-primary truncate">{d.productName}</div>
                          <div className="text-xs font-mono text-ink-muted">
                            {d.stock} {d.unit} · {d.daysSinceLastSale}+ days idle
                          </div>
                        </div>
                        <span className="font-mono text-sm text-ink-primary shrink-0">
                          {formatINR(d.stockValue)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* =============================================================
           INVENTORY CATALOG (Phone Shelf-Walk Cards vs PC Ledger Table)
           ============================================================= */
        <>
          <div className="khata-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 rounded-lg bg-khata-raised border border-khata-rule">
              {[
                { id: 'all', label: `${t('inv.filterAll')} (${data?.totalCount ?? 0})` },
                { id: 'low', label: `${t('inv.filterLow')} (${lowTotal})` },
                { id: 'out', label: `${t('inv.filterOut')} (${data?.outOfStockCount ?? 0})` }
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSearchParams(f.id === 'all' ? {} : { filter: f.id })}
                  className={`h-8 px-2.5 rounded-md text-xs font-medium transition-colors ${
                    stockFilter === f.id
                      ? 'bg-khata-card text-ink-primary shadow-khata'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
              {!isPhoneUI && (
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="khata-select h-9 text-xs"
                >
                  <option value="All">{t('common.all')}</option>
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
              <div className={`relative ${isPhoneUI ? 'w-full' : 'w-full sm:w-64'}`}>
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
          </div>

          {isError ? (
            <ErrorBanner
              message={(error as Error)?.message || 'Could not load inventory'}
              onRetry={() => refetch()}
            />
          ) : isPhoneUI ? (
            /* PHONE UI: Shelf-Walk Quick Stock Stepper Cards */
            <div className="space-y-3">
              {isLoading ? (
                <CardListSkeleton count={4} />
              ) : products.length === 0 ? (
                <div className="khata-card">
                  <EmptyState
                    title="No inventory items found"
                    description={
                      debouncedSearch || stockFilter !== 'all'
                        ? 'Adjust your search or stock filter to see more items.'
                        : 'Add your first product or scan an Indian 890 barcode to begin.'
                    }
                    actionLabel={canManage ? t('inv.addProduct') : undefined}
                    onAction={canManage ? openAdd : undefined}
                  />
                </div>
              ) : (
                products.map((p) => {
                  const isOut = p.stock === 0;
                  const isLow = p.stock > 0 && p.stock <= p.minStock;
                  return (
                    <div key={p._id} className="khata-card p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-ink-primary">{p.name}</div>
                          <div className="text-xs font-mono text-ink-muted mt-0.5">
                            {formatINR(p.sellingPrice)} / {p.unit} · GST {p.gstRate}%
                          </div>
                        </div>
                        <span
                          className={`shrink-0 px-2.5 py-0.5 rounded-md font-mono text-xs ${
                            isOut
                              ? 'bg-vermilion-soft text-vermilion'
                              : isLow
                                ? 'bg-ochre-soft text-ochre-dark'
                                : 'bg-forest-soft text-forest'
                          }`}
                        >
                          {p.stock} {p.unit}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-khata-rule">
                        <div className="flex items-center gap-1.5">
                          {canManage && (
                            <>
                              <button
                                type="button"
                                disabled={p.stock <= 0 || adjustMutation.isPending}
                                onClick={() =>
                                  adjustMutation.mutate({ id: p._id, type: 'ADJUST_OUT', quantity: 1 })
                                }
                                className="btn-secondary h-9 px-3 font-mono text-xs"
                              >
                                -1
                              </button>
                              <button
                                type="button"
                                disabled={adjustMutation.isPending}
                                onClick={() =>
                                  adjustMutation.mutate({ id: p._id, type: 'ADJUST_IN', quantity: 1 })
                                }
                                className="btn-secondary h-9 px-3 font-mono text-xs"
                              >
                                +1
                              </button>
                              <button
                                type="button"
                                disabled={adjustMutation.isPending}
                                onClick={() =>
                                  adjustMutation.mutate({ id: p._id, type: 'ADJUST_IN', quantity: 5 })
                                }
                                className="btn-primary h-9 px-3 font-mono text-xs"
                              >
                                +5
                              </button>
                            </>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setHistoryProduct(p)}
                            aria-label={t('inv.history')}
                            className="btn-ghost h-9 px-2"
                          >
                            <History className="w-4 h-4" strokeWidth={1.5} />
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              aria-label={t('common.edit')}
                              className="btn-ghost h-9 px-2"
                            >
                              <Pencil className="w-4 h-4" strokeWidth={1.5} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div className="khata-card overflow-hidden">
                <PaginationBar pagination={data?.pagination} onPageChange={setPage} />
              </div>
            </div>
          ) : isLoading ? (
            <TableSkeleton rows={6} />
          ) : (
            /* PC UI: High-Density Inventory Ledger Table */
            <div className="khata-card overflow-hidden">
              {products.length === 0 ? (
                <EmptyState
                  title="No products match this view"
                  description={
                    debouncedSearch || stockFilter !== 'all' || category !== 'All'
                      ? 'Clear your search or category filter to view the full shelf catalog.'
                      : 'Add your first product or scan a barcode to start tracking shelf stock.'
                  }
                  actionLabel={
                    debouncedSearch || stockFilter !== 'all' || category !== 'All'
                      ? 'Reset filters'
                      : canManage
                        ? t('inv.addProduct')
                        : undefined
                  }
                  onAction={() => {
                    if (debouncedSearch || stockFilter !== 'all' || category !== 'All') {
                      setSearch('');
                      setCategory('All');
                      setSearchParams({});
                    } else if (canManage) {
                      openAdd();
                    }
                  }}
                />
              ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-khata-rule bg-khata-raised/50 text-xs text-ink-secondary">
                      <th className="py-3 px-5 font-medium">{t('inv.colProduct')}</th>
                      <th className="py-3 px-4 font-medium">{t('inv.colPrice')}</th>
                      <th className="py-3 px-4 font-medium text-right">{t('inv.colGst')}</th>
                      <th className="py-3 px-4 font-medium text-right">{t('inv.colStock')}</th>
                      <th className="py-3 px-5 font-medium text-right">{t('common.actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-khata-rule">
                    {products.map((p) => {
                      const isOut = p.stock === 0;
                      const isLow = p.stock > 0 && p.stock <= p.minStock;
                      return (
                        <tr key={p._id} className="hover:bg-khata-raised/35 transition-colors">
                          <td className="py-3.5 px-5">
                            <div className="font-medium text-ink-primary">{p.name}</div>
                            <div className="text-xs text-ink-muted font-mono mt-0.5">
                              {p.sku}
                              {p.barcode ? ` · ${p.barcode}` : ''} · {p.category}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 num text-xs">
                            <span className="text-ink-muted">{formatINR(p.costPrice)}</span>
                            <span className="mx-1.5 text-ink-muted">/</span>
                            <span className="text-sm font-medium text-ink-primary">
                              {formatINR(p.sellingPrice)}
                            </span>
                            <span className="mx-1.5 text-ink-muted">/</span>
                            <span className="text-ink-secondary">{formatINR(p.mrp)}</span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-xs text-ink-secondary">
                            {p.gstRate}%
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <span
                              className={`inline-flex px-2.5 py-0.5 rounded-md font-mono text-xs ${
                                isOut
                                  ? 'bg-vermilion-soft text-vermilion'
                                  : isLow
                                    ? 'bg-ochre-soft text-ochre-dark'
                                    : 'bg-forest-soft text-forest'
                              }`}
                            >
                              {p.stock} {p.unit}
                            </span>
                            <div className="text-[11px] font-mono text-ink-muted mt-0.5">
                              Min {p.minStock}
                            </div>
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <div className="inline-flex items-center gap-1">
                              {canManage && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAdjustProduct(p);
                                    setAdjustForm({ type: 'ADJUST_IN', quantity: 10, note: '' });
                                  }}
                                  className="btn-secondary h-8 px-2.5 text-xs"
                                >
                                  <ArrowUpDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                                  <span>{t('inv.adjust')}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setHistoryProduct(p)}
                                className="btn-ghost h-8 px-2"
                                title={t('inv.history')}
                              >
                                <History className="w-4 h-4" strokeWidth={1.5} />
                              </button>
                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEdit(p)}
                                    className="btn-ghost h-8 px-2"
                                    title={t('common.edit')}
                                  >
                                    <Pencil className="w-4 h-4" strokeWidth={1.5} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(p)}
                                    className="btn-ghost h-8 px-2 text-ink-muted hover:text-vermilion"
                                    title={t('common.delete')}
                                  >
                                    <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}
              <PaginationBar pagination={data?.pagination} onPageChange={setPage} />
            </div>
          )}
        </>
      )}

      {/* Add / Edit Product Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `${t('common.edit')} — ${editing.name}` : t('inv.addProduct')}
        maxWidth="max-w-xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          {lookupBanner && (
            <div className="px-3.5 py-2.5 rounded-lg bg-ochre-soft/70 border border-ochre/25 text-ochre-dark text-xs font-medium">
              {lookupBanner}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs text-ink-secondary mb-1">Product name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="khata-input"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">SKU code</label>
              <input
                type="text"
                required
                value={form.sku}
                onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                className="khata-input font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Barcode (optional)</label>
              <input
                type="text"
                value={form.barcode}
                onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
                className="khata-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Category</label>
              <select
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                className="khata-select w-full"
              >
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Unit</label>
              <select
                value={form.unit}
                onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                className="khata-select w-full"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Cost price (₹)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={form.costPrice}
                onChange={(e) => setForm((f) => ({ ...f, costPrice: Number(e.target.value) }))}
                className="khata-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Selling price (₹)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={form.sellingPrice}
                onChange={(e) => setForm((f) => ({ ...f, sellingPrice: Number(e.target.value) }))}
                className="khata-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">MRP (₹)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={form.mrp}
                onChange={(e) => setForm((f) => ({ ...f, mrp: Number(e.target.value) }))}
                className="khata-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">GST slab (%)</label>
              <select
                value={form.gstRate}
                onChange={(e) => setForm((f) => ({ ...f, gstRate: Number(e.target.value) }))}
                className="khata-select w-full font-mono"
              >
                {GST_SLABS.map((g) => (
                  <option key={g} value={g}>
                    {g}%
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Opening / current stock</label>
              <input
                type="number"
                min={0}
                required
                value={form.stock}
                onChange={(e) => setForm((f) => ({ ...f, stock: Number(e.target.value) }))}
                className="khata-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Low-stock alert threshold</label>
              <input
                type="number"
                min={0}
                required
                value={form.minStock}
                onChange={(e) => setForm((f) => ({ ...f, minStock: Number(e.target.value) }))}
                className="khata-input font-mono"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-khata-rule">
            <button type="button" onClick={() => setFormOpen(false)} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={saveMutation.isPending} className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal
        open={!!adjustProduct}
        onClose={() => setAdjustProduct(null)}
        title={t('inv.adjustTitle')}
        subtitle={
          adjustProduct
            ? `${adjustProduct.name} — Current stock: ${adjustProduct.stock} ${adjustProduct.unit}`
            : ''
        }
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            adjustMutation.mutate(undefined);
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setAdjustForm((a) => ({ ...a, type: 'ADJUST_IN' }))}
              className={`h-10 rounded-lg text-sm font-medium border transition-colors ${
                adjustForm.type === 'ADJUST_IN'
                  ? 'bg-forest text-white border-forest'
                  : 'bg-khata-raised border-khata-rule text-ink-secondary'
              }`}
            >
              {t('inv.stockIn')}
            </button>
            <button
              type="button"
              onClick={() => setAdjustForm((a) => ({ ...a, type: 'ADJUST_OUT' }))}
              className={`h-10 rounded-lg text-sm font-medium border transition-colors ${
                adjustForm.type === 'ADJUST_OUT'
                  ? 'bg-vermilion text-white border-vermilion'
                  : 'bg-khata-raised border-khata-rule text-ink-secondary'
              }`}
            >
              {t('inv.stockOut')}
            </button>
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('inv.qty')}</label>
            <input
              type="number"
              min={1}
              required
              value={adjustForm.quantity}
              onChange={(e) => setAdjustForm((a) => ({ ...a, quantity: Number(e.target.value) }))}
              className="khata-input font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">{t('common.note')}</label>
            <input
              type="text"
              value={adjustForm.note}
              onChange={(e) => setAdjustForm((a) => ({ ...a, note: e.target.value }))}
              placeholder="Damaged pack, physical count, local restock"
              className="khata-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAdjustProduct(null)} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={adjustMutation.isPending} className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Stock Movement Ledger Modal */}
      <Modal
        open={!!historyProduct}
        onClose={() => setHistoryProduct(null)}
        title={t('inv.movementsTitle')}
        subtitle={historyProduct ? `${historyProduct.name} (${historyProduct.sku})` : ''}
        maxWidth="max-w-xl"
      >
        <div className="divide-y divide-khata-rule">
          {(movements || []).map((m) => (
            <div key={m._id} className="py-3 flex items-center justify-between gap-4 text-sm">
              <div>
                <div className="font-medium text-ink-primary">{m.type.replace('_', ' ')}</div>
                <div className="text-xs text-ink-muted">
                  {m.note || m.reference} · {formatDateTime(m.createdAt)}
                </div>
              </div>
              <div className="text-right font-mono">
                <div className={m.qtyDelta >= 0 ? 'text-forest' : 'text-vermilion'}>
                  {m.qtyDelta >= 0 ? `+${m.qtyDelta}` : m.qtyDelta}
                </div>
                <div className="text-xs text-ink-muted">Bal {m.stockAfter}</div>
              </div>
            </div>
          ))}
          {(movements || []).length === 0 && (
            <div className="py-8 text-center text-sm text-ink-muted">{t('common.empty')}</div>
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        title="Remove product from catalog"
        description={
          deleteTarget
            ? `Archive "${deleteTarget.name}" (${deleteTarget.sku}) from active shelf catalog? Past invoices remain preserved.`
            : ''
        }
        confirmLabel={t('common.delete')}
        destructive
        isLoading={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget._id)}
        onCancel={() => setDeleteTarget(null)}
      />

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeLookup}
        quickSamples={INDIAN_AUTOFILL_SAMPLES}
      />
    </div>
  );
};
