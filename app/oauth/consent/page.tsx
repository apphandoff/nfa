'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Logo } from '@/components/ui/Logo';
import { Otp } from '@/components/ui/pin';

interface ConsentDetails {
  unlocked: boolean;
  pinReady: boolean;
  client: {
    id: string;
    name: string;
  };
  redirectUri: string;
  scope: string;
}

function ConsentContent() {
  const searchParams = useSearchParams();
  const clientId = searchParams.get('client_id') ?? '';
  const redirectUri = searchParams.get('redirect_uri') ?? '';
  const codeChallenge = searchParams.get('code_challenge') ?? '';
  const codeChallengeMethod = searchParams.get('code_challenge_method') ?? 'S256';
  const state = searchParams.get('state') ?? '';
  const scope = searchParams.get('scope') ?? 'mcp';
  const resource = searchParams.get('resource') ?? '';

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState<'approve' | 'deny' | null>(null);
  const [details, setDetails] = useState<ConsentDetails | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!clientId || !redirectUri || !codeChallenge) {
        setError('Missing OAuth request parameters (client_id, redirect_uri, code_challenge).');
        setLoading(false);
        return;
      }

      const qs = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: codeChallengeMethod,
        scope,
      });

      const res = await fetch(`/api/oauth/consent?${qs.toString()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });

      if (!active) return;

      const body = (await res.json().catch(() => ({}))) as ConsentDetails & {
        error?: string;
      };

      if (!res.ok || !body.client) {
        setError(body.error || 'Unable to load authorization request.');
        setLoading(false);
        return;
      }

      setDetails(body);
      setUnlocked(Boolean(body.unlocked));
      setLoading(false);
    }

    void load();
    return () => {
      active = false;
    };
  }, [clientId, codeChallenge, codeChallengeMethod, redirectUri, scope]);

  const handleVerifyPin = useCallback(async (code: string): Promise<boolean> => {
    const res = await fetch('/api/auth/pin', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify', pin: code }),
    });
    return res.ok;
  }, []);

  async function handleDecision(action: 'approve' | 'deny') {
    if (!details || submitting) return;
    setSubmitting(action);
    setError(null);
    try {
      const res = await fetch('/api/oauth/consent', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          clientId,
          redirectUri,
          codeChallenge,
          codeChallengeMethod,
          state,
          scope,
          resource: resource || undefined,
        }),
      });

      const body = (await res.json().catch(() => ({}))) as {
        redirectTo?: string;
        error?: string;
      };

      if (res.status === 401) {
        setUnlocked(false);
        return;
      }

      if (!res.ok || !body.redirectTo) {
        setError(body.error || 'Authorization request failed.');
        return;
      }

      window.location.assign(body.redirectTo);
    } finally {
      setSubmitting(null);
    }
  }

  const scopes = (details?.scope || scope || 'mcp').split(/\s+/).filter(Boolean);
  const clientName = details?.client.name || 'MCP client';

  return (
    <main
      data-testid="oauth-consent-page"
      className="flex min-h-[100dvh] w-full items-center justify-center bg-[#F4F4F7] px-5 py-10 text-[#1A1A1C]"
    >
      <div className="w-full max-w-[440px] rounded-[24px] bg-white p-7 shadow-[0_18px_46px_-18px_rgba(18,18,24,0.14)] ring-1 ring-[#1A1A1C]/[0.06]">
        <div className="flex items-center justify-between">
          <Logo markSize={28} wordmarkSize={22} tone="dark" />
          <span className="font-mono text-[11.5px] text-[#7A7A84]">mcp oauth</span>
        </div>

        {loading ? (
          <p className="mt-6 text-[14px] text-[#7A7A84]">
            Loading authorization request…
          </p>
        ) : error ? (
          <div className="mt-6 space-y-4">
            <h1 className="font-display text-[22px] font-medium">
              Authorization issue
            </h1>
            <p className="text-[14px] leading-relaxed text-[#B83232]">{error}</p>
          </div>
        ) : details && !details.pinReady ? (
          <div className="mt-6 space-y-4">
            <h1 className="font-display text-[23px] leading-tight font-medium">
              Set a PIN first
            </h1>
            <p className="text-[14px] leading-relaxed text-[#5C5C66]">
              Finish nfa onboarding and choose your 4-digit PIN before authorizing MCP clients.
            </p>
            <Link
              href="/onboarding"
              className="inline-flex h-10 items-center justify-center rounded-[12px] bg-[#1A1A1C] px-4 text-[13.5px] font-medium text-white"
            >
              Open setup
            </Link>
          </div>
        ) : !unlocked ? (
          <div className="mt-6 text-center">
            <h1 className="font-display text-[24px] leading-tight font-medium tracking-[-0.02em]">
              Unlock to authorize {clientName}
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-[#5C5C66]">
              Enter your 4-digit nfa PIN to continue.
            </p>
            <div className="mt-6 flex justify-center">
              <Otp
                length={4}
                size="lg"
                tone="light"
                autoFocus
                successLabel="Unlocked"
                ariaLabel="Enter 4-digit PIN to authorize MCP client"
                inputTestId="consent-pin-input"
                onVerify={handleVerifyPin}
                onVerified={() => setUnlocked(true)}
              />
            </div>
          </div>
        ) : (
          <div className="mt-6">
            <h1 className="font-display text-[24px] leading-tight font-medium tracking-[-0.02em]">
              Allow {clientName} to access nfa?
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-[#5C5C66]">
              This client will be able to read and update your flows, accounts, and flow taste through your MCP server.
            </p>

            {details?.redirectUri && (
              <div className="mt-4 rounded-[12px] bg-[#F5F5F8] px-3.5 py-2.5 text-[12.5px] text-[#5C5C66]">
                <div className="text-[11px] font-medium tracking-[0.04em] text-[#8E8E96] uppercase">
                  Callback
                </div>
                <div className="mt-0.5 truncate font-mono text-[#1A1A1C]">
                  {details.redirectUri}
                </div>
              </div>
            )}

            <div className="mt-4 rounded-[12px] bg-[#F5F5F8] px-3.5 py-2.5">
              <div className="text-[11px] font-medium tracking-[0.04em] text-[#8E8E96] uppercase">
                Requested access
              </div>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {scopes.map((s) => (
                  <li
                    key={s}
                    className="rounded-[8px] bg-white px-2.5 py-1 font-mono text-[12px] text-[#1A1A1C] ring-1 ring-[#1A1A1C]/[0.06]"
                  >
                    {s}
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6 flex items-center gap-2.5">
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => void handleDecision('deny')}
                className="flex h-11 flex-1 cursor-pointer items-center justify-center rounded-[13px] bg-[#F1F1F5] text-[14px] font-medium text-[#4E4E58] transition-colors hover:bg-[#E7E7EE] disabled:opacity-50"
              >
                {submitting === 'deny' ? 'Denying…' : 'Deny'}
              </button>
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => void handleDecision('approve')}
                className="flex h-11 flex-1 cursor-pointer items-center justify-center rounded-[13px] bg-[#1A1A1C] text-[14px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {submitting === 'approve' ? 'Approving…' : 'Approve'}
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

export default function OAuthConsentPage() {
  return (
    <Suspense fallback={null}>
      <ConsentContent />
    </Suspense>
  );
}
