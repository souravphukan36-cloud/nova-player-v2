import React, { useState } from 'react';
import { Lock, Mail, User, Phone, KeyRound, CheckCircle2, AlertCircle, ShieldCheck, ArrowRight, Disc3 } from 'lucide-react';
import {
  submitAccessRequest,
  loginWithAccessCode,
  signInAdminWithGoogle,
  ActiveSessionUser,
} from '../services/memberAuthService';

interface AccessGateProps {
  onAuthenticated: (user: ActiveSessionUser) => void;
  onOpenAdmin: () => void;
  notice?: string | null;
}

export const AccessGate: React.FC<AccessGateProps> = ({
  onAuthenticated,
  onOpenAdmin,
  notice,
}) => {
  const [mode, setMode] = useState<'request' | 'code'>('code');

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

  return (
    <div
      className="h-[100dvh] w-full bg-black text-white flex flex-col justify-between px-5 py-8 sm:py-12 relative overflow-y-auto overflow-x-hidden"
      style={{ WebkitOverflowScrolling: 'touch' }}
    >
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col justify-center">
        {/* Brand Wordmark */}
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-11 h-11 rounded-2xl bg-[#111318] border border-white/12 flex items-center justify-center">
              <Disc3 className="w-6 h-6 text-violet-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white leading-none">
                NOVA Player
              </h1>
              <p className="text-xs text-neutral-400 mt-1 tracking-wide">
                Private Library · Invite Only · 1 Device
              </p>
            </div>
          </div>

          <h2 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] leading-[1.15] text-white">
            {mode === 'code' ? 'Enter your access code' : 'Request private access'}
          </h2>
          <p className="text-sm text-neutral-400 mt-2 leading-relaxed">
            {mode === 'code'
              ? 'Use the email you registered with and the unique code approved by the owner.'
              : 'Send your details for approval. Once accepted, your personal access code arrives by email.'}
          </p>
        </div>

        {/* Notice banner (e.g. revoked / device changed) */}
        {notice && !errorMsg && (
          <div className="mb-5 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-[13px] text-amber-200 leading-snug">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>{notice}</span>
          </div>
        )}

        {/* Inline error */}
        {errorMsg && (
          <div className="mb-5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 flex items-start gap-2.5 text-[13px] text-red-200 leading-snug">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Mode Switcher */}
        <div
          role="tablist"
          aria-label="Access options"
          className="grid grid-cols-2 p-1 rounded-xl bg-[#0E1015] border border-white/10 mb-6"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'code'}
            onClick={() => handleModeSwitch('code')}
            className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors duration-150 ${
              mode === 'code'
                ? 'bg-white text-black'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            Enter Code
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'request'}
            onClick={() => handleModeSwitch('request')}
            className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors duration-150 ${
              mode === 'request'
                ? 'bg-white text-black'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            Request Access
          </button>
        </div>

        {/* Form Card */}
        <div className="rounded-2xl bg-[#0B0D11] border border-white/10 p-5 sm:p-6">
          {mode === 'code' ? (
            <form onSubmit={handleCodeLogin} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-medium text-neutral-300 mb-1.5"
                >
                  Registered Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className="w-full min-h-[48px] pl-10 pr-4 rounded-xl bg-black border border-white/12 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="access-code"
                  className="block text-xs font-medium text-neutral-300 mb-1.5"
                >
                  Access Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                    className="w-full min-h-[48px] pl-10 pr-4 rounded-xl bg-black border border-white/12 text-sm text-white placeholder:text-neutral-600 font-mono tabular-nums tracking-[0.08em] focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
                <p className="mt-1.5 text-[12px] text-neutral-500 flex items-center gap-1.5">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Locks permanently to this device after first sign-in.</span>
                </p>
              </div>

              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full min-h-[48px] mt-2 rounded-xl bg-violet-600 hover:bg-violet-500 active:bg-violet-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <span>{isLoggingIn ? 'Verifying code...' : 'Unlock NOVA Player'}</span>
                {!isLoggingIn && <ArrowRight className="w-4 h-4" />}
              </button>

              <p className="text-[12px] text-neutral-500 text-center leading-relaxed pt-1">
                Can’t find your email? Check your <span className="text-neutral-300">Spam</span> or{' '}
                <span className="text-neutral-300">Promotions</span> folder and search{' '}
                <span className="text-neutral-300 font-medium">NOVA Player</span>.
              </p>
            </form>
          ) : reqSubmittedEmail ? (
            <div className="py-4 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6 text-emerald-400" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-white">Request received</h3>
                <p className="text-sm text-neutral-400 mt-1.5 leading-relaxed">
                  We saved your request for{' '}
                  <span className="text-white font-medium">{reqSubmittedEmail}</span>. Once the
                  owner approves it, your private code will arrive by email.
                </p>
                <div className="mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[12px] text-amber-200 leading-relaxed text-left">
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
                className="w-full min-h-[48px] rounded-xl bg-white text-black font-semibold text-sm hover:bg-neutral-200 transition-colors"
              >
                I have my code now
              </button>
            </div>
          ) : (
            <form onSubmit={handleRequestSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="req-name"
                  className="block text-xs font-medium text-neutral-300 mb-1.5"
                >
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                    className="w-full min-h-[48px] pl-10 pr-4 rounded-xl bg-black border border-white/12 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="req-email"
                  className="block text-xs font-medium text-neutral-300 mb-1.5"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="req-email"
                    type="email"
                    required
                    maxLength={160}
                    autoComplete="email"
                    value={reqEmail}
                    onChange={(e) => setReqEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className="w-full min-h-[48px] pl-10 pr-4 rounded-xl bg-black border border-white/12 text-sm text-white placeholder:text-neutral-600 focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="req-phone"
                  className="block text-xs font-medium text-neutral-300 mb-1.5"
                >
                  Phone Number <span className="text-neutral-500 font-normal">(Optional)</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="req-phone"
                    type="tel"
                    maxLength={30}
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full min-h-[48px] pl-10 pr-4 rounded-xl bg-black border border-white/12 text-sm text-white placeholder:text-neutral-600 font-mono tabular-nums focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmittingReq}
                className="w-full min-h-[48px] mt-2 rounded-xl bg-violet-600 hover:bg-violet-500 active:bg-violet-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <span>{isSubmittingReq ? 'Sending request...' : 'Submit Access Request'}</span>
                {!isSubmittingReq && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Subtle Owner / Admin footer */}
      <footer className="w-full max-w-md mx-auto pt-8 flex items-center justify-between gap-3 text-xs text-neutral-500">
        <button
          type="button"
          onClick={handleAdminGoogleSignIn}
          disabled={isAdminSigningIn}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-2 text-neutral-400 hover:text-white transition-colors"
        >
          <ShieldCheck className="w-4 h-4 text-violet-400" />
          <span>{isAdminSigningIn ? 'Opening Google...' : 'Owner Sign In'}</span>
        </button>
        <button
          type="button"
          onClick={onOpenAdmin}
          className="min-h-[44px] px-2 text-neutral-500 hover:text-neutral-300 transition-colors"
        >
          Admin Console
        </button>
      </footer>
    </div>
  );
};
