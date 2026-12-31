import { useEffect, useState } from 'react';
import { CheckCircle2, Info, X, AlertCircle } from 'lucide-react';
import type { ToastItem } from '../types';

interface ToastCardProps {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}

function ToastCard({ toast, onDismiss }: ToastCardProps) {
  const duration = toast.durationMs ?? (toast.kind === 'undo' ? 8000 : 4500);
  const [remainingSec, setRemainingSec] = useState(Math.ceil(duration / 1000));

  useEffect(() => {
    const start = Date.now();
    const interval = window.setInterval(() => {
      const left = Math.max(0, duration - (Date.now() - start));
      setRemainingSec(Math.ceil(left / 1000));
      if (left <= 0) {
        window.clearInterval(interval);
        onDismiss(toast.id);
      }
    }, 200);
    return () => window.clearInterval(interval);
  }, [duration, onDismiss, toast.id]);

  const isUndo = toast.kind === 'undo';
  const baseClass = isUndo
    ? 'bg-[#0F172A] text-white border-[#1E293B]'
    : toast.kind === 'error'
    ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FCA5A5]'
    : toast.kind === 'success'
    ? 'bg-white text-[#0F172A] border-[#99F6E4]'
    : 'bg-white text-[#0F172A] border-[#CBD5E1]';

  return (
    <div
      role={toast.kind === 'error' ? 'alert' : 'status'}
      className={`pointer-events-auto flex w-full max-w-sm items-start justify-between gap-3 rounded-xl border p-3.5 shadow-lg transition-all ${baseClass}`}
    >
      <div className="flex items-start gap-2.5">
        {toast.kind === 'success' && (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" aria-hidden="true" />
        )}
        {toast.kind === 'error' && (
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
        )}
        {toast.kind === 'info' && (
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
        )}
        <div>
          <p className="text-xs font-medium leading-snug">{toast.message}</p>
          {toast.detail && (
            <p className={`mt-0.5 font-mono text-[11px] ${isUndo ? 'text-[#CBD5E1]' : 'text-[#64748B]'}`}>
              {toast.detail}
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {isUndo && toast.onUndo && (
          <button
            type="button"
            onClick={() => {
              toast.onUndo?.();
              onDismiss(toast.id);
            }}
            className="whitespace-nowrap rounded-md bg-[#0F766E] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#14B8A6]"
          >
            {toast.undoLabel ?? 'Undo'} ({remainingSec}s)
          </button>
        )}
        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label="Dismiss notification"
          className={`rounded p-0.5 transition-colors ${
            isUndo ? 'text-[#94A3B8] hover:text-white' : 'text-[#64748B] hover:text-[#0F172A]'
          }`}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

interface ToastHostProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastHost({ toasts, onDismiss }: ToastHostProps) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2.5 px-4 sm:bottom-6 sm:right-6 sm:px-0"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
