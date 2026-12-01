'use client';

import { motion, useReducedMotion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { icons } from '@/lib/icons';
import { ease, t } from '@/lib/motion';
import type { TaskStatus } from '@/lib/types';

interface StatusGlyphProps {
  status: TaskStatus;
  onIsland?: boolean;
  animateChange?: boolean;
}

/**
 * Spec B9 status glyphs (18px):
 * - now: solid --accent disc 8px inside a 1.5px --accent ring 18px
 * - next: 1.5px --text-1 ring with left half filled (half-moon)
 * - later: dashed 1.5px --text-3 ring
 * - waiting: clock icon, --text-2
 */
export function StatusGlyph({
  status,
  onIsland = false,
  animateChange = true,
}: StatusGlyphProps) {
  const reduced = useReducedMotion();

  const inner = (() => {
    if (status === 'now') {
      return (
        <span
          aria-hidden="true"
          className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-full"
          style={{ border: '1.5px solid var(--accent)' }}
        >
          <span
            className="block h-2 w-2 rounded-full"
            style={{ backgroundColor: 'var(--accent)' }}
          />
        </span>
      );
    }

    if (status === 'next') {
      const color = onIsland ? 'var(--on-island)' : 'var(--text-1)';
      return (
        <span
          aria-hidden="true"
          className="relative inline-block h-[18px] w-[18px] overflow-hidden rounded-full"
          style={{
            border: `1.5px solid ${color}`,
            background: `linear-gradient(to right, ${color} 0 50%, transparent 50% 100%)`,
          }}
        />
      );
    }

    if (status === 'later') {
      const color = onIsland ? 'var(--on-island)' : 'var(--text-3)';
      return (
        <span
          aria-hidden="true"
          className="inline-block h-[18px] w-[18px] rounded-full"
          style={{
            border: `1.5px dashed ${color}`,
            opacity: onIsland ? 0.65 : 1,
          }}
        />
      );
    }

    return (
      <span
        aria-hidden="true"
        className="inline-flex h-[18px] w-[18px] items-center justify-center"
        style={{
          color: onIsland ? 'var(--on-island)' : 'var(--text-2)',
          opacity: onIsland ? 0.72 : 1,
        }}
      >
        <HugeiconsIcon
          icon={icons.clock}
          size={18}
          strokeWidth={1.5}
          color="currentColor"
        />
      </span>
    );
  })();

  if (!animateChange) {
    return inner;
  }

  return (
    <motion.span
      key={status}
      initial={reduced ? { opacity: 0 } : { opacity: 0, rotate: -90, scale: 0.85 }}
      animate={{ opacity: 1, rotate: 0, scale: 1 }}
      transition={{ duration: reduced ? t.reduced : 0.14, ease: ease.out }}
      className="inline-flex h-[18px] w-[18px] items-center justify-center"
    >
      {inner}
    </motion.span>
  );
}
