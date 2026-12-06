'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { McpConnectCard } from '@/components/mcp/McpConnectCard';
import { Logo } from '@/components/ui/Logo';
import { Otp } from '@/components/ui/pin';

interface OnboardingStatus {
  configured: boolean;
  ready: boolean;
  needsSetup: boolean;
  needsUpgrade: boolean;
  onboardingCompleted: boolean;
  schemaVersion: number;
  requiredVersion: number;
  missingEnv: string[];
  missingTables: string[];
  hasDefaultTaste: boolean;
  hasPin: boolean;
  unlocked: boolean;
  setupSql: string | null;
  error?: string;
}

type Step = 1 | 2 | 3;

export default function OnboardingPage() {
  const router = useRouter();
  const [status, setStatus] = useState<OnboardingStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [checkedOnce, setCheckedOnce] = useState(false);
  const [step, setStep] = useState<Step>(1);
  const [copiedSql, setCopiedSql] = useState(false);

  // Step 2: 4-digit PIN creation / confirmation
  const [firstPin, setFirstPin] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  const applyStatus = useCallback(
    (data: OnboardingStatus) => {
      setStatus(data);

      // Once DB, PIN, and onboarding are complete and user is unlocked, go straight to /flow
      if (data.ready && data.hasPin && data.onboardingCompleted && data.unlocked) {
        router.replace('/flow');
        return;
      }

      if (data.ready && data.hasPin && data.unlocked) {
        setStep(3);
      } else if (data.ready) {
        setStep(2);
      } else {
        setStep(1);
      }
    },
    [router]
  );

  const loadStatus = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch('/api/onboarding/status', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const data = (await res.json()) as OnboardingStatus;
      applyStatus(data);
      return data;
    } finally {
      setLoading(false);
      setChecking(false);
    }
  }, [applyStatus]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/onboarding/status', {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((res) => (res.ok ? (res.json() as Promise<OnboardingStatus>) : null))
      .then((data) => {
        if (!cancelled && data) {
          applyStatus(data);
        }
      })
      .catch(() => {
        // User can retry via check button
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setChecking(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [applyStatus]);

  async function handleCopySql() {
    if (!status?.setupSql) return;
    try {
      await navigator.clipboard.writeText(status.setupSql);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      // ignore
    }
  }

  async function handleVerifyDatabase() {
    setCheckedOnce(true);
    await loadStatus();
  }

  async function handleVerifyExistingPin(code: string): Promise<boolean> {
    setPinError(null);
    const res = await fetch('/api/auth/pin', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify', pin: code }),
    });
    if (!res.ok) {
      setPinError('Incorrect PIN. Try again.');
      return false;
    }
    return true;
  }

  async function handleConfirmNewPin(code: string): Promise<boolean> {
    setPinError(null);
    if (!firstPin || code !== firstPin) {
      setPinError('PINs did not match. Try confirming again.');
      return false;
    }
    const res = await fetch('/api/auth/pin', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'setup', pin: code }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setPinError(body.error || 'Could not save PIN.');
      return false;
    }
    return true;
  }

  async function handlePinReady() {
    await loadStatus();
    setStep(3);
  }

  async function handleFinishOnboarding() {
    setFinishing(true);
    try {
      await fetch('/api/onboarding/complete', {
        method: 'POST',
        credentials: 'same-origin',
      });
      router.replace('/flow');
      router.refresh();
    } finally {
      setFinishing(false);
    }
  }

  const isUpgradeOnly = Boolean(
    status && status.configured && status.needsUpgrade && status.schemaVersion > 0
  );

  return (
    <main
      data-testid="onboarding-page"
      className="h-[100dvh] w-full overflow-y-auto bg-[#F4F4F7] px-5 py-12 text-[#1A1A1C]"
    >
      <div className="mx-auto max-w-[680px]">
        <header className="flex items-center justify-between">
          <Logo markSize={30} wordmarkSize={24} tone="dark" />
          {!isUpgradeOnly && (
            <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#787882]">
              {([1, 2, 3] as const).map((n) => (
                <span
                  key={n}
                  className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
                    step === n
                      ? 'bg-[#1A1A1C] text-white'
                      : step > n
                        ? 'bg-[#E2F3E8] text-[#1E7E49]'
                        : 'bg-white text-[#8E8E96] ring-1 ring-[#1A1A1C]/[0.06]'
                  }`}
                >
                  {n}
                </span>
              ))}
            </div>
          )}
        </header>

        {loading ? (
          <div className="mt-10 rounded-[22px] bg-white/90 p-8 text-[14px] text-[#7A7A84] ring-1 ring-[#1A1A1C]/[0.06]">
            Checking your setup…
          </div>
        ) : isUpgradeOnly ? (
          <section
            data-testid="schema-upgrade-card"
            className="mt-8 rounded-[22px] bg-white p-7 shadow-[0_14px_38px_-18px_rgba(18,18,24,0.12)] ring-1 ring-[#1A1A1C]/[0.06]"
          >
            <h1 className="font-display text-[26px] leading-tight font-medium tracking-[-0.02em]">
              Update your database
            </h1>
            <p className="mt-2 text-[14.5px] leading-relaxed text-[#5C5C66]">
              Your database is on schema v{status?.schemaVersion ?? 0}, and this version of nfa expects v{status?.requiredVersion ?? 5}. Copy and run the script below in Supabase — it is safe on existing data and never drops tables or overwrites your taste or PIN.
            </p>

            <div className="mt-5 flex items-center justify-between">
              <span className="font-mono text-[12px] text-[#7A7A84]">
                db/setup.sql
              </span>
              <button
                type="button"
                data-testid="copy-setup-sql"
                onClick={() => void handleCopySql()}
                className="cursor-pointer rounded-[11px] bg-[#1A1A1C] px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
              >
                {copiedSql ? 'Copied SQL' : 'Copy SQL'}
              </button>
            </div>

            <pre className="mt-3 max-h-[260px] overflow-auto rounded-[14px] bg-[#F5F5F8] p-4 font-mono text-[12px] leading-relaxed text-[#2C2C32] ring-1 ring-[#1A1A1C]/[0.05]">
              {status?.setupSql ?? ''}
            </pre>

            <div className="mt-5 flex items-center justify-between gap-3">
              <span className="text-[13px] text-[#7A7A84]">
                Supabase Dashboard → SQL Editor → New query → Paste & Run
              </span>
              <button
                type="button"
                data-testid="verify-db-btn"
                disabled={checking}
                onClick={() => void handleVerifyDatabase()}
                className="cursor-pointer rounded-[12px] bg-[#1A1A1C] px-4 py-2 text-[13.5px] font-medium text-white disabled:opacity-50"
              >
                {checking ? 'Checking…' : 'Check database'}
              </button>
            </div>
          </section>
        ) : (
          <div className="mt-8 space-y-6">
            {/* Step 1: Run setup SQL */}
            {step === 1 && (
              <section
                data-testid="onboarding-step-1"
                className="rounded-[22px] bg-white p-7 shadow-[0_14px_38px_-18px_rgba(18,18,24,0.12)] ring-1 ring-[#1A1A1C]/[0.06]"
              >
                <h1 className="font-display text-[28px] leading-tight font-medium tracking-[-0.02em]">
                  Set up your copy of nfa
                </h1>
                <p className="mt-2 text-[14.5px] leading-relaxed text-[#5C5C66]">
                  Drop your three Supabase keys into <code className="rounded bg-[#F2F2F5] px-1.5 py-0.5 font-mono text-[12px]">.env</code> and run this single SQL script once in your Supabase SQL Editor. No auth dashboard setup or email accounts needed.
                </p>

                {status && status.missingEnv.length > 0 && (
                  <div
                    data-testid="onboarding-missing-env"
                    className="mt-5 rounded-[14px] bg-[#FFF8EB] p-4 text-[13.5px] text-[#7C4D0E] ring-1 ring-[#F2C97D]/40"
                  >
                    <div className="font-medium">Add these to your .env / Vercel env</div>
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-5 font-mono text-[12px]">
                      {status.missingEnv.map((envName) => (
                        <li key={envName}>{envName}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {checkedOnce && status && status.configured && !status.ready && (
                  <div
                    data-testid="onboarding-db-issues"
                    className="mt-4 space-y-2 rounded-[14px] bg-[#FFF8EB] p-4 text-[13px] text-[#7C4D0E] ring-1 ring-[#F2C97D]/40"
                  >
                    {status.missingTables.length > 0 && (
                      <div>
                        <span className="font-medium">Missing tables:</span>{' '}
                        <span className="font-mono text-[12px]">
                          {status.missingTables.join(', ')}
                        </span>
                      </div>
                    )}
                    {!status.hasDefaultTaste && (
                      <div>
                        Default <code className="font-mono">flow_taste</code> row is missing.
                      </div>
                    )}
                    {status.schemaVersion < status.requiredVersion && (
                      <div>
                        Schema version is v{status.schemaVersion} (requires v
                        {status.requiredVersion}).
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-5 flex items-center justify-between">
                  <span className="font-mono text-[12px] text-[#7A7A84]">
                    db/setup.sql (schema v{status?.requiredVersion ?? 5})
                  </span>
                  <button
                    type="button"
                    data-testid="copy-setup-sql"
                    onClick={() => void handleCopySql()}
                    className="cursor-pointer rounded-[11px] bg-[#EFEFF3] px-3.5 py-1.5 text-[13px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#E4E4EA]"
                  >
                    {copiedSql ? 'Copied' : 'Copy SQL'}
                  </button>
                </div>

                <pre className="mt-2.5 max-h-[260px] overflow-auto rounded-[14px] bg-[#F5F5F8] p-4 font-mono text-[12px] leading-relaxed text-[#2C2C32] ring-1 ring-[#1A1A1C]/[0.05]">
                  {status?.setupSql ?? 'Loading setup script…'}
                </pre>

                <ol className="mt-5 space-y-1.5 text-[13.5px] text-[#4E4E58]">
                  <li>1. Open Supabase → <strong>SQL Editor</strong> → <strong>New query</strong>.</li>
                  <li>2. Paste the copied SQL and click <strong>Run</strong>.</li>
                  <li>3. Click below to verify and pick your 4-digit PIN.</li>
                </ol>

                <div className="mt-6 flex justify-end">
                  <button
                    type="button"
                    data-testid="onboarding-next-check"
                    onClick={() => void handleVerifyDatabase()}
                    disabled={checking}
                    className="cursor-pointer rounded-[12px] bg-[#1A1A1C] px-5 py-2.5 text-[14px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {checking ? 'Checking…' : 'I ran it — check database'}
                  </button>
                </div>
              </section>
            )}

            {/* Step 2: Set or unlock 4-digit PIN */}
            {step === 2 && (
              <section
                data-testid="onboarding-step-2"
                className="rounded-[22px] bg-white p-8 text-center shadow-[0_14px_38px_-18px_rgba(18,18,24,0.12)] ring-1 ring-[#1A1A1C]/[0.06]"
              >
                {status?.hasPin ? (
                  <>
                    <h1 className="font-display text-[26px] leading-tight font-medium tracking-[-0.02em]">
                      Enter your 4-digit PIN
                    </h1>
                    <p className="mx-auto mt-2 max-w-[360px] text-[14px] leading-relaxed text-[#5C5C66]">
                      A PIN is already configured on this database. Unlock to continue.
                    </p>
                    <div className="mt-7 flex justify-center">
                      <Otp
                        key="unlock-existing"
                        length={4}
                        size="lg"
                        tone="light"
                        autoFocus
                        successLabel="Unlocked"
                        ariaLabel="Enter existing 4-digit PIN"
                        inputTestId="onboarding-pin-input"
                        onVerify={handleVerifyExistingPin}
                        onVerified={() => void handlePinReady()}
                      />
                    </div>
                  </>
                ) : firstPin === null ? (
                  <>
                    <h1 className="font-display text-[26px] leading-tight font-medium tracking-[-0.02em]">
                      Choose a 4-digit PIN
                    </h1>
                    <p className="mx-auto mt-2 max-w-[380px] text-[14px] leading-relaxed text-[#5C5C66]">
                      This PIN unlocks nfa and approves Claude MCP connections. Stored salted and hashed in your database.
                    </p>
                    <div className="mt-7 flex justify-center">
                      <Otp
                        key="choose-pin"
                        length={4}
                        size="lg"
                        tone="light"
                        autoFocus
                        successLabel="Confirm PIN"
                        ariaLabel="Choose a 4-digit PIN"
                        inputTestId="onboarding-pin-input"
                        onVerify={() => true}
                        onVerified={(code) => {
                          setPinError(null);
                          setFirstPin(code);
                        }}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <h1 className="font-display text-[26px] leading-tight font-medium tracking-[-0.02em]">
                      Confirm your PIN
                    </h1>
                    <p className="mx-auto mt-2 max-w-[360px] text-[14px] leading-relaxed text-[#5C5C66]">
                      Enter the same 4 digits one more time to save.
                    </p>
                    <div className="mt-7 flex justify-center">
                      <Otp
                        key="confirm-pin"
                        length={4}
                        size="lg"
                        tone="light"
                        autoFocus
                        successLabel="PIN saved"
                        ariaLabel="Confirm 4-digit PIN"
                        inputTestId="onboarding-pin-confirm-input"
                        onVerify={handleConfirmNewPin}
                        onVerified={() => void handlePinReady()}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFirstPin(null);
                        setPinError(null);
                      }}
                      className="mt-5 cursor-pointer text-[13px] text-[#7A7A84] transition-colors hover:text-[#1A1A1C]"
                    >
                      Start over
                    </button>
                  </>
                )}

                {pinError && (
                  <p className="mt-4 text-[13px] text-[#B83232]" role="alert">
                    {pinError}
                  </p>
                )}
              </section>
            )}

            {/* Step 3: Connect Claude via MCP (skippable) */}
            {step === 3 && (
              <div data-testid="onboarding-step-3" className="space-y-5">
                <McpConnectCard />
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    data-testid="onboarding-skip-mcp"
                    disabled={finishing}
                    onClick={() => void handleFinishOnboarding()}
                    className="cursor-pointer rounded-[12px] px-4 py-2 text-[13.5px] font-medium text-[#64646E] hover:bg-white/70"
                  >
                    Skip for now
                  </button>
                  <button
                    type="button"
                    data-testid="onboarding-finish-btn"
                    disabled={finishing}
                    onClick={() => void handleFinishOnboarding()}
                    className="cursor-pointer rounded-[12px] bg-[#1A1A1C] px-5 py-2.5 text-[14px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {finishing ? 'Opening nfa…' : 'Open my flows'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
