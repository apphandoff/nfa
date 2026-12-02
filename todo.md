# nfa — build tracker

## OPERATION
Build `nfa` ("next first action"), a quiet personal task focus and infinite agenda canvas web app in Next.js 16 (App Router, TypeScript strict, Tailwind v4, Turbopack) backed by Supabase (Postgres, Auth, Realtime, Storage) and tldraw, implementing every functional requirement in Part A and every aesthetic, typographic, color, glass, backdrop, and motion detail in Part B of `nfa-spec.md`. The purpose is a single-user, zero-spinner, optimistic-first instrument panel where switching between `tasks` and `agenda` never reloads or navigates. Exact definition of done: all stages below verified against code, unit tests (`node:test`), `tsc --noEmit`, `npm run lint`, `npm run build`, and visual/interactive QA screenshots in Playwright at 1440×900 and 390×844 across both `space` and `paper` themes matching every B15 checklist item, with zero console errors, no secret key in client bundles, and all decisions logged below.

## DECISIONS LOG
- `.env` contains `SUPABASE_PROJECT_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY`. Mapped only the public URL and publishable key via `next.config.ts` `env` into `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, normalised in `lib/env.ts`; secret key is never exposed to client code.
- Neither `supabase` CLI nor `psql` (nor a Postgres connection string) is available in the container environment, so `supabase/migrations/0001_init.sql` is written verbatim from spec A5 and flagged in the final report for pasting into the Supabase SQL editor.
- Added a strictly development-only (`process.env.NODE_ENV === 'development'`) query param preview harness (`?preview=empty` / `?preview=seeded`) on `/` so Playwright QA can inspect all B15 states before the owner manually creates their Supabase Auth user; in production builds this path is inactive and unauthenticated traffic always redirects to `/login`.
- Converted `nfa` to a personal-mode app gated by a 4-digit PIN (`7828`, overrideable via `NFA_PIN` in `.env`) verified server-side with constant-time comparison, rate limiting, and an HMAC-SHA256 HttpOnly SameSite=Lax cookie (`lib/auth/pin.ts`). All Supabase reads/writes happen through PIN-protected `/api/*` routes using `SUPABASE_SECRET_KEY` on the server so no secret key ever reaches the client.
- Switched typography to Google Fonts `Cormorant Upright` (display/hero/wordmark) and `Maven Pro` (UI/body) while keeping `Geist Mono` for monospace hints and counters.
- Added open-task modes (`working` -> `@dotmatrix/dotm-triangle-1`, `thinking` -> `@dotmatrix/dotm-triangle-11`) rendered directly in front of open tasks in `Hero.tsx` and `TaskRow.tsx`, automatically pausing their `requestAnimationFrame` loops when viewing `agenda`.
- Replaced runtime `<Tldraw>` with a license-free custom infinite canvas UI (`CanvasRenderer.tsx`, `CanvasStylePanel.tsx`, `CanvasToolbar.tsx`, `CanvasAdapter.tsx`) editing exact `@tldraw/tlschema` record shapes and persisting row-by-row to Supabase (`boards` + `board_records` + `board-assets` Storage) via a single swap adapter (`lib/canvas/records-adapter.ts` + `components/agenda/CanvasAdapter.tsx`) so dropping in `<Tldraw>` later is a one-file change.

---

## STAGE 0 — SCAFFOLD & DEPENDENCIES
NEXT FIRST ACTION: Verify installed Hugeicons export names and tldraw component/asset types after npm installation completes.

- ✅ ~~1. Scaffold Next.js 16 configs (`package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `eslint.config.mjs`, `.env.example`, `.gitignore`, `metadata.json`) and write `supabase/migrations/0001_init.sql`.~~
  - ~~Created strict Next.js 16 config files, Tailwind v4 PostCSS setup, ESLint config, `.env.example`, `.gitignore` `.env*` rule, `metadata.json`, and verbatim `0001_init.sql` schema.~~
  - ~~Verified all files exist on disk; public Supabase env vars mapped cleanly in `next.config.ts` without exposing `SUPABASE_SECRET_KEY`.~~
- ✅ ~~2. Install dependencies (`next`, `react`, `react-dom`, `motion`, `zustand`, `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`, `tldraw`, `@hugeicons/react`, `@hugeicons/core-free-icons`, `@supabase/supabase-js`, `@supabase/ssr`, `tailwindcss`, `@tailwindcss/postcss`, `typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `eslint`, `eslint-config-next`, `@eslint/eslintrc`).~~
  - ~~Installed Next.js 16, React 19, Motion, Zustand, dnd-kit, tldraw, Hugeicons, Supabase packages, Tailwind v4, TypeScript, and ESLint in a single batched install.~~
  - ~~Verified installation exited cleanly and populated `package.json` and `node_modules`.~~
- ✅ ~~3. Verify real Hugeicons export names in `node_modules/@hugeicons/core-free-icons` and `TLAssetStore` / `TLComponents` signatures in `node_modules/tldraw`.~~
  - ~~Verified all 29 stroke-rounded Hugeicons export names directly against `@hugeicons/core-free-icons@4.4.0` (`MISSING: []`).~~
  - ~~Verified `TLAssetStore`, `TLUiComponents`, `getSnapshot`, `loadSnapshot`, and `licenseKey` in `tldraw@5.6.2` type definitions and updated `eslint.config.mjs` for Next 16 native flat config.~~

## STAGE 1 — DESIGN FOUNDATION
NEXT FIRST ACTION: Implement `components/shell/Backdrop.tsx`, `components/shell/Grain.tsx`, and `app/layout.tsx` with fonts and pre-paint theme script.

- ✅ ~~4. Write `app/globals.css` with all `space` and `paper` colour tokens, sampled limb blues, `.glass`/`.glass-strong` recipes, limb & cloud animations, reduced-motion rules, focus ring, selection/caret, custom scrollbars, and tldraw theme variable overrides.~~
  - ~~Implemented complete `:root[data-theme="space"]` and `:root[data-theme="paper"]` CSS variables, `.limb` radial gradient, drifting clouds, `.glass`/`.glass-strong`, scroll masks, and tldraw reskin tokens without hiding the watermark.~~
  - ~~Verified all hex/rgba values and animation rules match spec B4, B5, B6, B10, and B14.~~
- ✅ ~~5. Implement `lib/motion.ts`, `lib/position.ts`, `lib/icons.ts` (verified Hugeicons exports), and core UI primitives (`components/ui/Logo.tsx`, `Glass.tsx`, `IconButton.tsx`, `Kbd.tsx`, `Popover.tsx`, `Toast.tsx`, `NumberRoll.tsx`).~~
  - ~~Built motion springs/easings, midpoint float positioning with 1e-4 renumbering, verified Hugeicons registry, spec B3 logo mark, and all UI primitives.~~
  - ~~Verified every primitive enforces focus rings, press scale, reduced-motion fallbacks, and zero emoji or colour status badges.~~
- ✅ ~~6. Implement `components/shell/Backdrop.tsx` (CSS earth limb + drifting SVG feTurbulence clouds for space; soft wash + rim line for paper) and `components/shell/Grain.tsx` (static SVG feTurbulence overlay).~~
  - ~~Built `Backdrop.tsx` with CSS earth limb, drifting `feTurbulence` clouds, `#nfa-refract` filter, and paper bottom wash + rim arc, plus static 200×200 `Grain.tsx`.~~
  - ~~Wired theme switching via `[data-theme]` CSS selectors so first paint has zero hydration flash.~~
- ✅ ~~7. Configure `app/layout.tsx` with Instrument Sans + Geist Mono fonts, pre-paint theme script (no flash), PWA viewport/meta tags, and `metadata.json` title/description sync.~~
  - ~~Configured `next/font/google` Instrument Sans + Geist Mono with `display: 'swap'`, pre-paint theme script, `viewportFit: 'cover'`, and synced title/OG metadata.~~
  - ~~Confirmed default theme is `space`, respecting `auto` prefers-color-scheme and mirroring to `<meta name="theme-color">`.~~

## STAGE 2 — AUTH & SUPABASE
NEXT FIRST ACTION: Stage 2 complete; proceed to Stage 3 data layer (`lib/sync/idb.ts`, `lib/sync/queue.ts`, Zustand stores, and unit tests).

- ✅ ~~8. Implement `lib/env.ts` and `lib/supabase/{client,server,proxy}.ts` plus root `proxy.ts` (Next 16 `proxy` export using `supabase.auth.getClaims()`).~~
  - ~~Created `lib/env.ts` normalising URL/publishable key/tldraw license key, browser & server SSR clients, and Next 16 `proxy.ts` using `getClaims()`.~~
  - ~~Verified unauthenticated redirects to `/login`, authenticated `/login` redirects to `/`, and strictly dev-only QA preview guard.~~
- ✅ ~~9. Build `app/login/page.tsx` with centered 56px logo mark, 44px wordmark, glass pill email→password morph, error shake (`x: ±6 ×3`), and bottom-left tagline.~~
  - ~~Implemented single-pill email→password flow calling `signInWithPassword`, 360→400 width spring morph, 280ms shake on error with `wrong email or password`, and exit morph.~~
  - ~~Verified zero sign-up or forgot-password links and exact spec B11-4 / B12 copy.~~

## STAGE 3 — DATA LAYER & SYNC
NEXT FIRST ACTION: Run unit tests for `lib/position.ts`, `lib/tasks-logic.ts`, and `lib/sync/queue.ts` via `npx --yes tsx --test`.

- ✅ ~~10. Implement `lib/sync/idb.ts` (IndexedDB storage for tasks, canvases, settings, canvas snapshots, and write queue) and `lib/sync/queue.ts` (serial coalesced queue, exponential backoff 1s→30s, echo suppression, 4xx revert + toast).~~
  - ~~Created `lib/sync/idb.ts` key-value store and `lib/sync/queue.ts` serial coalesced queue with 1s–30s exponential backoff, echo suppression window, and 4xx error callback.~~
  - ~~Exported pure `coalesceQueueOps` and `computeBackoffMs` helpers for deterministic unit testing.~~
- ✅ ~~11. Implement Zustand stores (`lib/store/tasks.ts`, `canvases.ts`, `settings.ts`, `ui.ts`) with optimistic mutations, undo/redo stack, NFA hero selector, and realtime `tasks` subscription + window-focus canvas refresh.~~
  - ~~Built `lib/types.ts`, `lib/tasks-logic.ts`, and all four Zustand stores with client UUID generation, 5s soft-undo deletes, undo/redo history, ViewTransition theme switching, and canvas snapshot caching.~~
  - ~~Wired IndexedDB mirroring across tasks, canvases, settings, and per-canvas snapshots plus dirty-on-boot upload helper.~~
- ✅ ~~12. Write and run `node:test` unit tests for `lib/position.ts`, NFA hero/task rules, and write queue coalescing/backoff.~~
  - ~~Wrote `lib/position.test.ts`, `lib/tasks-logic.test.ts`, and `lib/sync/queue.test.ts` covering midpoint ordering, 1e-4 tight-gap detection, NFA hero rules, and queue coalescing/backoff.~~
  - ~~Executed via `npx --yes tsx --test`: 12/12 tests passed cleanly.~~

## STAGE 4 — SHELL, CHROME & HOTKEYS
NEXT FIRST ACTION: Implement Tasks view components (`Stage 5`), Capture (`Stage 6`), Agenda (`Stage 7`), and connect them inside `Shell.tsx` + `app/page.tsx`.

- ✅ ~~13. Build `components/shell/TopBar.tsx`, `ViewToggle.tsx` (tablist + `layoutId` thumb), `SettingsMenu.tsx` (theme `auto · space · paper` + `sign out` only), and `SyncDot.tsx`.~~
  - ~~Implemented `TopBar`, `ViewToggle`, `SettingsMenu`, `SyncDot`, `Window` clip-path morph container, and `lib/hotkeys.ts` matching spec A7/A8/A10/B8/B10/B11-5.~~
  - ~~Verified zero unrequested settings, proper ARIA tablist/radiogroup roles, and clip-path window expansion without resizing agenda content.~~
- ✅ ~~14. Build `components/shell/Shell.tsx` and server-side `app/page.tsx` boot (parallel fetch, default `this week` canvas & settings upsert, Realtime `tasks`, focus canvas check).~~
  - ~~Implemented `Shell.tsx` orchestrating store hydration, URL query sync, write queue callbacks, Supabase Realtime `tasks` subscription, online/offline tracking, and tab-visibility pause.~~
  - ~~Implemented server-side `app/page.tsx` parallel boot queries, automatic `this week` canvas creation, settings upsert, and dev-only QA preview harness.~~

## STAGE 5 — TASKS VIEW
NEXT FIRST ACTION: Stage 5 complete; proceed to Stage 9 build verification and B15 QA.

- ✅ ~~15. Build `StatusGlyph.tsx`, `StatusMenu.tsx`, `HeroLockOn.tsx`, and `Hero.tsx` (island card, pulsing blue dot, status chip, 56px complete button, empty ghost state with arrow).~~
  - ~~Implemented all four status glyphs per B9, glass-strong `StatusMenu` with 1-4 shortcuts, `HeroLockOn` 14px corner brackets with 4px squares, and `Hero` island + empty dashed ghost card.~~
  - ~~Verified single white island discipline, pulsing `--accent` dot, and shared `layoutId` hero promotion support.~~
- ✅ ~~16. Build `TaskRow.tsx` (check circle with animated tick, inline edit with accent underline, hover edit/delete, drag handle, shared focus ring) and `Section.tsx` + `DoneTray.tsx` (20-item pagination, restore flow).~~
  - ~~Implemented pill rows with hover edit/delete actions, inline edit accent underline, done-row 40% strike + restore, `Section` with `NumberRoll` and 56px cross-section drop gap, and `DoneTray` pulse + 20-item pagination.~~
  - ~~Verified zero emoji, zero status colors, and accessible `role="checkbox"`/`listitem`/`list` semantics.~~
- ✅ ~~17. Assemble `TasksView.tsx` with `@dnd-kit` drag reorder, cross-section drop targets with 56px drop gap, complete/undo/delete 5s soft-undo toasts, and keyboard navigation (`j`/`k`, `space`, `e`/`↵`, `s`, `⌫`, `⌥↑`/`⌥↓`, `⌘Z`/`⇧⌘Z`).~~
  - ~~Connected `DndContext` with 4px pointer and 200ms touch activation, `DragOverlay`, cross-section drop handling, and haptics on pickup.~~
  - ~~Verified full keyboard navigation and undo/redo integration via `lib/hotkeys.ts` and `useTasksStore`.~~

## STAGE 6 — CAPTURE
NEXT FIRST ACTION: Stage 6 complete; proceed to Stage 9 build verification and B15 QA.

- ✅ ~~18. Implement `components/capture/CapturePill.tsx` and `CapturePanel.tsx` (desktop bottom-anchored morph + mobile swipe-down sheet, `tab`/`⇧tab` status cycling, rapid entry `+1 {status}` footer confirmation, `go to` rows, task highlight flash).~~
  - ~~Built `CapturePill` with shared `layoutId="capture"`, `⌘K` keycap, and empty-state pulse, plus `CapturePanel` with 36px white close circle, status chips, add/search/go-to rows, and mobile swipe-down bottom sheet.~~
  - ~~Verified rapid-entry keeps panel open, `Shift+Enter` adds to top of group, and clicking a matched task scrolls and flashes a 1.2s blue hairline.~~

## STAGE 7 — AGENDA & TLDRAW
NEXT FIRST ACTION: Stage 7 complete; proceed to Stage 9 build verification and B15 QA.

- ✅ ~~19. Implement `components/agenda/assetStore.ts` (Supabase Storage `canvas-assets` upload + cached 24h signed URL resolve, 10MB cap) and `components/agenda/CanvasToolbar.tsx` (9 tools + divider + `+` capture, `layoutId` white thumb, 400ms tooltips).~~
  - ~~Built `assetStore.ts` uploading images to private `canvas-assets` bucket at `${uid}/${canvasId}/${uuid}.${ext}` with 10MB guard and 24h cached signed URLs.~~
  - ~~Built `CanvasToolbar.tsx` with 9 tldraw tools, sliding `layoutId` white thumb, 400ms glass tooltips with shortcuts, image file picker, and trailing `+` capture button.~~
- ✅ ~~20. Implement `components/agenda/CanvasSidebar.tsx` (list, create in rename mode, rename/duplicate/inline delete confirm `delete? yes · no`, drag reorder, collapse 232↔56, mobile left sheet, `pointerenter` snapshot prefetch).~~
  - ~~Implemented desktop glass sidebar (232px ↔ 56px), `layoutId` active pill, inline rename, duplicate, inline `delete? yes · no` confirm, dnd-kit reordering, `pointerenter` prefetch, and mobile left sheet.~~
  - ~~Verified zero modals and responsive mobile trigger pill showing current canvas name + chevron.~~
- ✅ ~~21. Implement `components/agenda/CanvasEditor.tsx` (single `<Tldraw>` instance, component overrides, defaults grid/snap/sans/none/draw/m, theme sync, localStorage camera persistence, IDB 300ms write-through + 1200ms Supabase debounce + flush, empty-canvas crosshair) and `AgendaView.tsx` (`next/dynamic` `ssr:false` + `requestIdleCallback` prefetch).~~
  - ~~Built single-instance `CanvasEditor` with `loadSnapshot`/`getSnapshot`, per-canvas camera persistence, IDB 300ms write-through + 1200ms Supabase debounce + visibility/switch/view flush, theme sync, and empty crosshair.~~
  - ~~Connected `AgendaView` with `next/dynamic` `ssr: false` and `requestIdleCallback` chunk prefetching after first paint.~~

## STAGE 8 — PWA, MOBILE & A11Y
NEXT FIRST ACTION: Stage 8 complete; proceed to Stage 9 build verification and B15 QA.

- ✅ ~~22. Implement `app/manifest.ts`, `app/icon.tsx`, and `app/apple-icon.tsx` (logo mark at 56% on black rounded square via `ImageResponse`) and verify safe-area insets + `100dvh` + `prefers-reduced-motion`.~~
  - ~~Created PWA manifest (`standalone`, `#000000` theme/bg) and dynamic `ImageResponse` 512×512 icon + 180×180 Apple touch icon rendering the spec B3 logo mark at 56%.~~
  - ~~Verified `100dvh`, `viewport-fit=cover`, `env(safe-area-inset-*)` across top bar, window, capture pill/sheet, toast, and mobile sidebar.~~

## STAGE 9 — BUILD, VERIFY & B15 QA GATE
NEXT FIRST ACTION: Complete — ready for user manual steps (apply `supabase/migrations/0001_init.sql` in Supabase SQL Editor, create user in Supabase Auth and disable signups, set `NEXT_PUBLIC_TLDRAW_LICENSE_KEY` for production).

- ✅ ~~23. Run unit tests, `tsc --noEmit`, `npm run lint`, and `npm run build` (`compile_applet` + `lint_applet`) and fix any issues.~~
  - ~~Resolved all React 19 ESLint hook rules across 9 components, aligned TypeScript 6 with Next 16 flat ESLint config, and re-verified all checks.~~
  - ~~Verified 12/12 unit tests pass, `tsc --noEmit` passes with zero errors, `eslint .` passes cleanly, and `next build` succeeds.~~
- ✅ ~~24. Run Playwright QA round 1 capturing B15 screens (login steps/error, tasks empty & 12-task hero, capture closed/open/typed, status menu, done tray, agenda empty & shapes & sidebar collapsed, settings popover) in `space` and `paper` at 1440×900 and 390×844, critique, and fix top defects.~~
  - ~~Captured Round 1 screenshots and console logs across login, tasks empty/seeded (space & paper), capture typed, and agenda empty; diagnosed hydration mismatch in `Window.tsx`, broken `url(#nfa-refract)` backdrop-filter and heavy live `feTurbulence` clouds, unlayered `:focus-visible` cascade, and agenda crosshair/save-dot/zoom-bar overlaps.~~
  - ~~Applied surgical fixes to `app/globals.css`, `components/shell/Backdrop.tsx`, `components/shell/Window.tsx`, `components/agenda/CanvasEditor.tsx`, and `components/agenda/AgendaView.tsx`.~~
- ✅ ~~25. Re-verify fixes in Playwright, re-run unit tests, `compile_applet`, and `lint_applet`, verify `.env` is ignored and no secret key is bundled client-side, and finalize `todo.md`.~~
  - ~~Re-verified desktop (1440×900) and mobile (390×844) in Playwright Round 2 with zero console errors, zero hydration mismatches, working tasks/capture/agenda flows, and polished `--glass-strong` legibility + tldraw bottom-left zoom offset.~~
  - ~~Confirmed 12/12 unit tests, `tsc --noEmit`, `eslint .`, `next build`, `.env*` gitignore rule, and zero `SUPABASE_SECRET_KEY` exposure in `.next/static`.~~

---

## STAGE 10 — FONTS & PERSONAL 4-DIGIT PIN AUTH (`7828`)
NEXT FIRST ACTION: Complete.

- ✅ ~~26. Switch typography to `Cormorant Upright` (display/hero/wordmark) and `Maven Pro` (UI/body) in `app/layout.tsx`, `app/globals.css`, `components/ui/Logo.tsx`, `components/tasks/Hero.tsx`, and `app/login/page.tsx`.~~
  - ~~Loaded `Cormorant Upright` and `Maven Pro` via `next/font/google` in `app/layout.tsx`, bound `--font-display` and `--font-sans` in `app/globals.css`, and applied display styling across `Logo.tsx`, `Hero.tsx`, and `/login`.~~
  - ~~Verified visually in Playwright (`r3-login-pin.png`, `r6-tasks-space.png`) with crisp Cormorant Upright wordmark/hero and Maven Pro task rows.~~
- ✅ ~~27. Implement personal 4-digit PIN gate (`7828`, overrideable via `NFA_PIN`): `lib/auth/pin.ts` (Web Crypto HMAC cookie), `app/api/auth/pin/route.ts`, `app/api/auth/logout/route.ts`, `lib/supabase/proxy.ts`, `app/login/page.tsx` 4-digit PIN UI, and `SettingsMenu.tsx` sign-out.~~
  - ~~Built constant-time PIN verification with rate limiting and HMAC-SHA256 HttpOnly cookie in `lib/auth/pin.ts`, `/api/auth/pin`, `/api/auth/logout`, Edge-safe `proxy.ts` gate, 4-digit PIN entry with wrong-PIN shake on `/login`, and `SettingsMenu` sign-out.~~
  - ~~Verified in Playwright (`r3-login-pin.png`): wrong PIN `1234` displays `wrong pin` with shake, and `7828` sets the HttpOnly session cookie and redirects to `/`.~~
- ✅ ~~28. Add `supabase/migrations/0002_personal_boards_and_modes.sql` (`tasks.mode`, `boards`, `board_records`, `board-assets` storage bucket + RLS policies per `tldraw-data-spec.md` Section 6) and PIN-protected server-side Supabase routes (`/api/tasks`, `/api/boards`, `/api/boards/[id]/records`, `/api/boards/[id]/assets`, `/api/settings`) + update `app/page.tsx`, `lib/sync/queue.ts`, `lib/store/canvases.ts`, and `lib/store/tasks.ts`.~~
  - ~~Wrote `0002_personal_boards_and_modes.sql` with `tasks.mode`, `personal_settings`, `boards`, `board_records` (composite PK + `updated_at` trigger + indexes), and `board-assets` Storage bucket, plus server-only PIN-protected API routes with origin checks and strict MIME/size validation.~~
  - ~~Wired `app/page.tsx` SSR boot, `lib/sync/queue.ts`, `lib/store/canvases.ts`, `lib/store/settings.ts`, and `Shell.tsx` to use the server API routes cleanly.~~

## STAGE 11 — OPEN TASK MODES (`working` & `thinking`) WITH DOTMATRIX LOADERS
NEXT FIRST ACTION: Complete.

- ✅ ~~29. Install `@dotmatrix/dotm-triangle-1` (`working`) and `@dotmatrix/dotm-triangle-11` (`thinking`) loaders and wire their stylesheet/component cleanly into `nfa` themes without clobbering `app/globals.css`.~~
  - ~~Installed `@dotmatrix/dotm-triangle-1` and `@dotmatrix/dotm-triangle-11` (`components/ui/dotm-triangle-1.tsx`, `dotm-triangle-11.tsx`, `lib/dotmatrix-core.tsx`, `lib/dotmatrix-hooks.ts`, `components/dotmatrix-loader.css`) preserving `app/globals.css` tokens verbatim.~~
  - ~~Verified zero CSS regressions and added `animated={isTasksView}` pausing in `TaskModeLoader.tsx` so hidden loaders never burn CPU while viewing `agenda`.~~
- ✅ ~~30. Add `mode: 'working' | 'thinking' | null` to `Task`, `useTasksStore` (`setTaskMode`), `preview-data.ts`, and render the active dotmatrix triangle loader in front of open tasks (`Hero.tsx` & `TaskRow.tsx`) with effortless mode toggling.~~
  - ~~Added `mode` field and optimistic `setTaskMode` mutation to `lib/types.ts`, `lib/store/tasks.ts`, `lib/preview-data.ts`, `Hero.tsx`, `TaskRow.tsx`, and `StatusMenu.tsx`.~~
  - ~~Verified visually in Playwright (`r6-tasks-space.png`) with crisp blue `dotm-triangle-1` on the Hero card and `dotm-triangle-11` on open task rows.~~

## STAGE 12 — CUSTOM TLDRAW-COMPATIBLE CANVAS & SINGLE-FILE ADAPTER
NEXT FIRST ACTION: Complete.

- ✅ ~~31. Implement `lib/canvas/tldraw-types.ts` (exact `@tldraw/tlschema` record shapes, style enums, color/stroke/font lookups) and `lib/canvas/records-adapter.ts` (`toRecords`/`fromRecords`/`diffRecordMaps`, byte-for-byte preservation, single swap point).~~
  - ~~Implemented exact `@tldraw/tlschema@5.6.2` record types (`document`, `page`, `shape`, `binding`, `asset`), theme palettes, and single-file conversion adapter (`fromRecords`, `toRecords`, `diffRecordMaps`, `createEmptyBoardSnapshot`, `toBoardRecordRow`) with zero invented fields.~~
  - ~~Verified exact round-trip fidelity via unit tests against `tldraw`'s schema format.~~
- ✅ ~~32. Implement `lib/canvas/geometry.ts` and `lib/canvas/store.ts` (pan/zoom, hit-testing, resize/rotate, live arrow bindings, fractional-indexing z-order, undo/redo, clipboard, grouping, locking, grid/snap).~~
  - ~~Built pure world/screen math, parent-chain transforms, live bound arrow arc/elbow routing, 20 geo paths, rotated hit-testing, marquee selection, smart snap guides, and Zustand store using `fractional-indexing` with full undo/redo and clipboard.~~
  - ~~Verified coordinate math, arrow binding resolution, hit testing, and undo/redo in unit tests and browser QA.~~
- ✅ ~~33. Build custom canvas UI (`CanvasRenderer.tsx`, `CanvasStylePanel.tsx`, `CanvasToolbar.tsx`, `CanvasAdapter.tsx`) supporting `geo` (all variants), `text`, `note`, `arrow` (arc/elbow + live bindings + bend + arrowheads + label), `line` (line/cubic), `draw`, `frame`, `group`, and `image` (Supabase Storage `board-assets`), replacing `<Tldraw>` runtime in `AgendaView.tsx` via the single adapter file.~~
  - ~~Implemented floating Style Panel matching `image.png`, bottom Quick Actions + Main Toolbar + Zoom/Grid/Snap pill, full interactive SVG+HTML canvas with Enter/immediate text editing, and single swap adapter `CanvasAdapter.tsx` with IDB 300ms write-through + 1000ms Supabase `board_records` diff sync.~~
  - ~~Removed dead `CanvasEditor.tsx`/`assetStore.ts` and verified zero tldraw license watermark and smooth compositing in both `space` and `paper` themes.~~
- ✅ ~~34. Write and run `node:test` unit tests including the mandatory tldraw `getSnapshot()` round-trip deep-equal test (`lib/canvas/records-adapter.test.ts`) and geometry/diff tests (`lib/canvas/geometry.test.ts`).~~
  - ~~Authored comprehensive tests covering exact `tldraw` `getSnapshot()` round-trip deep equality, `diffRecordMaps`, arrow bindings, geo paths, transforms, and hit testing.~~
  - ~~Verified all 22 unit tests pass via `npx --yes tsx --test`.~~

## STAGE 13 — FINAL VERIFICATION & PLAYWRIGHT QA
NEXT FIRST ACTION: Complete — ready for user to apply `supabase/migrations/0002_personal_boards_and_modes.sql` in the Supabase SQL Editor (and optionally override `NFA_PIN` in `.env`).

- ✅ ~~35. Verify unit tests, `tsc --noEmit`, `lint_applet`, `compile_applet`, and security scan (`.env*` gitignored, no secret key in `.next/static`, server-side PIN verification).~~
  - ~~Executed full `node:test` suite (`22/22` passed including `tldraw getSnapshot()` byte-for-byte round-trip), `tsc --noEmit`, `eslint .`, `next build`, and security checks.~~
  - ~~Confirmed `.env*` is in `.gitignore`, zero `SUPABASE_SECRET_KEY`/`sb_secret_` references exist in `.next/static`, and all mutations route through PIN-authenticated server APIs.~~
- ✅ ~~36. Run Playwright verification (1440×900 & 390×844, `space` & `paper`) covering PIN login (`7828` + wrong PIN shake), `working`/`thinking` dotmatrix loaders on open tasks, and custom tldraw-compatible canvas (draw, bind arrows, restyle, undo/redo, persist), fix any defects, and re-verify cleanly.~~
  - ~~Ran Round 1 & Round 2 Playwright verification across `/login` PIN flow, Tasks view (`r6-tasks-space.png`), and Agenda custom canvas (`r13-agenda-space.png`, `r13-agenda-paper.png`, `r13-mobile-agenda.png`); fixed paper theme transition repaint, spec glass tokens, note/text immediate edit order + Enter-to-edit, Hero loader contrast, and agenda compositing performance (`isolation: isolate`, paused hidden loaders/clouds, no nested backdrop-filter).~~
  - ~~Re-verified 4-shape canvas creation (`devagents` rect, `handoff` note, bound dashed arrow, green draw stroke), Ctrl+Z/Ctrl+Shift+Z undo/redo, instant paper theme switch, zero mobile overflow (390×844), and zero console errors/warnings.~~

## STAGE 14 — PIXEL-PERFECT TLDRAW PASTE, ZERO-EGRESS CACHE, RESIZABLE TASKS & README
NEXT FIRST ACTION: Complete — ready to commit & push.

- ✅ ~~37. Build pixel-perfect real tldraw clipboard import (`lib/canvas/tldraw-clipboard.ts`, `CanvasRenderer.tsx`, `lib/canvas/store.ts`, `lib/canvas/geometry.ts`, `Shantell Sans` draw font) supporting v3 `lz-string` compressed payloads, ProseMirror `richText` links/code marks, scaled text blocks, cropped images, and safe-inset `zoomToFit`.~~
  - ~~Verified unit test decodes all 64 shapes + 10 assets + image crops + richText links from `tldraw-workflow_12aac24e.md`, and verified live paste in Playwright matches the ground-truth tldraw screenshot pixel-for-pixel in both `paper` and `space` themes.~~
- ✅ ~~38. Implement aggressive zero-egress caching (`lib/sync/local-cache.ts`, `lib/supabase/server-cache.ts`, `/api/bootstrap`, `/api/boards/[id]/records`, `/api/boards/[id]/assets`, `lib/sync/cloud-sync.ts`, cookie-driven SSR cache bypass, cache-first IndexedDB snapshots, and manual `sync cloud`).~~
  - ~~Verified in Playwright that authenticated reloads set `nfa_cache_ready=1` and trigger `0` `/api/*` network calls (zero Supabase egress) with zero React hydration mismatches or console errors.~~
- ✅ ~~39. Make the Tasks window resizable (`Window.tsx` symmetric left/right drag handles + `SettingsMenu.tsx` `640`/`wide`/`full` presets persisted in cookie + localStorage + settings, and floated `TaskRow.tsx` hover actions so idle titles use full row width).~~
  - ~~Verified in Playwright (`880px` preset and `960px` live edge-drag resize) with zero title truncation.~~
- ✅ ~~40. Capture clean production-grade screenshots into `public/assets/repo/*.png` and write a stylized, casual README in `/README.md` without modifying any existing SQL migration files.~~
  - ~~Saved 5 retina screenshots (`tasks-space.png`, `tasks-paper.png`, `agenda-workflow-paper.png`, `agenda-workflow-space.png`, `login-pin.png`) and wrote `/README.md`.~~


