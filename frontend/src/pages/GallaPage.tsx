import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Minus, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { GallaDenominations, GallaTodaySummary } from '@vyapaarflow/shared';
import { api } from '../lib/api';
import { formatDateTime, formatINR } from '../lib/format';
import { useLanguage } from '../i18n/LanguageContext';
import { useDevice } from '../context/DeviceContext';
import { useStore } from '../context/StoreContext';
import { CardListSkeleton, ErrorBanner } from '../components/Skeletons';

const NOTE_ROWS: { key: keyof Omit<GallaDenominations, 'coins'>; label: string; value: number }[] = [
  { key: 'n500', label: '₹500', value: 500 },
  { key: 'n200', label: '₹200', value: 200 },
  { key: 'n100', label: '₹100', value: 100 },
  { key: 'n50', label: '₹50', value: 50 },
  { key: 'n20', label: '₹20', value: 20 },
  { key: 'n10', label: '₹10', value: 10 }
];

const emptyDenoms: GallaDenominations = {
  n500: 0,
  n200: 0,
  n100: 0,
  n50: 0,
  n20: 0,
  n10: 0,
  coins: 0
};

export const GallaPage: React.FC = () => {
  const { t } = useLanguage();
  const { isPhoneUI } = useDevice();
  const { canManage } = useStore();
  const queryClient = useQueryClient();

  const [openingCash, setOpeningCash] = useState<number>(2000);
  const [denoms, setDenoms] = useState<GallaDenominations>(emptyDenoms);
  const [note, setNote] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    data: galla,
    isLoading,
    isError,
    error,
    refetch
  } = useQuery({
    queryKey: ['galla-today'],
    queryFn: async ({ signal }) => {
      const res = await api.get<{ success: boolean; data: GallaTodaySummary }>('/galla/today', {
        signal
      });
      return res.data;
    }
  });

  useEffect(() => {
    if (galla?.suggestedOpeningCash !== undefined) {
      setOpeningCash(galla.suggestedOpeningCash);
    }
  }, [galla?.suggestedOpeningCash]);

  const closeMutation = useMutation({
    mutationFn: () =>
      api.post('/galla/close', {
        openingCash: Number(openingCash) || 0,
        denominations: denoms,
        note
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setSavedNotice('Day-close galla tally recorded');
      setDenoms(emptyDenoms);
      setNote('');
      queryClient.invalidateQueries({ queryKey: ['galla-today'] });
      setTimeout(() => setSavedNotice(null), 3500);
    },
    onError: (err: any) => setErrorMsg(err.message || 'Could not save day-close tally')
  });

  const countedCash =
    denoms.n500 * 500 +
    denoms.n200 * 200 +
    denoms.n100 * 100 +
    denoms.n50 * 50 +
    denoms.n20 * 20 +
    denoms.n10 * 10 +
    (Number(denoms.coins) || 0);

  const expectedCash = Math.round(((Number(openingCash) || 0) + (galla?.netCashMovement || 0)) * 100) / 100;
  const difference = Math.round((countedCash - expectedCash) * 100) / 100;

  const stepDenom = (key: keyof Omit<GallaDenominations, 'coins'>, delta: number) => {
    setDenoms((prev) => ({ ...prev, [key]: Math.max(0, prev[key] + delta) }));
  };

  if (isLoading) {
    return <CardListSkeleton count={3} />;
  }

  if (isError || !galla) {
    return (
      <ErrorBanner
        message={(error as Error)?.message || 'Could not load today cash tally'}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className={`${isPhoneUI ? 'text-2xl' : 'text-[28px]'} leading-[1.15] font-medium text-ink-primary`}>
          {t('galla.title')}
        </h1>
        <p className="text-sm text-ink-secondary mt-1">{t('galla.subtitle')}</p>
      </div>

      {errorMsg && <ErrorBanner message={errorMsg} />}

      {savedNotice && (
        <div className="px-4 py-3 rounded-xl bg-forest-soft border border-forest/20 text-forest text-sm">
          {savedNotice}
        </div>
      )}

      <div className={`grid gap-6 ${isPhoneUI ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-12'}`}>
        {/* Left: Today's Cash Equation */}
        <div className={`khata-card p-5 space-y-4 ${isPhoneUI ? '' : 'lg:col-span-5'}`}>
          <div className="flex items-center justify-between pb-3 border-b border-khata-rule">
            <h2 className="text-base font-medium text-ink-primary">Today cash ledger</h2>
            <span className="font-mono text-xs text-ink-muted">{galla.date}</span>
          </div>

          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <label className="text-ink-secondary">{t('galla.opening')}</label>
              <input
                type="number"
                min={0}
                value={openingCash}
                onChange={(e) => setOpeningCash(Math.max(0, Number(e.target.value) || 0))}
                className="khata-input w-32 h-9 text-right font-mono"
              />
            </div>

            <div className="flex justify-between">
              <span className="text-ink-secondary">{t('galla.cashSales')}</span>
              <span className="num text-forest">+{formatINR(galla.cashSales)}</span>
            </div>

            <div className="flex justify-between">
              <span className="text-ink-secondary">{t('galla.udhaarIn')}</span>
              <span className="num text-forest">+{formatINR(galla.udhaarCashIn)}</span>
            </div>

            <div className="flex justify-between">
              <span className="text-ink-secondary">{t('galla.cashExpenses')}</span>
              <span className="num text-vermilion">-{formatINR(galla.cashExpenses)}</span>
            </div>

            <div className="flex justify-between">
              <span className="text-ink-secondary">{t('galla.supplierOut')}</span>
              <span className="num text-vermilion">-{formatINR(galla.supplierCashOut)}</span>
            </div>

            <div className="pt-3 border-t border-khata-rule-strong flex items-baseline justify-between">
              <span className="font-medium text-ink-primary">{t('galla.expected')}</span>
              <span className="text-2xl num font-medium text-ink-primary">
                {formatINR(expectedCash)}
              </span>
            </div>
          </div>

          {/* Live Match / Discrepancy Box */}
          <div
            className={`p-4 rounded-xl border ${
              difference === 0
                ? 'bg-forest-soft border-forest/25 text-forest'
                : difference < 0
                  ? 'bg-vermilion-soft border-vermilion/25 text-vermilion'
                  : 'bg-ochre-soft border-ochre/30 text-ochre-dark'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                {difference === 0 ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                )}
                <span>
                  {difference === 0
                    ? t('galla.matched')
                    : difference < 0
                      ? t('galla.shortage')
                      : t('galla.excess')}
                </span>
              </div>
              <span className="num text-lg font-medium">
                {difference > 0 ? `+${formatINR(difference)}` : formatINR(difference)}
              </span>
            </div>
            <div className="mt-1 text-xs opacity-85 num">
              {t('galla.counted')}: {formatINR(countedCash)}
            </div>
          </div>
        </div>

        {/* Right: Indian Note & Coin Counter (safe for both real 360px & simulated Phone UI) */}
        <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-5 lg:col-span-7'} space-y-4`}>
          <div className="flex items-center justify-between pb-3 border-b border-khata-rule">
            <h2 className="text-base font-medium text-ink-primary">{t('galla.counted')}</h2>
            <button
              type="button"
              onClick={() => setDenoms(emptyDenoms)}
              className="btn-ghost h-8 px-2.5 text-xs"
            >
              Reset
            </button>
          </div>

          <div className="divide-y divide-khata-rule">
            {NOTE_ROWS.map((row) => (
              <div
                key={row.key}
                className={`py-2.5 flex items-center justify-between ${isPhoneUI ? 'gap-2' : 'gap-3'}`}
              >
                <span
                  className={`${
                    isPhoneUI ? 'w-11 text-xs' : 'w-16 text-sm'
                  } shrink-0 font-mono font-medium text-ink-primary`}
                >
                  {row.label}
                </span>
                <div className={`flex items-center ${isPhoneUI ? 'gap-1' : 'gap-1.5'} shrink-0`}>
                  <button
                    type="button"
                    aria-label={`Decrease ${row.label} count`}
                    onClick={() => stepDenom(row.key, -1)}
                    className={`${
                      isPhoneUI ? 'w-8 h-8' : 'w-9 h-9'
                    } rounded-lg bg-khata-raised hover:bg-khata-hover flex items-center justify-center`}
                  >
                    <Minus className={isPhoneUI ? 'w-3.5 h-3.5' : 'w-4 h-4'} strokeWidth={1.5} />
                  </button>
                  <input
                    type="number"
                    min={0}
                    aria-label={`${row.label} count`}
                    value={denoms[row.key]}
                    onChange={(e) =>
                      setDenoms((prev) => ({
                        ...prev,
                        [row.key]: Math.max(0, parseInt(e.target.value, 10) || 0)
                      }))
                    }
                    className={`khata-input ${
                      isPhoneUI ? 'w-14 h-8 px-1.5 text-xs' : 'w-20 h-9 text-sm'
                    } text-center font-mono`}
                  />
                  <button
                    type="button"
                    aria-label={`Increase ${row.label} count`}
                    onClick={() => stepDenom(row.key, 1)}
                    className={`${
                      isPhoneUI ? 'w-8 h-8' : 'w-9 h-9'
                    } rounded-lg bg-khata-raised hover:bg-khata-hover flex items-center justify-center`}
                  >
                    <Plus className={isPhoneUI ? 'w-3.5 h-3.5' : 'w-4 h-4'} strokeWidth={1.5} />
                  </button>
                </div>
                <span
                  className={`${
                    isPhoneUI ? 'flex-1 min-w-0 text-xs' : 'w-24 text-sm'
                  } text-right num text-ink-secondary truncate`}
                >
                  {formatINR(denoms[row.key] * row.value)}
                </span>
              </div>
            ))}

            <div
              className={`py-2.5 flex items-center justify-between ${isPhoneUI ? 'gap-2' : 'gap-3'}`}
            >
              <span
                className={`${
                  isPhoneUI ? 'w-11 text-xs' : 'w-16 text-sm'
                } shrink-0 font-medium text-ink-primary`}
              >
                Coins
              </span>
              <input
                type="number"
                min={0}
                value={denoms.coins}
                onChange={(e) =>
                  setDenoms((prev) => ({ ...prev, coins: Math.max(0, Number(e.target.value) || 0) }))
                }
                className={`khata-input ${
                  isPhoneUI ? 'w-24 h-8 text-xs' : 'w-28 h-9 text-sm'
                } text-right font-mono`}
                placeholder="₹ coins"
              />
              <span
                className={`${
                  isPhoneUI ? 'flex-1 min-w-0 text-xs' : 'w-24 text-sm'
                } text-right num text-ink-secondary truncate`}
              >
                {formatINR(denoms.coins)}
              </span>
            </div>
          </div>

          <div
            className={`pt-3 border-t border-khata-rule flex ${
              isPhoneUI ? 'flex-col' : 'flex-col sm:flex-row'
            } gap-3`}
          >
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Closing note (e.g. bank deposit kept aside)"
              className="khata-input flex-1"
            />
            <button
              type="button"
              disabled={!canManage || closeMutation.isPending}
              title={!canManage ? 'Owner or manager role required to lock day close' : undefined}
              onClick={() => closeMutation.mutate()}
              className="btn-primary h-10 px-5 shrink-0"
            >
              {t('galla.saveClose')}
            </button>
          </div>
          {!canManage && (
            <p className="text-xs text-ink-muted">
              Only the shop owner or manager can lock the nightly galla closing entry.
            </p>
          )}
        </div>
      </div>

      {/* Daily Closing Register */}
      <div className="khata-card overflow-hidden">
        <div className="px-5 py-4 border-b border-khata-rule">
          <h2 className="text-base font-medium text-ink-primary">{t('galla.history')}</h2>
        </div>

        {galla.history.length === 0 ? (
          <div className="py-10 text-center text-sm text-ink-muted">{t('common.empty')}</div>
        ) : isPhoneUI ? (
          <div className="divide-y divide-khata-rule">
            {galla.history.map((rec) => (
              <div key={rec._id} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-ink-primary num">{rec.date}</div>
                  <div className="text-xs text-ink-muted">{formatDateTime(rec.createdAt)}</div>
                  {rec.note && <div className="text-xs text-ink-secondary mt-0.5">{rec.note}</div>}
                </div>
                <div className="text-right num">
                  <div className="text-sm font-medium">{formatINR(rec.countedCash)}</div>
                  <div
                    className={`text-xs ${
                      rec.difference === 0
                        ? 'text-forest'
                        : rec.difference < 0
                          ? 'text-vermilion'
                          : 'text-ochre-dark'
                    }`}
                  >
                    {rec.difference === 0
                      ? t('galla.matched')
                      : `${rec.difference > 0 ? '+' : ''}${formatINR(rec.difference)}`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-khata-rule bg-khata-raised/50 text-xs text-ink-secondary">
                  <th className="py-3 px-5 font-medium">{t('common.date')}</th>
                  <th className="py-3 px-4 font-medium text-right">{t('galla.opening')}</th>
                  <th className="py-3 px-4 font-medium text-right">{t('galla.expected')}</th>
                  <th className="py-3 px-4 font-medium text-right">{t('galla.counted')}</th>
                  <th className="py-3 px-5 font-medium text-right">Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-khata-rule num">
                {galla.history.map((rec) => (
                  <tr key={rec._id}>
                    <td className="py-3 px-5 font-sans">
                      <div className="font-mono text-xs">{rec.date}</div>
                      {rec.note && <div className="text-xs text-ink-muted">{rec.note}</div>}
                    </td>
                    <td className="py-3 px-4 text-right text-ink-secondary">
                      {formatINR(rec.openingCash)}
                    </td>
                    <td className="py-3 px-4 text-right">{formatINR(rec.expectedCash)}</td>
                    <td className="py-3 px-4 text-right font-medium">
                      {formatINR(rec.countedCash)}
                    </td>
                    <td
                      className={`py-3 px-5 text-right font-medium ${
                        rec.difference === 0
                          ? 'text-forest'
                          : rec.difference < 0
                            ? 'text-vermilion'
                            : 'text-ochre-dark'
                      }`}
                    >
                      {rec.difference > 0 ? `+${formatINR(rec.difference)}` : formatINR(rec.difference)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
