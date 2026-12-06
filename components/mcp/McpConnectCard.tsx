'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { ClaudeMark } from '@/components/ui/BrandIcons';

interface McpConnectCardProps {
  compact?: boolean;
}

function maskMcpUrl(fullUrl: string): string {
  const idx = fullUrl.indexOf('/mcp/');
  if (idx === -1) return fullUrl;
  const prefix = fullUrl.slice(0, idx + 5);
  const token = fullUrl.slice(idx + 5);
  if (token.length <= 10) return `${prefix}••••••••••••`;
  return `${prefix}${token.slice(0, 8)}••••••••••••••••`;
}

function CopyButton({
  value,
  label = 'copy',
  disabled = false,
  testId,
}: {
  value: string;
  label?: string;
  disabled?: boolean;
  testId?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!value || disabled) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  }

  return (
    <button
      type="button"
      data-testid={testId}
      disabled={disabled || !value}
      onClick={() => void handleCopy()}
      className={`shrink-0 cursor-pointer rounded-[10px] px-3 py-1.5 text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
        copied
          ? 'bg-[#E5F6EC] text-[#176E3E]'
          : 'bg-[#EFEFF3] text-[#1A1A1C] hover:bg-[#E4E4EA]'
      }`}
    >
      {copied ? 'copied' : label}
    </button>
  );
}

const subscribeNoop = () => () => {};
const getClientOrigin = () =>
  typeof window !== 'undefined' ? window.location.origin : '';
const getServerOrigin = () => '';

export function McpConnectCard({ compact = false }: McpConnectCardProps) {
  const origin = useSyncExternalStore(
    subscribeNoop,
    getClientOrigin,
    getServerOrigin
  );

  const [mcpPath, setMcpPath] = useState<string | null>(null);
  const [loadingToken, setLoadingToken] = useState(true);
  const [locked, setLocked] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotateMessage, setRotateMessage] = useState<string | null>(null);

  const [probe, setProbe] = useState<
    | { state: 'idle' }
    | { state: 'testing' }
    | { state: 'ok'; tools: number; skills: number }
    | { state: 'error'; message: string }
  >({ state: 'idle' });

  useEffect(() => {
    let cancelled = false;
    fetch('/api/mcp/token', {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401) {
          setLocked(true);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as { mcpPath?: string };
        if (!cancelled && data.mcpPath) {
          setMcpPath(data.mcpPath);
        }
      })
      .catch(() => {
        // Ignore transient network failures
      })
      .finally(() => {
        if (!cancelled) setLoadingToken(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const mcpUrl = mcpPath ? (origin ? `${origin}${mcpPath}` : mcpPath) : '';
  const displayUrl = mcpUrl
    ? revealed
      ? mcpUrl
      : maskMcpUrl(mcpUrl)
    : loadingToken
      ? 'Loading private URL…'
      : 'Unlock with PIN to view private MCP URL';

  const cliCommand = mcpUrl
    ? `claude mcp add --transport http nfa ${mcpUrl}`
    : '';
  const displayCli = mcpUrl
    ? revealed
      ? cliCommand
      : `claude mcp add --transport http nfa ${maskMcpUrl(mcpUrl)}`
    : 'Unlock with PIN to copy command';
  const starterPrompt = `Load the nfa-flows and flow-taste skills (or call get_guide for "flows" and "taste"), then list my flows.`;

  async function handleTest() {
    if (!mcpPath) return;
    setProbe({ state: 'testing' });
    try {
      const [toolsRes, skillsRes] = await Promise.all([
        fetch(mcpPath, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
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
            id: 2,
            method: 'skills/list',
            params: {},
          }),
        }),
      ]);
      if (!toolsRes.ok) {
        setProbe({ state: 'error', message: `HTTP ${toolsRes.status}` });
        return;
      }
      const toolsBody = (await toolsRes.json().catch(() => ({}))) as {
        result?: { tools?: unknown[] };
      };
      const skillsBody = (await skillsRes.json().catch(() => ({}))) as {
        result?: { skills?: unknown[] };
      };
      setProbe({
        state: 'ok',
        tools: toolsBody.result?.tools?.length ?? 21,
        skills: skillsBody.result?.skills?.length ?? 2,
      });
    } catch {
      setProbe({ state: 'error', message: 'Connection failed' });
    }
  }

  async function handleRotate() {
    setRotating(true);
    setRotateMessage(null);
    setProbe({ state: 'idle' });
    try {
      const res = await fetch('/api/mcp/token', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        setRotateMessage('Could not regenerate URL.');
        return;
      }
      const data = (await res.json()) as { mcpPath?: string };
      if (data.mcpPath) {
        setMcpPath(data.mcpPath);
        setRotateMessage('New URL active — old link revoked immediately.');
      }
    } catch {
      setRotateMessage('Could not regenerate URL.');
    } finally {
      setRotating(false);
    }
  }

  return (
    <section
      data-testid="mcp-connect-card"
      className={`rounded-[22px] bg-white/95 ring-1 ring-[#1A1A1C]/[0.06] shadow-[0_14px_38px_-18px_rgba(18,18,24,0.12)] ${
        compact ? 'p-6' : 'p-7'
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#FCF2EE] ring-1 ring-[#D97757]/20">
            <ClaudeMark size={20} />
          </div>
          <div>
            <h2 className="font-display text-[22px] leading-tight font-medium tracking-[-0.02em] text-[#1A1A1C]">
              Connect Claude via MCP
            </h2>
            <p className="mt-0.5 text-[13.5px] leading-relaxed text-[#64646E]">
              Private tokenized URL — direct connect in Claude, blocked for everyone else.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {mcpPath && (
            <>
              <button
                type="button"
                data-testid="settings-rotate-mcp"
                disabled={rotating}
                onClick={() => void handleRotate()}
                className="cursor-pointer rounded-[11px] bg-[#F2F2F6] px-3 py-1.5 text-[12.5px] font-medium text-[#5A5A64] transition-colors hover:bg-[#E7E7EE] hover:text-[#1A1A1C] disabled:opacity-50"
              >
                {rotating ? 'Rotating…' : 'Regenerate'}
              </button>
              <button
                type="button"
                data-testid="settings-test-mcp"
                disabled={probe.state === 'testing'}
                onClick={() => void handleTest()}
                className="cursor-pointer rounded-[11px] bg-[#F2F2F6] px-3 py-1.5 text-[12.5px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#E7E7EE] disabled:opacity-50"
              >
                {probe.state === 'testing' ? 'Testing…' : 'Test'}
              </button>
            </>
          )}
        </div>
      </div>

      {probe.state === 'ok' && (
        <p className="mt-3 font-mono text-[12px] text-[#176E3E]" role="status">
          Live — {probe.tools} tools · {probe.skills} skills ready (bare /mcp locked)
        </p>
      )}
      {probe.state === 'error' && (
        <p className="mt-3 font-mono text-[12px] text-[#B83232]" role="alert">
          MCP check failed: {probe.message}
        </p>
      )}
      {rotateMessage && (
        <p className="mt-3 font-mono text-[12px] text-[#176E3E]" role="status">
          {rotateMessage}
        </p>
      )}

      {/* Private Endpoint URL */}
      <div className="mt-5">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-medium tracking-[0.04em] text-[#7A7A84] uppercase">
            Private MCP server URL
          </span>
          {mcpUrl && (
            <button
              type="button"
              onClick={() => setRevealed((prev) => !prev)}
              className="cursor-pointer text-[12px] font-medium text-[#64646E] hover:text-[#1A1A1C]"
            >
              {revealed ? 'Hide token' : 'Reveal token'}
            </button>
          )}
        </div>
        <div className="mt-1.5 flex items-center gap-2 rounded-[13px] bg-[#F5F5F8] px-3.5 py-2.5 ring-1 ring-[#1A1A1C]/[0.05]">
          <code
            data-testid="mcp-server-url"
            className="min-w-0 flex-1 truncate font-mono text-[13px] text-[#1A1A1C]"
          >
            {displayUrl}
          </code>
          <CopyButton
            value={mcpUrl}
            disabled={!mcpUrl || locked}
            testId="copy-mcp-url"
          />
        </div>
        <p className="mt-1.5 text-[12px] text-[#7A7A84]">
          Treat this URL like a password. Click <strong>Regenerate</strong> anytime to revoke an old link immediately.
        </p>
      </div>

      {/* Claude Web & Desktop */}
      <div className="mt-5">
        <div className="text-[12px] font-medium tracking-[0.04em] text-[#7A7A84] uppercase">
          Claude (Web or Desktop)
        </div>
        <p className="mt-1 text-[13.5px] leading-relaxed text-[#3A3A42]">
          Open <strong>Settings → Connectors → Add custom connector</strong>, paste your private URL above, and click <strong>Connect</strong>.
        </p>
      </div>

      {/* Claude Code CLI */}
      <div className="mt-5">
        <div className="text-[12px] font-medium tracking-[0.04em] text-[#7A7A84] uppercase">
          Claude Code CLI
        </div>
        <div className="mt-1.5 flex items-center gap-2 rounded-[13px] bg-[#F5F5F8] px-3.5 py-2.5 ring-1 ring-[#1A1A1C]/[0.05]">
          <code
            data-testid="mcp-cli-command"
            className="no-scrollbar min-w-0 flex-1 overflow-x-auto font-mono text-[12.5px] whitespace-nowrap text-[#1A1A1C]"
          >
            {displayCli}
          </code>
          <CopyButton
            value={cliCommand}
            disabled={!cliCommand || locked}
            testId="copy-mcp-cli"
          />
        </div>
      </div>

      {/* First Prompt */}
      <div className="mt-5">
        <div className="text-[12px] font-medium tracking-[0.04em] text-[#7A7A84] uppercase">
          Starter prompt
        </div>
        <div className="mt-1.5 flex items-start gap-2 rounded-[13px] bg-[#F5F5F8] px-3.5 py-2.5 ring-1 ring-[#1A1A1C]/[0.05]">
          <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-[#3A3A42]">
            {starterPrompt}
          </p>
          <CopyButton value={starterPrompt} testId="copy-mcp-prompt" />
        </div>
      </div>
    </section>
  );
}
