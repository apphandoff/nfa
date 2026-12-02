<div align="center">
  <img src="public/assets/repo/tasks-space.png" alt="nfa — next first action" width="100%" />
  <br />
  <br />

  <h1>nfa</h1>

  <p>next first action — one quiet space for what matters now and a canvas to map everything else</p>

  <p>
    <img src="https://img.shields.io/badge/Next.js_16-0a0a0a?style=flat-square&logo=nextdotjs&logoColor=ffffff" alt="Next.js 16" />
    <img src="https://img.shields.io/badge/Tailwind_v4-0a0a0a?style=flat-square&logo=tailwindcss&logoColor=38bdf8" alt="Tailwind v4" />
    <img src="https://img.shields.io/badge/TypeScript-0a0a0a?style=flat-square&logo=typescript&logoColor=3b82f6" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Supabase-0a0a0a?style=flat-square&logo=supabase&logoColor=3ecf8e" alt="Supabase" />
    <img src="https://img.shields.io/badge/tldraw_schema-0a0a0a?style=flat-square&logoColor=ffffff" alt="tldraw schema" />
    <img src="https://img.shields.io/badge/personal_build-4c8dff?style=flat-square&labelColor=0a0a0a" alt="personal build" />
  </p>
</div>

<br />

## what it actually does

- **one hero task at a time** — top card always locks onto your next first action with `working` and `thinking` dotmatrix loaders right in front of open tasks
- **resizable tasks window** — drag either edge of the tasks window or flip between `640` / `wide` / `full` in settings so long tasks never get cut off
- **infinite agenda canvas** — custom license-free canvas storing exact `@tldraw/tlschema` records in supabase so swapping in tldraw later is literally one file
- **copy from tldraw paste straight here** — copy a whole page or workflow on tldraw and hit `cmd+v` on agenda and the whole thing lands pixel perfect with links images crops brackets dashed boxes and arrows intact
- **near-zero supabase egress** — tasks boards settings and snapshots cache locally in cookies + localstorage + indexeddb so reloads and board switches hit zero cloud reads unless you hit `sync cloud`
- **4-digit pin gate** — no email login screen just a quick pin to unlock

<br />

## screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="public/assets/repo/agenda-workflow-paper.png" alt="agenda tldraw workflow paste in paper theme" width="100%" />
      <br />
      <sub><b>agenda · paper</b> — pasted straight from tldraw clipboard</sub>
    </td>
    <td width="50%" align="center">
      <img src="public/assets/repo/agenda-workflow-space.png" alt="agenda tldraw workflow paste in space theme" width="100%" />
      <br />
      <sub><b>agenda · space</b> — dark obsidian canvas with auto ink inversion</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="public/assets/repo/tasks-paper.png" alt="tasks view in paper theme" width="100%" />
      <br />
      <sub><b>tasks · paper</b> — wide layout with working + thinking loaders</sub>
    </td>
    <td width="50%" align="center">
      <img src="public/assets/repo/login-pin.png" alt="pin gate lock screen" width="100%" />
      <br />
      <sub><b>pin gate</b> — 4-digit personal lock over the earth limb</sub>
    </td>
  </tr>
</table>

<br />

## shortcuts

| key | does |
| --- | --- |
| `cmd+k` | quick capture / jump to task |
| `cmd+e` | flip between tasks and agenda |
| `j` / `k` | move through tasks |
| `space` | complete focused task |
| `s` | cycle status (`now` → `next` → `later` → `waiting`) |
| `cmd+v` | paste shapes / images / full tldraw workflows onto agenda |
| `shift+1` | zoom to fit entire board |
| `cmd+z` / `shift+cmd+z` | undo / redo |

<br />

## run locally

```bash
bun install
bun dev
```

set your env vars in `.env`:

```env
SUPABASE_PROJECT_URL=
SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
NFA_PIN=your-4-digit-pin
```

run the sql files in `supabase/migrations/` in order inside your supabase sql editor and you're good

<br />

<div align="center">
  <sub>the next step is already waiting</sub>
</div>
