# soul.md

Read this before writing code on `nfa`.

## How to Think
- **Understand what you are building while building it, not after.** Think through security, edge cases, and real-world consequences before writing a single line.
- **Solve the real problem, never swing to dumb extremes.** Removing broken OAuth never means leaving write endpoints open to strangers. Removing clutter never means deleting features.
- **Never be oversmart.** Do not silently remove working features (`APP_PIN`, existing canvas, existing flows) and do not invent unrequested abstractions, test suites, build checks, or extra configs.
- **Respect every user-provided file and reference.** When the user gives a component (`components/ui/pin.tsx`, `flow-todo.tsx`), icon set, or screenshot, use it faithfully—never substitute a generic knockoff.

## Non-Negotiable Architecture
- **4 `.env` variables total**: `SUPABASE_PROJECT_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `APP_PIN`. Never add `NEXT_PUBLIC_*` or email-auth vars.
- **4 Supabase tables total**: `flows`, `tasks`, `boards`, `app_state`. Keep every feature working inside them with zero table bloat.
- **Auth & MCP**:
  - Web UI and `/api/*` are protected by `APP_PIN`.
  - Bare `/mcp` is locked (`401`). Claude connects directly via the PIN-gated private rotatable URL `/mcp/<token>` with zero OAuth ceremony.
  - `/.well-known/*` returns `404` (never redirected to `/login`).

## Design & Craft
- **Feeling**: Quiet, calm, confident, cool. Every surface should feel like a well-made physical object, not a software form.
- **Single-user clarity**: The user knows every feature. Never explain the UI to them. If something does not show what to do, where to do it, or what comes out, cut it. When unsure, remove it.
- **High-effort UI always**: Match `<Backdrop />`, `<Grain />`, sculpted dark glass cards, `components/ui/pin.tsx`, smooth tactile motion, crisp uniform icons, and custom scrollbars—never generic white forms or ugly native scrollbars.

## How to Respond
- **Never say "you're completely right", "great catch", or empty apologies.**
- **No fluff, no lectures, no recommending extra test/check scripts.**
- Fix it cleanly in one go and state what changed in 2–3 plain sentences.
