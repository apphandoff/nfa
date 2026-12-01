'use client';

import { motion, useReducedMotion } from 'motion/react';
import { pickTransition, spring } from '@/lib/motion';

interface HeroLockOnProps {
  heroKey: string;
}

const CORNERS = [
  {
    id: 'tl',
    pos: 'top-0 left-0',
    offsetX: -14,
    offsetY: -14,
    armH: 'top-0 left-0 w-[14px] h-[1.5px]',
    armV: 'top-0 left-0 w-[1.5px] h-[14px]',
    sq: 'top-[-1.25px] left-[-1.25px]',
  },
  {
    id: 'tr',
    pos: 'top-0 right-0',
    offsetX: 14,
    offsetY: -14,
    armH: 'top-0 right-0 w-[14px] h-[1.5px]',
    armV: 'top-0 right-0 w-[1.5px] h-[14px]',
    sq: 'top-[-1.25px] right-[-1.25px]',
  },
  {
    id: 'bl',
    pos: 'bottom-0 left-0',
    offsetX: -14,
    offsetY: 14,
    armH: 'bottom-0 left-0 w-[14px] h-[1.5px]',
    armV: 'bottom-0 left-0 w-[1.5px] h-[14px]',
    sq: 'bottom-[-1.25px] left-[-1.25px]',
  },
  {
    id: 'br',
    pos: 'bottom-0 right-0',
    offsetX: 14,
    offsetY: 14,
    armH: 'bottom-0 right-0 w-[14px] h-[1.5px]',
    armV: 'bottom-0 right-0 w-[1.5px] h-[14px]',
    sq: 'bottom-[-1.25px] right-[-1.25px]',
  },
] as const;

/**
 * Spec B5 lock-on viewfinder brackets:
 * 4 corner brackets, each arm 14px, 1.5px stroke, --text-2, with a 4px square at the corner point.
 * Resting 10px outside the hero card; on a new hero starts 24px out at opacity 0 and springs in.
 */
export function HeroLockOn({ heroKey }: HeroLockOnProps) {
  const reduced = useReducedMotion();

  return (
    <div
      key={heroKey}
      aria-hidden="true"
      className="pointer-events-none absolute -inset-[10px] z-0"
    >
      {CORNERS.map((corner) => (
        <motion.div
          key={corner.id}
          initial={
            reduced
              ? { opacity: 0 }
              : { opacity: 0, x: corner.offsetX, y: corner.offsetY }
          }
          animate={{ opacity: 1, x: 0, y: 0 }}
          transition={pickTransition(spring.snap, reduced)}
          className={`absolute h-[14px] w-[14px] ${corner.pos}`}
        >
          <span
            className={`absolute bg-[var(--text-2)] ${corner.armH}`}
          />
          <span
            className={`absolute bg-[var(--text-2)] ${corner.armV}`}
          />
          <span
            className={`absolute h-1 w-1 bg-[var(--text-2)] ${corner.sq}`}
          />
        </motion.div>
      ))}
    </div>
  );
}
