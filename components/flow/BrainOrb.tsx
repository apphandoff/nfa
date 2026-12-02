'use client';

import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';
import { drawBrainOrbFrame } from '@/lib/flow/fx-shader';
import { useSettingsStore } from '@/lib/store/settings';

interface BrainOrbProps {
  size?: number;
  completed?: boolean;
  hovered?: boolean;
}

export function BrainOrb({
  size = 46,
  completed = false,
  hovered = false,
}: BrainOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const theme = useSettingsStore((s) => s.resolvedTheme);
  const stateRef = useRef({ completed, hovered, isPaper: theme === 'paper' });

  useEffect(() => {
    stateRef.current = { completed, hovered, isPaper: theme === 'paper' };
  }, [completed, hovered, theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Paint initial static frame immediately
    drawBrainOrbFrame(
      ctx,
      size,
      1.2,
      stateRef.current.completed,
      stateRef.current.hovered,
      stateRef.current.isPaper
    );

    if (reduced) return;

    let raf = 0;
    let lastDraw = 0;
    const start = performance.now();

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.visibilityState === 'hidden') return;
      // 24fps is silky for a slow drifting nebula orb and keeps headless CPU calm
      if (now - lastDraw < 42) return;
      lastDraw = now;
      const t = (now - start) / 1000;
      const cur = stateRef.current;
      drawBrainOrbFrame(ctx, size, t, cur.completed, cur.hovered, cur.isPaper);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [size, reduced]);

  // Repaint immediately when theme or completion flips under reduced motion
  useEffect(() => {
    if (!reduced) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    drawBrainOrbFrame(ctx, size, 1.2, completed, hovered, theme === 'paper');
  }, [reduced, size, completed, hovered, theme]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      aria-hidden="true"
      className="shrink-0"
      style={{ width: size, height: size }}
    />
  );
}
