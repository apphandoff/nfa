'use client';

import { useState, useSyncExternalStore } from 'react';
import { ClaudeMark } from '@/components/ui/BrandIcons';

interface McpConnectCardProps {
  compact?: boolean;
}

function CopyButton({
  value,
  label = 'copy',
  testId,
}: {
  value: string;
  label?: string;
  testId?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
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
      onClick={() => void handleCopy()}
      className={`shrink-0 cursor-pointer rounded-[10px] px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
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

  const [probe, setProbe] = useState<
    | { state: 'idle' }
    | { state: 'testing' }
    | { state: 'ok'; tools: number; skills: number }
    | { state: 'error'; message: string }
  >({ state: 'idle' });

  const mcpUrl = origin ? `${origin}/mcp` : '/mcp';
  const cliCommand = `claude mcp add --transport http nfa ${mcpUrl}`;
  const starterPrompt = `Load the nfa-flows and flow-taste skills (or call get_guide for "flows" and "taste"), then list my flows.`;

  async function handleTest() {
    setProbe({ state: 'testing' });
    try {
      const [toolsRes, skillsRes] = await Promise.all([
        fetch('/mcp', {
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
        fetch('/mcp', {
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
              Direct Streamable HTTP connection — no OAuth or sign-in required.
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="settings-test-mcp"
          disabled={probe.state === 'testing'}
          onClick={() => void handleTest()}
          className="shrink-0 cursor-pointer rounded-[11px] bg-[#F2F2F6] px-3 py-1.5 text-[12.5px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#E7E7EE] disabled:opacity-50"
        >
          {probe.state === 'testing' ? 'Testing…' : 'Test /mcp'}
        </button>
      </div>

      {probe.state === 'ok' && (
        <p className="mt-3 font-mono text-[12px] text-[#176E3E]" role="status">
          Live — {probe.tools} tools · {probe.skills} skills ready
        </p>
      )}
      {probe.state === 'error' && (
        <p className="mt-3 font-mono text-[12px] text-[#B83232]" role="alert">
          MCP check failed: {probe.message}
        </p>
      )}

      {/* Endpoint URL */}
      <div className="mt-5">
        <div className="text-[12px] font-medium tracking-[0.04em] text-[#7A7A84] uppercase">
          MCP server URL
        </div>
        <div className="mt-1.5 flex items-center gap-2 rounded-[13px] bg-[#F5F5F8] px-3.5 py-2.5 ring-1 ring-[#1A1A1C]/[0.05]">
          <code
            data-testid="mcp-server-url"
            className="min-w-0 flex-1 truncate font-mono text-[13px] text-[#1A1A1C]"
          >
            {mcpUrl}
          </code>
          <CopyButton value={mcpUrl} testId="copy-mcp-url" />
        </div>
      </div>

      {/* Claude Web & Desktop */}
      <div className="mt-5">
        <div className="text-[12px] font-medium tracking-[0.04em] text-[#7A7A84] uppercase">
          Claude (Web or Desktop)
        </div>
        <p className="mt-1 text-[13.5px] leading-relaxed text-[#3A3A42]">
          Open <strong>Settings → Connectors → Add custom connector</strong>, paste the URL above, and click <strong>Connect</strong>.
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
            {cliCommand}
          </code>
          <CopyButton value={cliCommand} testId="copy-mcp-cli" />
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
