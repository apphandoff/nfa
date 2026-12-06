# nfa

Personal AI workflow canvas, task list, agenda boards, and direct-connect MCP server — self-hosted on your own Supabase project and Vercel deployment.

## Features

- **Visual AI workflow canvas (`/flow`)**: map multi-step AI work as clean one-way chains, parallel branches, nested branches, and merges with automatic left-to-right lane layout (manually dragged cards stay where you place them).
- **Card types**: `brain`, `claude-chat`, `claude-cowork`, `claude-code`, `aistudio`, `antigravity`, `gemini`, `codex`, `grok`, `hand` (manual steps), and `output` (branch deliverables, holding 1 or more outputs with no tool or account).
- **Upstream completion rule**: a card can only be completed when every upstream card is completed; parallel branches never block each other. Shared identically across UI and MCP.
- **Minimal 4-table database**: only `flows`, `tasks`, `boards`, and `app_state` — every feature (undo history, agenda boards, settings, `flow-taste` + version history, accounts, MCP idempotency) included with zero table bloat.
- **Direct-connect MCP server (`/mcp`)**: stateless Streamable HTTP MCP server with 21 tools plus two skills (`nfa-flows` and your editable `flow-taste`). Zero OAuth or sign-in dance — paste `https://<your-domain>/mcp` and connect immediately.
- **Settings (`/settings`)**: view, edit, upload/download `.md`, restore version history, or reset your personal `flow-taste`, and copy or test your MCP endpoint anytime.

## Self-hosting setup

1. **Create a Supabase project** and copy its Project URL, publishable key, and secret key.
2. **Paste 4 variables into `.env`** (or your Vercel environment variables):

```env
SUPABASE_PROJECT_URL=https://<your-project>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<your-publishable-key>
SUPABASE_SECRET_KEY=<your-secret-key>
APP_PIN=1234
```

3. **Run `db/setup.sql` once** in **Supabase Dashboard → SQL Editor** (creates the 4 tables; safe to re-run anytime without losing data or overwriting `flow-taste`).
4. **Run the app**:

```bash
bun install
bun dev
```

## Connecting Claude via MCP

No OAuth, email, or dashboard setup needed — your deployment exposes `/mcp` directly.

- **Claude (Web or Desktop)**: open **Settings → Connectors → Add custom connector**, paste `https://<your-domain>/mcp`, and click **Connect**.
- **Claude Code CLI**:

```bash
claude mcp add --transport http nfa https://<your-domain>/mcp
```
