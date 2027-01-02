import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, DatabaseBackup, Download, FileSpreadsheet, RefreshCw, Smartphone, UserPlus } from 'lucide-react';
import type { AppLanguage, PlanId, SubscriptionPlanDef, UserRole } from '@vyapaarflow/shared';
import { api } from '../lib/api';
import { formatDate, formatINR } from '../lib/format';
import { useLanguage } from '../i18n/LanguageContext';
import { useStore } from '../context/StoreContext';
import { useDevice } from '../context/DeviceContext';
import { ErrorBanner, TableSkeleton } from '../components/Skeletons';

interface StaffMember {
  _id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt?: string;
}

interface BackupStatusResponse {
  storeId: string;
  shopName: string;
  lastBackupAt: string;
  reason: string;
  backupDir: string;
  xlsxPath: string;
  csvDir: string;
  counts: {
    products: number;
    sales: number;
    customers: number;
    suppliers: number;
    expenses: number;
    gallaClosings: number;
  };
  snapshots: { name: string; createdAt: string; sizeBytes: number }[];
  lanApiUrls: string[];
}

export const PlansSettingsPage: React.FC = () => {
  const { t, setLanguage } = useLanguage();
  const { store, canManage, isOwner, updateStore, refreshStore } = useStore();
  const { isPhoneUI } = useDevice();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'plans' | 'settings' | 'staff' | 'backups'>('plans');
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const [staffForm, setStaffForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'CASHIER' as 'MANAGER' | 'CASHIER'
  });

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
    queryFn: async ({ signal }) => {
      const res = await api.get('/subscriptions', { signal });
      return res.data as {
        plans: SubscriptionPlanDef[];
        current: NonNullable<typeof store>['subscription'];
        currentPlanDef: SubscriptionPlanDef;
        usage: { activeProducts: number; productLimit: number };
      };
    }
  });

  const { data: staffList, isLoading: staffLoading } = useQuery({
    queryKey: ['store-staff'],
    queryFn: async ({ signal }) => {
      const res = await api.get<{ success: boolean; data: StaffMember[] }>('/auth/staff', {
        signal
      });
      return res.data;
    },
    enabled: isOwner && tab === 'staff'
  });

  const {
    data: backupStatus,
    isLoading: backupLoading,
    refetch: refetchBackups
  } = useQuery({
    queryKey: ['backup-status'],
    queryFn: async ({ signal }) => {
      const res = await api.get<{ success: boolean; data: BackupStatusResponse }>(
        '/backups/status',
        { signal }
      );
      return res.data;
    },
    enabled: canManage && tab === 'backups'
  });

  const runBackupMutation = useMutation({
    mutationFn: () => api.post<{ success: boolean; message: string; data: BackupStatusResponse }>('/backups/run', {}),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(res.message || 'Backup updated');
      queryClient.setQueryData(['backup-status'], res.data);
      setTimeout(() => setNotice(null), 3500);
    },
    onError: (err: any) => setErrorMsg(err.message || 'Could not run backup')
  });

  const activateMutation = useMutation({
    mutationFn: (planId: PlanId) => api.post('/subscriptions/activate', { planId, cycle }),
    onSuccess: async (res) => {
      setErrorMsg(null);
      setNotice(res.message || 'Subscription updated');
      queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
      await refreshStore();
    },
    onError: (err: any) => setErrorMsg(err.message || 'Could not update subscription')
  });

  const createStaffMutation = useMutation({
    mutationFn: () =>
      api.post('/auth/staff', {
        name: staffForm.name.trim(),
        email: staffForm.email.trim(),
        password: staffForm.password,
        role: staffForm.role
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setNotice('Staff member account created');
      setStaffForm({ name: '', email: '', password: '', role: 'CASHIER' });
      queryClient.invalidateQueries({ queryKey: ['store-staff'] });
      setTimeout(() => setNotice(null), 3500);
    },
    onError: (err: any) => setErrorMsg(err.message || 'Could not add staff account')
  });

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavingSettings(true);
    try {
      await updateStore({
        ...form,
        nextInvoiceNumber: Number(form.nextInvoiceNumber) || 1
      });
      setLanguage(form.language);
      setNotice(t('plan.saved'));
      setTimeout(() => setNotice(null), 3000);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not save shop profile');
    } finally {
      setSavingSettings(false);
    }
  };

  const currentPlanId = subData?.current?.planId || store?.subscription?.planId || 'FREE';
  const activeCount = subData?.usage?.activeProducts ?? 0;
  const limit = subData?.usage?.productLimit ?? -1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1
            className={`${
              isPhoneUI ? 'text-2xl' : 'text-[28px]'
            } leading-[1.15] font-medium text-ink-primary`}
          >
            {t('plan.title')}
          </h1>
          <p className="text-sm text-ink-secondary mt-1">{t('plan.subtitle')}</p>
        </div>

        <div
          className={`inline-flex flex-wrap p-1 rounded-lg bg-khata-raised border border-khata-rule ${
            isPhoneUI ? 'w-full' : ''
          }`}
        >
          <button
            type="button"
            onClick={() => setTab('plans')}
            className={`h-8 ${
              isPhoneUI ? 'flex-1 px-2' : 'px-3.5'
            } rounded-md text-xs font-medium transition-colors ${
              tab === 'plans' ? 'bg-khata-card text-ink-primary shadow-khata' : 'text-ink-secondary'
            }`}
          >
            {t('plan.tabPlans')}
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`h-8 ${
              isPhoneUI ? 'flex-1 px-2' : 'px-3.5'
            } rounded-md text-xs font-medium transition-colors ${
              tab === 'settings'
                ? 'bg-khata-card text-ink-primary shadow-khata'
                : 'text-ink-secondary'
            }`}
          >
            {t('plan.tabSettings')}
          </button>
          {isOwner && (
            <button
              type="button"
              onClick={() => setTab('staff')}
              className={`h-8 ${
                isPhoneUI ? 'flex-1 px-2' : 'px-3.5'
              } rounded-md text-xs font-medium transition-colors ${
                tab === 'staff'
                  ? 'bg-khata-card text-ink-primary shadow-khata'
                  : 'text-ink-secondary'
              }`}
            >
              {t('plan.tabStaff')}
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => setTab('backups')}
              className={`h-8 ${
                isPhoneUI ? 'flex-1 px-2' : 'px-3.5'
              } rounded-md text-xs font-medium transition-colors ${
                tab === 'backups'
                  ? 'bg-khata-card text-ink-primary shadow-khata'
                  : 'text-ink-secondary'
              }`}
            >
              Backups &amp; Mobile
            </button>
          )}
        </div>
      </div>

      {errorMsg && <ErrorBanner message={errorMsg} />}

      {notice && (
        <div className="px-4 py-3 rounded-xl bg-forest-soft border border-forest/20 text-forest text-sm">
          {notice}
        </div>
      )}

      {tab === 'plans' ? (
        <div className="space-y-6">
          {/* Active Subscription Overview */}
          <div
            className={`khata-card ${
              isPhoneUI ? 'p-4 space-y-4' : 'p-6 flex flex-wrap items-center justify-between gap-6'
            }`}
          >
            <div>
              <div className="text-xs text-ink-secondary">{t('plan.currentPlan')}</div>
              <div className="mt-1 flex items-center gap-2.5">
                <span className="text-xl font-medium text-ink-primary">
                  {subData?.currentPlanDef?.name || 'Starter'}
                </span>
                <span className="px-2 py-0.5 rounded bg-forest-soft text-forest text-xs font-medium shrink-0">
                  {t('plan.activeBadge')}
                </span>
              </div>
              {subData?.current?.renewsAt && (
                <div className="text-xs text-ink-muted mt-1">
                  Renews on {formatDate(subData.current.renewsAt)} ({subData.current.cycle})
                </div>
              )}
            </div>

            <div className={isPhoneUI ? 'w-full' : 'min-w-[220px]'}>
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

          {/* SaaS Plan Cards (single-column stacked in Phone UI, 3-column on PC) */}
          <div
            className={`grid ${isPhoneUI ? 'grid-cols-1 gap-4' : 'grid-cols-1 md:grid-cols-3 gap-5'}`}
          >
            {(subData?.plans || []).map((plan) => {
              const isCurrent = plan.id === currentPlanId;
              const price = cycle === 'YEARLY' ? plan.yearlyPrice : plan.monthlyPrice;
              return (
                <div
                  key={plan.id}
                  className={`khata-card ${
                    isPhoneUI ? 'p-5' : 'p-6'
                  } flex flex-col justify-between gap-5 ${
                    isCurrent ? 'border-ochre ring-1 ring-ochre/30' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-medium text-ink-primary">{plan.name}</h2>
                      {isCurrent && (
                        <span className="shrink-0 text-xs font-mono text-ochre-dark bg-ochre-soft px-2 py-0.5 rounded">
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
                    disabled={
                      !isOwner ||
                      activateMutation.isPending ||
                      (isCurrent && subData?.current?.cycle === cycle)
                    }
                    title={!isOwner ? 'Only the shop owner can change subscription plans' : undefined}
                    onClick={() => activateMutation.mutate(plan.id)}
                    className={isCurrent ? 'btn-secondary w-full' : 'btn-primary w-full'}
                  >
                    {isCurrent && subData?.current?.cycle === cycle
                      ? t('plan.activeBadge')
                      : !isOwner
                        ? 'Owner only'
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
              <div className="overflow-x-auto">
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
            </div>
          )}
        </div>
      ) : tab === 'staff' && isOwner ? (
        <div
          className={`grid items-start ${
            isPhoneUI ? 'grid-cols-1 gap-4' : 'grid-cols-1 lg:grid-cols-12 gap-6'
          }`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createStaffMutation.mutate();
            }}
            className={`khata-card p-5 space-y-4 ${isPhoneUI ? '' : 'lg:col-span-5'}`}
          >
            <div>
              <h2 className="text-base font-medium text-ink-primary">{t('plan.addStaff')}</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Cashiers can bill and collect Udhaar; managers can also edit stock and handle returns.
              </p>
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">Full name</label>
              <input
                type="text"
                required
                minLength={2}
                value={staffForm.name}
                onChange={(e) => setStaffForm((f) => ({ ...f, name: e.target.value }))}
                className="khata-input"
              />
            </div>
            <div>
              <label className="block text-xs text-ink-secondary mb-1">{t('auth.email')}</label>
              <input
                type="email"
                required
                value={staffForm.email}
                onChange={(e) => setStaffForm((f) => ({ ...f, email: e.target.value }))}
                className="khata-input"
              />
            </div>
            <div className={`grid gap-3 ${isPhoneUI ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
              <div>
                <label className="block text-xs text-ink-secondary mb-1">Role</label>
                <select
                  value={staffForm.role}
                  onChange={(e) =>
                    setStaffForm((f) => ({ ...f, role: e.target.value as 'MANAGER' | 'CASHIER' }))
                  }
                  className="khata-select w-full"
                >
                  <option value="CASHIER">Cashier</option>
                  <option value="MANAGER">Manager</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-ink-secondary mb-1">Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={staffForm.password}
                  onChange={(e) => setStaffForm((f) => ({ ...f, password: e.target.value }))}
                  className="khata-input"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={createStaffMutation.isPending}
              className="btn-primary w-full"
            >
              <UserPlus className="w-4 h-4" strokeWidth={1.5} />
              <span>{t('plan.addStaff')}</span>
            </button>
          </form>

          <div className={isPhoneUI ? '' : 'lg:col-span-7'}>
            {staffLoading ? (
              <TableSkeleton rows={3} />
            ) : (
              <div className="khata-card overflow-hidden">
                <div className="px-5 py-4 border-b border-khata-rule">
                  <h2 className="text-base font-medium text-ink-primary">{t('plan.tabStaff')}</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-khata-rule bg-khata-raised/50 text-xs text-ink-secondary">
                        <th className="py-3 px-5 font-medium">Name</th>
                        <th className="py-3 px-4 font-medium">Email</th>
                        <th className="py-3 px-5 font-medium text-right">Role</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-khata-rule">
                      {(staffList || []).map((member) => (
                        <tr key={member._id}>
                          <td className="py-3 px-5 font-medium text-ink-primary">{member.name}</td>
                          <td className="py-3 px-4 font-mono text-xs text-ink-secondary">
                            {member.email}
                          </td>
                          <td className="py-3 px-5 text-right">
                            <span className="px-2 py-0.5 rounded bg-khata-raised font-mono text-xs text-ink-primary">
                              {member.role}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : tab === 'backups' && canManage ? (
        <div className="space-y-5">
          {/* Auto-Backup Status & Instant Download Card */}
          <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-6'} space-y-5`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-2 text-xs font-mono text-forest bg-forest-soft px-2.5 py-1 rounded-md">
                  <DatabaseBackup className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Auto-backup active on every add / edit / delete</span>
                </div>
                <h2 className="text-lg font-medium text-ink-primary pt-1">
                  Automatic Excel (.xlsx) &amp; CSV Backups
                </h2>
                <p className="text-xs text-ink-secondary">
                  Every bill, product, udhaar entry, supplier payment, expense, and nightly galla is automatically mirrored to Excel and CSV files.
                </p>
              </div>
              <button
                type="button"
                disabled={runBackupMutation.isPending}
                onClick={() => runBackupMutation.mutate()}
                className="btn-primary h-9 px-4 text-xs"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${runBackupMutation.isPending ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                />
                <span>{runBackupMutation.isPending ? 'Backing up...' : 'Backup Now'}</span>
              </button>
            </div>

            {backupLoading ? (
              <TableSkeleton rows={3} />
            ) : backupStatus ? (
              <>
                <div className="p-3.5 rounded-xl bg-khata-raised border border-khata-rule text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-ink-secondary">Last auto-backup</span>
                    <span className="font-mono text-ink-primary">
                      {new Date(backupStatus.lastBackupAt).toLocaleString()} ({backupStatus.reason})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-ink-secondary">Local backup folder</span>
                    <span className="font-mono text-[11px] text-ochre-dark break-all">
                      {backupStatus.backupDir}
                    </span>
                  </div>
                </div>

                <div
                  className={`grid ${
                    isPhoneUI ? 'grid-cols-2 gap-2.5' : 'grid-cols-3 sm:grid-cols-6 gap-3'
                  }`}
                >
                  {[
                    { label: 'Products', val: backupStatus.counts.products },
                    { label: 'Bills', val: backupStatus.counts.sales },
                    { label: 'Customers', val: backupStatus.counts.customers },
                    { label: 'Suppliers', val: backupStatus.counts.suppliers },
                    { label: 'Expenses', val: backupStatus.counts.expenses },
                    { label: 'Galla logs', val: backupStatus.counts.gallaClosings }
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="p-3 rounded-xl bg-khata-bg border border-khata-rule"
                    >
                      <div className="text-[11px] text-ink-muted">{item.label}</div>
                      <div className="text-lg font-mono font-medium text-ink-primary mt-0.5">
                        {item.val}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Full Master Downloads */}
                <div className="flex flex-wrap gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={downloadingKey !== null}
                    onClick={async () => {
                      setErrorMsg(null);
                      setDownloadingKey('xlsx');
                      try {
                        const stamp = new Date().toISOString().slice(0, 10);
                        await api.downloadFile(
                          '/backups/download/xlsx',
                          `VyapaarFlow-Backup-${stamp}.xlsx`
                        );
                        await refetchBackups();
                      } catch (err: any) {
                        setErrorMsg(err.message || 'Could not download Excel backup');
                      } finally {
                        setDownloadingKey(null);
                      }
                    }}
                    className="btn-primary h-10 px-4 text-xs"
                  >
                    <FileSpreadsheet className="w-4 h-4" strokeWidth={1.6} />
                    <span>
                      {downloadingKey === 'xlsx'
                        ? 'Preparing Excel...'
                        : 'Download Full Excel (.xlsx)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={downloadingKey !== null}
                    onClick={async () => {
                      setErrorMsg(null);
                      setDownloadingKey('zip');
                      try {
                        const stamp = new Date().toISOString().slice(0, 10);
                        await api.downloadFile(
                          '/backups/download/csv-bundle',
                          `VyapaarFlow-CSV-Backup-${stamp}.zip`
                        );
                      } catch (err: any) {
                        setErrorMsg(err.message || 'Could not download CSV zip');
                      } finally {
                        setDownloadingKey(null);
                      }
                    }}
                    className="btn-secondary h-10 px-4 text-xs"
                  >
                    <Download className="w-4 h-4" strokeWidth={1.6} />
                    <span>
                      {downloadingKey === 'zip' ? 'Preparing ZIP...' : 'Download All CSVs (.zip)'}
                    </span>
                  </button>
                </div>

                {/* Individual CSV Table Exports */}
                <div className="pt-3 border-t border-khata-rule space-y-2.5">
                  <div className="text-xs font-medium text-ink-secondary">
                    Individual CSV tables (UTF-8 Excel compatible)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: 'products', label: 'Products CSV' },
                      { id: 'sales', label: 'Sales Bills CSV' },
                      { id: 'customers_udhaar', label: 'Udhaar Customers CSV' },
                      { id: 'suppliers', label: 'Suppliers CSV' },
                      { id: 'expenses', label: 'Expenses CSV' },
                      { id: 'nightly_galla', label: 'Nightly Galla CSV' }
                    ].map((csv) => (
                      <button
                        key={csv.id}
                        type="button"
                        disabled={downloadingKey !== null}
                        onClick={async () => {
                          setErrorMsg(null);
                          setDownloadingKey(csv.id);
                          try {
                            const stamp = new Date().toISOString().slice(0, 10);
                            await api.downloadFile(
                              `/backups/download/csv/${csv.id}`,
                              `VyapaarFlow-${csv.id}-${stamp}.csv`
                            );
                          } catch (err: any) {
                            setErrorMsg(err.message || 'Could not download CSV');
                          } finally {
                            setDownloadingKey(null);
                          }
                        }}
                        className="btn-secondary h-8 px-3 text-xs"
                      >
                        <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>{csv.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Rolling Snapshots */}
                {backupStatus.snapshots.length > 0 && (
                  <div className="pt-3 border-t border-khata-rule space-y-2">
                    <div className="text-xs font-medium text-ink-secondary">
                      Rolling Snapshots on Disk ({backupStatus.snapshots.length} / 30 retained)
                    </div>
                    <div className="max-h-40 overflow-y-auto divide-y divide-khata-rule rounded-xl border border-khata-rule bg-khata-bg px-3">
                      {backupStatus.snapshots.slice(0, 8).map((snap) => (
                        <div
                          key={snap.name}
                          className="py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-mono text-ink-primary truncate">{snap.name}</span>
                          <span className="font-mono text-ink-muted shrink-0">
                            {(snap.sizeBytes / 1024).toFixed(1)} KB
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>

          {/* Connect Android Phone (Pocket Dukaan) */}
          {backupStatus && backupStatus.lanApiUrls?.length > 0 && (
            <div className={`khata-card ${isPhoneUI ? 'p-4' : 'p-6'} space-y-3`}>
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-ochre" strokeWidth={1.6} />
                <h3 className="text-sm font-medium text-ink-primary">
                  Connect Android Phone (Pocket Dukaan APK)
                </h3>
              </div>
              <p className="text-xs text-ink-secondary leading-relaxed">
                Keep this PC and your Android phone on the same Wi-Fi, then paste this URL into{' '}
                <strong>Shop Server Connection</strong> on the Android login screen and tap{' '}
                <strong>Test &amp; Save</strong>:
              </p>
              <div className="space-y-2">
                {backupStatus.lanApiUrls.map((url) => (
                  <div
                    key={url}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-khata-raised border border-khata-rule"
                  >
                    <span className="font-mono text-xs text-ink-primary truncate">{url}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(url).catch(() => {});
                        setCopiedUrl(url);
                        setTimeout(() => setCopiedUrl(null), 2000);
                      }}
                      className="btn-secondary h-7 px-2.5 text-xs shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>{copiedUrl === url ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <form
          onSubmit={handleSaveSettings}
          className={`khata-card ${isPhoneUI ? 'p-4' : 'p-6'} space-y-5 max-w-3xl`}
        >
          <div className={`grid ${isPhoneUI ? 'grid-cols-1 gap-3.5' : 'grid-cols-1 sm:grid-cols-2 gap-4'}`}>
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
            <div className={isPhoneUI ? '' : 'sm:col-span-2'}>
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
            <div className={isPhoneUI ? '' : 'sm:col-span-2'}>
              <label className="block text-xs text-ink-secondary mb-1">Receipt footer note</label>
              <input
                type="text"
                value={form.footerNote}
                onChange={(e) => setForm((f) => ({ ...f, footerNote: e.target.value }))}
                className="khata-input"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-khata-rule">
            {!canManage && (
              <span className="text-xs text-ink-muted">
                Shop owner or manager role required to edit shop settings.
              </span>
            )}
            <button
              type="submit"
              disabled={!canManage || savingSettings}
              className="btn-primary ml-auto"
            >
              {savingSettings ? 'Saving...' : t('common.save')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
