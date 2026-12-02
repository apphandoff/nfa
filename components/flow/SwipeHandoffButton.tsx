'use client';

import { useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface SwipeHandoffButtonProps {
  accent: string;
  onHandoff: (origin: { x: number; y: number }) => void;
  ariaLabel: string;
}

const SWIPE_THRESHOLD = 32;

/**
 * Tactile swipe-up-to-handoff control distilled from `swipe-to-send`:
 * - Drag upward past threshold (or simply click) to hand off the task to the agent.
 * - As the user pulls upward, an iridescent aura gathers around the pill and the
 *   micro-hint shifts from `handoff ↑` -> `keep going` -> `release ↑`.
 */
export function SwipeHandoffButton({
  accent,
  onHandoff,
  ariaLabel,
}: SwipeHandoffButtonProps) {
  const reduced = useReducedMotion();
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pull, setPull] = useState(0); // 0..1
  const [dragging, setDragging] = useState(false);

  const sessionRef = useRef<{
    pointerId: number;
    startY: number;
    moved: boolean;
    ready: boolean;
  } | null>(null);

  function fireHandoff() {
    const rect = btnRef.current?.getBoundingClientRect();
    const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
    onHandoff({ x, y });
  }

  function handlePointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    e.stopPropagation();
    if (e.button !== 0) return;
    sessionRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      moved: false,
      ready: false,
    };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    const s = sessionRef.current;
    if (!s || s.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const up = Math.max(0, s.startY - e.clientY);
    if (up > 4) s.moved = true;
    const p = Math.min(1, up / SWIPE_THRESHOLD);
    s.ready = up >= SWIPE_THRESHOLD;
    setPull(p);
  }

  function handlePointerUp(e: React.PointerEvent<HTMLButtonElement>) {
    const s = sessionRef.current;
    if (!s || s.pointerId !== e.pointerId) return;
    e.stopPropagation();
    sessionRef.current = null;
    setDragging(false);
    setPull(0);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    // Either a deliberate swipe up past threshold OR a clean click triggers handoff
    if (s.ready || !s.moved) {
      fireHandoff();
    }
  }

  function handlePointerCancel(e: React.PointerEvent<HTMLButtonElement>) {
    const s = sessionRef.current;
    if (!s || s.pointerId !== e.pointerId) return;
    sessionRef.current = null;
    setDragging(false);
    setPull(0);
  }

  const label =
    pull >= 1
      ? 'release to handoff'
      : pull > 0.18
        ? 'keep pulling ↑'
        : 'handoff ↑';

  return (
    <motion.button
      ref={btnRef}
      type="button"
      aria-label={ariaLabel}
      title="click or drag up to hand off to agent"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onClick={(e) => {
        // Keyboard Enter/Space activation (detail === 0)
        e.stopPropagation();
        if (e.detail === 0) {
          fireHandoff();
        }
      }}
      animate={{
        y: reduced ? 0 : -pull * 10,
        scale: dragging ? 1 + pull * 0.04 : 1,
      }}
      transition={
        dragging
          ? { duration: 0 }
          : { type: 'spring', stiffness: 460, damping: 32 }
      }
      style={{
        boxShadow:
          pull > 0.05
            ? `0 0 ${14 + pull * 22}px ${accent}55, inset 0 1px 0 rgba(255,255,255,0.28)`
            : undefined,
      }}
      className="group/handoff relative inline-flex h-7 cursor-grab items-center gap-1.5 rounded-full border border-[var(--glass-edge)] bg-[var(--island)] px-2.5 text-[11.5px] font-medium text-[var(--on-island)] select-none active:cursor-grabbing"
    >
      <span
        aria-hidden="true"
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[11px] transition-transform duration-150 group-hover/handoff:-translate-y-0.5"
        style={{
          background: `${accent}26`,
          color: accent,
        }}
      >
        ↑
      </span>
      <span className="whitespace-nowrap">{label}</span>
    </motion.button>
  );
}
