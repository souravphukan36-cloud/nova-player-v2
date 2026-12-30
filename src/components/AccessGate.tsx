import React, { useState } from 'react';
import { Lock, Mail, User, Phone, KeyRound, CheckCircle2, AlertCircle, ShieldCheck, ArrowRight, Disc3, Sun, Moon } from 'lucide-react';
import {
  submitAccessRequest,
  loginWithAccessCode,
  signInAdminWithGoogle,
  ActiveSessionUser,
} from '../services/memberAuthService';
import { getGlassTokens, isLightTheme } from '../utils/glassTheme';

interface AccessGateProps {
  onAuthenticated: (user: ActiveSessionUser) => void;
  onOpenAdmin: () => void;
  notice?: string | null;
}

function readInitialGateGlass(): 'warm-light-glass' | 'dark-smoked-glass' {
  if (typeof window === 'undefined') return 'warm-light-glass';
  try {
    const raw = window.localStorage.getItem('nova_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.theme) {
        return isLightTheme(parsed.theme) ? 'warm-light-glass' : 'dark-smoked-glass';
      }
    }
    const adminTheme = window.localStorage.getItem('nova_admin_glass_theme');
    if (adminTheme === 'dark') return 'dark-smoked-glass';
  } catch {}
  return 'warm-light-glass';
}

export const AccessGate: React.FC<AccessGateProps> = ({
  onAuthenticated,
  onOpenAdmin,
  notice,
}) => {
  const [gateTheme, setGateTheme] = useState<'warm-light-glass' | 'dark-smoked-glass'>(readInitialGateGlass);
  const [mode, setMode] = useState<'request' | 'code'>('code');

  const isLight = gateTheme === 'warm-light-glass';
  const glass = getGlassTokens(gateTheme);

  const toggleGateTheme = () => {
    const next = isLight ? 'dark-smoked-glass' : 'warm-light-glass';
    setGateTheme(next);
    try {
      const raw = window.localStorage.getItem('nova_settings');
      const parsed = raw ? JSON.parse(raw) : {};
      window.localStorage.setItem('nova_settings', JSON.stringify({ ...parsed, theme: next }));
    } catch {}
  };

  // Request Access form
  const [name, setName] = useState('');
  const [reqEmail, setReqEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [isSubmittingReq, setIsSubmittingReq] = useState(false);
  const [reqSubmittedEmail, setReqSubmittedEmail] = useState<string | null>(null);

  // Enter Code form
  const [loginEmail, setLoginEmail] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Admin quick sign-in
  const [isAdminSigningIn, setIsAdminSigningIn] = useState(false);

  // Feedback
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleModeSwitch = (next: 'request' | 'code') => {
    setMode(next);
    setErrorMsg(null);
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsSubmittingReq(true);
    try {
      await submitAccessRequest({
        name,
        email: reqEmail,
        phone: phone || undefined,
      });
      setReqSubmittedEmail(reqEmail.trim().toLowerCase());
      setLoginEmail(reqEmail.trim().toLowerCase());
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Unable to submit request.';
      if (raw.startsWith('{') && raw.includes('permission')) {
        setErrorMsg('Please check your name and email format and try again.');
      } else {
        setErrorMsg(raw);
      }
    } finally {
      setIsSubmittingReq(false);
    }
  };

  const handleCodeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!loginEmail.trim() || !accessCode.trim()) {
      setErrorMsg('Enter both your registered email and access code.');
      return;
    }
    setIsLoggingIn(true);
    try {
      const user = await loginWithAccessCode({
        email: loginEmail,
        code: accessCode,
      });
      onAuthenticated(user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleAdminGoogleSignIn = async () => {
    setErrorMsg(null);
    setIsAdminSigningIn(true);
    try {
      const user = await signInAdminWithGoogle();
      onAuthenticated(user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Admin sign-in cancelled.';
      setErrorMsg(msg);
    } finally {
      setIsAdminSigningIn(false);
    }
  };

  const primaryBtnCls = isLight
    ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-[0_6px_18px_rgba(37,99,235,0.28)]'
    : 'bg-blue-500 hover:bg-blue-400 text-white shadow-[0_6px_20px_rgba(59,130,246,0.32)]';

  return (
    <div
      className={`h-[100dvh] w-full flex flex-col justify-between px-5 py-6 sm:py-10 relative overflow-y-auto overflow-x-hidden ${
        isLight ? 'text-slate-900' : 'text-white'
      }`}
      style={{ WebkitOverflowScrolling: 'touch' }}
    >
      {/* Fixed Shared Wallpaper Backdrop */}
      {glass.wallpaper && (
        <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
          <img
            src={glass.wallpaper}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-cover scale-[1.04] transition-opacity duration-500"
          />
          <div className={`absolute inset-0 transition-colors duration-300 ${glass.scrim}`} />
        </div>
      )}

      {/* Top Theme Toggle */}
      <div className="relative z-10 w-full max-w-md mx-auto flex justify-end mb-3">
        <button
          type="button"
          onClick={toggleGateTheme}
          className={`px-3.5 min-h-[38px] rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${glass.chip}`}
          aria-label="Toggle glass theme"
        >
          {isLight ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          <span>{isLight ? 'Dark Glass' : 'Light Glass'}</span>
        </button>
      </div>

      <div className="relative z-10 w-full max-w-md mx-auto flex-1 flex flex-col justify-center">
        {/* Main Frosted Shell */}
        <div className={`rounded-[28px] p-6 sm:p-7 ${glass.shell}`}>
          {/* Brand Wordmark */}
          <div className="mb-6">
            <div className="flex items-center gap-3 mb-4">
              <div className={`w-11 h-11 rounded-2xl flex items-center justify-center ${primaryBtnCls}`}>
                <Disc3 className="w-6 h-6" />
              </div>
              <div>
                <h1 className={`text-xl font-bold tracking-tight leading-none ${glass.heading}`}>
                  NOVA Player
                </h1>
                <p className={`text-xs mt-1 tracking-wide ${glass.muted}`}>
                  Private Library · Invite Only · 1 Device
                </p>
              </div>
            </div>

            <h2 className={`text-[24px] sm:text-[26px] font-bold tracking-[-0.03em] leading-[1.18] ${glass.heading}`}>
              {mode === 'code' ? 'Enter your access code' : 'Request private access'}
            </h2>
            <p className={`text-xs sm:text-sm mt-1.5 leading-relaxed ${glass.muted}`}>
              {mode === 'code'
                ? 'Use the email you registered with and the unique code approved by the owner.'
                : 'Send your details for approval. Once accepted, your personal access code arrives by email.'}
            </p>
          </div>

          {/* Notice banner */}
          {notice && !errorMsg && (
            <div className={`mb-4 p-3 rounded-2xl border flex items-start gap-2.5 text-[12px] leading-snug ${
              isLight
                ? 'bg-amber-500/12 border-amber-600/25 text-amber-900'
                : 'bg-amber-500/15 border-amber-400/30 text-amber-200'
            }`}>
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {/* Inline error */}
          {errorMsg && (
            <div className={`mb-4 p-3 rounded-2xl border flex items-start gap-2.5 text-[12px] leading-snug ${
              isLight
                ? 'bg-rose-500/12 border-rose-600/25 text-rose-900'
                : 'bg-rose-500/15 border-rose-400/30 text-rose-200'
            }`}>
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Mode Switcher */}
          <div
            role="tablist"
            aria-label="Access options"
            className={`grid grid-cols-2 p-1 rounded-2xl mb-5 ${glass.subRow}`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'code'}
              onClick={() => handleModeSwitch('code')}
              className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-all duration-150 ${
                mode === 'code'
                  ? primaryBtnCls
                  : isLight ? 'text-slate-600 hover:text-slate-900' : 'text-white/60 hover:text-white'
              }`}
            >
              Enter Code
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'request'}
              onClick={() => handleModeSwitch('request')}
              className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-all duration-150 ${
                mode === 'request'
                  ? primaryBtnCls
                  : isLight ? 'text-slate-600 hover:text-slate-900' : 'text-white/60 hover:text-white'
              }`}
            >
              Request Access
            </button>
          </div>

          {mode === 'code' ? (
            <form onSubmit={handleCodeLogin} className="space-y-3.5">
              <div>
                <label
                  htmlFor="login-email"
                  className={`block text-xs font-semibold mb-1.5 ${isLight ? 'text-slate-700' : 'text-white/80'}`}
                >
                  Registered Email
                </label>
                <div className="relative">
                  <Mail className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${glass.subtle}`} />
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className={`w-full min-h-[46px] pl-10 pr-4 rounded-xl text-sm focus:outline-none transition-colors ${glass.input}`}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="access-code"
                  className={`block text-xs font-semibold mb-1.5 ${isLight ? 'text-slate-700' : 'text-white/80'}`}
                >
                  Access Code
                </label>
                <div className="relative">
                  <KeyRound className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${glass.subtle}`} />
                  <input
                    id="access-code"
                    type="text"
                    required
                    autoComplete="one-time-code"
                    autoCapitalize="characters"
                    spellCheck={false}
                    value={accessCode}
                    onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                    placeholder="NOVA-XXXX-XXXX"
                    className={`w-full min-h-[46px] pl-10 pr-4 rounded-xl text-sm font-mono tabular-nums tracking-[0.08em] focus:outline-none transition-colors ${glass.input}`}
                  />
                </div>
                <p className={`mt-1.5 text-[11px] flex items-center gap-1.5 ${glass.subtle}`}>
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Locks permanently to this device after first sign-in.</span>
                </p>
              </div>

              <button
                type="submit"
                disabled={isLoggingIn}
                className={`w-full min-h-[46px] mt-1 rounded-xl disabled:opacity-60 font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${primaryBtnCls}`}
              >
                <span>{isLoggingIn ? 'Verifying code...' : 'Unlock NOVA Player'}</span>
                {!isLoggingIn && <ArrowRight className="w-4 h-4" />}
              </button>

              <p className={`text-[11px] text-center leading-relaxed pt-1 ${glass.subtle}`}>
                Can’t find your email? Check your <span className={`font-semibold ${glass.heading}`}>Spam</span> or{' '}
                <span className={`font-semibold ${glass.heading}`}>Promotions</span> folder and search{' '}
                <span className={`font-semibold ${glass.heading}`}>NOVA Player</span>.
              </p>
            </form>
          ) : reqSubmittedEmail ? (
            <div className="py-4 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
                <CheckCircle2 className={`w-6 h-6 ${isLight ? 'text-emerald-600' : 'text-emerald-400'}`} />
              </div>
              <div>
                <h3 className={`text-lg font-semibold ${glass.heading}`}>Request received</h3>
                <p className={`text-sm mt-1.5 leading-relaxed ${glass.muted}`}>
                  We saved your request for{' '}
                  <span className={`font-semibold ${glass.heading}`}>{reqSubmittedEmail}</span>. Once the
                  owner approves it, your private code will arrive by email.
                </p>
                <div className={`mt-3 p-3 rounded-xl border text-[12px] leading-relaxed text-left ${
                  isLight
                    ? 'bg-amber-500/12 border-amber-600/25 text-amber-900'
                    : 'bg-amber-500/12 border-amber-400/25 text-amber-200'
                }`}>
                  Tip: After approval, please check both your <strong>Inbox</strong> and{' '}
                  <strong>Spam / Promotions</strong> folder (search <strong>NOVA Player</strong>)
                  and mark it <strong>Not spam</strong>.
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReqSubmittedEmail(null);
                  setMode('code');
                }}
                className={`w-full min-h-[46px] rounded-xl font-semibold text-sm transition-colors ${primaryBtnCls}`}
              >
                I have my code now
              </button>
            </div>
          ) : (
            <form onSubmit={handleRequestSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="req-name"
                  className={`block text-xs font-semibold mb-1.5 ${isLight ? 'text-slate-700' : 'text-white/80'}`}
                >
                  Full Name
                </label>
                <div className="relative">
                  <User className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${glass.subtle}`} />
                  <input
                    id="req-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className={`w-full min-h-[46px] pl-10 pr-4 rounded-xl text-sm focus:outline-none transition-colors ${glass.input}`}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="req-email"
                  className={`block text-xs font-semibold mb-1.5 ${isLight ? 'text-slate-700' : 'text-white/80'}`}
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${glass.subtle}`} />
                  <input
                    id="req-email"
                    type="email"
                    required
                    maxLength={160}
                    autoComplete="email"
                    value={reqEmail}
                    onChange={(e) => setReqEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className={`w-full min-h-[46px] pl-10 pr-4 rounded-xl text-sm focus:outline-none transition-colors ${glass.input}`}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="req-phone"
                  className={`block text-xs font-semibold mb-1.5 ${isLight ? 'text-slate-700' : 'text-white/80'}`}
                >
                  Phone Number <span className={`font-normal ${glass.subtle}`}>(Optional)</span>
                </label>
                <div className="relative">
                  <Phone className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${glass.subtle}`} />
                  <input
                    id="req-phone"
                    type="tel"
                    maxLength={30}
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className={`w-full min-h-[46px] pl-10 pr-4 rounded-xl text-sm font-mono tabular-nums focus:outline-none transition-colors ${glass.input}`}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmittingReq}
                className={`w-full min-h-[46px] mt-1 rounded-xl disabled:opacity-60 font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${primaryBtnCls}`}
              >
                <span>{isSubmittingReq ? 'Sending request...' : 'Submit Access Request'}</span>
                {!isSubmittingReq && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Subtle Owner / Admin footer */}
      <footer className="relative z-10 w-full max-w-md mx-auto pt-5 flex items-center justify-between gap-3 text-xs">
        <button
          type="button"
          onClick={handleAdminGoogleSignIn}
          disabled={isAdminSigningIn}
          className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-full font-semibold transition-colors ${glass.chip}`}
        >
          <ShieldCheck className={`w-4 h-4 ${isLight ? 'text-blue-600' : 'text-blue-400'}`} />
          <span>{isAdminSigningIn ? 'Opening Google...' : 'Owner Sign In'}</span>
        </button>
        <button
          type="button"
          onClick={onOpenAdmin}
          className={`min-h-[40px] px-3.5 rounded-full font-semibold transition-colors ${glass.chip}`}
        >
          Admin Console
        </button>
      </footer>
    </div>
  );
};
