'use client';

import { useState, useSyncExternalStore } from 'react';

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
      className="shrink-0 cursor-pointer rounded-[10px] bg-[#EFEFF3] px-3 py-1.5 text-[12.5px] font-medium text-[#1A1A1C] transition-colors hover:bg-[#E4E4EA]"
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

  const mcpUrl = origin ? `${origin}/mcp` : '/mcp';
  const cliCommand = `claude mcp add --transport http nfa ${mcpUrl}`;
  const starterPrompt = `Connect to my nfa MCP server at ${mcpUrl}. After I approve access, load the nfa-flows and flow-taste skills (or call get_guide for "flows" and "taste"), then list my flows.`;

  return (
    <section
      data-testid="mcp-connect-card"
      className={`rounded-[22px] bg-white/95 ring-1 ring-[#1A1A1C]/[0.06] shadow-[0_14px_38px_-18px_rgba(18,18,24,0.12)] ${
        compact ? 'p-6' : 'p-7'
      }`}
    >
      <div>
        <h2 className="font-display text-[22px] leading-tight font-medium tracking-[-0.02em] text-[#1A1A1C]">
          Connect Claude via MCP
        </h2>
        <p className="mt-1 text-[14px] leading-relaxed text-[#64646E]">
          OAuth 2.1 is built right into nfa — no Supabase auth dashboard setup required. Paste the URL below, unlock with your 4-digit PIN, and click Approve.
        </p>
      </div>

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
      <div className="mt-6">
        <div className="text-[12px] font-medium tracking-[0.04em] text-[#7A7A84] uppercase">
          Claude (Web or Desktop)
        </div>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#3A3A42]">
          Open <strong>Settings → Connectors → Add custom connector</strong>, paste your MCP server URL above, and click <strong>Connect</strong>. Enter your 4-digit PIN and approve.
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
            className="min-w-0 flex-1 overflow-x-auto font-mono text-[12.5px] text-[#1A1A1C]"
          >
            {cliCommand}
          </code>
          <CopyButton value={cliCommand} testId="copy-mcp-cli" />
        </div>
      </div>

      {/* First Prompt */}
      <div className="mt-5">
        <div className="text-[12px] font-medium tracking-[0.04em] text-[#7A7A84] uppercase">
          First prompt to test it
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
