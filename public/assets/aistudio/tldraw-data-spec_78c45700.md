# tldraw data format + Supabase storage spec

Goal: build a canvas interface and a storage layer now, with data in tldraw's own record format, so the real tldraw SDK can load it unchanged when the licence key arrives.

## Prompt for the coding agent (paste this first)

read this whole file then build it
canvas ui that edits records in the exact tldraw record shape described here
store every record in supabase as described here
never invent field names use the ones in this file
keep a single place where we convert records to and from the canvas so swapping in tldraw later is one file

---

## 0. How this was learned (and what to trust)

Source: a probe board on tldraw.com, shapes created through the tldraw MCP tools, then read back with `get_cluster_info`.

Trust levels:

- **OBSERVED**: read back from a real board. Safe to copy exactly.
- **FROM DOCS**: standard tldraw store structure that the probe tools do not show (the tools return a cleaned view, not raw records). Verify against a real `editor.getSnapshot()` dump from a local dev page before locking the schema.

Known gaps in the probe:
- Output is a normalised view: numbers rounded to 3 decimals, rich text flattened to a plain `text` string, draw strokes not readable.
- Frames, groups, images/assets, rotation, locking, opacity changes and multiple pages could not be created through the tools. Those are marked FROM DOCS.

Licence note: tldraw's SDK is believed to run in development without a key and need one for production. Check tldraw's licensing page. If that holds, you can run the real SDK locally now and skip the custom editor entirely.

---

## 1. Store model

tldraw's store is a flat set of **records**. Every record has `id` and `typeName`. Records reference each other by id string. A saved document is:

```json
{
  "store": { "<recordId>": { ...record }, "...": {} },
  "schema": { "schemaVersion": 2, "sequences": { "com.tldraw.store": 4, "com.tldraw.shape": 4, "...": 0 } }
}
```

`schema` is FROM DOCS. Store whatever `getSnapshot()` gives you, untouched, and replay it on load. Do not hand-edit the sequence numbers.

Record types you need (FROM DOCS unless marked):

| typeName | id format | purpose |
|---|---|---|
| `document` | `document:document` | one per file |
| `page` | `page:page` (OBSERVED), others `page:<id>` | pages |
| `shape` | `shape:<id>` (OBSERVED) | everything drawn |
| `binding` | `binding:<id>` | arrow to shape attachment |
| `asset` | `asset:<id>` | images, videos |

Session/user records (`instance`, `camera`, `pointer`, `instance_page_state`, `instance_presence`) are per-user view state. Do not store them in the shared document. Keep camera/viewport per user if you want it remembered.

---

## 2. Shape record: common fields (OBSERVED)

Every shape has:

```json
{
  "id": "shape:g_rect",
  "typeName": "shape",
  "type": "geo",
  "parentId": "page:page",
  "x": 0,
  "y": 0,
  "rotation": 0,
  "isLocked": false,
  "opacity": 1,
  "index": "a1M6r",
  "meta": {},
  "props": { }
}
```

Notes:
- `x`, `y` are relative to the parent. For shapes directly on a page, parent is the page id so x/y are page coordinates. For shapes inside a frame or group, x/y are relative to that parent.
- `rotation` is radians.
- `index` is a **fractional index string** that sets z-order among siblings. Generate with the `fractional-indexing` package. Sort siblings by it ascending. Never use integers.
- `meta` is free-form JSON you own. Use it for your own tags. (The probe tool wrote an `agent` object here.)
- The read-back view reports `pageX`/`pageY`. That is the tool's computed page position, not a stored field. Stored fields are `x`/`y`.
- Ids are `shape:` plus any unique string. Use nanoid or uuid for new ones.

---

## 3. Shape types and props

### 3.1 `geo` (OBSERVED)

All 14 geo variants tested. `props.geo` values that worked:
`rectangle, ellipse, triangle, diamond, hexagon, star, cloud, heart, arrow-right, arrow-left, arrow-up, arrow-down, x-box, check-box`
(FROM DOCS, also exist: `oval, trapezoid, rhombus, rhombus-2, pentagon, octagon, arrow-*` etc. Verify the full enum from the SDK.)

```json
"props": {
  "w": 160, "h": 100,
  "geo": "rectangle",
  "dash": "draw",
  "url": "",
  "scale": 1,
  "flipX": false, "flipY": false,
  "color": "black",
  "labelColor": "black",
  "fill": "none",
  "size": "m",
  "font": "draw",
  "align": "middle",
  "verticalAlign": "middle",
  "text": "rect"
}
```

- `growY` exists in raw records (label growth) but the view folds it into `h`. FROM DOCS.
- Label text: the view shows plain `text`. Newer SDK versions store it as `richText` (TipTap JSON doc). Verify in a snapshot and store whatever the snapshot has.

### 3.2 `note` (OBSERVED)

Default size 200x200, no `w`/`h` props.

```json
"props": {
  "color": "yellow", "size": "m", "font": "draw",
  "align": "middle", "verticalAlign": "middle",
  "labelColor": "black",
  "growY": 0, "fontSizeAdjustment": 1,
  "url": "", "scale": 1,
  "textLastEditedBy": null,
  "text": "note one"
}
```

### 3.3 `text` (OBSERVED)

```json
"props": {
  "color": "black", "size": "l", "w": 290.3, "font": "draw",
  "textAlign": "start", "autoSize": true, "scale": 1,
  "text": "plain text label", "h": 49
}
```

`autoSize: true` means width follows content. When false, `w` is fixed and text wraps.

### 3.4 `arrow` (OBSERVED)

```json
"props": {
  "kind": "arc",
  "elbowMidPoint": 0.5,
  "dash": "solid", "size": "m", "fill": "none",
  "color": "black", "labelColor": "black",
  "bend": 0,
  "start": { "x": 0, "y": 0 },
  "end":   { "x": 47.25, "y": 0 },
  "arrowheadStart": "none",
  "arrowheadEnd": "arrow",
  "labelPosition": 0.5,
  "font": "draw",
  "scale": 1
}
```

Observed: `kind` is `arc` (curved/straight) here. `elbow` is the other value (FROM DOCS). `start`/`end` are points relative to the arrow's own `x`/`y`.

**Binding is not on the shape.** The read-back shows `bindingFromId` / `bindingToId` as a convenience, but in the raw store an attached arrow has separate `binding` records (FROM DOCS):

```json
{
  "id": "binding:abc",
  "typeName": "binding",
  "type": "arrow",
  "fromId": "shape:a1",
  "toId": "shape:g_rect",
  "props": {
    "terminal": "start",
    "normalizedAnchor": { "x": 0.5, "y": 0.5 },
    "isExact": false,
    "isPrecise": false
  },
  "meta": {}
}
```

One binding per attached end (`terminal`: `start` or `end`). A free end has no binding and its position lives in `props.start` / `props.end`. Test result: an arrow with one end on a shape and the other free had exactly one binding (the `bindingFromId: null` case).

**Arrow labels:** in the probe, "labels" on arrows came back as **separate `text` shapes** (`a1-label`), placed beside the arrow. That is how the tool draws them, not how tldraw natively labels arrows. Native tldraw stores an arrow's label text on the arrow itself (`props.text`, with `labelPosition`). Use the native form.

### 3.5 `line` (OBSERVED)

```json
"props": {
  "dash": "solid", "size": "m", "color": "blue",
  "spline": "line",
  "points": {
    "a1":    { "id": "a1",    "index": "a1",    "x": 0,   "y": 0 },
    "a2zTi": { "id": "a2zTi", "index": "a2zTi", "x": 100, "y": 60 },
    "a3hFU": { "id": "a3hFU", "index": "a3hFU", "x": 200, "y": 0 }
  },
  "scale": 1
}
```

- `points` is an **object keyed by point id**, not an array. Each point carries its own fractional `index`. Order = sort by `index`.
- `spline`: `line` (straight segments) or `cubic` (smooth curve). OBSERVED both.
- Point coords are relative to the shape's `x`/`y`.

### 3.6 `draw` (freehand) (OBSERVED, partially)

Probe made a closed filled outline, which came back as `draw`:

```json
"props": {
  "color": "violet", "fill": "semi", "dash": "draw", "size": "m",
  "isComplete": true, "isClosed": true, "isPen": false,
  "scale": 1, "scaleX": 1, "scaleY": 1,
  "w": 97.288, "h": 96.545,
  "pointCount": 6
}
```

The actual stroke data (`segments`) was **not visible**. FROM DOCS: raw `draw` shapes store `segments: [{ type: "free" | "straight", points: [...] }]`, and newer versions compress points to base64 strings. Copy this blob verbatim from a snapshot. Do not try to re-encode it yourself.

### 3.7 `frame`, `group`, `image`, `video`, `bookmark`, `embed`, `highlight` (FROM DOCS, NOT PROBED)

- `frame`: `props: { w, h, name, color }`. Children point at it via `parentId: "shape:<frameId>"`; their `x`/`y` are relative to the frame.
- `group`: `props: {}`. Children use the group as `parentId`. Group bounds are computed from children.
- `image` / `video`: `props: { w, h, assetId, playing, url, crop, flipX, flipY, altText }` plus an `asset` record holding the file URL, mime type, size, dimensions. Store the file in Supabase Storage and put its public/signed URL in the asset's `props.src`.
- `bookmark`, `embed`: URL-based, `props: { url, w, h, assetId? }`.

---

## 4. Style enums (OBSERVED)

| prop | values seen |
|---|---|
| `color` | `black, grey, light-violet, violet, blue, light-blue, yellow, orange, green, light-green, light-red, red, white` |
| `dash` | `draw, solid, dashed, dotted` |
| `fill` | `none, semi, solid, pattern, fill` |
| `size` | `s, m, l, xl` |
| `font` | `draw` (default). FROM DOCS: `sans, serif, mono` |
| `align` (geo/note) | `middle` seen. FROM DOCS: `start, end, start-legacy, end-legacy, middle-legacy` |
| `verticalAlign` | `middle` seen. FROM DOCS: `start, end` |
| `textAlign` (text) | `start` seen. FROM DOCS: `middle, end` |
| `arrowhead*` | `none, arrow` seen. FROM DOCS: `triangle, square, dot, pipe, diamond, inverted, bar` |

Note `size` is a **token**, not pixels. It controls stroke width and font size by lookup. Reproduce tldraw's lookup in your renderer. FROM DOCS (approx): stroke widths s=2, m=3.5, l=5, xl=10. Font sizes s=18, m=24, l=36, xl=44. Verify against the SDK source.

---

## 5. Behaviours worth copying

Observed on the probe:

1. **"Inside" is not parenting.** Placing a box "inside" another box left both with `parentId: "page:page"`. The inner one just sat on top geometrically. Only real frames and groups set `parentId` to a non-page value.
2. **Z-order is the `index` string.** Later-created shapes got larger strings (`a1M6r < a2XMU < ...`). Sorting ascending = bottom to top.
3. **Resize on a geo changes `w`/`h`** (triangle 160x100 to 240x150) and, since the probe anchored at centre, `x`/`y` moved by half the delta. Scale is not stored in `scale` for geo resizes. `scale` stays 1.
4. **Duplicate = new id, new `index`, same props.** No back-reference.
5. **Restyle only edits props** (`color`, `dash`, `fill`, `size`). Nothing else changes.
6. **Edits leave audit info in `meta`** (the tool did this: `agent` and `agentEdit` blocks). Your own app can do the same to track who changed what.

---

## 6. Supabase schema

Design goals: save exactly what tldraw gives, load exactly what tldraw wants, allow realtime later.

### 6.1 Tables

```sql
-- one row per board/document
create table boards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  name text not null default 'Untitled',
  -- tldraw schema block (snapshot.schema), stored as-is
  schema jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- one row per tldraw record (shape, page, binding, asset, document)
create table board_records (
  board_id uuid not null references boards(id) on delete cascade,
  record_id text not null,            -- e.g. 'shape:abc', 'page:page', 'binding:xyz'
  type_name text not null,            -- 'shape' | 'page' | 'binding' | 'asset' | 'document'
  shape_type text,                    -- 'geo','arrow',... only when type_name = 'shape'
  parent_id text,                     -- denormalised for queries, same as record.parentId
  data jsonb not null,                -- the full record, byte for byte
  updated_at timestamptz not null default now(),
  primary key (board_id, record_id)
);

create index on board_records (board_id, type_name);
create index on board_records (board_id, parent_id);
```

Why one row per record (not one JSON blob per board):
- Saving a drag only upserts the shapes that changed.
- Supabase Realtime sends per-row changes, so multiplayer sync is a small step later.
- You can still rebuild a full snapshot at any time with one query.

If you want the simplest possible v1, a single `boards.snapshot jsonb` column holding the whole `getSnapshot()` result works too and can be migrated to the table above later. The format inside is the same.

### 6.2 Save / load contract

**Load:**
1. `select schema from boards where id = $1`
2. `select data from board_records where board_id = $1`
3. Build `{ store: { [data.id]: data, ... }, schema }` and hand it to the canvas (`loadSnapshot` in the SDK, or your own store now).

**Save (on change, debounced about 300ms):**
- Use the store's change events to get `added`, `updated`, `removed` records.
- `upsert` added and updated into `board_records` with `data` = the whole record.
- `delete` removed ones by `(board_id, record_id)`.
- Skip session/presence records and anything with `typeName` in `instance`, `camera`, `pointer`, `instance_page_state`, `instance_presence`.
- Update `boards.updated_at`.

**Ordering/conflicts:** last write wins per record. Fine for single user. For multiplayer later, use Realtime on `board_records` and apply remote rows as `put` into the local store.

### 6.3 Row level security (basic)

```sql
alter table boards enable row level security;
alter table board_records enable row level security;

create policy "owner reads boards"  on boards for select using (owner_id = auth.uid());
create policy "owner writes boards" on boards for all    using (owner_id = auth.uid());

create policy "owner reads records" on board_records for select
  using (exists (select 1 from boards b where b.id = board_id and b.owner_id = auth.uid()));
create policy "owner writes records" on board_records for all
  using (exists (select 1 from boards b where b.id = board_id and b.owner_id = auth.uid()));
```

### 6.4 Assets

- Upload files to a Supabase Storage bucket (`board-assets`).
- Create an `asset` record with `props.src` = the storage URL, plus `w`, `h`, `mimeType`, `fileSize`, `name`, `isAnimated`.
- Reference it from `image`/`video` shapes through `props.assetId`.
- Delete the file when the asset record is removed and nothing references it.

---

## 7. Migration plan for when the key arrives

1. Install the tldraw SDK and add the licence key to the init.
2. On load: build `{ store, schema }` from the tables exactly as in 6.2 and call `loadSnapshot`. The SDK runs its own migrations if the schema version is older.
3. On save: switch the change listener to the SDK's `store.listen` and write the same rows.
4. Remove the custom canvas. The tables do not change.

If the custom canvas ever disagrees with the SDK on a field, the SDK wins. Fix the converter, not the data.

---

## 8. Build order for the agent

1. Create the tables and policies.
2. Write `toRecords()` / `fromRecords()` for load and save. This is the one swap point.
3. Build the canvas for these shapes in order: `geo`, `text`, `note`, `arrow` (with bindings), `line`, `draw`, then `frame` and `group`.
4. Implement the style tokens (section 4) as lookups. No raw pixel values stored in records.
5. Add fractional-index z-order.
6. Add image assets with Supabase Storage.
7. Add a round-trip test: load a real `getSnapshot()` dump into the canvas, save it back, and assert every record is deep-equal. This catches any field the custom editor drops.

## 9. Do before locking the schema

- Run a local tldraw dev page (no key), draw one of everything including frames, groups, an image, a rotated shape, a locked shape, and two pages.
- Call `editor.getSnapshot()` and save the JSON next to this file as `reference-snapshot.json`.
- Diff its raw records against sections 2 to 4. Where they differ, the snapshot is correct and this file is wrong.
