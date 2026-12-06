'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { McpConnectCard } from '@/components/mcp/McpConnectCard';
import { Logo } from '@/components/ui/Logo';
import { Otp } from '@/components/ui/pin';

interface TasteVersionItem {
  version: number;
  summary: string;
  createdAt: string;
  content: string;
}

interface TasteState {
  content: string;
  version: number;
  updatedAt: string;
  byteLength: number;
  sha256: string;
  history: TasteVersionItem[];
}

const MAX_BYTES = 100 * 1024;

function SettingsContent() {
  const searchParams = useSearchParams();
  const preview = searchParams.get('preview');
  const querySuffix = preview === 'seeded' ? '?preview=seeded' : '';

  const [taste, setTaste] = useState<TasteState | null>(null);
  const [draft, setDraft] = useState('');
  const [summary, setSummary] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/taste${querySuffix}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          setError(body.error || 'Could not load flow-taste.');
          return;
        }
        const data = (await res.json()) as TasteState;
        if (cancelled) return;
        setTaste(data);
        setDraft(data.content);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load flow-taste.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [querySuffix]);

  const draftBytes = new TextEncoder().encode(draft).length;
  const dirty = taste !== null && draft !== taste.content;

  async function saveMarkdown(content: string, saveSummary: string) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/taste${querySuffix}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          content,
          summary: saveSummary || 'Edited in settings',
          expectedVersion: taste?.version,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as TasteState & {
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not save flow-taste.');
        return;
      }
      setTaste(data);
      setDraft(data.content);
      setSummary('');
      setNotice(`Saved v${data.version}`);
      window.setTimeout(() => setNotice(null), 2200);
    } finally {
      setSaving(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.md')) {
      setError('Please upload a Markdown (.md) file.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('The uploaded file exceeds the 100 KB limit.');
      return;
    }
    const text = await file.text();
    setDraft(text);
    await saveMarkdown(text, `Uploaded ${file.name}`);
  }

  function handleDownload() {
    const blob = new Blob([draft], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'flow-taste.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleRestore(version: number) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/taste${querySuffix}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'restore', version }),
      });
      const data = (await res.json().catch(() => ({}))) as TasteState & {
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not restore version.');
        return;
      }
      setTaste(data);
      setDraft(data.content);
      setHistoryOpen(false);
      setNotice(`Restored v${version} as v${data.version}`);
      window.setTimeout(() => setNotice(null), 2400);
    } finally {
      setSaving(false);
    }
  }

  async function handleResetDefault() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/taste${querySuffix}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'reset' }),
      });
      const data = (await res.json().catch(() => ({}))) as TasteState & {
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not reset flow-taste.');
        return;
      }
      setTaste(data);
      setDraft(data.content);
      setNotice(`Reset to default (v${data.version})`);
      window.setTimeout(() => setNotice(null), 2400);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main
      data-testid="settings-page"
      className="h-[100dvh] w-full overflow-y-auto bg-[#F4F4F7] px-5 py-10 text-[#1A1A1C]"
    >
      <div className="mx-auto max-w-[820px] space-y-6">
        {/* Minimal Header */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link
              href={preview === 'seeded' ? '/flow?preview=seeded' : '/flow'}
              className="flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#4E4E58] shadow-xs ring-1 ring-[#1A1A1C]/[0.06] transition-colors hover:text-[#1A1A1C]"
            >
              <span>←</span>
              <span>Back to flow</span>
            </Link>
            <Logo markSize={24} wordmarkSize={20} tone="dark" />
          </div>
          <span className="font-mono text-[12px] text-[#7A7A84]">settings</span>
        </header>

        {/* Flow Taste Editor Card */}
        <section
          data-testid="taste-editor-section"
          className="rounded-[22px] bg-white p-7 shadow-[0_14px_38px_-18px_rgba(18,18,24,0.12)] ring-1 ring-[#1A1A1C]/[0.06]"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-[24px] leading-tight font-medium tracking-[-0.02em]">
                  flow-taste
                </h1>
                {taste && (
                  <span
                    data-testid="taste-version-badge"
                    className="rounded-full bg-[#F2F2F6] px-2.5 py-0.5 font-mono text-[11.5px] text-[#5C5C66]"
                  >
                    v{taste.version}
                  </span>
                )}
              </div>
              <p className="mt-1 text-[14px] text-[#64646E]">
                Your personal workflow preferences served live to MCP agents. Frontmatter must keep{' '}
                <code className="rounded bg-[#F2F2F5] px-1.5 py-0.5 font-mono text-[12px]">
                  name: flow-taste
                </code>
                .
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,text/markdown"
                onChange={handleFileUpload}
                className="hidden"
                data-testid="taste-upload-input"
              />
              <button
                type="button"
                data-testid="taste-upload-btn"
                onClick={() => fileInputRef.current?.click()}
                className="cursor-pointer rounded-[11px] bg-[#F2F2F6] px-3 py-1.5 text-[13px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#E7E7EE]"
              >
                Upload .md
              </button>
              <button
                type="button"
                data-testid="taste-download-btn"
                onClick={handleDownload}
                className="cursor-pointer rounded-[11px] bg-[#F2F2F6] px-3 py-1.5 text-[13px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#E7E7EE]"
              >
                Download
              </button>
              <button
                type="button"
                data-testid="taste-history-btn"
                onClick={() => setHistoryOpen((v) => !v)}
                className="cursor-pointer rounded-[11px] bg-[#F2F2F6] px-3 py-1.5 text-[13px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#E7E7EE]"
              >
                History ({taste?.history.length ?? 0})
              </button>
              <button
                type="button"
                data-testid="taste-reset-btn"
                disabled={saving}
                onClick={() => void handleResetDefault()}
                className="cursor-pointer rounded-[11px] px-3 py-1.5 text-[13px] font-medium text-[#7A7A84] transition-colors hover:bg-[#F5F5F8] hover:text-[#1A1A1C] disabled:opacity-50"
              >
                Reset
              </button>
            </div>
          </div>

          {loading ? (
            <div className="mt-5 h-[280px] rounded-[14px] bg-[#F5F5F8] p-4 text-[13.5px] text-[#8E8E96]">
              Loading flow-taste…
            </div>
          ) : (
            <>
              <textarea
                aria-label="flow-taste markdown"
                data-testid="taste-textarea"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (error) setError(null);
                }}
                spellCheck={false}
                className="mt-5 min-h-[320px] w-full resize-y rounded-[14px] bg-[#F6F6F9] p-4 font-mono text-[13px] leading-[1.6] text-[#1A1A1C] ring-1 ring-[#1A1A1C]/[0.06] focus:bg-white focus:ring-[#1A1A1C]/20 focus:outline-none"
              />

              {error && (
                <div
                  data-testid="taste-error"
                  role="alert"
                  className="mt-3 rounded-[12px] bg-[#FFF4F4] px-3.5 py-2.5 text-[13.5px] text-[#B83232] ring-1 ring-[#F4C2C2]"
                >
                  {error}
                </div>
              )}

              {notice && (
                <div
                  data-testid="taste-notice"
                  role="status"
                  className="mt-3 rounded-[12px] bg-[#EFFAF3] px-3.5 py-2.5 text-[13.5px] text-[#1E7E49] ring-1 ring-[#BEE6CD]"
                >
                  {notice}
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-[12.5px] text-[#7A7A84]">
                  <span className="font-mono">
                    {(draftBytes / 1024).toFixed(1)} / 100 KB
                  </span>
                  {taste && (
                    <span className="hidden font-mono sm:inline">
                      sha256:{taste.sha256.slice(0, 12)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label="change note"
                    placeholder="short note (optional)"
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    className="h-9 w-[190px] rounded-[11px] bg-[#F5F5F8] px-3 text-[13px] text-[#1A1A1C] placeholder:text-[#9A9AA4] ring-1 ring-[#1A1A1C]/[0.05] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    data-testid="taste-save-btn"
                    disabled={saving || !dirty}
                    onClick={() => void saveMarkdown(draft, summary)}
                    className="h-9 cursor-pointer rounded-[11px] bg-[#1A1A1C] px-4 text-[13.5px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-40"
                  >
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Version History Drawer */}
          {historyOpen && taste && (
            <div
              data-testid="taste-history-list"
              className="mt-5 border-t border-[#1A1A1C]/[0.06] pt-4"
            >
              <div className="text-[12px] font-medium tracking-[0.04em] text-[#7A7A84] uppercase">
                Earlier versions
              </div>
              {taste.history.length === 0 ? (
                <p className="mt-2 text-[13.5px] text-[#8E8E96]">
                  No saved versions yet.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-1.5">
                  {taste.history.map((item) => {
                    const isCurrent = item.version === taste.version;
                    return (
                      <li
                        key={item.version}
                        className="flex items-center justify-between gap-3 rounded-[12px] bg-[#F7F7FA] px-3.5 py-2.5 text-[13.5px]"
                      >
                        <div className="min-w-0">
                          <span className="font-mono text-[12px] font-medium text-[#1A1A1C]">
                            v{item.version}
                          </span>
                          <span className="mx-2 text-[#C2C2CC]">·</span>
                          <span className="text-[#4E4E58]">
                            {item.summary || 'Saved version'}
                          </span>
                          <span className="ml-2 text-[12px] text-[#8E8E96]">
                            {new Date(item.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {isCurrent ? (
                          <span className="text-[12px] font-medium text-[#7A7A84]">
                            current
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleRestore(item.version)}
                            className="cursor-pointer rounded-[9px] bg-white px-2.5 py-1 text-[12.5px] font-medium text-[#1A1A1C] ring-1 ring-[#1A1A1C]/[0.08] hover:bg-[#EFEFF4]"
                          >
                            Restore
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* MCP Connection Card */}
        <McpConnectCard />

        {/* Quiet PIN change */}
        {preview !== 'seeded' && <ChangePinCard />}
      </div>
    </main>
  );
}

function ChangePinCard() {
  const [envManaged, setEnvManaged] = useState(true);
  const [open, setOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/pin', { credentials: 'same-origin', cache: 'no-store' })
      .then((res) =>
        res.ok ? (res.json() as Promise<{ envPinManaged?: boolean }>) : null
      )
      .then((data) => {
        if (active && data) {
          setEnvManaged(Boolean(data.envPinManaged));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleSaveNewPin(code: string): Promise<boolean> {
    const res = await fetch('/api/auth/pin', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'change', pin: code }),
    });
    return res.ok;
  }

  return (
    <section className="rounded-[22px] bg-white/95 p-6 shadow-[0_14px_38px_-18px_rgba(18,18,24,0.12)] ring-1 ring-[#1A1A1C]/[0.06]">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-[20px] leading-tight font-medium tracking-[-0.02em] text-[#1A1A1C]">
            Access PIN
          </h2>
          <p className="mt-0.5 text-[13.5px] text-[#64646E]">
            {envManaged
              ? 'Managed by APP_PIN in your .env / Vercel environment variables.'
              : savedNotice
                ? 'Your 4-digit PIN has been updated.'
                : '4-digit PIN used to unlock nfa.'}
          </p>
        </div>
        {!envManaged && (
          <button
            type="button"
            onClick={() => {
              setSavedNotice(false);
              setOpen((v) => !v);
            }}
            className="cursor-pointer rounded-[11px] bg-[#F2F2F6] px-3.5 py-1.5 text-[13px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#E7E7EE]"
          >
            {open ? 'Cancel' : 'Change PIN'}
          </button>
        )}
      </div>

      {!envManaged && open && (
        <div className="mt-5 flex flex-col items-center border-t border-[#1A1A1C]/[0.06] pt-5">
          <p className="mb-4 text-[13px] text-[#64646E]">Enter your new 4-digit PIN</p>
          <Otp
            length={4}
            size="md"
            tone="light"
            autoFocus
            successLabel="Updated"
            ariaLabel="New 4-digit PIN"
            onVerify={handleSaveNewPin}
            onVerified={() => {
              setSavedNotice(true);
              setOpen(false);
            }}
          />
        </div>
      )}
    </section>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsContent />
    </Suspense>
  );
}
