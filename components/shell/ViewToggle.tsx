'use client';

import { motion, useReducedMotion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { icons } from '@/lib/icons';
import { pickTransition, spring } from '@/lib/motion';
import { getCanvasSlug } from '@/lib/slug';
import { useCanvasesStore } from '@/lib/store/canvases';
import { useSettingsStore } from '@/lib/store/settings';
import { useUiStore } from '@/lib/store/ui';
import type { ViewMode } from '@/lib/types';

const SEGMENTS: ReadonlyArray<{
  id: ViewMode;
  label: string;
  icon: typeof icons.tasks;
}> = [
  { id: 'tasks', label: 'tasks', icon: icons.tasks },
  { id: 'agenda', label: 'agenda', icon: icons.agenda },
];

export function ViewToggle() {
  const view = useUiStore((s) => s.view);
  const setView = useUiStore((s) => s.setView);
  const canvases = useCanvasesStore((s) => s.canvases);
  const activeCanvasId = useCanvasesStore((s) => s.activeCanvasId);
  const setLastView = useSettingsStore((s) => s.setLastView);
  const reduced = useReducedMotion();

  function handleSelect(next: ViewMode) {
    if (next === view) return;
    setView(
      next,
      next === 'agenda' ? getCanvasSlug(activeCanvasId, canvases) : null
    );
    setLastView(next);
  }

  return (
    <div
      role="tablist"
      aria-label="workspace view"
      className="glass relative inline-flex h-10 w-[200px] items-center rounded-full p-1 sm:h-11 sm:w-[232px]"
    >
      {SEGMENTS.map((seg) => {
        const active = view === seg.id;
        return (
          <button
            key={seg.id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={`panel-${seg.id}`}
            id={`tab-${seg.id}`}
            onClick={() => handleSelect(seg.id)}
            className={`relative z-10 flex h-full flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full text-[14px] leading-5 font-medium whitespace-nowrap transition-colors duration-140 ${
              active
                ? 'text-[var(--on-island)]'
                : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
            }`}
          >
            {active && (
              <motion.span
                layoutId="view-toggle-thumb"
                transition={pickTransition(spring.morph, reduced)}
                className="absolute inset-0 -z-10 rounded-full bg-[var(--island)]"
              />
            )}
            <HugeiconsIcon
              icon={seg.icon}
              size={18}
              strokeWidth={1.5}
              color="currentColor"
            />
            <span>{seg.label}</span>
          </button>
        );
      })}
    </div>
  );
}
