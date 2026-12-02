'use client';

import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ease, spring, t } from '@/lib/motion';

export interface ToastData {
  id: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface ToastProps {
  toast: ToastData | null;
  onDismiss: (id: string) => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!toast) return;
    const ms = toast.durationMs ?? 5000;
    const timer = window.setTimeout(() => {
      onDismiss(toast.id);
    }, ms);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss]);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4"
      style={{ bottom: 'calc(104px + env(safe-area-inset-bottom))' }}
    >
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            role="status"
            aria-live="polite"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={
              reduced
                ? { opacity: 0 }
                : { opacity: 0, y: 8, transition: { duration: t.popOut, ease: ease.out } }
            }
            transition={reduced ? { duration: t.reduced } : spring.soft}
            className="glass-strong pointer-events-auto relative flex h-11 items-center gap-3 overflow-hidden rounded-full px-5 text-[14px] leading-5 text-[var(--text-2)]"
          >
            <span className="whitespace-nowrap text-[var(--text-1)]">
              {toast.message}
            </span>
            {toast.actionLabel && toast.onAction && (
              <>
                <span aria-hidden="true" className="text-[var(--text-3)]">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => {
                    toast.onAction?.();
                    onDismiss(toast.id);
                  }}
                  className="cursor-pointer whitespace-nowrap text-[var(--text-1)] underline underline-offset-4 transition-opacity duration-140 hover:opacity-80"
                >
                  {toast.actionLabel}
                </button>
              </>
            )}
            <motion.span
              aria-hidden="true"
              className="absolute bottom-0 left-4 right-4 h-[1px] origin-left bg-[var(--text-2)]/50"
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{
                duration: (toast.durationMs ?? 5000) / 1000,
                ease: 'linear',
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
