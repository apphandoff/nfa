export const POSITION_STEP = 1000;
export const MIN_POSITION_GAP = 1e-4;

export interface PositionedItem {
  id: string;
  position: number;
}

/**
 * Computes a float position for inserting at `index` in a sorted list of items.
 * Returns the new position and whether the whole group needs renumbering (gap < 1e-4).
 */
export function computeInsertPosition<T extends PositionedItem>(
  sortedItems: readonly T[],
  targetIndex: number
): { position: number; needsRenumber: boolean } {
  const count = sortedItems.length;
  if (count === 0) {
    return { position: POSITION_STEP, needsRenumber: false };
  }

  const clamped = Math.max(0, Math.min(targetIndex, count));

  if (clamped === 0) {
    const first = sortedItems[0].position;
    const pos = first / 2;
    const gap = Math.abs(first - pos);
    return {
      position: pos,
      needsRenumber: gap < MIN_POSITION_GAP || !Number.isFinite(pos) || pos <= 0,
    };
  }

  if (clamped === count) {
    const last = sortedItems[count - 1].position;
    return { position: last + POSITION_STEP, needsRenumber: false };
  }

  const prev = sortedItems[clamped - 1].position;
  const next = sortedItems[clamped].position;
  const pos = (prev + next) / 2;
  const gap = Math.min(Math.abs(pos - prev), Math.abs(next - pos));
  return {
    position: pos,
    needsRenumber: gap < MIN_POSITION_GAP || pos === prev || pos === next,
  };
}

/**
 * Position at the bottom of a group (default for new tasks/canvases).
 */
export function positionAtBottom<T extends PositionedItem>(
  items: readonly T[]
): number {
  if (items.length === 0) return POSITION_STEP;
  let max = items[0].position;
  for (let i = 1; i < items.length; i++) {
    if (items[i].position > max) max = items[i].position;
  }
  return max + POSITION_STEP;
}

/**
 * Position at the top of a group (used for Shift+Enter in capture).
 */
export function positionAtTop<T extends PositionedItem>(
  items: readonly T[]
): { position: number; needsRenumber: boolean } {
  if (items.length === 0) {
    return { position: POSITION_STEP, needsRenumber: false };
  }
  const sorted = [...items].sort((a, b) => a.position - b.position);
  return computeInsertPosition(sorted, 0);
}

/**
 * Checks if any adjacent pair in a sorted list has a gap below MIN_POSITION_GAP.
 */
export function hasTightGap<T extends PositionedItem>(
  sortedItems: readonly T[]
): boolean {
  for (let i = 1; i < sortedItems.length; i++) {
    if (Math.abs(sortedItems[i].position - sortedItems[i - 1].position) < MIN_POSITION_GAP) {
      return true;
    }
  }
  return false;
}

/**
 * Renumbers items in order to multiples of 1000 (1000, 2000, 3000, ...).
 */
export function renumberItems<T extends PositionedItem>(
  orderedItems: readonly T[]
): Array<T & { position: number }> {
  return orderedItems.map((item, idx) => ({
    ...item,
    position: (idx + 1) * POSITION_STEP,
  }));
}
