# nfa — spec

nfa = **next first action**. A personal tool that answers one question: *what do i do next?*
One toggle: `tasks` | `agenda`. Supabase is the backend for everything. Aesthetics are the product.

Two parts.
- **Part A** — product, data, architecture, behaviour.
- **Part B** — aesthetics: every token, size, curve and motion.

Rules for the implementing agent:
- Where a number is given, use that number. Where it says *tune by eye*, screenshot and iterate against the reference feel in B1.
- Do not add features, fields, pages or settings that are not in this file. If something is ambiguous, pick the simplest option and log the decision in `todo.md`.
- Values marked **(call)** were decided by the spec author and are safe to change later.

---

# PART A — PRODUCT & TECHNICAL

## A1. What nfa is

- One user (the owner). One job: know the next action and do it.
- **tasks**: a short list of actions. Each has a title and a status. The top one is lifted into a hero card: the *next first action*.
- **agenda**: infinite canvases (tldraw) for what matters in the coming days. Multiple canvases, listed in a sidebar.
- One shell, one window, one toggle. Switching views never reloads or navigates.

## A2. Not building (cut list)

Do not build any of these, even "small":
- dashboards, stats, streaks, progress rings, goal bars, charts
- projects, tags, labels, priorities, due dates, reminders, subtasks, notes/description fields, assignees
- a calendar (agenda is a canvas, not a calendar)
- a separate search page, a settings page, onboarding tour, notifications, sharing, multi-user
- sign-up UI (account is created manually in Supabase)
- any loading spinner (see A4)

## A3. Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, React 19, Turbopack), TypeScript strict |
| Styling | Tailwind CSS v4 + CSS variables from Part B (tokens live in `app/globals.css`) |
| Motion | `motion` (import from `motion/react`) |
| State | `zustand` (+ `immer` optional) |
| Drag & drop | `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities` |
| Canvas | `tldraw` (latest; CSS from `tldraw/tldraw.css`) |
| Icons | `@hugeicons/react` + `@hugeicons/core-free-icons` (`<HugeiconsIcon icon={…} size strokeWidth color />`). Free set = Stroke Rounded only. |
| Backend | Supabase: Postgres, Auth, Realtime, Storage. Packages `@supabase/supabase-js`, `@supabase/ssr` |
| Fonts | `next/font/google`: **Instrument Sans** (variable) + **Geist Mono** |
| Package manager | npm unless the project already has a lockfile |

Next 16 specifics: the session-refresh file is **`proxy.ts`** exporting `proxy` (not `middleware.ts`). Verify users on the server with `supabase.auth.getClaims()`, not `getSession()`.

Icon names: Hugeicons export names must be verified by searching `node_modules/@hugeicons/core-free-icons` (they end in `Icon`, e.g. `Search01Icon`). The intents in B9 are not guaranteed names. Pick the closest stroke-rounded match. Never hand-draw icons. The only hand-drawn SVG in the app is the logo mark (B3).

## A4. Architecture — "no reloads, no waiting"

Goals: every interaction responds in under 100 ms. No spinners. No layout shift. No route changes between views.

1. **Routes**: `/` (the app) and `/login`. That's all. Views are client state, mirrored to the URL with `history.replaceState` (`?v=agenda&c=<canvasId>`), never `router.push`.
2. **Boot**: `app/page.tsx` is a server component. It reads the session, fetches in parallel `tasks` (open + last 30 done), `canvases` (id, name, position, updated_at — **not** snapshots), `user_settings`, and passes them as `initial` to a client `<Shell>`. If there are zero canvases, create one named `this week` server-side. If no settings row, upsert one.
3. **Client stores** (zustand): `tasks`, `canvases`, `settings`, `ui`. Hydrate from `initial`. Mirror `tasks`/`canvases`/`settings` into IndexedDB so the next boot paints from cache instantly, then reconciles with the server data.
4. **Optimistic everything**: ids are generated on the client (`crypto.randomUUID()`). Every mutation updates the store synchronously, then goes into a **write queue**:
   - serial processing, coalesce successive updates to the same row
   - persisted in IndexedDB so a closed tab or offline moment does not lose writes
   - retry with backoff 1s, 2s, 4s … cap 30s
   - 4xx from the server → revert the row, show a toast (`couldn't save that`)
5. **Realtime**: subscribe to `tasks` changes for the signed-in user so other devices update live. Ignore echoes of own writes (track op ids). No realtime on canvases while one is open; instead, on window focus, if a canvas's server `updated_at` is newer than local and the local copy has no unsaved changes, reload its snapshot.
6. **Both views stay mounted.** The inactive view is `inert` + `visibility:hidden`. Tasks mounts immediately. Agenda (tldraw, heavy) is `next/dynamic` with `ssr:false`, **prefetched on `requestIdleCallback` after first paint**, so the first toggle is instant. The agenda frame (window, sidebar, empty crosshair) renders immediately even before tldraw's chunk arrives.
7. **Animation rules** (performance): animate only `transform`, `opacity`, `clip-path` and small `filter: blur()` (≤ 8px, only on small or exiting elements). Never animate `blur` on large glass areas. Never resize tldraw during an animation (see B10-2). Cap simultaneous `backdrop-filter` layers at 4. Respect `prefers-reduced-motion` (springs → 120 ms opacity fades).
8. **Targets**: first load JS (excluding the tldraw chunk) ≤ 180 KB gzip. Typing in capture never drops a frame. Dragging a row stays at 60 fps with 200 tasks.

## A5. Supabase

Single-user, but secured with RLS as if multi-user. Put this in `supabase/migrations/0001_init.sql`.

```sql
create type public.task_status as enum ('now', 'next', 'later', 'waiting');

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 500),
  status       public.task_status not null default 'next',
  position     double precision not null,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index tasks_open_idx on public.tasks (user_id, status, position) where completed_at is null;
create index tasks_done_idx on public.tasks (user_id, completed_at desc) where completed_at is not null;

create table public.canvases (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null default 'untitled' check (char_length(name) between 1 and 80),
  position   double precision not null,
  snapshot   jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index canvases_pos_idx on public.canvases (user_id, position);

create table public.user_settings (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create trigger tasks_updated    before update on public.tasks         for each row execute function public.set_updated_at();
create trigger canvases_updated before update on public.canvases      for each row execute function public.set_updated_at();
create trigger settings_updated before update on public.user_settings for each row execute function public.set_updated_at();

alter table public.tasks         enable row level security;
alter table public.canvases      enable row level security;
alter table public.user_settings enable row level security;

create policy "own rows" on public.tasks         for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.canvases      for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.user_settings for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter publication supabase_realtime add table public.tasks;

insert into storage.buckets (id, name, public) values ('canvas-assets', 'canvas-assets', false) on conflict (id) do nothing;
create policy "own assets select" on storage.objects for select to authenticated using (bucket_id = 'canvas-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own assets insert" on storage.objects for insert to authenticated with check (bucket_id = 'canvas-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own assets update" on storage.objects for update to authenticated using (bucket_id = 'canvas-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own assets delete" on storage.objects for delete to authenticated using (bucket_id = 'canvas-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
```

Applying it: use the Supabase CLI or `psql` if credentials for that exist in `.env`. If not possible, leave the file ready, keep building against this schema, and say in the final report: "paste `supabase/migrations/0001_init.sql` into the Supabase SQL editor".

`user_settings.data` shape: `{ theme: 'auto'|'space'|'paper', lastView: 'tasks'|'agenda', lastCanvasId: uuid|null, sidebarCollapsed: boolean }`. Also mirror theme to `localStorage` + a `<script>` in `<head>` that sets `data-theme` before paint (no flash).

### Env

`.env` already exists. Read the **variable names only**; never print or commit values; confirm `.env*` is in `.gitignore`.
Create `lib/env.ts` that normalises:
- URL: `NEXT_PUBLIC_SUPABASE_URL`
- key: `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` **or** `NEXT_PUBLIC_SUPABASE_ANON_KEY` (whichever exists)
- optional `NEXT_PUBLIC_TLDRAW_LICENSE_KEY`
Any service-role / secret key is **never** imported by client code or shipped to the browser. If `.env` names differ, map them in `lib/env.ts`.

## A6. Auth

- Email + password (`signInWithPassword`). Session in cookies via `@supabase/ssr`; long-lived, so the owner stays signed in.
- `lib/supabase/{client,server,proxy}.ts` + root `proxy.ts` refreshing the session on every request. Unauthed → `/login`. Authed visiting `/login` → `/`.
- `/login` UI: the glass pill from B11-4. No sign-up, no "forgot password" link.
- Manual steps for the owner (list them in the final report): create the user in Supabase Auth → Users; turn off "allow new signups".

## A7. Tasks — behaviour

**Fields**: `title`, `status`, `position`, `completed_at`. Nothing else.

**Statuses** (fixed order, fixed glyphs — B9):
1. `now` — actively doing it
2. `next` — default for new tasks
3. `later` — parked, still wanted
4. `waiting` — blocked on someone/something

**Done** is not a status. A task is done when `completed_at` is set.

**The NFA rule (hero)**: the hero is the first open task of the first non-empty group in this order: `now` → `next` → `later`. `waiting` never becomes the hero. The hero is lifted out of its group, so it does not also appear as a row. If no candidates exist, the hero shows the empty state (B11-1).

**List below the hero**: sections in order `now`, `next`, `later`, `waiting`. Empty sections are not rendered. Each section has a label row (mono caps) and a count.

**Ordering**: each group has its own `position` space (float). Insert between neighbours with the midpoint. New tasks go to the **bottom** of the chosen group; `⇧↵` puts it at the **top (call)**. If any gap in a group falls under 1e-4, renumber that group to multiples of 1000 in one batched upsert.

**Actions**
- add: via the capture pill (A9). Default status `next`.
- complete: click the check circle, or `space` on a focused row, or the big complete button on the hero. Sets `completed_at = now()`. Undo toast for 5 s.
- uncomplete: click the circle on a done row in the done tray. It returns to its old status and position.
- reorder: drag within a group.
- move between groups: drag a row onto another group (status changes to that group; position = drop index), or use the status menu.
- change status: click the status glyph on a row (opens the status menu) or `s` to cycle on a focused row.
- edit title: double-click, or `e`/`↵` on a focused row. Inline, in place. `↵` saves, `esc` cancels.
- delete: hover action or `⌫` on a focused row. Undo toast for 5 s. (Soft undo: re-insert the same id client-side; hard-delete the server row only after the toast expires. **(call)**)
- done tray: a pill `done · N` below the list. Expands to show the 20 most recent done tasks; `show more` loads 20 more. Done titles at 40% opacity with a strike.

**Keyboard** (active when no text input is focused)
- `⌘K` / `ctrl+K` / `/` / `c` — open capture
- `g` then `t` — tasks, `g` then `a` — agenda (also `1`, `2`)
- `j` / `k` (or ↓/↑) — move row focus
- `space` — complete, `e`/`↵` — edit, `s` — cycle status, `⌫` — delete
- `⌥↑` / `⌥↓` — reorder within group
- `⌘Z` / `ctrl+Z` — undo last task action, `⇧⌘Z` — redo
- `esc` — close capture / menus / cancel edit
- agenda: `[` — toggle sidebar

## A8. Agenda — behaviour

**Canvases**
- Each canvas is a row in `canvases` with a tldraw document snapshot in `snapshot`.
- Sidebar (inside the agenda window, left): list of canvases, `+` to create (row appears in rename mode with `untitled`), click to switch, double-click or `⋯` → rename / duplicate / delete (confirm inline by turning the row into `delete? yes · no`, no modal). Drag to reorder (same float-position approach). Collapsible to a 56 px icon rail with `[`.
- The first-ever canvas is named `this week`.
- Last open canvas id is stored in `user_settings.data.lastCanvasId`.

**tldraw integration**
- One `<Tldraw>` instance. Switching canvases calls `loadSnapshot(store, snapshot)` on the existing store; do not remount. Cache fetched snapshots in memory; start fetching on sidebar item `pointerenter`. Crossfade the canvas content (`opacity` 0.0 → 1 over 160 ms) around the swap.
- Use the document snapshot only (`getSnapshot(store).document` and load it back). Session state (camera) is stored per canvas in `localStorage` so the camera returns where it was. Wrap in try/catch.
- **Persistence**: `store.listen(cb, { source: 'user', scope: 'document' })`.
  - write-through to IndexedDB (`canvas:<id>`), throttled 300 ms
  - upsert to Supabase, debounced 1200 ms, plus flush on `visibilitychange → hidden`, on canvas switch, and on view toggle away from agenda
  - set a local `dirty` flag until the server write succeeds; on boot, if a dirty local copy exists, upload it
  - last-write-wins by `updated_at` **(call)**
- **Assets** (images pasted/dropped): custom `TLAssetStore` uploads to the private bucket `canvas-assets` at `${uid}/${canvasId}/${uuid}.${ext}`; `resolve` returns a signed URL (24 h, cached in memory). Max 10 MB per file. Check the installed `tldraw` types for the current `TLAssetStore` signature.
- **UI**: use tldraw's component overrides (`components` prop) — check the installed version's types.
  - **Replace** `Toolbar` with nfa's toolbar pill (B11-3), driven by `editor.setCurrentTool(...)`.
  - **Keep and reskin** (CSS only) `StylePanel`, `ContextMenu`, `NavigationPanel` (zoom), selection UI.
  - **Remove** `MainMenu`, `PageMenu`, `HelpMenu`, `DebugPanel`, `DebugMenu`, `Minimap`, `TopPanel`, `SharePanel`, `ActionsMenu`.
  - Defaults: grid on, snap on, font style `sans`, geo fill `none`, dash `draw`, size `m`.
  - Theme follows nfa's theme (`editor.user.updateUserPreferences({ colorScheme })`).
  - Override tldraw CSS variables so the canvas background equals the window surface (B4) and the dot grid is `--hairline`.
- **License**: tldraw needs no key on localhost / non-production builds. A deployed production build needs a license key or the editor stops rendering after ~5 s. The owner should request a **hobby license** (non-commercial; shows a "made with tldraw" watermark) and put it in `NEXT_PUBLIC_TLDRAW_LICENSE_KEY`; pass it as `licenseKey`. **Never hide the watermark with CSS.** Mention this in the final report.
- **Save dot** (A10): shows `saving` / `saved` / `offline`.

## A9. Capture — the one input

One surface does adding, finding and jumping. It is the glass pill at the bottom of the screen, which morphs into a panel (reference video).

- Closed (tasks view): pill. Placeholder `next first action…`. Right side: `⌘K` keycap (hidden on touch).
- Focus / click / `⌘K` / `/` / `c`: pill morphs into the panel (B10-3).
- **Panel content**
  1. Input row.
  2. Status chips row: `now` `next` `later` `waiting`. Default `next`. `tab` / `⇧tab` cycles chips while typing. Chip selected = white pill with black text.
  3. Body:
     - **empty input** → section `go to`: rows for `tasks`, `agenda`, then each canvas by name. Each row has a 40 px tile icon, label, and a trailing 24 px outlined arrow circle. Click or `↵` goes there.
     - **typed input** → first row `add “text” to {status}` (primary, highlighted), then matching open tasks (click = scroll to the row and flash it with a blue hairline for 1.2 s, panel closes), then matching canvases.
  4. Footer (mono, text-3): `↵ add · tab status · esc close`.
- `↵` on the add row creates the task, clears the input, **keeps the panel open** for rapid entry, and flashes a 1-line mono confirmation in the footer (`+1 next`) for 1.2 s. `esc` or the white close circle closes.
- In the agenda view, the bottom pill is the canvas toolbar instead (B11-3). `⌘K` still opens the capture panel (centered, same morph from the pill's position), and the toolbar has a trailing `+` button that opens it.

## A10. Settings & chrome

- Top-left: logo (mark + wordmark `nfa`). Top-centre: the toggle. Top-right: sync dot + settings button.
- **Settings popover** (anchored to the button): `theme` segmented control `auto · space · paper`; `sign out`. Nothing else.
- **Sync dot** (6 px, left of settings): `--text-3` when synced; slow blue pulse while writes are pending; label `offline` (mono, 11 px) appears next to it when offline. In the agenda the same dot shows `saving…` / `saved` (label fades after 1.2 s).

## A11. File structure

```
app/
  layout.tsx  page.tsx  globals.css  manifest.ts  icon.tsx  apple-icon.tsx
  login/page.tsx
components/
  shell/    Shell Window TopBar ViewToggle SettingsMenu Backdrop Grain SyncDot
  tasks/    TasksView Hero HeroLockOn TaskRow StatusGlyph StatusMenu Section DoneTray
  capture/  CapturePill CapturePanel
  agenda/   AgendaView CanvasSidebar CanvasEditor CanvasToolbar assetStore
  ui/       Glass IconButton Kbd Toast Popover NumberRoll Logo
lib/
  env.ts  motion.ts  hotkeys.ts  position.ts
  supabase/ client.ts server.ts proxy.ts
  store/    tasks.ts canvases.ts settings.ts ui.ts
  sync/     queue.ts idb.ts
proxy.ts
supabase/migrations/0001_init.sql
todo.md
```

## A12. Responsive, a11y, PWA

- Breakpoint: `< 640px` = mobile. All sizes in Part B list both.
- Touch targets ≥ 44 px on mobile, ≥ 36 px on desktop.
- Focus ring: 2 px `--accent`, 2 px offset, only on `:focus-visible`.
- All icon-only buttons have `aria-label`. The toggle is a `tablist`. Rows are `listitem`s inside a `list`. Complete buttons are `role="checkbox"` with `aria-checked`. Toasts use `role="status"`.
- Text contrast ≥ 4.5:1 for `--text-1`/`--text-2` on their surfaces; `--text-3` is for non-essential labels only.
- PWA: `app/manifest.ts` (`name: "nfa"`, `short_name: "nfa"`, `display: "standalone"`, `background_color` and `theme_color` = `#000000`). `app/icon.tsx` and `app/apple-icon.tsx` generate the logo on a black rounded square with `ImageResponse`. `viewport-fit=cover`; respect `env(safe-area-inset-*)`. `theme-color` meta follows theme.
- `100dvh`, never `100vh`.

---

# PART B — AESTHETICS

## B1. What the references say

Each image, what it does, and what nfa takes (the feeling and mechanism, not the shapes).

| Ref | What it is doing | Take |
|---|---|---|
| **Widget over rocks** | A small instrument card on a huge natural photo. Left half is real frosted glass that bends the scene behind it; right half is pure black. Type is clean and geometric; secondary text is grey; icons are tiny and outlined; dashed circles for empty items. | Glass floats **on** nature; the working surface is **black**. Dashed ring = "not yet". Hairline dividers, no boxes. |
| **Giza** | A black app window on a dusk gradient. Content is stacked **pills**; the selected pill is lighter grey and bigger text. Metrics are right-aligned with a grey label under the value. Glass and white spheres as hero objects. One tiny tagline at the bottom-left. The window bleeds off the edge. | Rows are **pills** on black. Selection = lighter pill, not colour. One quiet line of copy at the bottom. White is the one bright object. |
| **Celestia** | Monoline logo built from straight segments with a single rounded corner. Wordmark in a tight neo-grotesk with a small `®`. 50/50 split: earth-limb photo (black → blue glow → white cloud) above, flat `#F5F5F5` paper below. | The **palette**: black, limb blue, cloud white, paper. The **logo language**: one weight, butt caps, quarter-arc corners. Huge calm margins. |
| **Orbit / viewfinder** | Grey grain paper, hairline crosshair, corner brackets with tiny squares, a frosted pill address bar blurring the mark behind it. | **Grain**, hairline **lock-on brackets** (used for the next action), glass pill that blurs what is under it. |
| **Video: search pill → panel** | A glass pill morphs in place into a rounded panel; a white circle with ✕ replaces the icon; rows have a small thumb, label and an outlined arrow circle; white cards sit inside the glass as islands. | The **capture morph** (A9). Rows with trailing arrow circles. **White islands** inside glass. |

**Thesis:** nfa is a quiet instrument panel flying over the edge of the earth. Black working surface, glass chrome, one white object that says what to do next, and a limb of blue light at the horizon.

## B2. Seven rules

1. **One white object per screen.** The thing to act on (the hero card, the active toggle thumb, the capture close circle). Everything else is black, glass or grey.
2. **Blue is light, not paint.** `--accent` appears only as: the limb glow in the backdrop, focus rings, the `now` dot, text selection/caret, the lock-on flash. Never as a button fill, never as a badge.
3. **No orange, no red, no green.** No status colours. Status is carried by glyph shape (B9), not hue. Errors are words, not colour.
4. **Pills and one big radius.** Rows, chips, toggle, capture are full pills. Containers use 28–36 px radii. Nothing in between except 12/14 px for small tiles.
5. **Hairlines inside, shadows outside.** Inside a surface separate with 1 px hairlines. Only floating things (glass, popovers, drag) get shadows.
6. **Two voices.** Grotesk for what the human wrote. Mono caps for what the system says (labels, counts, hints).
7. **Quiet motion.** Springs with ≤ 3% overshoot. Nothing bounces for show. Motion explains cause and effect.

## B3. Logo

Concept: a lowercase **n** made of one weight, butt caps, one quarter-arc corner (the Celestia language). The right leg is **detached** with a gap: the step you have not taken yet. Single colour. No dot, no accent colour in the mark.

```svg
<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="5">
  <path d="M12 40V22a12 12 0 0 1 24 0v3"/>
  <path d="M36 33v7"/>
</svg>
```

- Stroke caps: butt. Joins: round only inside the arc (default). Mark colour = `--text-1` (white on space, black on paper).
- Wordmark: `nfa`, lowercase, Instrument Sans 600, `letter-spacing: -0.05em`, 18 px in the top bar, 44 px on login. Gap between mark and wordmark = 0.4 × mark height.
- Sizes: top bar mark 24 px (mobile: mark only). Login mark 56 px. Favicon / app icon: mark at 56% of a black rounded square (radius 22%).
- Do not add a `®`, an orbit, or a gradient to the mark.

## B4. Colour tokens

Derived from sampling the Celestia photo and the other references. Define as CSS variables on `:root[data-theme="space"]` and `:root[data-theme="paper"]`. `auto` follows `prefers-color-scheme` (dark → space).

### Sampled limb blues (shared)
```
--blue-950: #001426   /* space edge, sampled */
--blue-900: #062B47   /* sampled */
--blue-700: #1B4F7B   /* sampled */
--blue-600: #2E6BA6   /* (call) darker for light theme text/focus */
--blue-500: #4E8BC4   /* (call) sampled #427EB3/#3976AC lifted for contrast on black */
--blue-300: #7DA4BB   /* sampled */
--cloud-400: #AEB1B7  /* sampled */
--cloud-300: #C0C0C0  /* sampled */
--paper:    #F5F5F5   /* sampled #F5/F6 */
```

### space (default, dark)
```
--bg:          #000000
--window:      #000000          /* the ink window (ref Giza/widget) */
--row:         #111113
--row-hover:   #18181B
--row-active:  #2B2D31          /* selected / dragging (ref Giza selected pill) */
--island:      #F5F5F5          /* the one white object */
--on-island:   #0A0A0A
--text-1:      #F5F5F5
--text-2:      rgba(245,245,245,.56)
--text-3:      rgba(245,245,245,.34)
--hairline:    rgba(245,245,245,.10)
--glass:       rgba(10,12,16,.50)       /* smoked glass: keeps text ≥ 4.5:1 even over the bright cloud body of the limb */
--glass-strong:rgba(18,20,26,.72)
--glass-edge:  rgba(245,245,245,.16)
--glass-hi:    rgba(255,255,255,.18)   /* inset top highlight */
--accent:      var(--blue-500)
--accent-soft: rgba(78,139,196,.18)
--shadow-float:0 20px 50px -18px rgba(0,0,0,.65)
```

### paper (light)
```
--bg:          #F5F5F5
--window:      #FFFFFF
--row:         #F2F2F3
--row-hover:   #EBEBED
--row-active:  #E2E3E6
--island:      #0A0A0A          /* hero inverts: black island */
--on-island:   #F5F5F5
--text-1:      #0A0A0A
--text-2:      rgba(10,10,10,.58)
--text-3:      rgba(10,10,10,.36)
--hairline:    rgba(10,10,10,.08)
--glass:       rgba(255,255,255,.60)
--glass-strong:rgba(255,255,255,.80)
--glass-edge:  rgba(10,10,10,.06)
--glass-hi:    rgba(255,255,255,.90)
--accent:      var(--blue-600)
--accent-soft: rgba(46,107,166,.12)
--shadow-float:0 16px 40px -18px rgba(10,10,10,.22)
```

Selection color: `::selection { background: var(--accent-soft); }`. Caret color: `--accent`.

## B5. Backdrop: the limb, the grain, the marks

The page background is not flat. It is the earth's limb from the Celestia photo, built in CSS (no image required).

**space theme backdrop** (`<Backdrop/>`, fixed, `inset:0`, behind everything):
1. Base `#000`, with a faint top fade to `#020912` over the top 40%.
2. **Limb**: a huge circle at the bottom, only its top cap visible.
```css
.limb { position:absolute; left:50%; bottom:0; width:170vw; aspect-ratio:1;
  transform: translate(-50%, calc(100% - 26vh)); border-radius:50%;
  background: radial-gradient(closest-side,
    #AEB1B7 0 88%, #8FB0C6 91%, #4E8BC4 94.5%, #1B4F7B 97%, #062B47 99%, #00142600 100%);
  box-shadow: 0 0 140px 50px rgba(57,118,172,.32); }
```
   Tune by eye against the Celestia photo: thin bright rim, deep blue falloff into black, cloud-grey body.
3. **Clouds**: an SVG `feTurbulence` layer (baseFrequency ≈ `.006 .018`, 4 octaves) turned to soft white alpha, masked to the limb, `opacity .25`, drifting `translate3d` ±40px over 120 s linear alternate. This is the only ambient motion in the app. Disable under reduced motion.
4. Optional upgrade: if `public/sky/earth.jpg` exists, use it instead of 2–3 (`object-fit: cover`, bottom aligned).

**paper theme backdrop**: `#F5F5F5` with a bottom wash `linear-gradient(to top, #DCE6F0 0, #F5F5F500 38%)` and a 1 px rim line `rgba(46,107,166,.18)` along the same arc.

**Grain**: a fixed full-screen overlay using an inline SVG `feTurbulence` (baseFrequency `.8`, 2 octaves, `stitchTiles`) as a 200×200 tile. `mix-blend-mode: overlay`, opacity `.07` (space) / `.09` (paper). `pointer-events:none`. Static. Never animated.

**Viewfinder marks (lock-on brackets)** — from the orbit reference, given a job: they frame the **hero** card.
- 4 corner brackets, each arm 14 px, 1.5 px stroke, `--text-2`, with a 4 px square at the corner point.
- Resting position: 10 px outside the hero card on each corner.
- On a new hero: brackets start 24 px out at opacity 0, spring in to 10 px (`spring.snap`) over ~360 ms.
- Also used (full crosshair, B11-3) as the empty-canvas state.

## B6. Glass recipe

Used for: toggle, capture pill/panel, settings button, canvas toolbar, popovers, toasts, sidebar.
```css
.glass {
  background: var(--glass);
  backdrop-filter: blur(24px) saturate(140%);
  -webkit-backdrop-filter: blur(24px) saturate(140%);
  border: 1px solid var(--glass-edge);
  box-shadow: inset 0 1px 0 var(--glass-hi), var(--shadow-float);
}
```
- `.glass-strong` = same, `background: var(--glass-strong)`, used for open panels and popovers.
- Progressive enhancement (Chromium only, behind `@supports`): on the capture panel and hero edge, add a subtle refraction by chaining an SVG `feDisplacementMap` (scale 6, low-frequency noise) into `backdrop-filter`. Fallback is the plain blur. Skip entirely on mobile.
- Glass sits **on the sky**, outside the black window. Do not put glass on top of the black window except for popovers and toasts.

## B7. Typography

Fonts: **Instrument Sans** (variable; weights 400–600; keep `wdth` default) for all human text, **Geist Mono** for system voice. Load with `next/font/google`, `display: 'swap'`, preloaded, variables `--font-sans` / `--font-mono`. Enable `font-feature-settings: "tnum"` wherever digits change (counts, clock) and `"ss01"` if present.

| Role | Size / line | Weight | Tracking | Notes |
|---|---|---|---|---|
| Hero title | 36 / 40 (mobile 28 / 32) | 500 | -0.03em | max 3 lines, then ellipsis |
| Login wordmark | 44 / 44 | 600 | -0.05em | |
| Row title | 16 / 24 | 450 | -0.01em | 1 line, ellipsis |
| Panel input | 16 / 24 | 450 | -0.01em | |
| Body / list item | 15 / 22 | 450 | 0 | |
| Chip / toggle | 14 / 20 | 500 | 0 | |
| Section label | 11 / 16 mono | 500 | 0.08em | UPPERCASE, `--text-3` |
| Hero label | 11 / 16 mono | 500 | 0.08em | UPPERCASE `next first action` |
| Hint / count | 11 / 16 mono | 400 | 0.04em | `--text-3` |
| Tagline (footer) | 13 / 18 | 400 | 0 | `--text-3` |

Body text colour `--text-1`, secondary `--text-2`. No text below 11 px. No bold above 600. No italics.

## B8. Spacing, sizes, radii

Base grid **4 px**. Scale: 4 · 8 · 12 · 16 · 20 · 24 · 28 · 32 · 40 · 56 · 72.

**Radii**: pill `999px` · window `36px` (mobile `28`) · hero `28px` · capture panel `36px` · sidebar item `14px` · tile `12px` · keycap `6px` · tooltip `10px`.

**Desktop (≥ 1024 px) layout** at 1440 × 900:
- Top bar: `padding: 16px 24px 0`, height 72 total. Logo left, toggle centred, settings group right.
- **Tasks window**: width `min(640px, 100vw − 32px)`, centred, `top: 88px`, `bottom: 112px`, radius 36, background `--window`, 1 px `--hairline` border, inner padding 20.
- **Agenda window**: `left/right: 16px`, `top: 88px`, `bottom: 16px`, radius 36 (the toolbar pill floats over its bottom edge, inside the window by 20 px).
- Capture pill (closed): width 360, height 56, `bottom: 28px`, centred, radius 999.
- Capture panel (open): width 480, max-height `min(560px, 100dvh − 140px)`, radius 36, grows **upward** from the same bottom anchor.
- Sidebar: width 232 (collapsed 56), inside the agenda window, 12 px inset, radius 28.

**Tablet (640–1023)**: same as desktop; tasks window `min(600px, 100vw − 32px)`.

**Mobile (< 640 px)**:
- Top bar: mark only (no wordmark), toggle width 200, height 40; side buttons 40.
- Windows: `left/right: 8px`, `top: 72px`, `bottom: 96px` (agenda `bottom: 8px`), radius 28, inner padding 16.
- Capture pill: `left/right: 16px`, height 56, `bottom: calc(20px + env(safe-area-inset-bottom))`.
- Capture panel: becomes a **bottom sheet**: `left/right: 8px`, height `min(88dvh, auto)`, radius 32, drag-handle at top (36 × 4, `--text-3`), swipe-down to close.
- Agenda sidebar: becomes a **sheet** from the left (width `min(300px, 84vw)`), opened by a glass pill at top-left of the window showing the current canvas name + a chevron.

**Components**
- Toggle: height 44, width 232, padding 4, two segments; thumb = `--island` fill, text `--on-island`; inactive segment text `--text-2`. Labels `tasks` / `agenda` with 18 px Hugeicons at stroke 1.5.
- Hero: margin `0 0 20px`, padding 28 (mobile 22), min-height 176, background `--island`, text `--on-island`, radius 28. Top row: blue dot 6 px + mono label. Title below (margin-top 12). Bottom row (margin-top 24): status chip (left, height 32, bg `rgba(10,10,10,.06)`, mono-free 13 px) and **complete button** (right, 56 × 56 circle, background `--on-island`, tick icon 24 px in `--island`). Complete button is always visible and is the single primary action on the screen.
- Row: height 56, radius 999, background `--row`, `margin-bottom: 8px`, padding `0 8px`, 1 px border `rgba(245,245,245,.04)` (paper: `rgba(10,10,10,.04)`). Layout: check button (hit 40, visual circle 22, 1.5 px `--text-3` ring) · title (flex 1) · status glyph button (hit 40, glyph 18) · hover actions.
- Hover actions (desktop only): `edit`, `delete` 32 px ghost icon buttons, `--text-2`, fade/slide in `x: 4 → 0`. Drag handle: 6-dot icon at the far left (`--text-3`), appears on hover, whole row is draggable with a 4 px activation distance (touch: 200 ms long-press).
- Section label row: height 32, margin-top 12, mono label left, count right (NumberRoll).
- List scroll area: top and bottom 24 px mask fade (`mask-image: linear-gradient`), `overscroll-behavior: contain`, hidden scrollbar (use a 3 px `--hairline` thumb on hover only).
- Done tray pill: height 40, width fit, padding `0 16px`, centred, background `--row`, mono `done · N`, chevron.
- Toast: height 44, radius 999, glass-strong, centred above the capture pill (`bottom: 96px`), text 14 px, action in `--text-1` underlined; 1 px progress hairline along the bottom edge that shrinks over the toast lifetime.
- Keycap: height 20, padding `0 6px`, radius 6, 1 px `--hairline`, mono 11 px, `--text-2`.
- Status menu: glass-strong popover, radius 20, padding 6, 4 items of height 40 (glyph 18 + label 14 px + shortcut keycap), origin = clicked glyph.

## B9. Iconography & status glyphs

Hugeicons **only**, Stroke Rounded, `strokeWidth={1.5}`, sizes 16 / 18 / 20 / 24. Colour `currentColor`. Intents (find the real export names in `node_modules`):

| Intent | Used for |
|---|---|
| search | capture pill |
| add / plus | toolbar capture button, new canvas |
| close (✕) | capture close circle, remove |
| tick / check | complete button, checked circle |
| arrow-right (small) | arrow circles in `go to` rows |
| edit / pencil | row hover action |
| delete / trash | row hover action |
| drag handle (6 dots) | row |
| settings (sliders or cog) | top-right button |
| sun / moon / auto | theme control |
| logout | sign out |
| checklist | `tasks` toggle label |
| canvas / layout / note | `agenda` toggle label |
| chevron down/right | done tray, popovers |
| tools: cursor, hand, pen, eraser, arrow, rectangle, text, sticky note, image | agenda toolbar |

**Status glyphs** (18 px, drawn with Hugeicons where possible, otherwise built from CSS):
- `now` — solid `--accent` disc 8 px inside a 1.5 px `--accent` ring 18 px.
- `next` — 1.5 px `--text-1` ring with the left half filled (half-moon).
- `later` — **dashed** 1.5 px `--text-3` ring (dash 3 / gap 3), from the widget reference.
- `waiting` — clock icon, `--text-2`.
- Done check circle: 22 px disc `--text-1` with a `--window`-coloured tick. Not blue.

## B10. Motion system

```ts
// lib/motion.ts
export const spring = {
  snap:  { type: 'spring', stiffness: 520, damping: 40, mass: 0.8 },  // buttons, rows, brackets
  soft:  { type: 'spring', stiffness: 300, damping: 32, mass: 1   },  // lists, popovers
  morph: { type: 'spring', stiffness: 360, damping: 38, mass: 1   },  // capture, window, toggle
}
export const ease = { out: [0.16, 1, 0.3, 1], inOut: [0.65, 0, 0.35, 1] }
export const t = { press: 0.09, hover: 0.14, popIn: 0.2, popOut: 0.14, fade: 0.16 }
```

Global: press = `scale: 0.97` over 90 ms; hover colour changes 140 ms ease-out; `will-change: transform` only during animation. Enter stagger 28 ms between siblings (cap 10 items).

### Choreography (each is a requirement)

1. **Boot.** Backdrop fades 0 → 1 over 600 ms. Then top bar, window, hero, rows enter in that order: `y: 8 → 0`, `opacity: 0 → 1`, `blur: 6 → 0 px` (small elements only), stagger 28 ms. Total under 700 ms. Returning boots (cached) skip the blur.

2. **View toggle (tasks ⇄ agenda).** The thumb slides with `layoutId` + `spring.morph`. The **window grows from card to canvas**: the window container animates `clip-path: inset(...) round 36px` between the tasks rect (640 wide, centred) and the agenda rect (full), never resizing its children. The agenda content is always laid out at its final size underneath the clip, so tldraw never re-measures mid-animation. Tasks content fades/scales (`opacity 1 → 0`, `scale 1 → 0.98`, 4 px blur out) as the clip opens; agenda sidebar slides in from `x: -16`. Bottom pill morphs between capture (360 wide) and toolbar (auto width) with `layout`. Reverse on the way back. Duration feel ≈ 480 ms.

3. **Capture morph** (reference video). One `motion.div` with `layoutId="capture"`:
   - closed → open: pill grows into the panel from the same bottom anchor with `spring.morph`; `borderRadius` is set via `style` so Motion corrects it during layout animation (999 → 36).
   - contents cross-fade in with a 60 ms delay (`opacity`, `y: 8 → 0`), sections stagger 28 ms.
   - the search icon area becomes a **36 px white circle with ✕** (`--island` fill) that scales in from 0.6; backdrop dims by 0 → 0.35 black scrim behind the panel (tap to close).
   - open → closed reverses; content fades first (100 ms), then the panel shrinks.
   - rows inside the panel have a hover state (`--glass-strong` bg, arrow circle slides `x: 0 → 3`).

4. **Add task.** The new row mounts at its position with `height: 0 → auto`, `opacity: 0 → 1`, `y: 8 → 0` (`spring.soft`) and a 1.2 s blue hairline border flash. If the new task becomes the hero (e.g. list was empty), run the hero entrance (9).

5. **Complete.**
   - The circle fills (scale 0.6 → 1, `spring.snap`) and the tick **draws** (`pathLength 0 → 1`, 200 ms).
   - Row: title strikes through left→right (180 ms), then the row collapses (`height → 0`, `opacity → 0`, `x: 12`, `spring.soft`), siblings close the gap (`layout`).
   - The row flies into the done tray pill: tray count rolls up (NumberRoll), tray pulses `scale 1 → 1.04 → 1` once.
   - **If the hero was completed**: hero card exits `y: -12`, `scale: 0.97`, `opacity 0`, `blur 0 → 8px` (180 ms). The next task rises from the list into the hero slot (shared `layoutId` morph from row to hero card, `spring.morph`). Brackets re-run the lock-on (B5). If none remain, show the empty state (B11-1).

6. **Reorder drag.** Pick-up: `scale 1.02`, bg → `--row-active`, shadow `--shadow-float`, `navigator.vibrate(8)` where supported. Other rows slide (`layout`, `spring.soft`). Drop: settle with `spring.snap`, shadow fades 160 ms. Drag over another section: its label row highlights (`--text-1`) and the section expands a 56 px drop gap. Auto-scroll near the edges.

7. **Status change.** Glyph button press → status menu pops (`scale 0.94 → 1`, `opacity 0 → 1`, origin at the glyph, 200 ms `ease.out`). Selecting: glyph cross-fades with a 90° rotate-in (140 ms); the row travels to its new section with a shared `layoutId` (spring.soft); section counts roll; empty sections collapse away (`height → 0`).

8. **Inline edit.** Title becomes an input in place: same font, same line box, no layout jump; a 1 px `--accent` underline draws left→right (160 ms); caret `--accent`; `↵` commits (underline fades), `esc` reverts.

9. **Hero entrance / swap.** Card: `y: 16 → 0`, `opacity 0 → 1`, `scale 0.98 → 1`, `spring.morph`. Title words fade in with 14 ms stagger (max 12 words). Brackets lock on (B5). The blue dot beside the hero label pulses `opacity .4 → 1` over 2.4 s ease-in-out, infinite (pauses when the tab is hidden).

10. **Hero complete button.** Hover: `scale 1.04`. Press: `0.94`. Release triggers (5). The tick icon inside outlines → fills in over 120 ms on hover.

11. **Delete.** Row collapses like complete but without the fly-to-tray; a toast pill rises from the capture pill (`y: 12 → 0`, `opacity`, `spring.soft`) with the shrinking progress hairline. `undo` reverses the row (it re-expands in place). Toast exits `y: 8`, `opacity 0` (140 ms).

12. **Number roll.** Counts (`section count`, `done · N`) animate digits vertically (`y: ±100% → 0`, 200 ms `ease.out`), `tnum`.

13. **Done tray expand.** Pill chevron rotates 180°; list height animates (`spring.soft`) with items staggering 20 ms. Restoring a task flies it back to its section (reverse of 5).

14. **Settings popover.** Glass-strong, `scale 0.96 → 1` from the button, 200 ms. The theme change cross-fades the whole app: wrap in `document.startViewTransition` when available (300 ms), else a 200 ms colour transition on `--bg`, `--window`, `--text-1`.

15. **Agenda sidebar.**
    - collapse/expand: width `232 ↔ 56` (`spring.morph`), labels fade at 40% of the way.
    - active canvas indicator: a `--glass-strong` pill that moves between items via `layoutId`.
    - new canvas: row grows in (`height 0 → 44`), enters rename mode with the text selected.
    - delete confirm: the row's content cross-fades to `delete? yes · no` (140 ms).
    - canvas switch: crossfade 160 ms around `loadSnapshot` (A8).

16. **Canvas toolbar.** Pill of 9 tools + `+`. Active tool = white thumb (`--island`) sliding via `layoutId` (`spring.snap`); icons are 20 px. Switching tool scales the new icon `0.9 → 1`. Tooltips (glass, radius 10) appear after 400 ms with the tool name and shortcut keycap.

17. **Save dot.** On first change the dot starts a blue pulse; on success it settles to `--text-3` and a mono `saved` label fades in for 1.2 s, then out.

18. **Login.** The pill is the form: email → `↵` → the pill morphs (width 360 → 400, content cross-fade) to the password step, arrow circle on the right. Wrong password: the pill shakes `x: ±6` ×3 over 280 ms and a mono line under it says `wrong email or password`. Success: the pill collapses into the top-bar logo position as the app boots (shared `layoutId` on the mark).

19. **Focus & keyboard.** Row focus (`j`/`k`) shows a 2 px `--accent` ring on the row with a `spring.snap` ring slide between rows (single shared ring element via `layoutId`).

20. **Reduced motion.** Replace springs/layout with 120 ms opacity fades; disable clouds drift, pulse, and lock-on travel.

## B11. Screens

### 1. Tasks (desktop)
```
[ mark nfa ]            [ tasks | agenda ]            [ • ] [ ⚙ ]
           ┌──────────────────────────────────────┐
           │ ┌────────────────────────────────┐   │
           │ │ • NEXT FIRST ACTION             │   │   ← island (white), lock-on brackets
           │ │ Send the invoice to ravi        │   │
           │ │ ◔ next                       ( ✓ )│   │
           │ └────────────────────────────────┘   │
           │ NOW                              1    │
           │ ( ○ ) call dad                  ◉ ⋮⋮ │   ← pills
           │ NEXT                             4    │
           │ ( ○ ) …                         ◐    │
           │            ( done · 12 ⌄ )            │
           └──────────────────────────────────────┘
                  ┌──────────────────────┐
                  │ ⌕ next first action…  ⌘K │         ← glass pill on the limb
                  └──────────────────────┘
                 "your next move is already waiting."  (tagline, 13px, text-3)
```
- Tagline sits at the bottom-left of the **viewport** (desktop only), 13 px `--text-3`, from the Giza tagline. Copy: `the next step is already waiting.`
- **Empty state (no open tasks)**: hero island is replaced by an outlined ghost card (1.5 px dashed `--text-3`, radius 28, min-height 176, no fill). Centred inside: mono `NEXT FIRST ACTION`, then `what's the next first action?` in hero type at `--text-3`. A 24 px arrow points down at the capture pill; the pill gets a one-time soft glow ring (`--accent-soft`, 2 pulses). No illustration.
- **First 10 seconds**: sign-in → backdrop fades → this empty state → focus is **not** stolen; the pill pulses twice. After the first task is added the hero lock-on plays once.

### 2. Capture panel (open)
```
┌──────────────────────────────────────────┐
│ ⌕  Send the invoice to ravi        ( ✕ ) │  ← 36px white circle
│ [now] [next] [later] [waiting]           │
│ ────────────────────────────────────────  │
│ ADD                                      │
│ ▣  add “send the invoice…” to next    ↵  │
│ GO TO                                    │
│ ▣  tasks                              ( → ) │
│ ▣  agenda                             ( → ) │
│ ▣  this week                          ( → ) │
│ ↵ add · tab status · esc close           │
└──────────────────────────────────────────┘
```
Glass-strong, radius 36, padding 16. Section labels mono. Row height 52, tile 40 × 40 radius 12 (`--row` fill, icon 18 px), trailing arrow circle 24 px 1 px `--text-3` outline.

### 3. Agenda (desktop)
- Window fills the screen minus 16 px margins. Left: sidebar (B8). Right: tldraw canvas, background `--window`, grid dots `--hairline`, **no tldraw chrome except the reskinned style panel (top-right, glass) and zoom (bottom-left, glass)**.
- Bottom-centre: toolbar pill (glass, height 56, radius 999, padding 8, tools 40 × 40 radius 999, a 1 px divider, then `+` capture).
- Top-right inside the window: save dot.
- **Empty canvas**: a full crosshair in `--hairline`/`--text-3` — vertical hairlines 120 px above and below the centre, short horizontal hairlines with 4 px end squares, corner brackets at 72 px from centre (orbit reference) — and a mono line under it: `drop what you're aiming at this week`. The crosshair disappears (200 ms fade) when the first shape is created and returns if the canvas becomes empty.

### 4. Login
Full backdrop. Centred: mark 56 px, wordmark 44 px below (gap 16). 32 px below: glass pill 360 × 56 with `email` placeholder and a 36 px arrow circle on the right. Nothing else on the page except the mono line under it on error. Tagline bottom-left as in tasks.

### 5. Settings popover
Glass-strong, width 240, radius 20, padding 8: mono label `THEME`, segmented control (3 × 36 px, thumb `--island`), hairline, row `sign out` (logout icon). Nothing else.

### 6. Mobile
- Tasks: window edge-to-edge (8 px inset); hero padding 22; rows 56; capture pill above the safe area; done tray in the list. Haptics on complete, pick-up, drop.
- Capture sheet: swipe-down close; the keyboard-open state keeps the input row pinned at the top of the sheet, list scrolls beneath.
- Agenda: full-bleed window; toolbar scrolls horizontally if it overflows (hide scrollbar, edge fade).

## B12. Copy voice

Lowercase. Short. Plain. Calm. No exclamation marks, no emoji, no "oops".

| Where | Text |
|---|---|
| capture placeholder | `next first action…` |
| hero label | `NEXT FIRST ACTION` |
| empty hero | `what's the next first action?` |
| empty agenda | `drop what you're aiming at this week` |
| add confirmation | `+1 next` (status name varies) |
| complete toast | `done` · `undo` |
| delete toast | `deleted` · `undo` |
| write failed | `couldn't save that` |
| offline | `offline` (changes are kept and sent later) |
| login email placeholder | `email` / password: `password` |
| login error | `wrong email or password` |
| tagline | `the next step is already waiting.` |
| first canvas name | `this week` |
| new canvas name | `untitled` |
| sidebar delete confirm | `delete? yes · no` |

## B13. States checklist

Every interactive element has all of: default, hover (desktop), `:focus-visible` ring, pressed (`scale .97`), disabled (`opacity .4`, no pointer events), and, where relevant, loading-free optimistic state. There are no spinners; pending is shown only by the sync dot.

## B14. Never do this (anti-slop)

- no gradients on buttons, no coloured shadows, no glow on text
- no card-in-card-in-card; one window, rows inside it
- no pure-white text on pure-black at 100% for body copy (use `--text-1` `#F5F5F5`)
- no emoji or stock illustrations; no avatar; no greeting ("good evening, …")
- no confetti, no sound
- no default browser focus outline, no default scrollbars, no default `<select>`
- no orange/red/green status colouring, no badges
- no tooltips on things that already have a visible label
- no `100vh`; no layout shift on any state change
- no modal dialogs (use inline confirms, popovers, sheets)

## B15. Definition of done (QA gate)

Run the app and screenshot each of these at **1440 × 900** and **390 × 844**, in **space** and **paper**. Compare against this spec and fix every mismatch before finishing.

1. tasks, empty
2. tasks, 12 tasks across all four statuses, with hero
3. tasks, mid-drag
4. capture, closed → open → typed
5. status menu open
6. done tray expanded
7. agenda, empty canvas; agenda with shapes; sidebar collapsed
8. settings popover
9. login (email step, password step, error)

And verify:
- [ ] toggling views never reloads, never flashes, and animates in ≈ 480 ms
- [ ] every action in A7 works optimistically and survives a refresh (also with the network disabled, then re-enabled)
- [ ] realtime: complete a task in one tab, it updates in another
- [ ] agenda: draw, switch canvas, come back — content intact; refresh — content intact; paste an image — it persists after refresh
- [ ] no console errors; `tsc --noEmit`, lint and `next build` pass
- [ ] Lighthouse (desktop, production build) performance ≥ 90 on `/`
- [ ] no orange anywhere; blue appears only where B2-2 allows
- [ ] all keyboard shortcuts in A7/A8 work; every control reachable by keyboard
- [ ] `prefers-reduced-motion` behaves per B10-20
- [ ] `.env` is not committed; no secret key is bundled client-side
- [ ] `todo.md` fully ✅ and consistent
