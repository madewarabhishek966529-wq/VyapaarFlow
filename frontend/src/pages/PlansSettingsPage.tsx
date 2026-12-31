import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import type { AppLanguage, PlanId, SubscriptionPlanDef } from '@vyapaarflow/shared';
import { api } from '../lib/api';
import { formatDate, formatINR } from '../lib/format';
import { useLanguage } from '../i18n/LanguageContext';
import { useStore } from '../context/StoreContext';

export const PlansSettingsPage: React.FC = () => {
  const { t, setLanguage } = useLanguage();
  const { store, updateStore, refreshStore } = useStore();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'plans' | 'settings'>('plans');
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [notice, setNotice] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: '',
    ownerName: '',
    mobile: '',
    email: '',
    gstin: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    upiId: '',
    upiName: '',
    invoicePrefix: 'VF-',
    nextInvoiceNumber: 1001,
    footerNote: '',
    language: 'en' as AppLanguage
  });

  useEffect(() => {
    if (!store) return;
    setForm({
      name: store.name || '',
      ownerName: store.ownerName || '',
      mobile: store.mobile || '',
      email: store.email || '',
      gstin: store.gstin || '',
      address: store.address || '',
      city: store.city || '',
      state: store.state || '',
      pincode: store.pincode || '',
      upiId: store.upiId || '',
      upiName: store.upiName || '',
      invoicePrefix: store.invoicePrefix || 'VF-',
      nextInvoiceNumber: store.nextInvoiceNumber || 1001,
      footerNote: store.footerNote || '',
      language: store.language || 'en'
    });
  }, [store]);

  const { data: subData } = useQuery({
    queryKey: ['subscriptions'],
    queryFn: async () => {
      const res = await api.get('/subscriptions');
      return res.data as {
        plans: SubscriptionPlanDef[];
        current: NonNullable<typeof store>['subscription'];
        currentPlanDef: SubscriptionPlanDef;
        usage: { activeProducts: number; productLimit: number };
      };
    }
  });

  const activateMutation = useMutation({
    mutationFn: (planId: PlanId) => api.post('/subscriptions/activate', { planId, cycle }),
    onSuccess: async (res) => {
      setNotice(res.message || 'Subscription updated');
      queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
      await refreshStore();
    }
  });

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateStore({
      ...form,
      nextInvoiceNumber: Number(form.nextInvoiceNumber) || 1
    });
    setLanguage(form.language);
    setNotice(t('plan.saved'));
    setTimeout(() => setNotice(null), 3000);
  };

  const currentPlanId = subData?.current?.planId || store?.subscription?.planId || 'PRO';
  const activeCount = subData?.usage?.activeProducts ?? 0;
  const limit = subData?.usage?.productLimit ?? -1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-[1.15] font-medium text-ink-primary">
            {t('plan.title')}
          </h1>
          <p className="text-sm text-ink-secondary mt-1">{t('plan.subtitle')}</p>
        </div>

        <div className="inline-flex p-1 rounded-lg bg-khata-raised border border-khata-rule">
          <button
            type="button"
            onClick={() => setTab('plans')}
            className={`h-8 px-4 rounded-md text-xs font-medium transition-colors ${
              tab === 'plans' ? 'bg-khata-card text-ink-primary shadow-khata' : 'text-ink-secondary'
            }`}
          >
            {t('plan.tabPlans')}
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`h-8 px-4 rounded-md text-xs font-medium transition-colors ${
              tab === 'settings'
                ? 'bg-khata-card text-ink-primary shadow-khata'
                : 'text-ink-secondary'
            }`}
          >
            {t('plan.tabSettings')}
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-xl bg-forest-soft border border-forest/20 text-forest text-sm">
          {notice}
        </div>
      )}

      {tab === 'plans' ? (
        <div className="space-y-6">
          {/* Active Subscription Overview */}
          <div className="khata-card p-6 flex flex-wrap items-center justify-between gap-6">
            <div>
              <div className="text-xs text-ink-secondary">{t('plan.currentPlan')}</div>
              <div className="mt-1 flex items-center gap-2.5">
                <span className="text-xl font-medium text-ink-primary">
                  {subData?.currentPlanDef?.name || 'Vyapaar Pro'}
                </span>
                <span className="px-2 py-0.5 rounded bg-forest-soft text-forest text-xs font-medium">
                  {t('plan.activeBadge')}
                </span>
              </div>
              {subData?.current?.renewsAt && (
                <div className="text-xs text-ink-muted mt-1">
                  Renews on {formatDate(subData.current.renewsAt)} ({subData.current.cycle})
                </div>
              )}
            </div>

            <div className="min-w-[220px]">
              <div className="flex justify-between text-xs text-ink-secondary mb-1.5">
                <span>{t('plan.productUsage')}</span>
                <span className="num font-medium text-ink-primary">
                  {activeCount} / {limit > 0 ? limit : t('plan.unlimited')}
                </span>
              </div>
              <div className="h-2 rounded-full bg-khata-raised overflow-hidden">
                <div
                  className="h-full rounded-full bg-ochre"
                  style={{
                    width: limit > 0 ? `${Math.min(100, Math.round((activeCount / limit) * 100))}%` : '28%'
                  }}
                />
              </div>
            </div>
          </div>

          {/* Billing Cycle Toggle */}
          <div className="flex justify-center">
            <div className="inline-flex p-1 rounded-lg bg-khata-raised border border-khata-rule">
              <button
                type="button"
                onClick={() => setCycle('MONTHLY')}
                className={`h-8 px-4 rounded-md text-xs font-medium transition-colors ${
                  cycle === 'MONTHLY'
                    ? 'bg-khata-card text-ink-primary shadow-khata'
                    : 'text-ink-secondary'
                }`}
              >
                {t('plan.monthly')}
              </button>
              <button
                type="button"
                onClick={() => setCycle('YEARLY')}
                className={`h-8 px-4 rounded-md text-xs font-medium transition-colors ${
                  cycle === 'YEARLY'
                    ? 'bg-khata-card text-ink-primary shadow-khata'
                    : 'text-ink-secondary'
                }`}
              >
                {t('plan.yearly')}
              </button>
            </div>
          </div>

          {/* SaaS Plan Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {(subData?.plans || []).map((plan) => {
              const isCurrent = plan.id === currentPlanId;
              const price = cycle === 'YEARLY' ? plan.yearlyPrice : plan.monthlyPrice;
              return (
                <div
                  key={plan.id}
                  className={`khata-card p-6 flex flex-col justify-between gap-6 ${
                    isCurrent ? 'border-ochre ring-1 ring-ochre/30' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <h2 className="text-base font-medium text-ink-primary">{plan.name}</h2>
                      {isCurrent && (
                        <span className="text-xs font-mono text-ochre-dark bg-ochre-soft px-2 py-0.5 rounded">
                          {t('plan.activeBadge')}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-secondary mt-1">{plan.tagline}</p>

                    <div className="mt-5 flex items-baseline gap-1">
                      <span className="text-3xl font-mono font-medium text-ink-primary">
                        {formatINR(price)}
                      </span>
                      <span className="text-xs text-ink-muted">
                        /{cycle === 'YEARLY' ? 'year' : 'month'}
                      </span>
                    </div>

                    <ul className="mt-5 space-y-2.5 text-sm text-ink-secondary">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check
                            className="w-4 h-4 text-forest shrink-0 mt-0.5"
                            strokeWidth={1.75}
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={activateMutation.isPending || (isCurrent && subData?.current?.cycle === cycle)}
                    onClick={() => activateMutation.mutate(plan.id)}
                    className={isCurrent ? 'btn-secondary w-full' : 'btn-primary w-full'}
                  >
                    {isCurrent && subData?.current?.cycle === cycle
                      ? t('plan.activeBadge')
                      : t('plan.activate')}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Subscription Billing History */}
          {(subData?.current?.history || []).length > 0 && (
            <div className="khata-card overflow-hidden">
              <div className="px-6 py-4 border-b border-khata-rule">
                <h3 className="text-sm font-medium text-ink-primary">{t('plan.billingHistory')}</h3>
              </div>
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-khata-rule bg-khata-raised/50 text-xs text-ink-secondary">
                    <th className="py-2.5 px-6 font-medium">Reference</th>
                    <th className="py-2.5 px-4 font-medium">Plan</th>
                    <th className="py-2.5 px-4 font-medium">{t('common.date')}</th>
                    <th className="py-2.5 px-6 font-medium text-right">{t('common.amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-khata-rule">
                  {subData!.current.history.map((item, idx) => (
                    <tr key={`${item.reference}-${idx}`}>
                      <td className="py-3 px-6 font-mono text-xs">{item.reference}</td>
                      <td className="py-3 px-4 text-xs">
                        {item.planId} ({item.cycle})
                      </td>
                      <td className="py-3 px-4 text-xs text-ink-muted">
                        {formatDate(item.activatedAt)}
                      </td>
                      <td className="py-3 px-6 text-right num font-medium">
                        {formatINR(item.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handleSaveSettings} className="khata-card p-6 space-y-5 max-w-3xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Shop name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="khata-input"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Owner name</label>
              <input
                type="text"
                required
                value={form.ownerName}
                onChange={(e) => setForm((f) => ({ ...f, ownerName: e.target.value }))}
                className="khata-input"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Mobile</label>
              <input
                type="tel"
                required
                value={form.mobile}
                onChange={(e) => setForm((f) => ({ ...f, mobile: e.target.value }))}
                className="khata-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">GSTIN</label>
              <input
                type="text"
                value={form.gstin}
                onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value }))}
                className="khata-input font-mono uppercase"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-ink-secondary mb-1">Shop address</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                className="khata-input"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">City</label>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                className="khata-input"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">State & pincode</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={form.state}
                  onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
                  className="khata-input"
                />
                <input
                  type="text"
                  value={form.pincode}
                  onChange={(e) => setForm((f) => ({ ...f, pincode: e.target.value }))}
                  className="khata-input font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">UPI ID (for QR & WhatsApp)</label>
              <input
                type="text"
                value={form.upiId}
                onChange={(e) => setForm((f) => ({ ...f, upiId: e.target.value }))}
                placeholder="shopname@okicici"
                className="khata-input font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">UPI display name</label>
              <input
                type="text"
                value={form.upiName}
                onChange={(e) => setForm((f) => ({ ...f, upiName: e.target.value }))}
                className="khata-input"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Invoice prefix & next no.</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={form.invoicePrefix}
                  onChange={(e) => setForm((f) => ({ ...f, invoicePrefix: e.target.value }))}
                  className="khata-input font-mono"
                />
                <input
                  type="number"
                  min={1}
                  value={form.nextInvoiceNumber}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, nextInvoiceNumber: Number(e.target.value) }))
                  }
                  className="khata-input font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Default language</label>
              <select
                value={form.language}
                onChange={(e) => setForm((f) => ({ ...f, language: e.target.value as AppLanguage }))}
                className="khata-select w-full"
              >
                <option value="en">English</option>
                <option value="hi">हिन्दी (Hindi)</option>
                <option value="mr">मराठी (Marathi)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-ink-secondary mb-1">Receipt footer note</label>
              <input
                type="text"
                value={form.footerNote}
                onChange={(e) => setForm((f) => ({ ...f, footerNote: e.target.value }))}
                className="khata-input"
              />
            </div>
          </div>

          <div className="flex justify-end pt-3 border-t border-khata-rule">
            <button type="submit" className="btn-primary">
              {t('common.save')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
