# nfa

Personal AI workflow canvas, task list, agenda boards, and direct-connect MCP server — self-hosted on your own Supabase project and Vercel deployment.

## Features

- **Visual AI workflow canvas (`/flow`)**: map multi-step AI work as clean one-way chains, parallel branches, nested branches, and merges with automatic left-to-right lane layout (manually dragged cards stay where you place them).
- **Card types**: `brain`, `claude-chat`, `claude-cowork`, `claude-code`, `aistudio`, `antigravity`, `gemini`, `codex`, `grok`, `hand` (manual steps), and `output` (branch deliverables, holding 1 or more outputs with no tool or account).
- **Upstream completion rule**: a card can only be completed when every upstream card is completed; parallel branches never block each other. Shared identically across UI and MCP.
- **Minimal 4-table database**: only `flows`, `tasks`, `boards`, and `app_state` — every feature (undo history, agenda boards, settings, `flow-taste` + version history, accounts, MCP idempotency) included with zero table bloat.
- **Private direct-connect MCP server (`/mcp/<token>`)**: stateless Streamable HTTP MCP server with 21 tools plus two skills (`nfa-flows` and your editable `flow-taste`). Zero OAuth dance — bare `/mcp` is locked (401), while your private tokenized URL from Settings connects directly and can be regenerated anytime.
- **Settings (`/settings`)**: view, edit, upload/download `.md`, restore version history, or reset your personal `flow-taste`, and copy, test, or regenerate your private MCP URL anytime.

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

No OAuth, email, or dashboard setup needed. Bare `/mcp` rejects unauthenticated requests (`401`), so knowing your domain alone never grants access. Unlock `nfa` with your `APP_PIN` and copy your private tokenized URL (`https://<your-domain>/mcp/<token>`) from `/onboarding` or `/settings`:

- **Claude (Web or Desktop)**: open **Settings → Connectors → Add custom connector**, paste your private URL from Settings, and click **Connect**.
- **Claude Code CLI**:

```bash
claude mcp add --transport http nfa https://<your-domain>/mcp/<your-private-token>
```

You can also click **Regenerate** in `/settings` at any time to immediately revoke an old link.
