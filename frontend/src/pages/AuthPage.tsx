import React, { useEffect, useRef, useState } from 'react';
import { Lock, Store as StoreIcon, KeyRound, CheckCircle2 } from 'lucide-react';
import type { AppLanguage } from '@vyapaarflow/shared';
import { useStore } from '../context/StoreContext';
import { useLanguage } from '../i18n/LanguageContext';
import { api } from '../lib/api';

type AuthView = 'login' | 'register' | 'reset';

const TURNSTILE_SITE_KEY =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_TURNSTILE_SITE_KEY) || '';

const LANG_OPTIONS: { code: AppLanguage; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'mr', label: 'मराठी' }
];

export const AuthPage: React.FC = () => {
  const { login, register } = useStore();
  const { t, language, setLanguage } = useLanguage();

  const [view, setView] = useState<AuthView>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef<HTMLDivElement>(null);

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

  const switchView = (next: AuthView) => {
    setView(next);
    setError(null);
    setNotice(null);
    setTurnstileToken('');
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
      await register({
        name: regForm.name.trim(),
        shopName: regForm.shopName.trim(),
        mobile: regForm.mobile.trim(),
        city: regForm.city.trim(),
        email: regForm.email.trim(),
        password: regForm.password,
        ...(turnstileToken ? { turnstileToken } : {})
      });
    } catch (err: any) {
      setError(err.message || 'Could not create shop account');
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
    } catch (err: any) {
      setError(err.message || 'Could not request password reset');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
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
      setView('login');
      setNotice(res.message || 'Password updated. Sign in with your new password.');
    } catch (err: any) {
      setError(err.message || 'Could not reset password');
    } finally {
      setBusy(false);
    }
  };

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
            <h1 className="text-2xl font-medium tracking-tight text-ink-primary">
              {view === 'login'
                ? t('auth.signInTitle')
                : view === 'register'
                  ? t('auth.registerTitle')
                  : t('auth.resetTitle')}
            </h1>
            <p className="text-sm text-ink-secondary">
              {view === 'login'
                ? t('auth.signInSubtitle')
                : view === 'register'
                  ? t('auth.registerSubtitle')
                  : t('auth.resetSubtitle')}
            </p>
          </div>

          <div className="khata-card border-t-2 border-t-ochre p-5 sm:p-6 space-y-5">
            {/* Mode Switcher */}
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

            {error && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-lg bg-vermilion-soft border border-vermilion/25 text-vermilion text-xs leading-relaxed"
              >
                {error}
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
                    placeholder="ramesh@ganeshkirana.in"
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

                {/* Demo Accounts Helper for Local Evaluation & RBAC Testing */}
                <div className="pt-4 border-t border-khata-rule space-y-2">
                  <div className="text-[11px] text-ink-muted">{t('auth.demoQuickFill')}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setLoginForm({
                          email: 'ramesh@ganeshkirana.in',
                          password: 'Demo@1234'
                        })
                      }
                      className="btn-secondary h-9 px-3 text-xs justify-between"
                    >
                      <span>Owner demo</span>
                      <span className="font-mono text-[10px] text-ochre-dark">OWNER</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLoginForm({
                          email: 'staff@ganeshkirana.in',
                          password: 'Staff@1234'
                        })
                      }
                      className="btn-secondary h-9 px-3 text-xs justify-between"
                    >
                      <span>Cashier demo</span>
                      <span className="font-mono text-[10px] text-ink-muted">CASHIER</span>
                    </button>
                  </div>
                </div>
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
                      placeholder="9822011223"
                      className="khata-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-ink-secondary mb-1">City</label>
                    <input
                      type="text"
                      value={regForm.city}
                      onChange={(e) => setRegForm((f) => ({ ...f, city: e.target.value }))}
                      placeholder="Pune"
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

            {view === 'reset' && (
              <div className="space-y-4">
                {!resetRequested ? (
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
                      <span>{t('auth.sendResetToken')}</span>
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleCompleteReset} className="space-y-3.5">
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
          </div>
        </div>
      </main>
    </div>
  );
};
