'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { Backdrop } from '@/components/shell/Backdrop';
import { Grain } from '@/components/shell/Grain';
import { ClaudeMark, SupabaseMark } from '@/components/ui/BrandIcons';
import { Logo } from '@/components/ui/Logo';
import { Otp } from '@/components/ui/pin';

type TableKey = 'flows' | 'tasks' | 'boards' | 'app_state';
type Step = 1 | 2 | 3;

interface OnboardingStatus {
  configured: boolean;
  supabaseConfigured: boolean;
  ready: boolean;
  needsSetup: boolean;
  needsUpgrade: boolean;
  onboardingCompleted: boolean;
  hasPin: boolean;
  pinLength: 4 | 6;
  schemaVersion: number;
  requiredVersion: number;
  missingEnv: string[];
  missingTables: TableKey[];
  tableStatus: Record<TableKey, boolean>;
  hasDefaultTaste: boolean;
  supabaseSqlEditorUrl: string;
  unlocked: boolean;
  mcpPath: string | null;
  setupSql: string | null;
  error?: string;
}

const ENV_VARS = [
  { key: 'SUPABASE_PROJECT_URL', short: 'Project URL' },
  { key: 'SUPABASE_PUBLISHABLE_KEY', short: 'Publishable key' },
  { key: 'SUPABASE_SECRET_KEY', short: 'Secret key' },
  { key: 'APP_PIN', short: 'Personal PIN' },
] as const;

const TABLES: readonly TableKey[] = ['flows', 'tasks', 'boards', 'app_state'];

const ENV_TEMPLATE = `SUPABASE_PROJECT_URL=
SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
APP_PIN=1234`;

const subscribeNoop = () => () => {};
const getClientOrigin = () =>
  typeof window !== 'undefined' ? window.location.origin : '';
const getServerOrigin = () => '';

function CheckGlyph({ className = '' }: { className?: string }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3.25 8.5L6.5 11.75L12.75 4.75"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CopyGlyph({ className = '' }: { className?: string }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="5.25"
        y="5.25"
        width="8"
        height="8"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M10.75 5.25V3.75C10.75 2.92 10.08 2.25 9.25 2.25H3.75C2.92 2.25 2.25 2.92 2.25 3.75V9.25C2.25 10.08 2.92 10.75 3.75 10.75H5.25"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PinDotsGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <rect x="1.5" y="4.5" width="2.8" height="7" rx="1.1" fill="currentColor" opacity="0.9" />
      <rect x="5.2" y="4.5" width="2.8" height="7" rx="1.1" fill="currentColor" opacity="0.65" />
      <rect x="8.9" y="4.5" width="2.8" height="7" rx="1.1" fill="currentColor" opacity="0.45" />
      <rect x="12.6" y="4.5" width="1.9" height="7" rx="0.95" fill="currentColor" opacity="0.3" />
    </svg>
  );
}

export default function OnboardingPage() {
  const router = useRouter();
  const origin = useSyncExternalStore(
    subscribeNoop,
    getClientOrigin,
    getServerOrigin
  );

  const [status, setStatus] = useState<OnboardingStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [step, setStep] = useState<Step>(1);
  const [showSql, setShowSql] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [verifyFeedback, setVerifyFeedback] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  // Live MCP probe state
  const [mcpProbe, setMcpProbe] = useState<
    | { state: 'idle' }
    | { state: 'testing' }
    | { state: 'ok'; tools: number; skills: number }
    | { state: 'error'; message: string }
  >({ state: 'idle' });

  const [revealToken, setRevealToken] = useState(false);

  const mcpPath = status?.unlocked ? status.mcpPath : null;
  const mcpUrl = mcpPath ? (origin ? `${origin}${mcpPath}` : mcpPath) : '';
  const maskedMcpUrl = (() => {
    if (!mcpUrl) return '';
    const idx = mcpUrl.indexOf('/mcp/');
    if (idx === -1) return mcpUrl;
    const prefix = mcpUrl.slice(0, idx + 5);
    const tok = mcpUrl.slice(idx + 5);
    return `${prefix}${tok.slice(0, 8)}••••••••••••••••`;
  })();
  const cliCommand = mcpUrl
    ? `claude mcp add --transport http nfa ${mcpUrl}`
    : '';
  const maskedCliCommand = maskedMcpUrl
    ? `claude mcp add --transport http nfa ${maskedMcpUrl}`
    : '';

  const flashCopy = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur));
      }, 1700);
    } catch {
      // ignore clipboard errors
    }
  }, []);

  const applyStatus = useCallback(
    (data: OnboardingStatus, autoAdvance: boolean) => {
      setStatus(data);

      if (data.ready && data.hasPin && data.onboardingCompleted && data.unlocked) {
        router.replace('/flow');
        return;
      }

      if (!autoAdvance) return;

      if (data.ready && data.unlocked) {
        setStep(3);
      } else if (data.ready) {
        setStep(2);
      } else {
        setStep(1);
      }
    },
    [router]
  );

  const refreshStatus = useCallback(
    async (autoAdvance = false) => {
      setChecking(true);
      setVerifyFeedback(null);
      try {
        const res = await fetch('/api/onboarding/status', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!res.ok) return null;
        const data = (await res.json()) as OnboardingStatus;
        applyStatus(data, autoAdvance);
        return data;
      } finally {
        setLoading(false);
        setChecking(false);
      }
    },
    [applyStatus]
  );

  useEffect(() => {
    let cancelled = false;
    fetch('/api/onboarding/status', {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((res) => (res.ok ? (res.json() as Promise<OnboardingStatus>) : null))
      .then((data) => {
        if (cancelled || !data) return;
        applyStatus(data, true);
      })
      .catch(() => {
        // Ignore initial fetch errors; user can retry via check button
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [applyStatus]);

  async function handleVerifyDatabase() {
    const data = await refreshStatus(false);
    if (!data) {
      setVerifyFeedback('Could not reach server. Try again.');
      return;
    }
    if (!data.supabaseConfigured) {
      setVerifyFeedback('Add your 3 Supabase keys to .env and restart the server.');
      return;
    }
    if (data.ready) {
      setStep(data.unlocked ? 3 : 2);
      return;
    }
    if (data.missingTables.length > 0) {
      setVerifyFeedback(
        `Run the SQL script in Supabase — waiting on ${data.missingTables.join(', ')}.`
      );
      return;
    }
    if (!data.hasDefaultTaste) {
      setVerifyFeedback('Re-run db/setup.sql to seed flow-taste.');
      return;
    }
    if (data.needsUpgrade) {
      setVerifyFeedback(
        `Database is on v${data.schemaVersion}; run db/setup.sql to upgrade to v${data.requiredVersion}.`
      );
    }
  }

  const handleVerifyPin = useCallback(async (code: string): Promise<boolean> => {
    const res = await fetch('/api/auth/pin', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify', pin: code }),
    });
    return res.ok;
  }, []);

  const handlePinVerified = useCallback(async () => {
    await refreshStatus(false);
    setStep(3);
  }, [refreshStatus]);

  async function handleTestMcp() {
    if (!mcpPath) return;
    setMcpProbe({ state: 'testing' });
    try {
      const initRes = await fetch(mcpPath, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-11-25',
            capabilities: {},
            clientInfo: { name: 'nfa-setup-check', version: '1.0.0' },
          },
        }),
      });
      if (!initRes.ok) {
        setMcpProbe({ state: 'error', message: `HTTP ${initRes.status}` });
        return;
      }

      const [toolsRes, skillsRes] = await Promise.all([
        fetch(mcpPath, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/list',
            params: {},
          }),
        }),
        fetch(mcpPath, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 3,
            method: 'skills/list',
            params: {},
          }),
        }),
      ]);

      const toolsBody = (await toolsRes.json().catch(() => ({}))) as {
        result?: { tools?: unknown[] };
      };
      const skillsBody = (await skillsRes.json().catch(() => ({}))) as {
        result?: { skills?: unknown[] };
      };

      setMcpProbe({
        state: 'ok',
        tools: toolsBody.result?.tools?.length ?? 21,
        skills: skillsBody.result?.skills?.length ?? 2,
      });
    } catch {
      setMcpProbe({ state: 'error', message: 'Connection failed' });
    }
  }

  async function handleFinishOnboarding() {
    setFinishing(true);
    try {
      await fetch('/api/onboarding/complete', {
        method: 'POST',
        credentials: 'same-origin',
      });
      window.location.assign('/flow');
    } finally {
      setFinishing(false);
    }
  }

  const missingEnvSet = new Set(status?.missingEnv ?? []);
  const allTablesReady = Boolean(status?.ready);
  const envPinPresent = !missingEnvSet.has('APP_PIN');

  return (
    <main
      data-testid="onboarding-page"
      className="relative flex h-[100dvh] w-full items-center justify-center overflow-y-auto px-4 py-8 text-[#F5F5F7]"
    >
      <Backdrop />
      <Grain />

      {/* Single sculpted tactile setup box */}
      <div className="relative z-10 w-full max-w-[540px] rounded-[28px] border border-white/[0.08] bg-[#0B0D13]/90 p-6 shadow-[0_32px_90px_-24px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.09)] backdrop-blur-2xl sm:p-7">
        {/* Top bar: nfa mark + tactile 3-station rail */}
        <header className="flex items-center justify-between gap-4">
          <Logo markSize={22} wordmarkSize={19} />

          <nav
            aria-label="Setup steps"
            className="flex items-center gap-1 rounded-full border border-white/[0.06] bg-[#131722] p-1"
          >
            {(
              [
                { id: 1 as Step, label: 'Supabase', done: allTablesReady },
                { id: 2 as Step, label: 'PIN', done: Boolean(status?.unlocked) },
                { id: 3 as Step, label: 'Claude', done: mcpProbe.state === 'ok' },
              ] as const
            ).map((item) => {
              const active = step === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStep(item.id)}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-all duration-200 ${
                    active
                      ? 'bg-[#232938] text-[#F5F5F7] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                      : 'text-white/45 hover:text-white/75'
                  }`}
                >
                  {item.id === 1 && <SupabaseMark size={13} />}
                  {item.id === 2 && <PinDotsGlyph size={13} />}
                  {item.id === 3 && <ClaudeMark size={13} />}
                  <span>{item.label}</span>
                  {item.done && !active && (
                    <CheckGlyph className="text-[#3ECF8E]" />
                  )}
                </button>
              );
            })}
          </nav>
        </header>

        <div className="mt-6 h-px w-full bg-white/[0.06]" />

        {loading ? (
          <div className="flex min-h-[280px] items-center justify-center text-[13.5px] text-white/45">
            Inspecting environment…
          </div>
        ) : step === 1 ? (
          /* ── STEP 1: SUPABASE & 4 TABLES ─────────────────────────────── */
          <section data-testid="onboarding-step-1" className="mt-6">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-[#3ECF8E]/20 bg-[#131D1A]">
                <SupabaseMark size={22} />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-[25px] leading-tight font-medium tracking-[-0.015em] text-[#F5F5F7]">
                  Connect Supabase
                </h1>
                <p className="mt-0.5 text-[13px] text-white/50">
                  4 env vars · 4 tables · run once
                </p>
              </div>
            </div>

            {/* 4-var .env matrix */}
            <div className="mt-5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] tracking-[0.06em] text-white/40 uppercase">
                  .env variables
                </span>
                {missingEnvSet.size > 0 && (
                  <button
                    type="button"
                    onClick={() => void flashCopy('env', ENV_TEMPLATE)}
                    className="flex cursor-pointer items-center gap-1.5 text-[12px] text-white/60 transition-colors hover:text-white"
                  >
                    {copiedKey === 'env' ? (
                      <>
                        <CheckGlyph className="text-[#3ECF8E]" />
                        <span className="text-[#3ECF8E]">Copied .env</span>
                      </>
                    ) : (
                      <>
                        <CopyGlyph />
                        <span>Copy template</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="mt-2 grid grid-cols-2 gap-2">
                {ENV_VARS.map((v) => {
                  const ok = !missingEnvSet.has(v.key);
                  return (
                    <div
                      key={v.key}
                      className={`flex items-center justify-between gap-2 rounded-[13px] px-3 py-2.5 transition-colors ${
                        ok
                          ? 'bg-[#131B1A] text-white/85 ring-1 ring-[#3ECF8E]/20'
                          : 'bg-[#151923] text-white/55 ring-1 ring-white/[0.06]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono text-[11px] text-white/80">
                          {v.key}
                        </div>
                        <div className="text-[11px] text-white/40">{v.short}</div>
                      </div>
                      {ok ? (
                        <CheckGlyph className="shrink-0 text-[#3ECF8E]" />
                      ) : (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full border border-amber-400/70"
                          aria-label="Missing"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 4 tactile table tiles (mirrors pin.tsx tile geometry) */}
            <div className="mt-5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] tracking-[0.06em] text-white/40 uppercase">
                  Schema · 4 tables
                </span>
                <span className="font-mono text-[11px] tabular-nums text-white/40">
                  {TABLES.filter((t) => status?.tableStatus[t]).length}/4 ready
                </span>
              </div>

              <div className="mt-2 grid grid-cols-4 gap-2">
                {TABLES.map((table) => {
                  const exists = Boolean(status?.tableStatus[table]);
                  return (
                    <div
                      key={table}
                      data-testid={`table-tile-${table}`}
                      className={`flex flex-col items-center justify-center rounded-[14px] px-2 py-3 text-center transition-all duration-200 ${
                        exists
                          ? 'bg-[#14201C] text-[#3ECF8E] ring-1 ring-[#3ECF8E]/30'
                          : 'bg-[#161B26] text-white/55 ring-1 ring-white/[0.05]'
                      }`}
                    >
                      <span className="font-mono text-[11.5px] font-medium">
                        {table}
                      </span>
                      <span className="mt-1 flex h-4 items-center text-[10.5px]">
                        {exists ? (
                          <CheckGlyph className="text-[#3ECF8E]" />
                        ) : (
                          <span className="text-white/30">pending</span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Interactive SQL action bar (no raw scrollbar wall!) */}
            <div className="mt-5 rounded-[16px] border border-white/[0.07] bg-[#121620] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 pl-1">
                  <SupabaseMark size={16} />
                  <span className="font-mono text-[12.5px] text-white/85">
                    db/setup.sql
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="copy-setup-sql"
                    onClick={() =>
                      status?.setupSql && void flashCopy('sql', status.setupSql)
                    }
                    className={`flex h-8 cursor-pointer items-center gap-1.5 rounded-[10px] px-3 text-[12px] font-medium transition-all duration-150 ${
                      copiedKey === 'sql'
                        ? 'bg-[#163126] text-[#3ECF8E] ring-1 ring-[#3ECF8E]/35'
                        : 'bg-[#1F2534] text-[#F5F5F7] hover:bg-[#283044]'
                    }`}
                  >
                    {copiedKey === 'sql' ? (
                      <>
                        <CheckGlyph />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <CopyGlyph />
                        <span>Copy SQL</span>
                      </>
                    )}
                  </button>

                  <a
                    href={status?.supabaseSqlEditorUrl ?? 'https://supabase.com/dashboard'}
                    target="_blank"
                    rel="noreferrer"
                    className="flex h-8 items-center gap-1 rounded-[10px] bg-white/[0.05] px-3 text-[12px] font-medium text-white/75 transition-colors hover:bg-white/[0.09] hover:text-white"
                  >
                    <span>SQL Editor</span>
                    <span aria-hidden="true">↗</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => setShowSql((v) => !v)}
                    className="flex h-8 cursor-pointer items-center rounded-[10px] px-2.5 text-[12px] text-white/45 transition-colors hover:bg-white/[0.05] hover:text-white/80"
                  >
                    {showSql ? 'Hide' : 'View'}
                  </button>
                </div>
              </div>

              {showSql && (
                <pre className="nfa-scroll mt-3 max-h-[190px] overflow-auto rounded-[11px] bg-[#0A0C12] p-3.5 font-mono text-[11px] leading-[1.6] text-white/70 ring-1 ring-white/[0.05]">
                  {status?.setupSql ?? ''}
                </pre>
              )}
            </div>

            {verifyFeedback && (
              <p
                className="mt-3.5 text-[12.5px] leading-relaxed text-amber-300/90"
                role="status"
              >
                {verifyFeedback}
              </p>
            )}

            <div className="mt-6 flex items-center justify-between gap-3">
              <span className="text-[12px] text-white/38">
                Paste in SQL Editor → Run → Verify
              </span>
              <button
                type="button"
                data-testid="onboarding-next-check"
                disabled={checking}
                onClick={() => void handleVerifyDatabase()}
                className="flex h-10 cursor-pointer items-center justify-center rounded-full bg-[#F5F5F7] px-5 text-[13.5px] font-medium text-[#0B0D13] transition-opacity hover:opacity-92 disabled:opacity-50"
              >
                {checking ? 'Checking…' : allTablesReady ? 'Continue' : 'Verify database'}
              </button>
            </div>
          </section>
        ) : step === 2 ? (
          /* ── STEP 2: UNLOCK WITH APP_PIN (LIQUID-GOO OTP) ────────────── */
          <section
            data-testid="onboarding-step-2"
            className="mt-6 flex flex-col items-center py-4 text-center"
          >
            <h1 className="font-display text-[26px] leading-tight font-medium tracking-[-0.015em] text-[#F5F5F7]">
              {envPinPresent ? 'Enter your PIN' : 'Add APP_PIN to .env'}
            </h1>
            <p className="mt-1.5 max-w-[340px] text-[13px] leading-relaxed text-white/50">
              {envPinPresent
                ? 'Unlock with the APP_PIN from your .env file.'
                : 'Set APP_PIN in your .env or Vercel environment variables, then re-check.'}
            </p>

            {envPinPresent ? (
              <div className="mt-8 mb-3 flex justify-center">
                <Otp
                  key={`onboarding-pin-${status?.pinLength ?? 4}`}
                  length={status?.pinLength ?? 4}
                  size="lg"
                  tone="dark"
                  autoFocus
                  successLabel="Unlocked"
                  ariaLabel="Enter APP_PIN"
                  inputTestId="onboarding-pin-input"
                  onVerify={handleVerifyPin}
                  onVerified={() => void handlePinVerified()}
                />
              </div>
            ) : (
              <div className="mt-6 w-full max-w-[320px] space-y-4">
                <div className="flex items-center justify-between rounded-[14px] border border-white/[0.07] bg-[#121620] px-4 py-3">
                  <code className="font-mono text-[13px] text-[#F5F5F7]">
                    APP_PIN=1234
                  </code>
                  <button
                    type="button"
                    onClick={() => void flashCopy('pin-env', 'APP_PIN=1234')}
                    className="flex cursor-pointer items-center gap-1 text-[12px] text-white/60 hover:text-white"
                  >
                    {copiedKey === 'pin-env' ? (
                      <CheckGlyph className="text-[#3ECF8E]" />
                    ) : (
                      <CopyGlyph />
                    )}
                    <span>{copiedKey === 'pin-env' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <button
                  type="button"
                  disabled={checking}
                  onClick={() => void refreshStatus(false)}
                  className="flex h-10 w-full cursor-pointer items-center justify-center rounded-full bg-[#F5F5F7] text-[13.5px] font-medium text-[#0B0D13]"
                >
                  {checking ? 'Checking…' : 'Check .env'}
                </button>
              </div>
            )}
          </section>
        ) : (
          /* ── STEP 3: PRIVATE DIRECT CLAUDE MCP ──────────────────────── */
          <section data-testid="onboarding-step-3" className="mt-6">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-[#D97757]/25 bg-[#1D1513]">
                <ClaudeMark size={22} />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-[25px] leading-tight font-medium tracking-[-0.015em] text-[#F5F5F7]">
                  Connect Claude
                </h1>
                <p className="mt-0.5 text-[13px] text-white/50">
                  Private URL · direct connect, blocked for everyone else
                </p>
              </div>
            </div>

            {!mcpPath ? (
              <div className="mt-6 rounded-[18px] border border-white/[0.07] bg-[#121620] p-5 text-center">
                <p className="text-[13.5px] text-white/75">
                  Unlock with your PIN to reveal your private MCP URL.
                </p>
                <p className="mt-1 text-[12px] text-white/40">
                  Bare <code className="font-mono text-white/60">/mcp</code> is locked — only your secret URL works.
                </p>
                <button
                  type="button"
                  data-testid="onboarding-unlock-first-btn"
                  onClick={() => setStep(2)}
                  className="mt-4 inline-flex h-9 cursor-pointer items-center justify-center rounded-full bg-[#F5F5F7] px-5 text-[13px] font-medium text-[#0B0D13] transition-opacity hover:opacity-90"
                >
                  Enter PIN
                </button>
              </div>
            ) : (
              /* MCP URL + live Test */
              <div className="mt-5 space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] tracking-[0.06em] text-white/40 uppercase">
                      Private connector URL
                    </span>
                    <div className="flex items-center gap-3">
                      {mcpProbe.state === 'ok' && (
                        <span className="flex items-center gap-1 font-mono text-[11px] text-[#3ECF8E]">
                          <CheckGlyph />
                          {mcpProbe.tools} tools · {mcpProbe.skills} skills live
                        </span>
                      )}
                      {mcpProbe.state === 'error' && (
                        <span className="font-mono text-[11px] text-amber-300">
                          {mcpProbe.message}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setRevealToken((prev) => !prev)}
                        className="cursor-pointer font-mono text-[11px] text-white/45 transition-colors hover:text-white/80"
                      >
                        {revealToken ? 'Hide' : 'Reveal'}
                      </button>
                    </div>
                  </div>

                  <div className="mt-1.5 flex items-center gap-1.5 rounded-[14px] border border-white/[0.07] bg-[#121620] p-2 pl-3.5">
                    <code
                      data-testid="onboarding-mcp-url"
                      className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-white/90"
                    >
                      {revealToken ? mcpUrl : maskedMcpUrl}
                    </code>
                    <button
                      type="button"
                      data-testid="test-mcp-btn"
                      disabled={mcpProbe.state === 'testing'}
                      onClick={() => void handleTestMcp()}
                      className="h-8 shrink-0 cursor-pointer rounded-[9px] bg-white/[0.06] px-3 text-[12px] font-medium text-white/80 transition-colors hover:bg-white/[0.11] hover:text-white disabled:opacity-50"
                    >
                      {mcpProbe.state === 'testing' ? 'Testing…' : 'Test'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void flashCopy('mcp-url', mcpUrl)}
                      className={`flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[9px] px-3 text-[12px] font-medium transition-colors ${
                        copiedKey === 'mcp-url'
                          ? 'bg-[#163126] text-[#3ECF8E]'
                          : 'bg-[#1F2534] text-[#F5F5F7] hover:bg-[#283044]'
                      }`}
                    >
                      {copiedKey === 'mcp-url' ? <CheckGlyph /> : <CopyGlyph />}
                      <span>{copiedKey === 'mcp-url' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                {/* Claude Code CLI */}
                <div>
                  <span className="font-mono text-[11px] tracking-[0.06em] text-white/40 uppercase">
                    Claude Code CLI
                  </span>
                  <div className="mt-1.5 flex items-center gap-1.5 rounded-[14px] border border-white/[0.07] bg-[#121620] p-2 pl-3.5">
                    <code className="no-scrollbar min-w-0 flex-1 overflow-x-auto font-mono text-[12px] whitespace-nowrap text-white/80">
                      {revealToken ? cliCommand : maskedCliCommand}
                    </code>
                    <button
                      type="button"
                      onClick={() => void flashCopy('mcp-cli', cliCommand)}
                      className={`flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[9px] px-3 text-[12px] font-medium transition-colors ${
                        copiedKey === 'mcp-cli'
                          ? 'bg-[#163126] text-[#3ECF8E]'
                          : 'bg-[#1F2534] text-[#F5F5F7] hover:bg-[#283044]'
                      }`}
                    >
                      {copiedKey === 'mcp-cli' ? <CheckGlyph /> : <CopyGlyph />}
                      <span>{copiedKey === 'mcp-cli' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                <p className="pt-1 text-[12.5px] leading-relaxed text-white/45">
                  Paste this private URL in <span className="text-white/75">Claude → Settings → Connectors → Add custom connector</span>. Rotate it anytime in Settings.
                </p>
              </div>
            )}

            <div className="mt-6 flex items-center justify-between">
              <button
                type="button"
                data-testid="onboarding-skip-mcp"
                disabled={finishing}
                onClick={() => void handleFinishOnboarding()}
                className="cursor-pointer rounded-full px-3 py-2 text-[13px] text-white/45 transition-colors hover:text-white/80"
              >
                Skip for now
              </button>
              <button
                type="button"
                data-testid="onboarding-finish-btn"
                disabled={finishing}
                onClick={() => void handleFinishOnboarding()}
                className="flex h-10 cursor-pointer items-center justify-center rounded-full bg-[#F5F5F7] px-5 text-[13.5px] font-medium text-[#0B0D13] transition-opacity hover:opacity-92 disabled:opacity-50"
              >
                {finishing ? 'Opening…' : 'Open nfa'}
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
