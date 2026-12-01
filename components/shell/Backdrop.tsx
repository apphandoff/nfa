'use client';

import { motion, useReducedMotion } from 'motion/react';
import { ease, t } from '@/lib/motion';
import { useUiStore } from '@/lib/store/ui';

const CLOUDS_SVG = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='480' height='240'%3E%3Cfilter id='c'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.012 0.028' numOctaves='3' seed='14' stitchTiles='stitch'/%3E%3CfeColorMatrix type='matrix' values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.65 -0.18'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23c)'/%3E%3C/svg%3E")`;

export function Backdrop() {
  const reduced = useReducedMotion();
  const isAgenda = useUiStore((s) => s.view === 'agenda');

  return (
    <motion.div
      aria-hidden="true"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: reduced ? t.reduced : 0.6, ease: ease.out }}
      className="pointer-events-none fixed inset-0 z-0 select-none overflow-hidden"
    >
      {/* SPACE THEME BACKDROP */}
      <div className="space-sky absolute inset-0 hidden [[data-theme=space]_&]:block">
        <div className="limb">
          <div
            className="limb-clouds"
            style={{
              backgroundImage: CLOUDS_SVG,
              backgroundRepeat: 'repeat',
              backgroundSize: '480px 240px',
              animationPlayState: isAgenda ? 'paused' : undefined,
            }}
          />
        </div>
      </div>

      {/* PAPER THEME BACKDROP */}
      <div className="paper-sky absolute inset-0 hidden [[data-theme=paper]_&]:block">
        <div className="paper-wash" />
        <div className="paper-rim" />
      </div>
    </motion.div>
  );
}
