'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Backdrop } from '@/components/shell/Backdrop';
import { Grain } from '@/components/shell/Grain';
import { Logo } from '@/components/ui/Logo';
import { Otp } from '@/components/ui/pin';

function sanitizeNextPath(raw: string | null): string {
  if (
    !raw ||
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    raw.startsWith('/login')
  ) {
    return '/flow';
  }
  return raw;
}

function LoginScreen() {
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get('next'));

  const [pinState, setPinState] = useState<'loading' | 'ready' | 'needs-setup'>(
    'loading'
  );
  const [pinLength, setPinLength] = useState<4 | 6>(4);
  const [dbReady, setDbReady] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/pin', { credentials: 'same-origin', cache: 'no-store' })
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{
              configured: boolean;
              dbReady?: boolean;
              hasPin: boolean;
              unlocked: boolean;
              pinLength?: 4 | 6;
            }>)
          : null
      )
      .then((data) => {
        if (cancelled || !data) {
          if (!cancelled) setPinState('ready');
          return;
        }
        if (data.pinLength === 6 || data.pinLength === 4) {
          setPinLength(data.pinLength);
        }
        const ready = data.dbReady !== false;
        setDbReady(ready);

        // If SQL hasn't been run yet, go straight to setup instead of showing PIN login
        if (!ready) {
          window.location.replace('/onboarding');
          return;
        }
        if (data.unlocked) {
          window.location.replace(nextPath);
          return;
        }
        if (!data.hasPin) {
          setPinState('needs-setup');
          return;
        }
        setPinState('ready');
      })
      .catch(() => {
        if (!cancelled) setPinState('ready');
      });
    return () => {
      cancelled = true;
    };
  }, [nextPath]);

  const handleVerify = useCallback(async (code: string): Promise<boolean> => {
    const res = await fetch('/api/auth/pin', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify', pin: code }),
    });
    if (res.ok) return true;
    const body = (await res.json().catch(() => ({}))) as {
      needsSetup?: boolean;
    };
    if (body.needsSetup) {
      setPinState('needs-setup');
    }
    return false;
  }, []);

  const handleVerified = useCallback(() => {
    // Hard navigation guarantees the fresh HttpOnly PIN cookie is sent immediately
    // and avoids Next.js router.replace + router.refresh race stalling on "Unlocked".
    window.location.assign(nextPath);
  }, [nextPath]);

  return (
    <main
      data-testid="login-page"
      className="relative flex min-h-[100dvh] w-full flex-col items-center justify-center overflow-hidden px-4 py-10"
    >
      <Backdrop />
      <Grain />

      <div className="relative z-10 flex -translate-y-6 flex-col items-center">
        <Logo markSize={48} wordmarkSize={38} stacked layoutId="nfa-logo-mark" />

        {pinState === 'needs-setup' ? (
          <div className="mt-10 flex flex-col items-center gap-4 text-center">
            <p className="max-w-[260px] text-[14px] leading-relaxed text-[var(--text-2)]">
              Add <code className="font-mono text-[13px] text-[var(--text-1)]">APP_PIN</code> in <code className="font-mono text-[13px] text-[var(--text-1)]">.env</code> or finish setup first.
            </p>
            <Link
              href="/onboarding"
              className="inline-flex h-10 items-center justify-center rounded-full bg-[#f5f5f7] px-6 text-[13.5px] font-medium text-[#0b0d12] transition-opacity hover:opacity-90"
            >
              Open setup
            </Link>
          </div>
        ) : pinState === 'loading' ? (
          <div className="mt-10 h-[56px]" aria-hidden="true" />
        ) : (
          <div className="mt-10 flex flex-col items-center">
            <Otp
              key={`login-pin-${pinLength}`}
              length={pinLength}
              size="lg"
              tone="dark"
              autoFocus
              successLabel="Unlocked"
              ariaLabel={`${pinLength}-digit PIN`}
              inputTestId="login-pin-input"
              onVerify={handleVerify}
              onVerified={handleVerified}
            />

            {!dbReady && (
              <Link
                href="/onboarding"
                className="mt-7 text-[12px] tracking-[0.02em] text-[var(--text-3)] transition-colors hover:text-[var(--text-2)]"
              >
                setup
              </Link>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginScreen />
    </Suspense>
  );
}
