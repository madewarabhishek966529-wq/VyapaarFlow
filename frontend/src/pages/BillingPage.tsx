import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import {
  Search,
  ScanBarcode,
  Plus,
  Minus,
  Trash2,
  UserPlus,
  ReceiptText,
  RotateCcw,
  Mic,
  PauseCircle,
  RefreshCw,
  ShoppingBag,
  QrCode,
  X
} from 'lucide-react';
import {
  calculateBillTotals,
  GST_SLABS,
  PRODUCT_CATEGORIES,
  UNITS,
  type Customer,
  type PaginationMeta,
  type PaymentMode,
  type Product,
  type Sale,
  type SplitPaidMethod,
  type StoreProfile
} from '@vyapaarflow/shared';
import { api } from '../lib/api';
import { formatDateTime, formatINR } from '../lib/format';
import { useLanguage } from '../i18n/LanguageContext';
import { useStore } from '../context/StoreContext';
import { useDevice } from '../context/DeviceContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import {
  BarcodeScannerModal,
  INDIAN_AUTOFILL_SAMPLES
} from '../components/BarcodeScannerModal';
import { ReceiptModal } from '../components/ReceiptModal';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import { PaginationBar } from '../components/PaginationBar';
import { EmptyState } from '../components/EmptyState';
import { CardListSkeleton, ErrorBanner, TableSkeleton } from '../components/Skeletons';

function nextCheckoutKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `vf-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface CartRow {
  product: Product;
  quantity: number;
  discountPercent: number;
}

interface ParkedBill {
  id: string;
  label: string;
  cart: CartRow[];
  customerId: string;
  billDiscountPercent: number;
  paymentMode: PaymentMode;
  total: number;
}

export const BillingPage: React.FC = () => {
  const { t } = useLanguage();
  const { store, canManage } = useStore();
  const {
    isPhoneUI,
    isSimulatedPhone,
    openVoiceModal,
    pendingVoiceResult,
    clearPendingVoiceResult
  } = useDevice();
  const queryClient = useQueryClient();
  const searchRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<'pos' | 'history'>('pos');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [historySearch, setHistorySearch] = useState('');
  const debouncedHistorySearch = useDebouncedValue(historySearch, 300);
  const [historyPage, setHistoryPage] = useState(1);

  const [cart, setCart] = useState<CartRow[]>([]);
  const [checkoutKey, setCheckoutKey] = useState<string>(() => nextCheckoutKey());
  const [parkedBills, setParkedBills] = useState<ParkedBill[]>(() => {
    try {
      const saved = localStorage.getItem('vf_parked_bills');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [billDiscountPercent, setBillDiscountPercent] = useState(0);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CASH');
  const [splitPaidMethod, setSplitPaidMethod] = useState<SplitPaidMethod>('CASH');
  const [cashReceived, setCashReceived] = useState('');
  const [splitPaidAmount, setSplitPaidAmount] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [returnTargetSale, setReturnTargetSale] = useState<Sale | null>(null);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [newCust, setNewCust] = useState({ name: '', mobile: '', address: '' });
  const [mobileCartSheetOpen, setMobileCartSheetOpen] = useState(false);
  const [fullScreenQrOpen, setFullScreenQrOpen] = useState(false);
  const [scannedNewProduct, setScannedNewProduct] = useState<{
    sourceLabel: string;
    name: string;
    sku: string;
    barcode: string;
    category: string;
    unit: string;
    costPrice: number;
    sellingPrice: number;
    mrp: number;
    gstRate: number;
    stock: number;
    minStock: number;
  } | null>(null);

  const [receiptState, setReceiptState] = useState<{
    open: boolean;
    sale: Sale | null;
    store: StoreProfile | null;
    receiptText: string;
    upiLink: string;
  }>({ open: false, sale: null, store: null, receiptText: '', upiLink: '' });

  useEffect(() => {
    localStorage.setItem('vf_parked_bills', JSON.stringify(parkedBills));
  }, [parkedBills]);

  useEffect(() => {
    if (tab === 'pos' && !isPhoneUI) searchRef.current?.focus();
  }, [tab, isPhoneUI]);

  useEffect(() => {
    setHistoryPage(1);
  }, [debouncedHistorySearch]);

  const { data: prodData, isLoading: prodLoading, isError: prodError, refetch: refetchProds } = useQuery({
    queryKey: ['products-catalog'],
    queryFn: async ({ signal }) => {
      const res = await api.get('/products?limit=200', { signal });
      return res.data.products as Product[];
    }
  });

  const { data: customers } = useQuery({
    queryKey: ['customers-list'],
    queryFn: async ({ signal }) => {
      const res = await api.get('/customers?limit=200', { signal });
      return res.data as Customer[];
    }
  });

  const { data: lastCustomerBill } = useQuery({
    queryKey: ['customer-last-bill', customerId],
    queryFn: async ({ signal }) => {
      const res = await api.get(`/sales/customer/${customerId}/last`, { signal });
      return res.data as Sale | null;
    },
    enabled: !!customerId
  });

  const {
    data: salesHistoryRes,
    isLoading: historyLoading,
    isError: historyError,
    refetch: refetchHistory
  } = useQuery({
    queryKey: ['sales-history', debouncedHistorySearch, historyPage],
    queryFn: async ({ signal }) => {
      const res = await api.get<{
        success: boolean;
        data: Sale[];
        pagination?: PaginationMeta;
      }>(
        `/sales?search=${encodeURIComponent(debouncedHistorySearch)}&page=${historyPage}&limit=25`,
        { signal }
      );
      return res;
    },
    enabled: tab === 'history'
  });

  const salesHistory = salesHistoryRes?.data;

  const products = prodData || [];
  const categories = useMemo(
    () => ['All', ...Array.from(new Set(products.map((p) => p.category)))],
    [products]
  );

  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== 'All' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [products, category, search]);

  const calculated = useMemo(
    () =>
      calculateBillTotals(
        cart.map((row) => ({
          productId: row.product._id,
          productName: row.product.name,
          sku: row.product.sku,
          unit: row.product.unit,
          quantity: row.quantity,
          costPrice: row.product.costPrice,
          unitPrice: row.product.sellingPrice,
          mrp: row.product.mrp,
          discountPercent: row.discountPercent,
          gstRate: row.product.gstRate
        })),
        billDiscountPercent
      ),
    [cart, billDiscountPercent]
  );

  // Merge voice-parsed items directly into cart when Bol-ke Bill finishes
  useEffect(() => {
    if (!pendingVoiceResult) return;
    setTab('pos');
    setCart((prev) => {
      const next = [...prev];
      for (const line of pendingVoiceResult.items) {
        if (line.product.stock <= 0) continue;
        const clampedQty = Math.min(line.quantity, line.product.stock);
        const idx = next.findIndex((r) => r.product._id === line.product._id);
        if (idx >= 0) {
          next[idx] = {
            ...next[idx],
            quantity: Math.min(line.product.stock, next[idx].quantity + clampedQty)
          };
        } else {
          next.push({ product: line.product, quantity: clampedQty, discountPercent: 0 });
        }
      }
      return next;
    });
    setCheckoutKey(nextCheckoutKey());
    if (pendingVoiceResult.detectedCustomer) {
      setCustomerId(pendingVoiceResult.detectedCustomer._id);
    }
    if (pendingVoiceResult.detectedPaymentMode) {
      setPaymentMode(pendingVoiceResult.detectedPaymentMode);
    }
    if (isPhoneUI) {
      setMobileCartSheetOpen(true);
    }
    clearPendingVoiceResult();
  }, [pendingVoiceResult, clearPendingVoiceResult, isPhoneUI]);

  const parkCurrentBill = useCallback(() => {
    if (cart.length === 0) return;
    const custName = customers?.find((c) => c._id === customerId)?.name || `Bill #${parkedBills.length + 1}`;
    const parked: ParkedBill = {
      id: String(Date.now()),
      label: custName,
      cart,
      customerId,
      billDiscountPercent,
      paymentMode,
      total: calculated.grandTotal
    };
    setParkedBills((prev) => [parked, ...prev].slice(0, 6));
    setCart([]);
    setCheckoutKey(nextCheckoutKey());
    setCustomerId('');
    setBillDiscountPercent(0);
    setCashReceived('');
    setSplitPaidAmount('');
    setMobileCartSheetOpen(false);
  }, [cart, customers, customerId, parkedBills.length, billDiscountPercent, paymentMode, calculated.grandTotal]);

  const resumeParkedBill = (parked: ParkedBill) => {
    if (cart.length > 0) {
      parkCurrentBill();
    }
    setCart(parked.cart);
    setCheckoutKey(nextCheckoutKey());
    setCustomerId(parked.customerId);
    setBillDiscountPercent(parked.billDiscountPercent);
    setPaymentMode(parked.paymentMode);
    setParkedBills((prev) => prev.filter((b) => b.id !== parked.id));
    if (isPhoneUI) setMobileCartSheetOpen(true);
  };

  // F4 hotkey on PC to park active bill (ignored inside text inputs or modals)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F4' || cart.length === 0) return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      parkCurrentBill();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cart.length, parkCurrentBill]);

  const handleRepeatLastBill = () => {
    if (!lastCustomerBill) {
      setFeedback(t('hold.noLastBill'));
      return;
    }
    const prodMap = new Map(products.map((p) => [p._id, p]));
    const loaded: CartRow[] = [];
    for (const item of lastCustomerBill.items) {
      const liveProd = prodMap.get(item.productId);
      if (liveProd && liveProd.stock > 0) {
        loaded.push({
          product: liveProd,
          quantity: Math.min(item.quantity, liveProd.stock),
          discountPercent: item.discountPercent || 0
        });
      }
    }
    if (loaded.length === 0) {
      setFeedback('Items from the previous bill are currently out of stock');
      return;
    }
    setCart(loaded);
    setCheckoutKey(nextCheckoutKey());
    setFeedback(null);
  };

  const addProductToCart = (product: Product) => {
    setFeedback(null);
    if (product.stock <= 0) {
      setFeedback(`${product.name} is out of stock`);
      return;
    }
    setCheckoutKey(nextCheckoutKey());
    setCart((prev) => {
      const existing = prev.find((r) => r.product._id === product._id);
      if (existing) {
        if (existing.quantity >= product.stock) {
          setFeedback(`Only ${product.stock} ${product.unit} available for ${product.name}`);
          return prev;
        }
        return prev.map((r) =>
          r.product._id === product._id ? { ...r, quantity: r.quantity + 1 } : r
        );
      }
      return [...prev, { product, quantity: 1, discountPercent: 0 }];
    });
  };

  const updateQty = (productId: string, delta: number) => {
    setFeedback(null);
    setCheckoutKey(nextCheckoutKey());
    setCart((prev) =>
      prev
        .map((row) => {
          if (row.product._id !== productId) return row;
          const next = Math.round((row.quantity + delta) * 100) / 100;
          if (next > row.product.stock) {
            setFeedback(`Max shelf stock reached (${row.product.stock} ${row.product.unit})`);
            return row;
          }
          return { ...row, quantity: next };
        })
        .filter((row) => row.quantity > 0)
    );
  };

  const createScannedProductMutation = useMutation({
    mutationFn: async () => {
      if (!scannedNewProduct) throw new Error('No product details');
      const sell = Number(scannedNewProduct.sellingPrice) || 0;
      const res = await api.post<{ success: boolean; data: Product }>('/products', {
        name: scannedNewProduct.name.trim(),
        sku: scannedNewProduct.sku.trim().toUpperCase(),
        barcode: scannedNewProduct.barcode.trim(),
        category: scannedNewProduct.category,
        unit: scannedNewProduct.unit,
        costPrice: Number(scannedNewProduct.costPrice) || Math.round(sell * 0.85),
        sellingPrice: sell,
        mrp: Number(scannedNewProduct.mrp) || sell,
        gstRate: Number(scannedNewProduct.gstRate) || 0,
        stock: Math.max(1, Number(scannedNewProduct.stock) || 10),
        minStock: Math.max(1, Number(scannedNewProduct.minStock) || 5)
      });
      return res.data;
    },
    onSuccess: (created) => {
      setScannedNewProduct(null);
      addProductToCart(created);
      [
        'products-catalog',
        'products-inventory',
        'products-alerts',
        'analytics-overview',
        'store-profile'
      ].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
    onError: (err: any) => setFeedback(err.message)
  });

  const handleBarcodeDetected = async (code: string) => {
    setFeedback(null);
    try {
      const local = products.find(
        (p) => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase()
      );
      if (local) {
        addProductToCart(local);
        return;
      }
      const res = await api.get(`/products/lookup-external/${encodeURIComponent(code)}`);
      const info = res.data;
      if (info.foundInShop && info.product) {
        addProductToCart(info.product);
      } else {
        setScannedNewProduct({
          sourceLabel: info.sourceLabel || 'Auto-filled from barcode',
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
      }
    } catch (err: any) {
      setFeedback(err.message || `Could not read barcode ${code}`);
    }
  };

  const createCustomerMutation = useMutation({
    mutationFn: () => api.post('/customers', { ...newCust, creditLimit: 10000 }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['customers-list'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      setCustomerId(res.data._id);
      setNewCust({ name: '', mobile: '', address: '' });
      setNewCustomerOpen(false);
    },
    onError: (err: any) => setFeedback(err.message)
  });

  const createSaleMutation = useMutation({
    mutationFn: () => {
      const paidNow =
        paymentMode === 'SPLIT'
          ? Math.max(0, Math.min(calculated.grandTotal, Number(splitPaidAmount) || 0))
          : paymentMode === 'UDHAAR'
            ? 0
            : calculated.grandTotal;
      return api.post('/sales', {
        idempotencyKey: checkoutKey,
        items: cart.map((r) => ({
          productId: r.product._id,
          quantity: r.quantity,
          discountPercent: r.discountPercent
        })),
        billDiscountPercent,
        paymentMode,
        ...(paymentMode === 'SPLIT' ? { splitPaidMethod } : {}),
        paidAmount: paidNow,
        customerId: customerId || undefined
      });
    },
    onSuccess: (res) => {
      setCart([]);
      setCheckoutKey(nextCheckoutKey());
      setBillDiscountPercent(0);
      setSplitPaidMethod('CASH');
      setCashReceived('');
      setSplitPaidAmount('');
      setFeedback(null);
      setMobileCartSheetOpen(false);
      [
        'products-catalog',
        'products-alerts',
        'products-inventory',
        'analytics-overview',
        'sales-history',
        'customers-list',
        'customers-pending-dash',
        'udhaar-summary',
        'udhaar-queue',
        'galla-today'
      ].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));

      setReceiptState({
        open: true,
        sale: res.data.sale,
        store: res.data.store,
        receiptText: res.data.receiptText,
        upiLink: res.data.upiLink
      });
    },
    onError: (err: any) => setFeedback(err.message)
  });

  const returnSaleMutation = useMutation({
    mutationFn: (saleId: string) => api.post(`/sales/${saleId}/return`),
    onSuccess: () => {
      setReturnTargetSale(null);
      [
        'sales-history',
        'products-catalog',
        'products-alerts',
        'products-inventory',
        'analytics-overview',
        'customers-list',
        'udhaar-summary',
        'udhaar-queue',
        'galla-today'
      ].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
    },
    onError: (err: any) => {
      setReturnTargetSale(null);
      setFeedback(err.message);
    }
  });

  const openReceipt = async (saleId: string) => {
    const res = await api.get(`/sales/${saleId}/receipt`);
    setReceiptState({
      open: true,
      sale: res.data.sale,
      store: res.data.store,
      receiptText: res.data.receiptText,
      upiLink: res.data.upiLink
    });
  };

  const liveUpiLink =
    store?.upiId && calculated.grandTotal > 0
      ? `upi://pay?pa=${encodeURIComponent(store.upiId)}&pn=${encodeURIComponent(
          store.upiName || store.name
        )}&am=${calculated.grandTotal.toFixed(2)}&cu=INR`
      : '';

  const splitPaidNum = Math.max(0, Math.min(calculated.grandTotal, Number(splitPaidAmount) || 0));
  const splitUdhaarNum = Math.max(0, calculated.grandTotal - splitPaidNum);
  const needsCustomer =
    paymentMode === 'UDHAAR' || (paymentMode === 'SPLIT' && splitUdhaarNum > 0);
  const cashChange = Math.max(0, (Number(cashReceived) || 0) - calculated.grandTotal);
  const totalCartItems = cart.reduce((s, r) => s + r.quantity, 0);

  const paymentOptions: { id: PaymentMode; label: string }[] = [
    { id: 'CASH', label: t('common.cash') },
    { id: 'UPI', label: t('common.upi') },
    { id: 'CARD', label: t('common.card') },
    { id: 'UDHAAR', label: t('common.udhaar') },
    { id: 'SPLIT', label: t('common.split') }
  ];

  // Shared Cart & Checkout Body (used in right rail on PC, and bottom sheet on Phone)
  const renderCartCheckoutBody = () => (
    <div className="space-y-4">
      {/* Customer + 1-Tap Repeat Last Bill */}
      <div className="space-y-2">
        <div className="flex gap-2">
          <select
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className="khata-select flex-1"
            aria-label={t('bill.customer')}
          >
            <option value="">{t('bill.walkIn')}</option>
            {(customers || []).map((c) => (
              <option key={c._id} value={c._id}>
                {c.name} ({c.mobile})
                {c.udhaarBalance > 0 ? ` — Due ${formatINR(c.udhaarBalance)}` : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setNewCustomerOpen(true)}
            className="btn-secondary px-3 shrink-0"
            title={t('bill.addCustomer')}
          >
            <UserPlus className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {customerId && lastCustomerBill && (
          <button
            type="button"
            onClick={handleRepeatLastBill}
            className="w-full h-9 px-3 rounded-lg bg-ochre-soft/70 hover:bg-ochre-soft text-ochre-dark text-xs font-medium flex items-center justify-between transition-colors"
          >
            <span className="inline-flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{t('hold.repeatLast')}</span>
            </span>
            <span className="font-mono">
              {lastCustomerBill.invoiceNumber} · {formatINR(lastCustomerBill.grandTotal)}
            </span>
          </button>
        )}
      </div>

      {/* Cart Items */}
      {cart.length === 0 ? (
        <div className="py-8 text-center text-sm text-ink-muted border border-dashed border-khata-rule-strong rounded-xl px-4">
          {t('bill.emptyCart')}
        </div>
      ) : (
        <div className="divide-y divide-khata-rule max-h-[240px] overflow-y-auto pr-1">
          {cart.map((row) => (
            <div key={row.product._id} className="py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm text-ink-primary truncate">{row.product.name}</div>
                <div className="text-xs font-mono text-ink-muted">
                  {formatINR(row.product.sellingPrice)} × {row.quantity} {row.product.unit}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => updateQty(row.product._id, -1)}
                  className="w-8 h-8 rounded-lg bg-khata-raised hover:bg-khata-hover flex items-center justify-center"
                >
                  <Minus className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
                <span className="w-8 text-center font-mono text-sm">{row.quantity}</span>
                <button
                  type="button"
                  onClick={() => updateQty(row.product._id, 1)}
                  className="w-8 h-8 rounded-lg bg-khata-raised hover:bg-khata-hover flex items-center justify-center"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCart((prev) => prev.filter((c) => c.product._id !== row.product._id))
                  }
                  className="w-8 h-8 rounded-lg text-ink-muted hover:text-vermilion hover:bg-vermilion-soft flex items-center justify-center ml-0.5"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Totals */}
      <div className="pt-3 border-t border-khata-rule space-y-2 text-sm">
        <div className="flex items-center justify-between gap-3">
          <label className="text-xs text-ink-secondary">{t('bill.billDiscount')}</label>
          <input
            type="number"
            min={0}
            max={100}
            value={billDiscountPercent}
            onChange={(e) =>
              setBillDiscountPercent(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
            }
            className="khata-input w-24 h-8 text-right font-mono"
          />
        </div>
        <div className="flex justify-between text-xs text-ink-secondary">
          <span>{t('bill.subtotal')}</span>
          <span className="num">{formatINR(calculated.subtotal, 2)}</span>
        </div>
        {calculated.billDiscountAmount > 0 && (
          <div className="flex justify-between text-xs text-forest">
            <span>{t('bill.discount')}</span>
            <span className="num">-{formatINR(calculated.billDiscountAmount, 2)}</span>
          </div>
        )}
        <div className="flex justify-between text-xs text-ink-secondary">
          <span>{t('bill.gstIncluded')}</span>
          <span className="num">{formatINR(calculated.gstTotal, 2)}</span>
        </div>
        <div className="flex justify-between items-baseline pt-2.5 border-t border-khata-rule-strong">
          <span className="text-sm font-medium text-ink-primary">{t('bill.grandTotal')}</span>
          <span className="text-2xl font-mono font-medium text-ink-primary">
            {formatINR(calculated.grandTotal)}
          </span>
        </div>
      </div>

      {/* Payment Mode */}
      <div className="space-y-2.5">
        <div className="text-xs text-ink-secondary">{t('bill.paymentMode')}</div>
        <div className={`grid gap-1.5 ${isPhoneUI ? 'grid-cols-3' : 'grid-cols-5'}`}>
          {paymentOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPaymentMode(opt.id)}
              className={`${
                isPhoneUI ? 'h-12 text-sm' : 'h-10 text-xs'
              } rounded-lg font-medium border transition-colors ${
                paymentMode === opt.id
                  ? 'bg-ochre text-white border-ochre'
                  : 'bg-khata-raised border-khata-rule text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {paymentMode === 'CASH' && calculated.grandTotal > 0 && (
          <div className="p-3 rounded-xl bg-khata-raised/70 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs text-ink-secondary">{t('bill.cashReceived')}</label>
              <input
                type="number"
                min={0}
                value={cashReceived}
                onChange={(e) => setCashReceived(e.target.value)}
                placeholder={String(calculated.grandTotal)}
                className="khata-input w-28 h-8 text-right font-mono"
              />
            </div>
            {Number(cashReceived) >= calculated.grandTotal && (
              <div className="flex justify-between text-xs font-medium text-forest">
                <span>{t('bill.changeToReturn')}</span>
                <span className="num">{formatINR(cashChange)}</span>
              </div>
            )}
          </div>
        )}

        {paymentMode === 'SPLIT' && calculated.grandTotal > 0 && (
          <div className="p-3 rounded-xl bg-khata-raised/70 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs text-ink-secondary">{t('bill.paidNow')}</label>
              <input
                type="number"
                min={0}
                max={calculated.grandTotal}
                value={splitPaidAmount}
                onChange={(e) => setSplitPaidAmount(e.target.value)}
                placeholder="0"
                className="khata-input w-28 h-8 text-right font-mono"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-ink-secondary">{t('bill.splitMethod')}</span>
              <div className="inline-flex p-0.5 rounded-lg bg-khata-card border border-khata-rule">
                {(['CASH', 'UPI', 'CARD'] as SplitPaidMethod[]).map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setSplitPaidMethod(method)}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors ${
                      splitPaidMethod === method
                        ? 'bg-ochre text-white'
                        : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    {method}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-between text-xs font-medium text-vermilion">
              <span>{t('bill.udhaarAdded')}</span>
              <span className="num">{formatINR(splitUdhaarNum)}</span>
            </div>
          </div>
        )}

        {paymentMode === 'UPI' && liveUpiLink && (
          <div className="p-3 rounded-xl bg-white border border-khata-rule flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <QRCodeSVG value={liveUpiLink} size={68} bgColor="#ffffff" fgColor="#1F1B16" />
              <div className="text-xs">
                <div className="font-medium text-ink-primary">{store?.upiName || store?.name}</div>
                <div className="font-mono text-ink-muted mt-0.5">{store?.upiId}</div>
                <div className="font-mono text-ochre-dark mt-0.5">
                  {formatINR(calculated.grandTotal)}
                </div>
              </div>
            </div>
            {isPhoneUI && (
              <button
                type="button"
                onClick={() => setFullScreenQrOpen(true)}
                className="btn-secondary h-9 px-2.5 text-xs shrink-0"
              >
                <QrCode className="w-4 h-4" strokeWidth={1.5} />
              </button>
            )}
          </div>
        )}

        {needsCustomer && !customerId && (
          <div className="text-xs text-vermilion">{t('bill.selectCustomerForUdhaar')}</div>
        )}
      </div>

      {/* Hold + Generate Bill Actions */}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={cart.length === 0}
          onClick={parkCurrentBill}
          className="btn-secondary h-11 px-3 shrink-0"
          title="Park bill (F4)"
        >
          <PauseCircle className="w-4 h-4" strokeWidth={1.5} />
          <span className="text-xs">{t('hold.parkBill')}</span>
        </button>
        <button
          type="button"
          disabled={
            cart.length === 0 || createSaleMutation.isPending || (needsCustomer && !customerId)
          }
          onClick={() => createSaleMutation.mutate()}
          className="btn-primary flex-1 h-11 text-sm"
        >
          {createSaleMutation.isPending ? t('bill.generating') : t('bill.generateBill')}
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className={`${isPhoneUI ? 'text-xl' : 'text-[28px]'} leading-[1.15] font-medium text-ink-primary`}>
          {t('bill.title')}
        </h1>
        <div className="inline-flex p-1 rounded-lg bg-khata-raised border border-khata-rule">
          <button
            type="button"
            onClick={() => setTab('pos')}
            className={`h-8 px-3.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'pos' ? 'bg-khata-card text-ink-primary shadow-khata' : 'text-ink-secondary'
            }`}
          >
            {t('bill.tabPos')}
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`h-8 px-3.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'history'
                ? 'bg-khata-card text-ink-primary shadow-khata'
                : 'text-ink-secondary'
            }`}
          >
            {t('bill.tabHistory')}
          </button>
        </div>
      </div>

      {feedback && <ErrorBanner message={feedback} />}
      {prodError && tab === 'pos' && (
        <ErrorBanner message="Could not load shop catalog" onRetry={() => refetchProds()} />
      )}

      {/* Held / Parked Bills Strip */}
      {tab === 'pos' && parkedBills.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-khata-raised/70 border border-khata-rule">
          <span className="text-xs text-ink-secondary px-1">{t('hold.parkedBills')}:</span>
          {parkedBills.map((pb) => (
            <div
              key={pb.id}
              className="inline-flex items-center gap-1.5 h-8 pl-2.5 pr-1 rounded-lg bg-khata-card border border-khata-rule-strong text-xs"
            >
              <button
                type="button"
                onClick={() => resumeParkedBill(pb)}
                className="font-medium text-ink-primary hover:text-ochre"
              >
                {pb.label} · <span className="font-mono">{formatINR(pb.total)}</span>
              </button>
              <button
                type="button"
                onClick={() => setParkedBills((prev) => prev.filter((x) => x.id !== pb.id))}
                className="w-6 h-6 rounded hover:bg-khata-raised flex items-center justify-center text-ink-muted"
              >
                <X className="w-3 h-3" strokeWidth={1.5} />
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'pos' ? (
        isPhoneUI ? (
          /* =============================================================
             PHONE UI: One-Handed Pocket POS + Sticky Bottom Cart Sheet
             ============================================================= */
          <div className="space-y-3 pb-20">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={openVoiceModal}
                className="btn-primary h-12 text-sm"
              >
                <Mic className="w-4 h-4" strokeWidth={1.75} />
                <span>{t('voice.shortBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="btn-secondary h-12 text-sm"
              >
                <ScanBarcode className="w-4 h-4" strokeWidth={1.5} />
                <span>{t('bill.scanBarcode')}</span>
              </button>
            </div>

            <div className="relative">
              <Search
                className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('bill.searchPlaceholder')}
                className="khata-input pl-9 h-11"
              />
            </div>

            {/* Horizontal scrollable category pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium shrink-0 ${
                    category === cat
                      ? 'bg-ink-primary text-khata-card'
                      : 'bg-khata-card border border-khata-rule text-ink-secondary'
                  }`}
                >
                  {cat === 'All' ? t('common.all') : cat}
                </button>
              ))}
            </div>

            {/* Thumb-friendly Single-Column Item Stepper Cards */}
            <div className="space-y-2.5">
              {visibleProducts.map((product) => {
                const inCart = cart.find((c) => c.product._id === product._id);
                const isOut = product.stock <= 0;
                return (
                  <div
                    key={product._id}
                    className={`khata-card p-3.5 flex items-center justify-between gap-3 ${
                      isOut ? 'opacity-50' : inCart ? 'border-ochre bg-ochre-soft/30' : ''
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isOut}
                      onClick={() => addProductToCart(product)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="text-sm font-medium text-ink-primary truncate">
                        {product.name}
                      </div>
                      <div className="text-xs font-mono text-ink-muted mt-0.5">
                        {formatINR(product.sellingPrice)} / {product.unit} · {product.stock} left
                      </div>
                    </button>

                    {inCart ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateQty(product._id, -1)}
                          className="w-9 h-9 rounded-lg bg-khata-raised flex items-center justify-center"
                        >
                          <Minus className="w-4 h-4" strokeWidth={1.5} />
                        </button>
                        <span className="w-7 text-center font-mono text-sm font-medium">
                          {inCart.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(product._id, 1)}
                          className="w-9 h-9 rounded-lg bg-ochre text-white flex items-center justify-center"
                        >
                          <Plus className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isOut}
                        onClick={() => addProductToCart(product)}
                        className="btn-secondary h-9 px-3 text-xs shrink-0"
                      >
                        <Plus className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Sticky Bottom Cart Dock */}
            {cart.length > 0 && (
              <div
                className={`${
                  isSimulatedPhone ? 'sticky bottom-[76px]' : 'fixed bottom-[76px] inset-x-4'
                } z-30`}
              >
                <button
                  type="button"
                  onClick={() => setMobileCartSheetOpen(true)}
                  className="w-full h-14 px-4 rounded-xl bg-ink-primary text-khata-card shadow-sheet flex items-center justify-between"
                >
                  <span className="inline-flex items-center gap-2 text-sm font-medium">
                    <ShoppingBag className="w-4 h-4 text-ochre-soft" strokeWidth={1.75} />
                    <span>
                      {totalCartItems} items ·{' '}
                      <span className="font-mono">{formatINR(calculated.grandTotal)}</span>
                    </span>
                  </span>
                  <span className="text-xs px-2.5 py-1 rounded-md bg-ochre text-white font-medium">
                    Review & pay
                  </span>
                </button>
              </div>
            )}

            {/* Mobile Checkout Bottom Sheet */}
            <Modal
              open={mobileCartSheetOpen}
              onClose={() => setMobileCartSheetOpen(false)}
              title={`${t('bill.cartTitle')} (${totalCartItems})`}
              maxWidth="max-w-md"
            >
              {renderCartCheckoutBody()}
            </Modal>

            {/* Full-Screen Show Customer UPI QR Modal */}
            <Modal
              open={fullScreenQrOpen}
              onClose={() => setFullScreenQrOpen(false)}
              title={store?.upiName || store?.name || 'UPI Payment'}
              subtitle={store?.upiId}
              maxWidth="max-w-sm"
            >
              <div className="flex flex-col items-center py-4 gap-4">
                <QRCodeSVG value={liveUpiLink} size={230} bgColor="#ffffff" fgColor="#1F1B16" />
                <div className="text-3xl font-mono font-medium text-ink-primary">
                  {formatINR(calculated.grandTotal)}
                </div>
                <button
                  type="button"
                  onClick={() => setFullScreenQrOpen(false)}
                  className="btn-primary w-full"
                >
                  Done
                </button>
              </div>
            </Modal>
          </div>
        ) : (
          /* =============================================================
             PC / DESKTOP UI: Wide Counter Terminal Split Cockpit
             ============================================================= */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap gap-2.5">
                <div className="relative flex-1 min-w-[220px]">
                  <Search
                    className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
                    strokeWidth={1.5}
                  />
                  <input
                    ref={searchRef}
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && search.trim()) {
                        const exact = products.find(
                          (p) =>
                            p.barcode === search.trim() ||
                            p.sku.toLowerCase() === search.trim().toLowerCase()
                        );
                        if (exact) {
                          addProductToCart(exact);
                          setSearch('');
                        } else if (visibleProducts.length === 1) {
                          addProductToCart(visibleProducts[0]);
                          setSearch('');
                        }
                      }
                    }}
                    placeholder={t('bill.searchPlaceholder')}
                    className="khata-input pl-9 h-11"
                  />
                </div>
                <button
                  type="button"
                  onClick={openVoiceModal}
                  className="btn-secondary h-11 px-3.5"
                >
                  <Mic className="w-4 h-4 text-ochre" strokeWidth={1.5} />
                  <span>{t('voice.shortBtn')}</span>
                  <span className="keycap">F8</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="btn-secondary h-11 px-3.5"
                >
                  <ScanBarcode className="w-4 h-4" strokeWidth={1.5} />
                  <span>{t('bill.scanBarcode')}</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors ${
                      category === cat
                        ? 'bg-ink-primary text-khata-card'
                        : 'bg-khata-card border border-khata-rule text-ink-secondary hover:bg-khata-raised'
                    }`}
                  >
                    {cat === 'All' ? t('common.all') : cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {visibleProducts.map((product) => {
                  const inCart = cart.find((c) => c.product._id === product._id);
                  const isOut = product.stock <= 0;
                  const isLow = product.stock > 0 && product.stock <= product.minStock;
                  return (
                    <button
                      key={product._id}
                      type="button"
                      disabled={isOut}
                      onClick={() => addProductToCart(product)}
                      className={`khata-card p-4 text-left flex flex-col justify-between gap-2.5 transition-colors active:scale-[0.99] ${
                        isOut
                          ? 'opacity-55 cursor-not-allowed'
                          : inCart
                            ? 'border-ochre bg-ochre-soft/35'
                            : 'hover:border-khata-rule-strong'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-ink-primary leading-snug">
                            {product.name}
                          </div>
                          <div className="text-[11px] font-mono text-ink-muted mt-0.5">
                            {product.sku} · GST {product.gstRate}%
                          </div>
                        </div>
                        {inCart && (
                          <span className="shrink-0 px-2 h-6 rounded-md bg-ochre text-white font-mono text-xs flex items-center">
                            {inCart.quantity}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-khata-rule">
                        <div className="num text-base font-medium text-ink-primary">
                          {formatINR(product.sellingPrice)}
                          <span className="text-[11px] text-ink-muted font-sans font-normal">
                            {' '}
                            / {product.unit}
                          </span>
                        </div>
                        <span
                          className={`text-xs font-mono ${
                            isOut
                              ? 'text-vermilion'
                              : isLow
                                ? 'text-ochre-dark'
                                : 'text-ink-muted'
                          }`}
                        >
                          {isOut ? t('bill.outBadge') : `${product.stock} ${product.unit}`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 khata-card border-t-2 border-t-ochre p-5 space-y-4 lg:sticky lg:top-[76px]">
              <div className="flex items-center justify-between pb-3 border-b border-khata-rule">
                <h2 className="text-base font-medium text-ink-primary">{t('bill.cartTitle')}</h2>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-ink-muted">{totalCartItems} items</span>
                  <span className="keycap">F4</span>
                </div>
              </div>
              {renderCartCheckoutBody()}
            </div>
          </div>
        )
      ) : (
        /* Bill History & Returns (Cards on Phone, Table on PC) */
        <div className="khata-card overflow-hidden">
          <div className="p-4 border-b border-khata-rule">
            <div className="relative max-w-sm">
              <Search
                className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder={t('common.search')}
                className="khata-input pl-9"
              />
            </div>
          </div>

          {historyError ? (
            <div className="p-4">
              <ErrorBanner message="Could not load bill history" onRetry={() => refetchHistory()} />
            </div>
          ) : historyLoading ? (
            <div className="p-4">
              {isPhoneUI ? <CardListSkeleton count={4} /> : <TableSkeleton rows={5} />}
            </div>
          ) : (salesHistory || []).length === 0 ? (
            <EmptyState
              title="No matching invoices"
              description={
                debouncedHistorySearch
                  ? 'Try another invoice number, customer name, or mobile number.'
                  : 'Bills created at the counter will appear here.'
              }
              actionLabel={debouncedHistorySearch ? 'Clear search' : t('bill.tabPos')}
              onAction={() => {
                if (debouncedHistorySearch) setHistorySearch('');
                else setTab('pos');
              }}
            />
          ) : isPhoneUI ? (
            <div className="divide-y divide-khata-rule">
              {(salesHistory || []).map((sale) => (
                <div key={sale._id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-ink-primary truncate">{sale.customerName}</div>
                      <div className="text-xs font-mono text-ink-muted">
                        {sale.invoiceNumber} · {sale.paymentMode} · {formatDateTime(sale.createdAt)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="num font-medium text-ink-primary">{formatINR(sale.grandTotal)}</div>
                      <span
                        className={`text-[11px] ${
                          sale.status === 'RETURNED' ? 'text-vermilion' : 'text-forest'
                        }`}
                      >
                        {sale.status === 'RETURNED' ? t('bill.returned') : t('bill.completed')}
                      </span>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => openReceipt(sale._id)}
                      className="btn-secondary h-9 flex-1 text-xs"
                    >
                      <ReceiptText className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>{t('dash.viewReceipt')}</span>
                    </button>
                    {canManage && sale.status === 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() => setReturnTargetSale(sale)}
                        aria-label={t('bill.returnBill')}
                        className="btn-secondary h-9 px-3 text-xs text-vermilion"
                      >
                        <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-khata-rule bg-khata-raised/50 text-xs text-ink-secondary">
                    <th className="py-3 px-5 font-medium">Invoice</th>
                    <th className="py-3 px-4 font-medium">{t('bill.customer')}</th>
                    <th className="py-3 px-4 font-medium">{t('common.date')}</th>
                    <th className="py-3 px-4 font-medium">{t('bill.paymentMode')}</th>
                    <th className="py-3 px-4 font-medium">{t('common.status')}</th>
                    <th className="py-3 px-4 font-medium text-right">{t('common.amount')}</th>
                    <th className="py-3 px-5 font-medium text-right">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-khata-rule">
                  {(salesHistory || []).map((sale) => (
                    <tr key={sale._id} className="hover:bg-khata-raised/35">
                      <td className="py-3 px-5 font-mono text-xs">{sale.invoiceNumber}</td>
                      <td className="py-3 px-4">{sale.customerName}</td>
                      <td className="py-3 px-4 text-xs text-ink-muted">
                        {formatDateTime(sale.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-xs">{sale.paymentMode}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-xs ${
                            sale.status === 'RETURNED'
                              ? 'bg-vermilion-soft text-vermilion'
                              : 'bg-forest-soft text-forest'
                          }`}
                        >
                          {sale.status === 'RETURNED' ? t('bill.returned') : t('bill.completed')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right num font-medium">
                        {formatINR(sale.grandTotal)}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openReceipt(sale._id)}
                            className="btn-ghost h-8 px-2.5 text-xs"
                          >
                            <ReceiptText className="w-3.5 h-3.5" strokeWidth={1.5} />
                            <span>{t('dash.viewReceipt')}</span>
                          </button>
                          {canManage && sale.status === 'COMPLETED' && (
                            <button
                              type="button"
                              onClick={() => setReturnTargetSale(sale)}
                              className="btn-ghost h-8 px-2.5 text-xs text-vermilion hover:bg-vermilion-soft"
                            >
                              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                              <span>{t('bill.returnBill')}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <PaginationBar
            pagination={salesHistoryRes?.pagination}
            onPageChange={setHistoryPage}
          />
        </div>
      )}

      {/* Quick New Customer Modal */}
      <Modal
        open={newCustomerOpen}
        onClose={() => setNewCustomerOpen(false)}
        title={t('bill.addCustomer')}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createCustomerMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs text-ink-secondary mb-1">Customer name</label>
            <input
              type="text"
              required
              value={newCust.name}
              onChange={(e) => setNewCust((c) => ({ ...c, name: e.target.value }))}
              className="khata-input"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">Mobile number</label>
            <input
              type="tel"
              required
              value={newCust.mobile}
              onChange={(e) => setNewCust((c) => ({ ...c, mobile: e.target.value }))}
              className="khata-input font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-ink-secondary mb-1">Address</label>
            <input
              type="text"
              value={newCust.address}
              onChange={(e) => setNewCust((c) => ({ ...c, address: e.target.value }))}
              className="khata-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewCustomerOpen(false)} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={createCustomerMutation.isPending} className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </form>
      </Modal>

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
        quickSamples={[
          ...products
            .filter((p) => p.barcode && p.stock > 0)
            .slice(0, 2)
            .map((p) => ({ name: p.name, barcode: p.barcode!, tag: 'In shop' })),
          ...INDIAN_AUTOFILL_SAMPLES.slice(0, 3)
        ]}
      />

      {/* Auto-Filled New Product Modal when scanning an unknown barcode at the counter */}
      <Modal
        open={!!scannedNewProduct}
        onClose={() => setScannedNewProduct(null)}
        title={t('voice.newProductTitle')}
        subtitle={scannedNewProduct?.sourceLabel}
        maxWidth="max-w-lg"
      >
        {scannedNewProduct && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createScannedProductMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs text-ink-secondary mb-1">Product name</label>
                <input
                  type="text"
                  required
                  value={scannedNewProduct.name}
                  onChange={(e) =>
                    setScannedNewProduct((p) => (p ? { ...p, name: e.target.value } : p))
                  }
                  className="khata-input"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-secondary mb-1">Barcode</label>
                <input
                  type="text"
                  value={scannedNewProduct.barcode}
                  onChange={(e) =>
                    setScannedNewProduct((p) => (p ? { ...p, barcode: e.target.value } : p))
                  }
                  className="khata-input font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-secondary mb-1">SKU</label>
                <input
                  type="text"
                  required
                  value={scannedNewProduct.sku}
                  onChange={(e) =>
                    setScannedNewProduct((p) => (p ? { ...p, sku: e.target.value } : p))
                  }
                  className="khata-input font-mono uppercase"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-secondary mb-1">Selling price (₹)</label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  autoFocus
                  value={scannedNewProduct.sellingPrice || ''}
                  onChange={(e) =>
                    setScannedNewProduct((p) =>
                      p ? { ...p, sellingPrice: Number(e.target.value) } : p
                    )
                  }
                  className="khata-input font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-secondary mb-1">Opening stock</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={scannedNewProduct.stock}
                  onChange={(e) =>
                    setScannedNewProduct((p) => (p ? { ...p, stock: Number(e.target.value) } : p))
                  }
                  className="khata-input font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-secondary mb-1">Unit</label>
                <select
                  value={scannedNewProduct.unit}
                  onChange={(e) =>
                    setScannedNewProduct((p) => (p ? { ...p, unit: e.target.value } : p))
                  }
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
                <label className="block text-xs text-ink-secondary mb-1">GST %</label>
                <select
                  value={scannedNewProduct.gstRate}
                  onChange={(e) =>
                    setScannedNewProduct((p) =>
                      p ? { ...p, gstRate: Number(e.target.value) } : p
                    )
                  }
                  className="khata-select w-full font-mono"
                >
                  {GST_SLABS.map((g) => (
                    <option key={g} value={g}>
                      {g}%
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-khata-rule">
              {!canManage && (
                <span className="mr-auto text-xs text-ink-muted self-center">
                  Owner or manager required to add new items
                </span>
              )}
              <button
                type="button"
                onClick={() => setScannedNewProduct(null)}
                className="btn-secondary"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={!canManage || createScannedProductMutation.isPending}
                className="btn-primary"
              >
                {t('voice.saveAndAdd')}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={!!returnTargetSale}
        title={t('bill.returnBill')}
        description={
          returnTargetSale
            ? `Return invoice ${returnTargetSale.invoiceNumber} (${formatINR(returnTargetSale.grandTotal)})? Shelf stock will be restored and any pending Udhaar from this bill will be reversed.`
            : ''
        }
        confirmLabel={t('bill.returnBill')}
        destructive
        isLoading={returnSaleMutation.isPending}
        onConfirm={() => returnTargetSale && returnSaleMutation.mutate(returnTargetSale._id)}
        onCancel={() => setReturnTargetSale(null)}
      />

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
