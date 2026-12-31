import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Mic, MicOff, Plus, Minus, Check, AlertCircle, PackagePlus, X } from 'lucide-react';
import {
  GST_SLABS,
  PRODUCT_CATEGORIES,
  UNITS,
  parseVoiceBillCommand,
  type Customer,
  type ParsedVoiceLine,
  type Product,
  type VoiceBillParseResult
} from '@vyapaarflow/shared';
import { api } from '../lib/api';
import { formatINR } from '../lib/format';
import { useLanguage } from '../i18n/LanguageContext';
import { useDevice } from '../context/DeviceContext';
import { useStore } from '../context/StoreContext';
import { Modal } from './Modal';

type SpeechLang = 'en-IN' | 'hi-IN' | 'mr-IN';

const SAMPLE_COMMANDS: { label: string; lang: SpeechLang; text: string }[] = [
  {
    label: 'Hinglish + Udhaar',
    lang: 'hi-IN',
    text: '2 packet maggi, 1 kilo namak aur aadha butter Amit ke udhaar mein daal do'
  },
  {
    label: 'Marathi',
    lang: 'mr-IN',
    text: 'दोन तांदूळ आणि एक तेल UPI वर करा'
  },
  {
    label: 'Hindi',
    lang: 'hi-IN',
    text: 'एक आटा, दो चाय पत्ती और एक सर्फ नकद'
  },
  {
    label: 'With New Item',
    lang: 'en-IN',
    text: '2 maggi and 1 kilo sugar cash'
  }
];

function generateQuickSku(name: string): string {
  const letters = name
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 3);
  const prefix = letters.length >= 2 ? letters : 'ITM';
  return `${prefix}-${String(Date.now()).slice(-4)}`;
}

export const VoiceBillModal: React.FC = () => {
  const { t, language } = useLanguage();
  const { voiceModalOpen, closeVoiceModal, submitVoiceResult } = useDevice();
  const { canManage } = useStore();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [speechLang, setSpeechLang] = useState<SpeechLang>(() =>
    language === 'hi' ? 'hi-IN' : language === 'mr' ? 'mr-IN' : 'en-IN'
  );
  const [transcript, setTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({});
  const recognitionRef = useRef<any>(null);

  // Inline quick-create product state for unmatched spoken items or manual additions
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [resolvingRawText, setResolvingRawText] = useState<string | null>(null);
  const [resolvedRawTexts, setResolvedRawTexts] = useState<string[]>([]);
  const [manualAddedLines, setManualAddedLines] = useState<ParsedVoiceLine[]>([]);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickForm, setQuickForm] = useState({
    name: '',
    sellingPrice: '',
    unit: 'pcs',
    stock: '20',
    gstRate: '0',
    category: PRODUCT_CATEGORIES[PRODUCT_CATEGORIES.length - 1] as string,
    billQty: 1
  });

  const { data: products } = useQuery({
    queryKey: ['products-catalog'],
    queryFn: async () => {
      const res = await api.get('/products');
      return res.data.products as Product[];
    },
    enabled: voiceModalOpen
  });

  const { data: customers } = useQuery({
    queryKey: ['customers-list'],
    queryFn: async () => {
      const res = await api.get('/customers');
      return res.data as Customer[];
    },
    enabled: voiceModalOpen
  });

  useEffect(() => {
    setSpeechLang(language === 'hi' ? 'hi-IN' : language === 'mr' ? 'mr-IN' : 'en-IN');
  }, [language]);

  useEffect(() => {
    if (!voiceModalOpen && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setListening(false);
    }
  }, [voiceModalOpen]);

  const quickCreateMutation = useMutation({
    mutationFn: async () => {
      const sell = Number(quickForm.sellingPrice);
      const stock = Math.max(1, Number(quickForm.stock) || 10);
      const res = await api.post<{ success: boolean; data: Product }>('/products', {
        name: quickForm.name.trim(),
        sku: generateQuickSku(quickForm.name),
        category: quickForm.category,
        unit: quickForm.unit,
        costPrice: Math.round(sell * 0.85 * 100) / 100,
        sellingPrice: sell,
        mrp: sell,
        gstRate: Number(quickForm.gstRate) || 0,
        stock,
        minStock: Math.min(5, stock)
      });
      return res.data;
    },
    onSuccess: (createdProduct) => {
      setQuickError(null);
      const billQty = Math.max(0.25, Number(quickForm.billQty) || 1);
      setManualAddedLines((prev) => [
        ...prev.filter((l) => l.product._id !== createdProduct._id),
        {
          product: createdProduct,
          quantity: billQty,
          matchedText: resolvingRawText || createdProduct.name,
          confidence: 1
        }
      ]);
      if (resolvingRawText) {
        setResolvedRawTexts((prev) => [...prev, resolvingRawText]);
      }
      setQuickAddOpen(false);
      setResolvingRawText(null);
      [
        'products-catalog',
        'products-inventory',
        'products-alerts',
        'analytics-overview',
        'store-profile'
      ].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
    },
    onError: (err: any) => setQuickError(err.message || 'Could not create product')
  });

  const openQuickAdd = (suggestedName = '', suggestedQuantity = 1, rawText: string | null = null) => {
    setQuickError(null);
    setResolvingRawText(rawText);
    setQuickForm({
      name: suggestedName,
      sellingPrice: '',
      unit: 'pcs',
      stock: String(Math.max(20, Math.ceil(suggestedQuantity))),
      gstRate: '0',
      category: PRODUCT_CATEGORIES[PRODUCT_CATEGORIES.length - 1] as string,
      billQty: suggestedQuantity
    });
    setQuickAddOpen(true);
  };

  const parsed: VoiceBillParseResult = useMemo(() => {
    const raw = parseVoiceBillCommand(transcript, products || [], customers || []);
    const mergedMap = new Map<string, ParsedVoiceLine>();

    for (const line of raw.items) {
      mergedMap.set(line.product._id, line);
    }
    for (const manual of manualAddedLines) {
      if (!mergedMap.has(manual.product._id)) {
        mergedMap.set(manual.product._id, manual);
      }
    }

    const items = Array.from(mergedMap.values())
      .map((line) => ({
        ...line,
        quantity: qtyOverrides[line.product._id] ?? line.quantity
      }))
      .filter((line) => line.quantity > 0);

    const remainingDetails = (raw.unmatchedDetails || []).filter(
      (u) => !resolvedRawTexts.includes(u.rawText)
    );

    return {
      ...raw,
      items,
      unmatched: remainingDetails.map((u) => u.rawText),
      unmatchedDetails: remainingDetails
    };
  }, [transcript, products, customers, qtyOverrides, manualAddedLines, resolvedRawTexts]);

  const startListening = () => {
    setMicError(null);
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setMicError(t('voice.noBrowserSupport'));
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = speechLang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (event: any) => {
        let full = '';
        for (let i = 0; i < event.results.length; i++) {
          full += event.results[i][0].transcript + ' ';
        }
        setTranscript(full.trim());
        setQtyOverrides({});
      };
      rec.onerror = (event: any) => {
        setListening(false);
        setMicError(
          event.error === 'not-allowed'
            ? t('voice.micBlocked')
            : `${t('voice.micError')}: ${event.error}`
        );
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setMicError(t('voice.noBrowserSupport'));
    }
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setListening(false);
  };

  const resetAll = () => {
    setTranscript('');
    setQtyOverrides({});
    setManualAddedLines([]);
    setResolvedRawTexts([]);
    setQuickAddOpen(false);
    setResolvingRawText(null);
    setQuickError(null);
  };

  const handleApplyToBill = () => {
    if (parsed.items.length === 0) return;
    stopListening();
    submitVoiceResult(parsed);
    resetAll();
    closeVoiceModal();
    navigate('/billing');
  };

  const estimatedTotal = parsed.items.reduce(
    (sum, line) => sum + line.product.sellingPrice * line.quantity,
    0
  );

  return (
    <Modal
      open={voiceModalOpen}
      onClose={() => {
        stopListening();
        closeVoiceModal();
      }}
      title={t('voice.title')}
      subtitle={t('voice.subtitle')}
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        {/* Speech Language Selector + Mic Button */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex p-0.5 rounded-lg bg-khata-raised border border-khata-rule">
            {(
              [
                { code: 'en-IN', label: 'English (IN)' },
                { code: 'hi-IN', label: 'हिन्दी / Hinglish' },
                { code: 'mr-IN', label: 'मराठी' }
              ] as { code: SpeechLang; label: string }[]
            ).map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => setSpeechLang(opt.code)}
                className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                  speechLang === opt.code
                    ? 'bg-khata-card text-ink-primary shadow-khata'
                    : 'text-ink-secondary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={listening ? stopListening : startListening}
            className={`h-10 px-4 rounded-lg text-sm font-medium inline-flex items-center gap-2 transition-colors ${
              listening ? 'bg-vermilion text-white' : 'bg-ochre hover:bg-ochre-hover text-white'
            }`}
          >
            {listening ? (
              <>
                <MicOff className="w-4 h-4" strokeWidth={1.75} />
                <span>{t('voice.stop')}</span>
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" strokeWidth={1.75} />
                <span>{t('voice.start')}</span>
              </>
            )}
          </button>
        </div>

        {micError && (
          <div className="px-3.5 py-2.5 rounded-lg bg-ochre-soft text-ochre-dark text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>{micError}</span>
          </div>
        )}

        {/* Transcript / Direct Voice-Text Fallback Box */}
        <div>
          <label className="block text-xs text-ink-secondary mb-1.5">
            {listening ? t('voice.listeningNow') : t('voice.transcriptLabel')}
          </label>
          <textarea
            rows={2}
            value={transcript}
            onChange={(e) => {
              setTranscript(e.target.value);
              setQtyOverrides({});
            }}
            placeholder={t('voice.placeholder')}
            className="w-full p-3 rounded-xl bg-khata-raised/60 border border-khata-rule-strong text-sm text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-ochre focus:ring-2 focus:ring-ochre/20"
          />
        </div>

        {/* 1-Tap Try Examples */}
        <div className="flex flex-wrap gap-1.5">
          {SAMPLE_COMMANDS.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => {
                setSpeechLang(sample.lang);
                setTranscript(sample.text);
                setQtyOverrides({});
                setResolvedRawTexts([]);
              }}
              className="h-7 px-2.5 rounded-md bg-khata-raised hover:bg-khata-hover text-xs text-ink-secondary transition-colors"
            >
              {sample.label}
            </button>
          ))}
        </div>

        {/* Live Parsed Bill Preview */}
        <div className="rounded-xl border border-khata-rule bg-khata-bg/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-secondary">
              {t('voice.matchedItems')} ({parsed.items.length})
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {parsed.detectedCustomer && (
                <span className="px-2 py-0.5 rounded bg-ochre-soft text-ochre-dark text-xs font-medium">
                  {parsed.detectedCustomer.name}
                </span>
              )}
              {parsed.detectedPaymentMode && (
                <span className="px-2 py-0.5 rounded bg-forest-soft text-forest text-xs font-mono">
                  {parsed.detectedPaymentMode}
                </span>
              )}
              {canManage && (
                <button
                  type="button"
                  onClick={() => openQuickAdd('', 1, null)}
                  className="h-7 px-2.5 rounded-md bg-khata-card border border-khata-rule-strong hover:border-ochre text-xs font-medium text-ochre-dark inline-flex items-center gap-1 transition-colors"
                >
                  <PackagePlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>{t('voice.quickAdd')}</span>
                </button>
              )}
            </div>
          </div>

          {parsed.items.length === 0 ? (
            <div className="py-4 text-center text-xs text-ink-muted">{t('voice.speakHint')}</div>
          ) : (
            <div className="divide-y divide-khata-rule">
              {parsed.items.map((line) => (
                <div
                  key={line.product._id}
                  className="py-2.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="text-ink-primary truncate">{line.product.name}</div>
                    <div className="text-xs font-mono text-ink-muted">
                      {formatINR(line.product.sellingPrice)} / {line.product.unit} · stock{' '}
                      {line.product.stock}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setQtyOverrides((prev) => ({
                          ...prev,
                          [line.product._id]: Math.max(0, line.quantity - 1)
                        }))
                      }
                      className="w-7 h-7 rounded bg-khata-card border border-khata-rule flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                    <span className="w-8 text-center font-mono text-sm">{line.quantity}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setQtyOverrides((prev) => ({
                          ...prev,
                          [line.product._id]: line.quantity + 1
                        }))
                      }
                      className="w-7 h-7 rounded bg-khata-card border border-khata-rule flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Unmatched Spoken Items -> 1-Click Inline Quick Create */}
          {parsed.unmatchedDetails.length > 0 && (
            <div className="pt-2.5 border-t border-khata-rule space-y-2">
              <div className="text-xs text-ink-secondary">{t('voice.unmatched')}:</div>
              <div className="space-y-1.5">
                {parsed.unmatchedDetails.map((item) => (
                  <div
                    key={item.rawText}
                    className="px-3 py-2 rounded-lg bg-ochre-soft/60 border border-ochre/25 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-ink-primary">{item.suggestedName}</span>
                      <span className="ml-1.5 font-mono text-ink-muted">
                        (qty {item.suggestedQuantity})
                      </span>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() =>
                          openQuickAdd(item.suggestedName, item.suggestedQuantity, item.rawText)
                        }
                        className="h-7 px-2.5 rounded-md bg-ochre hover:bg-ochre-hover text-white font-medium inline-flex items-center gap-1 shrink-0 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>{t('voice.quickAdd')}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Inline Quick-Add New Product Form */}
        {quickAddOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              quickCreateMutation.mutate();
            }}
            className="rounded-xl border border-ochre/40 bg-khata-card p-4 space-y-3 shadow-khata"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-ochre-dark">
                {t('voice.newProductTitle')}
              </span>
              <button
                type="button"
                onClick={() => setQuickAddOpen(false)}
                className="w-6 h-6 rounded hover:bg-khata-raised flex items-center justify-center text-ink-muted"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>

            {quickError && (
              <div className="px-3 py-2 rounded-lg bg-vermilion-soft text-vermilion text-xs">
                {quickError}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="col-span-2">
                <label className="block text-[11px] text-ink-secondary mb-1">Product name</label>
                <input
                  type="text"
                  required
                  value={quickForm.name}
                  onChange={(e) => setQuickForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Sugar 1kg"
                  className="khata-input h-9"
                />
              </div>
              <div>
                <label className="block text-[11px] text-ink-secondary mb-1">Sell price (₹)</label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  autoFocus
                  value={quickForm.sellingPrice}
                  onChange={(e) => setQuickForm((f) => ({ ...f, sellingPrice: e.target.value }))}
                  placeholder="48"
                  className="khata-input h-9 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-ink-secondary mb-1">Bill qty</label>
                <input
                  type="number"
                  min={0.25}
                  step="0.25"
                  required
                  value={quickForm.billQty}
                  onChange={(e) =>
                    setQuickForm((f) => ({ ...f, billQty: Number(e.target.value) || 1 }))
                  }
                  className="khata-input h-9 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-ink-secondary mb-1">Unit</label>
                <select
                  value={quickForm.unit}
                  onChange={(e) => setQuickForm((f) => ({ ...f, unit: e.target.value }))}
                  className="khata-select w-full h-9 text-xs"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-ink-secondary mb-1">Opening stock</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={quickForm.stock}
                  onChange={(e) => setQuickForm((f) => ({ ...f, stock: e.target.value }))}
                  className="khata-input h-9 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-ink-secondary mb-1">GST %</label>
                <select
                  value={quickForm.gstRate}
                  onChange={(e) => setQuickForm((f) => ({ ...f, gstRate: e.target.value }))}
                  className="khata-select w-full h-9 text-xs font-mono"
                >
                  {GST_SLABS.map((g) => (
                    <option key={g} value={String(g)}>
                      {g}%
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={quickCreateMutation.isPending}
                  className="btn-primary h-9 w-full text-xs"
                >
                  {t('voice.saveAndAdd')}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-khata-rule">
          <div className="text-sm">
            <span className="text-ink-secondary">{t('bill.grandTotal')}: </span>
            <span className="num font-medium text-ink-primary">{formatINR(estimatedTotal)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={resetAll} className="btn-secondary h-9 px-3 text-xs">
              Clear
            </button>
            <button
              type="button"
              disabled={parsed.items.length === 0}
              onClick={handleApplyToBill}
              className="btn-primary h-9 px-4 text-xs"
            >
              <Check className="w-4 h-4" strokeWidth={1.75} />
              <span>{t('voice.addToBill')}</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
