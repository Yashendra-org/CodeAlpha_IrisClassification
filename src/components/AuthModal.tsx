import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, Lock, X } from 'lucide-react';
import { api, ApiError, setAccessToken } from '../api';
import type { PublicUser } from '../types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AuthModalProps {
  open: boolean;
  reason?: string | null;
  prefilledEmail?: string;
  sessionExpired?: boolean;
  onClose: () => void;
  onAuthenticated: (user: PublicUser) => void;
}

export function AuthModal({
  open,
  reason,
  prefilledEmail = '',
  sessionExpired = false,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [organization, setOrganization] = useState('');
  const [email, setEmail] = useState(prefilledEmail);
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ fullName?: string; email?: string; password?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [retryCountdown, setRetryCountdown] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      if (prefilledEmail) setEmail(prefilledEmail);
      setServerError(null);
      setFieldErrors({});
      if (sessionExpired) setMode('login');
    }
  }, [open, prefilledEmail, sessionExpired]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const timer = window.setInterval(() => {
      setRetryCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryCountdown]);

  if (!open) return null;

  const validateEmailField = (val: string) => {
    if (!val.trim()) return 'Email address is required.';
    if (!EMAIL_RE.test(val.trim())) return 'Enter a valid email (e.g., name@domain.com).';
    return undefined;
  };

  const validatePasswordField = (val: string, currentMode: 'login' | 'register') => {
    if (!val) return 'Password is required.';
    if (currentMode === 'register' && val.length < 8) return 'Password must be at least 8 characters.';
    return undefined;
  };

  const validateNameField = (val: string) => {
    if (val.trim().length < 2) return 'Enter your full name (at least 2 characters).';
    return undefined;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (retryCountdown > 0 || submitting) return;

    const nextErrors = {
      email: validateEmailField(email),
      password: validatePasswordField(password, mode),
      fullName: mode === 'register' ? validateNameField(fullName) : undefined,
    };
    setFieldErrors(nextErrors);
    if (nextErrors.email || nextErrors.password || nextErrors.fullName) return;

    setServerError(null);
    setSubmitting(true);
    try {
      const response =
        mode === 'login'
          ? await api.login({ email: email.trim(), password })
          : await api.register({ fullName: fullName.trim(), email: email.trim(), organization, password });

      setAccessToken(response.access);
      onAuthenticated(response.user);
      setPassword('');
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        const secs = Math.max(5, err.retryAfter ?? 60);
        setRetryCountdown(secs);
        setServerError(err.message);
      } else {
        setServerError(err instanceof ApiError ? err.message : 'Unable to complete authentication.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-xl border border-[#E2E8F0] bg-white p-6 shadow-xl sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            {sessionExpired && (
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FEF3C7] text-[#92400E]">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </div>
            )}
            <div>
              <h2 id="auth-modal-title" className="text-xl font-semibold tracking-tight text-[#0F172A]">
                {sessionExpired
                  ? 'Session expired'
                  : mode === 'login'
                  ? 'Sign in to PetalID'
                  : 'Create researcher account'}
              </h2>
              <p className="mt-1 text-sm text-[#475569]">
                {reason ||
                  (sessionExpired
                    ? 'For your security, please sign in again. Your unsaved draft remains intact.'
                    : mode === 'login'
                    ? 'Access your saved history, custom datasets, and exports.'
                    : 'Register to persist predictions and train custom CSV datasets.')}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            aria-label="Close sign in dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-lg bg-[#F1F5F9] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setFieldErrors({});
              setServerError(null);
            }}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              mode === 'login' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setFieldErrors({});
              setServerError(null);
            }}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              mode === 'register'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            Create account
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label htmlFor="auth-fullname" className="block text-xs font-medium text-[#334155]">
                  Full name
                </label>
                <input
                  id="auth-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    if (fieldErrors.fullName) {
                      setFieldErrors((p) => ({ ...p, fullName: validateNameField(e.target.value) }));
                    }
                  }}
                  onBlur={() => setFieldErrors((p) => ({ ...p, fullName: validateNameField(fullName) }))}
                  placeholder="Yashendra Kumar"
                  autoComplete="name"
                  aria-invalid={Boolean(fieldErrors.fullName)}
                  className={`mt-1.5 w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none ${
                    fieldErrors.fullName
                      ? 'border-[#DC2626] focus:border-[#DC2626]'
                      : 'border-[#CBD5E1] focus:border-[#0F766E]'
                  }`}
                />
                {fieldErrors.fullName && (
                  <p className="mt-1 text-xs text-[#DC2626]">{fieldErrors.fullName}</p>
                )}
              </div>
              <div>
                <label htmlFor="auth-org" className="block text-xs font-medium text-[#334155]">
                  Institution or team (optional)
                </label>
                <input
                  id="auth-org"
                  type="text"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  placeholder="CodeAlpha Data Science"
                  autoComplete="organization"
                  className="mt-1.5 w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            </>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#334155]">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) {
                  setFieldErrors((p) => ({ ...p, email: validateEmailField(e.target.value) }));
                }
              }}
              onBlur={() => setFieldErrors((p) => ({ ...p, email: validateEmailField(email) }))}
              placeholder="researcher@example.com"
              autoComplete="email"
              aria-invalid={Boolean(fieldErrors.email)}
              className={`mt-1.5 w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none ${
                fieldErrors.email
                  ? 'border-[#DC2626] focus:border-[#DC2626]'
                  : 'border-[#CBD5E1] focus:border-[#0F766E]'
              }`}
            />
            {fieldErrors.email && (
              <p className="mt-1 text-xs text-[#DC2626]">{fieldErrors.email}</p>
            )}
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#334155]">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) {
                  setFieldErrors((p) => ({
                    ...p,
                    password: validatePasswordField(e.target.value, mode),
                  }));
                }
              }}
              onBlur={() =>
                setFieldErrors((p) => ({ ...p, password: validatePasswordField(password, mode) }))
              }
              placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              aria-invalid={Boolean(fieldErrors.password)}
              className={`mt-1.5 w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none ${
                fieldErrors.password
                  ? 'border-[#DC2626] focus:border-[#DC2626]'
                  : 'border-[#CBD5E1] focus:border-[#0F766E]'
              }`}
            />
            {fieldErrors.password && (
              <p className="mt-1 text-xs text-[#DC2626]">{fieldErrors.password}</p>
            )}
          </div>

          {serverError && (
            <div
              role="alert"
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                retryCountdown > 0
                  ? 'border-[#F59E0B]/50 bg-[#FFFBEB] text-[#92400E]'
                  : 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]'
              }`}
            >
              {serverError}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || retryCountdown > 0}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#115E59] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {retryCountdown > 0
              ? `Too many attempts · Retry in ${retryCountdown}s`
              : submitting
              ? mode === 'login'
                ? 'Signing in…'
                : 'Creating account…'
              : sessionExpired
              ? 'Sign in and continue'
              : mode === 'login'
              ? 'Sign in'
              : 'Create account'}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-[#64748B]">
          Passwords are salted and hashed server-side using scrypt. Session tokens remain strictly in
          memory.
        </p>
      </div>
    </div>
  );
}
