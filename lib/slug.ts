import type { CanvasMeta } from '@/lib/types';

/**
 * Turns a human board or flow name ("Launch Plan", "This Week!") into a clean URL slug
 * ("launch-plan", "this-week"). Falls back to "untitled" when empty.
 */
export function slugifyName(name: string): string {
  const normalized = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  return normalized || 'untitled';
}

/**
 * Deterministic slug for a canvas within a list — appends `-2`, `-3` only if
 * an earlier canvas shares the same base slug.
 */
export function getCanvasSlug(
  canvasId: string | null | undefined,
  canvases: readonly CanvasMeta[]
): string {
  if (!canvasId || canvases.length === 0) return 'this-week';
  const counts = new Map<string, number>();

  for (const canvas of canvases) {
    const base = slugifyName(canvas.name);
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    const uniqueSlug = seen === 0 ? base : `${base}-${seen + 1}`;
    if (canvas.id === canvasId) {
      return uniqueSlug;
    }
  }

  return slugifyName(canvases[0]?.name ?? 'this-week');
}

/**
 * Resolves a URL slug (or legacy raw UUID) back to the matching canvas.
 */
export function findCanvasBySlug(
  slug: string | null | undefined,
  canvases: readonly CanvasMeta[]
): CanvasMeta | null {
  if (!slug || canvases.length === 0) return canvases[0] ?? null;

  const decoded = decodeURIComponent(slug).trim().toLowerCase();

  // Direct ID match (backwards compatibility)
  const byId = canvases.find((c) => c.id.toLowerCase() === decoded);
  if (byId) return byId;

  const counts = new Map<string, number>();
  for (const canvas of canvases) {
    const base = slugifyName(canvas.name);
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    const uniqueSlug = seen === 0 ? base : `${base}-${seen + 1}`;
    if (uniqueSlug === decoded) {
      return canvas;
    }
  }

  return canvases[0] ?? null;
}
