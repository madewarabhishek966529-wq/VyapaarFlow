import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Search, ArrowUpDown, History, Pencil, Trash2 } from 'lucide-react';
import {
  GST_SLABS,
  PRODUCT_CATEGORIES,
  UNITS,
  type Product,
  type StockMovement
} from '@vyapaarflow/shared';
import { api } from '../lib/api';
import { formatDateTime, formatINR } from '../lib/format';
import { useLanguage } from '../i18n/LanguageContext';
import { Modal } from '../components/Modal';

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
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const stockFilter = (searchParams.get('filter') as 'all' | 'low' | 'out') || 'all';
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(emptyForm);

  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjustForm, setAdjustForm] = useState({
    type: 'ADJUST_IN' as 'ADJUST_IN' | 'ADJUST_OUT',
    quantity: 5,
    note: ''
  });

  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['products-inventory', search, category, stockFilter],
    queryFn: async () => {
      const res = await api.get(
        `/products?search=${encodeURIComponent(search)}&category=${encodeURIComponent(
          category
        )}&stockFilter=${stockFilter}`
      );
      return res.data as {
        products: Product[];
        totalCount: number;
        lowStockCount: number;
        outOfStockCount: number;
      };
    }
  });

  const { data: movements } = useQuery({
    queryKey: ['product-movements', historyProduct?._id],
    queryFn: async () => {
      const res = await api.get(`/products/${historyProduct?._id}/movements`);
      return res.data as StockMovement[];
    },
    enabled: !!historyProduct
  });

  const invalidateAll = () => {
    ['products-inventory', 'products-catalog', 'products-alerts', 'analytics-overview', 'store-profile'].forEach(
      (key) => queryClient.invalidateQueries({ queryKey: [key] })
    );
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

  const adjustMutation = useMutation({
    mutationFn: () =>
      api.post(`/products/${adjustProduct!._id}/adjust`, {
        type: adjustForm.type,
        quantity: Number(adjustForm.quantity) || 1,
        note: adjustForm.note
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setAdjustProduct(null);
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ['product-movements'] });
    },
    onError: (err: any) => setErrorMsg(err.message)
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/products/${id}`),
    onSuccess: invalidateAll,
    onError: (err: any) => setErrorMsg(err.message)
  });

  const openAdd = () => {
    setErrorMsg(null);
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
  };

  const openEdit = (p: Product) => {
    setErrorMsg(null);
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

  const products = data?.products || [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-[1.15] font-medium text-ink-primary">
            {t('inv.title')}
          </h1>
          <p className="text-sm text-ink-secondary mt-1">{t('inv.subtitle')}</p>
        </div>
        <button type="button" onClick={openAdd} className="btn-primary">
          <Plus className="w-4 h-4" strokeWidth={1.75} />
          <span>{t('inv.addProduct')}</span>
        </button>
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

      {/* Filter Bar */}
      <div className="khata-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-lg bg-khata-raised border border-khata-rule">
          {[
            { id: 'all', label: `${t('inv.filterAll')} (${data?.totalCount ?? 0})` },
            { id: 'low', label: `${t('inv.filterLow')} (${(data?.lowStockCount ?? 0) + (data?.outOfStockCount ?? 0)})` },
            { id: 'out', label: `${t('inv.filterOut')} (${data?.outOfStockCount ?? 0})` }
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSearchParams(f.id === 'all' ? {} : { filter: f.id })}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                stockFilter === f.id
                  ? 'bg-khata-card text-ink-primary shadow-khata'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 flex-1 justify-end">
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
          <div className="relative w-full sm:w-64">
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

      {/* Product Table */}
      <div className="khata-card overflow-hidden">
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
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-ink-muted">
                    {t('common.loading')}
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-ink-muted">
                    {t('common.empty')}
                  </td>
                </tr>
              ) : (
                products.map((p) => {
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
                          <button
                            type="button"
                            onClick={() => setHistoryProduct(p)}
                            className="btn-ghost h-8 px-2"
                            title={t('inv.history')}
                          >
                            <History className="w-4 h-4" strokeWidth={1.5} />
                          </button>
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
                            onClick={() => {
                              if (window.confirm(`Remove ${p.name} from catalog?`)) {
                                deleteMutation.mutate(p._id);
                              }
                            }}
                            className="btn-ghost h-8 px-2 text-ink-muted hover:text-vermilion"
                            title={t('common.delete')}
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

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
            adjustMutation.mutate();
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
    </div>
  );
};
