import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Lock, Store as StoreIcon, KeyRound, CheckCircle2, LogOut } from 'lucide-react';
import type { AppLanguage } from '@vyapaarflow/shared';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../i18n/LanguageContext';
import {
  api,
  getApiBaseUrl,
  isNativeMobileApp,
  setCustomApiBaseUrl,
  testServerConnection
} from '../lib/api';

export type AuthView = 'login' | 'register' | 'reset' | 'update-password' | 'onboarding';

const TURNSTILE_SITE_KEY =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_TURNSTILE_SITE_KEY) || '';

const LANG_OPTIONS: { code: AppLanguage; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'mr', label: 'मराठी' }
];

interface AuthPageProps {
  initialView?: AuthView;
}

export const AuthPage: React.FC<AuthPageProps> = ({ initialView = 'login' }) => {
  const {
    login,
    register,
    completeOnboarding,
    requestPasswordReset,
    updatePassword,
    retryConnection,
    logout,
    isSupabaseAuth,
    isPasswordRecovery,
    isAuthenticated,
    needsOnboarding,
    pendingEmail,
    connectionError
  } = useStore();
  const { t, language, setLanguage } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();

  const [view, setView] = useState<AuthView>(initialView);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    (location.state as { authError?: string } | null)?.authError || null
  );
  const [notice, setNotice] = useState<string | null>(null);

  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [regForm, setRegForm] = useState({
    name: '',
    shopName: '',
    mobile: '',
    city: '',
    email: '',
    password: ''
  });
  const [onboardForm, setOnboardForm] = useState({
    name: '',
    shopName: '',
    mobile: '',
    city: ''
  });
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());
  const [serverStatus, setServerStatus] = useState<{
    state: 'checking' | 'ok' | 'error';
    message: string;
  }>({ state: 'checking', message: 'Checking shop server...' });
  const nativeMobile = isNativeMobileApp();
  const turnstileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!nativeMobile) return;
    let active = true;
    testServerConnection().then((res) => {
      if (!active) return;
      if (res.ok) {
        setServerStatus({
          state: 'ok',
          message: `Connected (${res.latencyMs ?? 0}ms)`
        });
      } else {
        setServerStatus({
          state: 'error',
          message: res.error || 'Shop server not reachable'
        });
      }
    });
    return () => {
      active = false;
    };
  }, [nativeMobile]);

  useEffect(() => {
    setView(initialView);
    setError((location.state as { authError?: string } | null)?.authError || null);
    setNotice(null);
    setTurnstileToken('');
  }, [initialView, location.state]);

  // Load Cloudflare Turnstile widget only when a site key is explicitly configured
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || (view !== 'register' && view !== 'reset')) return;

    const renderWidget = () => {
      const ts = (window as any).turnstile;
      if (!ts || !turnstileRef.current) return;
      turnstileRef.current.innerHTML = '';
      ts.render(turnstileRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token: string) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken('')
      });
    };

    if ((window as any).turnstile) {
      renderWidget();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = renderWidget;
    document.head.appendChild(script);
  }, [view]);

  const switchView = (next: 'login' | 'register' | 'reset') => {
    const pathMap: Record<'login' | 'register' | 'reset', string> = {
      login: '/login',
      register: '/signup',
      reset: '/forgot-password'
    };
    setError(null);
    setNotice(null);
    setTurnstileToken('');
    navigate(pathMap[next], { state: location.state });
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await login(loginForm.email.trim(), loginForm.password);
    } catch (err: any) {
      setError(err.message || 'Sign in failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await register({
        name: regForm.name.trim(),
        shopName: regForm.shopName.trim(),
        mobile: regForm.mobile.trim(),
        city: regForm.city.trim(),
        email: regForm.email.trim(),
        password: regForm.password,
        ...(turnstileToken ? { turnstileToken } : {})
      });
      if (result.requiresEmailConfirmation) {
        setNotice(t('auth.confirmEmailNotice'));
      }
    } catch (err: any) {
      setError(err.message || 'Could not create shop account');
    } finally {
      setBusy(false);
    }
  };

  const handleOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await completeOnboarding({
        name: onboardForm.name.trim(),
        shopName: onboardForm.shopName.trim(),
        mobile: onboardForm.mobile.trim(),
        city: onboardForm.city.trim()
      });
      navigate('/dashboard', { replace: true });
    } catch (err: any) {
      setError(err.message || 'Could not finish shop setup');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (isSupabaseAuth) {
        await requestPasswordReset(resetEmail.trim());
        setResetRequested(true);
        setNotice(t('auth.resetEmailSent'));
      } else {
        const res = await api.post(
          '/auth/forgot-password',
          {
            email: resetEmail.trim(),
            ...(turnstileToken ? { turnstileToken } : {})
          },
          { skipAuthRefresh: true }
        );
        setResetRequested(true);
        setNotice(res.message || 'Reset instructions issued');
        if (res.devResetToken) {
          setResetToken(res.devResetToken);
        }
      }
    } catch (err: any) {
      setError(err.message || 'Could not request password reset');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteLegacyReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await api.post(
        '/auth/reset-password',
        {
          email: resetEmail.trim(),
          token: resetToken.trim(),
          newPassword: resetPassword
        },
        { skipAuthRefresh: true }
      );
      setResetRequested(false);
      setResetToken('');
      setResetPassword('');
      setLoginForm({ email: resetEmail.trim(), password: '' });
      navigate('/login', { replace: true });
      setNotice(res.message || 'Password updated. Sign in with your new password.');
    } catch (err: any) {
      setError(err.message || 'Could not reset password');
    } finally {
      setBusy(false);
    }
  };

  const handleSupabaseUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (resetPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setBusy(true);
    try {
      await updatePassword(resetPassword);
      setResetPassword('');
      setConfirmPassword('');
      setNotice('Password updated. Opening your shop ledger...');
      setTimeout(() => navigate('/dashboard', { replace: true }), 900);
    } catch (err: any) {
      setError(err.message || 'Could not update password');
    } finally {
      setBusy(false);
    }
  };

  const heading =
    view === 'login'
      ? t('auth.signInTitle')
      : view === 'register'
        ? t('auth.registerTitle')
        : view === 'onboarding'
          ? t('auth.onboardingTitle')
          : view === 'update-password'
            ? t('auth.updatePasswordTitle')
            : t('auth.resetTitle');

  const subtitle =
    view === 'login'
      ? t('auth.signInSubtitle')
      : view === 'register'
        ? t('auth.registerSubtitle')
        : view === 'onboarding'
          ? t('auth.onboardingSubtitle')
          : view === 'update-password'
            ? t('auth.updatePasswordSubtitle')
            : isSupabaseAuth
              ? t('auth.resetSupabaseSubtitle')
              : t('auth.resetSubtitle');

  return (
    <div className="min-h-screen bg-khata-bg text-ink-primary flex flex-col">
      {/* Minimal Top Bar */}
      <header className="h-14 px-4 sm:px-8 border-b border-khata-rule bg-khata-card flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-ochre text-white flex items-center justify-center font-mono text-xs font-medium shrink-0">
            VF
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-semibold leading-none tracking-tight">VyapaarFlow</div>
            <div className="text-[11px] text-ink-muted mt-0.5 truncate">{t('app.tagline')}</div>
          </div>
        </div>

        <div className="inline-flex items-center p-0.5 rounded-lg bg-khata-raised border border-khata-rule shrink-0">
          {LANG_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              onClick={() => setLanguage(opt.code)}
              className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors ${
                language === opt.code
                  ? 'bg-khata-card text-ink-primary shadow-khata'
                  : 'text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Auth Container */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-[440px] space-y-5">
          <div className="space-y-1">
            <h1 className="text-2xl font-medium tracking-tight text-ink-primary">{heading}</h1>
            <p className="text-sm text-ink-secondary">{subtitle}</p>
          </div>

          <div className="khata-card border-t-2 border-t-ochre p-5 sm:p-6 space-y-5">
            {/* Mode Switcher (Sign in vs Create shop) */}
            {(view === 'login' || view === 'register' || view === 'reset') && (
              <div className="grid grid-cols-2 p-1 rounded-lg bg-khata-raised border border-khata-rule">
                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className={`h-8 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                    view === 'login'
                      ? 'bg-khata-card text-ink-primary shadow-khata'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>{t('auth.signIn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchView('register')}
                  className={`h-8 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                    view === 'register'
                      ? 'bg-khata-card text-ink-primary shadow-khata'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <StoreIcon className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>{t('auth.createShop')}</span>
                </button>
              </div>
            )}

            {(error || connectionError) && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-lg bg-vermilion-soft border border-vermilion/25 text-vermilion text-xs leading-relaxed"
              >
                {error || connectionError}
              </div>
            )}

            {notice && (
              <div className="px-3.5 py-2.5 rounded-lg bg-forest-soft border border-forest/25 text-forest text-xs leading-relaxed flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                <span>{notice}</span>
              </div>
            )}

            {view === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="auth-email" className="block text-xs text-ink-secondary mb-1">
                    {t('auth.email')}
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={loginForm.email}
                    onChange={(e) => setLoginForm((f) => ({ ...f, email: e.target.value }))}
                    placeholder="owner@yourshop.in"
                    className="khata-input"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="auth-password" className="text-xs text-ink-secondary">
                      {t('auth.password')}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(loginForm.email);
                        setResetRequested(false);
                        switchView('reset');
                      }}
                      className="text-xs text-ochre hover:text-ochre-hover"
                    >
                      {t('auth.forgotPassword')}
                    </button>
                  </div>
                  <input
                    id="auth-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={loginForm.password}
                    onChange={(e) => setLoginForm((f) => ({ ...f, password: e.target.value }))}
                    placeholder="••••••••"
                    className="khata-input"
                  />
                </div>

                <button type="submit" disabled={busy} className="btn-primary w-full h-11">
                  {busy ? t('auth.signingIn') : t('auth.signIn')}
                </button>
              </form>
            )}

            {view === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-ink-secondary mb-1">
                      {t('auth.ownerName')}
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={regForm.name}
                      onChange={(e) => setRegForm((f) => ({ ...f, name: e.target.value }))}
                      className="khata-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ink-secondary mb-1">
                      {t('auth.shopName')}
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={regForm.shopName}
                      onChange={(e) => setRegForm((f) => ({ ...f, shopName: e.target.value }))}
                      className="khata-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ink-secondary mb-1">Mobile</label>
                    <input
                      type="tel"
                      required
                      minLength={8}
                      value={regForm.mobile}
                      onChange={(e) => setRegForm((f) => ({ ...f, mobile: e.target.value }))}
                      placeholder="10-digit mobile number"
                      className="khata-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ink-secondary mb-1">City</label>
                    <input
                      type="text"
                      value={regForm.city}
                      onChange={(e) => setRegForm((f) => ({ ...f, city: e.target.value }))}
                      placeholder="City"
                      className="khata-input"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-ink-secondary mb-1">{t('auth.email')}</label>
                  <input
                    type="email"
                    required
                    value={regForm.email}
                    onChange={(e) => setRegForm((f) => ({ ...f, email: e.target.value }))}
                    className="khata-input"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ink-secondary mb-1">
                    {t('auth.passwordMin')}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={regForm.password}
                    onChange={(e) => setRegForm((f) => ({ ...f, password: e.target.value }))}
                    className="khata-input"
                  />
                </div>

                {TURNSTILE_SITE_KEY && <div ref={turnstileRef} className="pt-1" />}

                <button type="submit" disabled={busy} className="btn-primary w-full h-11">
                  {busy ? t('auth.creating') : t('auth.createShop')}
                </button>
              </form>
            )}

            {view === 'onboarding' && (
              <form onSubmit={handleOnboarding} className="space-y-3.5">
                {pendingEmail && (
                  <div className="px-3 py-2 rounded-lg bg-khata-raised border border-khata-rule text-xs text-ink-secondary font-mono truncate">
                    {pendingEmail}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-ink-secondary mb-1">
                      {t('auth.ownerName')}
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={onboardForm.name}
                      onChange={(e) => setOnboardForm((f) => ({ ...f, name: e.target.value }))}
                      className="khata-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ink-secondary mb-1">
                      {t('auth.shopName')}
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={onboardForm.shopName}
                      onChange={(e) => setOnboardForm((f) => ({ ...f, shopName: e.target.value }))}
                      className="khata-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ink-secondary mb-1">Mobile</label>
                    <input
                      type="tel"
                      required
                      minLength={8}
                      value={onboardForm.mobile}
                      onChange={(e) => setOnboardForm((f) => ({ ...f, mobile: e.target.value }))}
                      placeholder="10-digit mobile number"
                      className="khata-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ink-secondary mb-1">City</label>
                    <input
                      type="text"
                      value={onboardForm.city}
                      onChange={(e) => setOnboardForm((f) => ({ ...f, city: e.target.value }))}
                      placeholder="City"
                      className="khata-input"
                    />
                  </div>
                </div>

                <button type="submit" disabled={busy} className="btn-primary w-full h-11">
                  {busy ? t('auth.creating') : t('auth.completeSetup')}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    void logout().then(() => navigate('/login', { replace: true }));
                  }}
                  className="btn-ghost w-full h-9 text-xs text-ink-secondary"
                >
                  <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>{t('auth.signOut')}</span>
                </button>
              </form>
            )}

            {view === 'reset' && (
              <div className="space-y-4">
                {!resetRequested || isSupabaseAuth ? (
                  <form onSubmit={handleRequestReset} className="space-y-4">
                    <div>
                      <label className="block text-xs text-ink-secondary mb-1">
                        {t('auth.email')}
                      </label>
                      <input
                        type="email"
                        required
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        className="khata-input"
                      />
                    </div>
                    {TURNSTILE_SITE_KEY && <div ref={turnstileRef} className="pt-1" />}
                    <button type="submit" disabled={busy} className="btn-primary w-full h-10">
                      <KeyRound className="w-4 h-4" strokeWidth={1.5} />
                      <span>
                        {isSupabaseAuth ? t('auth.sendResetLink') : t('auth.sendResetToken')}
                      </span>
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleCompleteLegacyReset} className="space-y-3.5">
                    <div>
                      <label className="block text-xs text-ink-secondary mb-1">
                        {t('auth.resetToken')}
                      </label>
                      <input
                        type="text"
                        required
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        className="khata-input font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-ink-secondary mb-1">
                        {t('auth.newPassword')}
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={resetPassword}
                        onChange={(e) => setResetPassword(e.target.value)}
                        className="khata-input"
                      />
                    </div>
                    <button type="submit" disabled={busy} className="btn-primary w-full h-10">
                      {t('auth.updatePassword')}
                    </button>
                  </form>
                )}

                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className="btn-ghost w-full h-9 text-xs"
                >
                  {t('auth.backToSignIn')}
                </button>
              </div>
            )}

            {view === 'update-password' && (
              <div className="space-y-4">
                {isSupabaseAuth && (isPasswordRecovery || isAuthenticated || needsOnboarding) ? (
                  <form onSubmit={handleSupabaseUpdatePassword} className="space-y-3.5">
                    <div>
                      <label className="block text-xs text-ink-secondary mb-1">
                        {t('auth.newPassword')}
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={resetPassword}
                        onChange={(e) => setResetPassword(e.target.value)}
                        className="khata-input"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-ink-secondary mb-1">
                        {t('auth.confirmPassword')}
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="khata-input"
                      />
                    </div>
                    <button type="submit" disabled={busy} className="btn-primary w-full h-10">
                      {t('auth.updatePassword')}
                    </button>
                  </form>
                ) : (
                  <div className="space-y-3 text-xs text-ink-secondary">
                    <p>{t('auth.resetLinkExpired')}</p>
                    <button
                      type="button"
                      onClick={() => navigate('/forgot-password', { replace: true })}
                      className="btn-primary w-full h-10"
                    >
                      {t('auth.sendResetLink')}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => navigate('/login', { replace: true })}
                  className="btn-ghost w-full h-9 text-xs"
                >
                  {t('auth.backToSignIn')}
                </button>
              </div>
            )}
          </div>

          {nativeMobile && (
            <div className="khata-card p-4 text-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-ink-primary">Shop Server Connection</span>
                <span
                  className={`px-2 py-0.5 rounded font-mono text-[11px] ${
                    serverStatus.state === 'ok'
                      ? 'bg-forest-soft text-forest'
                      : serverStatus.state === 'checking'
                        ? 'bg-khata-raised text-ink-secondary'
                        : 'bg-vermilion-soft text-vermilion'
                  }`}
                >
                  {serverStatus.state === 'ok'
                    ? serverStatus.message
                    : serverStatus.state === 'checking'
                      ? 'Checking...'
                      : 'Not connected'}
                </span>
              </div>
              {serverStatus.state === 'error' && (
                <p className="text-[11px] text-vermilion leading-relaxed">{serverStatus.message}</p>
              )}
              <div className="flex gap-2">
                <input
                  type="url"
                  value={serverUrlInput}
                  onChange={(e) => setServerUrlInput(e.target.value)}
                  placeholder="http://192.168.1.5:5000/api"
                  className="khata-input h-9 text-xs font-mono flex-1 min-w-0"
                />
                <button
                  type="button"
                  onClick={async () => {
                    setError(null);
                    setNotice(null);
                    const saved = setCustomApiBaseUrl(serverUrlInput);
                    setServerUrlInput(saved);
                    setServerStatus({ state: 'checking', message: 'Testing...' });
                    const res = await testServerConnection(saved);
                    if (res.ok) {
                      setServerStatus({
                        state: 'ok',
                        message: `Connected (${res.latencyMs ?? 0}ms)`
                      });
                      setNotice(`Connected to shop server: ${res.url}`);
                      await retryConnection();
                    } else {
                      setServerStatus({
                        state: 'error',
                        message: res.error || 'Could not reach server'
                      });
                    }
                  }}
                  className="btn-secondary h-9 px-3 text-xs shrink-0"
                >
                  Test &amp; Save
                </button>
              </div>
              <p className="text-[11px] text-ink-muted leading-relaxed">
                Open VyapaarFlow Desktop on your PC (same Wi-Fi) → Plans &amp; Settings → Backups to view your PC&apos;s exact Wi-Fi server URL.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
