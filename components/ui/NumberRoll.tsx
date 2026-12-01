'use client';

import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ease, t } from '@/lib/motion';

interface NumberRollProps {
  value: number;
  className?: string;
}

/**
 * Animates numeric digits vertically (y: ±100% -> 0, 200ms ease.out) with tabular numerals (B10-12).
 */
export function NumberRoll({ value, className = '' }: NumberRollProps) {
  const reduced = useReducedMotion();
  const [tracked, setTracked] = useState({ value, direction: 1 });

  if (tracked.value !== value) {
    setTracked({
      value,
      direction: value >= tracked.value ? 1 : -1,
    });
  }

  const direction = tracked.direction;

  return (
    <span
      className={`tnum relative inline-flex overflow-hidden align-baseline ${className}`}
      style={{ lineHeight: '16px', height: '16px' }}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          initial={reduced ? { opacity: 0 } : { y: `${direction * 100}%`, opacity: 0 }}
          animate={{ y: '0%', opacity: 1 }}
          exit={reduced ? { opacity: 0 } : { y: `${-direction * 100}%`, opacity: 0 }}
          transition={{ duration: reduced ? t.reduced : 0.2, ease: ease.out }}
          className="inline-block"
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
