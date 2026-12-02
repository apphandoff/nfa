'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Backdrop } from '@/components/shell/Backdrop';
import { Grain } from '@/components/shell/Grain';
import { Logo } from '@/components/ui/Logo';
import { icons } from '@/lib/icons';
import { ease, spring, t } from '@/lib/motion';

const PIN_LENGTH = 4;

export default function LoginPage() {
  const router = useRouter();
  const reduced = useReducedMotion();

  const [pin, setPin] = useState('');
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shakeCount, setShakeCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [exiting, setExiting] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const submittingRef = useRef(false);

  const triggerShake = useCallback((message: string) => {
    setError(message);
    setShakeCount((c) => c + 1);
  }, []);

  const submitPin = useCallback(
    async (pinValue: string) => {
      if (submittingRef.current) return;
      const cleaned = pinValue.replace(/\D/g, '').slice(0, PIN_LENGTH);
      if (cleaned.length !== PIN_LENGTH) {
        triggerShake('enter 4-digit pin');
        inputRef.current?.focus();
        return;
      }

      submittingRef.current = true;
      setSubmitting(true);
      setError(null);

      try {
        const res = await fetch('/api/auth/pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ pin: cleaned }),
        });

        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          submittingRef.current = false;
          setSubmitting(false);
          setPin('');
          if (inputRef.current) inputRef.current.value = '';
          triggerShake(body.error || 'wrong pin');
          window.setTimeout(() => {
            inputRef.current?.focus();
          }, 40);
          return;
        }

        setExiting(true);
        window.setTimeout(() => {
          router.replace('/todo');
          router.refresh();
        }, reduced ? 80 : 220);
      } catch {
        submittingRef.current = false;
        setSubmitting(false);
        setPin('');
        if (inputRef.current) inputRef.current.value = '';
        triggerShake('wrong pin');
        inputRef.current?.focus();
      }
    },
    [reduced, router, triggerShake]
  );

  // Sync any digits typed before React hydration completed, and auto-focus the PIN input.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const preHydrationDigits = el.value.replace(/\D/g, '').slice(0, PIN_LENGTH);
    if (preHydrationDigits) {
      setPin(preHydrationDigits);
      if (preHydrationDigits.length === PIN_LENGTH) {
        void submitPin(preHydrationDigits);
      }
    }
  }, [submitPin]);

  const pinRef = useRef(pin);
  useEffect(() => {
    pinRef.current = pin;
  }, [pin]);

  // Allow typing digits / Backspace / Enter even if focus briefly left the input
  useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (submittingRef.current) return;
      if (document.activeElement === inputRef.current) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        inputRef.current?.focus();
        const next = (pinRef.current + e.key).slice(0, PIN_LENGTH);
        setError(null);
        setPin(next);
        if (next.length === PIN_LENGTH) {
          void submitPin(next);
        }
      } else if (e.key === 'Backspace' && pinRef.current.length > 0) {
        e.preventDefault();
        inputRef.current?.focus();
        setPin(pinRef.current.slice(0, -1));
      } else if (e.key === 'Enter' && pinRef.current.length > 0) {
        e.preventDefault();
        void submitPin(pinRef.current);
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [submitPin]);

  function handlePinChange(raw: string) {
    if (submittingRef.current) return;
    const cleaned = raw.replace(/\D/g, '').slice(0, PIN_LENGTH);
    if (error) setError(null);
    setPin(cleaned);

    if (cleaned.length === PIN_LENGTH) {
      void submitPin(cleaned);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submitPin(pin);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitPin(pin);
  }

  const activeSlot = Math.min(pin.length, PIN_LENGTH - 1);

  return (
    <main className="relative flex h-[100dvh] w-full flex-col items-center justify-center overflow-hidden px-4">
      <Backdrop />
      <Grain />

      <motion.div
        animate={
          exiting
            ? { opacity: 0, y: reduced ? 0 : -18, scale: reduced ? 1 : 0.96 }
            : { opacity: 1, y: 0, scale: 1 }
        }
        transition={reduced ? { duration: t.reduced } : spring.morph}
        className="relative z-10 flex flex-col items-center"
      >
        <Logo
          markSize={56}
          wordmarkSize={44}
          stacked
          layoutId="nfa-logo-mark"
        />

        <span className="mono-label mt-5 text-[var(--text-3)]">
          ENTER PIN
        </span>

        <motion.form
          key={`pin-shake-${shakeCount}`}
          onSubmit={handleFormSubmit}
          initial={false}
          animate={
            shakeCount > 0 && !reduced
              ? { x: [0, -6, 6, -6, 6, -6, 6, 0] }
              : { x: 0 }
          }
          transition={
            shakeCount > 0 && !reduced
              ? { x: { duration: 0.28, ease: 'easeInOut' } }
              : { duration: t.reduced }
          }
          className="glass mt-4 flex h-16 items-center gap-2 rounded-full pl-4 pr-2.5"
          aria-label="4-digit personal pin"
          noValidate
        >
          <div
            className="relative flex items-center gap-2"
            onClick={() => inputRef.current?.focus()}
          >
            <input
              ref={inputRef}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              maxLength={PIN_LENGTH}
              aria-label="4-digit pin"
              value={pin}
              disabled={submitting}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onChange={(e) => handlePinChange(e.target.value)}
              onKeyDown={handleKeyDown}
              className="absolute inset-0 z-10 h-full w-full cursor-text rounded-full bg-transparent text-transparent caret-transparent opacity-0 focus:outline-none focus-visible:outline-none"
            />
            {Array.from({ length: PIN_LENGTH }, (_, idx) => {
              const filled = idx < pin.length;
              const isActive = focused && idx === activeSlot && !submitting;
              return (
                <div
                  key={idx}
                  aria-hidden="true"
                  className={`pointer-events-none relative flex h-11 w-11 items-center justify-center rounded-full border bg-[var(--row)] transition-colors duration-140 ${
                    isActive
                      ? 'border-[var(--accent)]'
                      : 'border-[var(--hairline)]'
                  }`}
                >
                  {filled ? (
                    <motion.span
                      initial={reduced ? false : { scale: 0.4, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.12, ease: ease.out }}
                      className="h-2.5 w-2.5 rounded-full bg-[var(--text-1)]"
                    />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-3)] opacity-50" />
                  )}
                </div>
              );
            })}
          </div>

          <motion.button
            type="submit"
            disabled={submitting || pin.length < PIN_LENGTH}
            aria-label="unlock nfa"
            whileTap={reduced ? undefined : { scale: 0.94 }}
            transition={{ duration: t.press }}
            className="ml-1 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--glass-edge)] bg-[var(--island)] text-[var(--on-island)] transition-opacity duration-140 disabled:cursor-default disabled:opacity-35"
          >
            <HugeiconsIcon
              icon={icons.arrowRight}
              size={18}
              strokeWidth={1.5}
              color="currentColor"
            />
          </motion.button>
        </motion.form>

        <div className="mt-3 h-5 text-center" role="status" aria-live="polite">
          <AnimatePresence>
            {error && (
              <motion.p
                key="login-error"
                initial={{ opacity: 0, y: reduced ? 0 : -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: t.fade, ease: ease.out }}
                className="mono-hint text-[var(--text-2)]"
              >
                {error}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </motion.div>

      <p className="pointer-events-none fixed bottom-6 left-6 z-10 hidden text-[13px] leading-[18px] text-[var(--text-3)] select-none sm:block">
        the next step is already waiting.
      </p>
    </main>
  );
}
