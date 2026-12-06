# nfa

Personal AI workflow canvas, task list, and MCP server — self-hosted on your own Supabase project and Vercel deployment.

## Features

- **Visual AI workflow canvas (`/flow`)**: map multi-step AI work as clean one-way chains, parallel branches, nested branches, and merges with automatic left-to-right lane layout (manually dragged cards stay where you place them).
- **Card types**: `brain`, `claude-chat`, `claude-cowork`, `claude-code`, `aistudio`, `antigravity`, `gemini`, `codex`, `grok`, `hand` (manual steps), and `output` (branch deliverables, holding 1 or more outputs with no tool or account).
- **Upstream completion rule**: a card can only be completed when every upstream card is completed; parallel branches never block each other. Shared identically across UI and MCP.
- **Live updates**: when an MCP agent writes to your flow, the open canvas updates automatically.
- **Built-in OAuth 2.1 MCP server (`/mcp`)**: stateless Streamable HTTP MCP server with Dynamic Client Registration + PKCE S256 protected by your 4-digit PIN, serving 21 tools plus two skills (`nfa-flows` and your editable `flow-taste`).
- **Settings (`/settings`)**: view, edit, upload/download `.md`, restore version history, or reset your personal `flow-taste`, change your PIN, and copy your MCP URL anytime.

## Self-hosting setup

1. **Create a Supabase project** and copy its Project URL, publishable key, and secret key.
2. **Paste those 3 variables into `.env`** (or your Vercel environment variables):

```env
SUPABASE_PROJECT_URL=https://<your-project>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<your-publishable-key>
SUPABASE_SECRET_KEY=<your-secret-key>
```

3. **Run the app**:

```bash
bun install
bun dev
```

4. **Finish first-run onboarding (`/onboarding`)**:
   - Copy `db/setup.sql` and run it once in **Supabase Dashboard → SQL Editor** (safe to re-run on upgrades; never drops data or overwrites your `flow-taste` or PIN).
   - Pick your **4-digit PIN**.
   - Optionally connect Claude or Claude Code to `<your-domain>/mcp`.

## Connecting Claude via MCP

No Supabase Auth Dashboard configuration is needed — nfa handles OAuth 2.1 itself.

- **Claude (Web or Desktop)**: open **Settings → Connectors → Add custom connector**, paste `https://<your-domain>/mcp`, enter your 4-digit PIN, and click **Approve**.
- **Claude Code CLI**:

```bash
claude mcp add --transport http nfa https://<your-domain>/mcp
```
