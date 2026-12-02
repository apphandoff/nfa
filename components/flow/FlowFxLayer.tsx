'use client';

import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';
import {
  CONFETTI_LIFE_MS,
  drawConfettiBursts,
  type ConfettiBurst,
} from '@/lib/flow/fx-confetti';
import {
  drawRipples,
  RIPPLE_DURATION_MS,
  type FlowRippleEvent,
} from '@/lib/flow/fx-shader';
import { useFlowStore } from '@/lib/flow/store';
import { useSettingsStore } from '@/lib/store/settings';

/**
 * Pointer-events-none fullscreen canvas overlaid on the Flow Studio stage.
 * Renders iridescent shockwave ripples + closed-form confetti bursts, and
 * automatically stops its rAF loop at 0% CPU the moment all effects finish.
 */
export function FlowFxLayer() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const theme = useSettingsStore((s) => s.resolvedTheme);
  const fxQueue = useFlowStore((s) => s.fxQueue);
  const consumeFx = useFlowStore((s) => s.consumeFx);

  const ripplesRef = useRef<FlowRippleEvent[]>([]);
  const confettiRef = useRef<ConfettiBurst[]>([]);
  const rafRef = useRef<number>(0);
  const isPaperRef = useRef(theme === 'paper');

  useEffect(() => {
    isPaperRef.current = theme === 'paper';
  }, [theme]);

  useEffect(() => {
    if (fxQueue.length === 0) return;

    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    const offsetX = rect?.left ?? 0;
    const offsetY = rect?.top ?? 0;
    const now = performance.now();

    let maxId = 0;
    for (const item of fxQueue) {
      maxId = Math.max(maxId, item.id);
      if (reduced) continue;
      const localX = item.x - offsetX;
      const localY = item.y - offsetY;
      if (item.kind === 'ripple') {
        ripplesRef.current.push({
          id: item.id,
          x: localX,
          y: localY,
          tone: item.tone ?? 'handoff',
          startMs: now,
        });
      } else if (item.kind === 'confetti') {
        confettiRef.current.push({
          startMs: now,
          x: localX,
          y: localY,
        });
      }
    }
    consumeFx(maxId);

    if (reduced || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const startLoop = () => {
      if (rafRef.current) return;

      const tick = (t: number) => {
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const tw = Math.max(1, Math.round(w * dpr));
        const th = Math.max(1, Math.round(h * dpr));
        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        ripplesRef.current = ripplesRef.current.filter(
          (r) => t - r.startMs < RIPPLE_DURATION_MS
        );
        confettiRef.current = confettiRef.current.filter(
          (c) => t - c.startMs < CONFETTI_LIFE_MS
        );

        const anyRipple = drawRipples(
          ctx,
          ripplesRef.current,
          t,
          isPaperRef.current
        );
        const anyConfetti = drawConfettiBursts(
          ctx,
          confettiRef.current,
          t,
          w,
          h
        );

        if (anyRipple || anyConfetti) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          ctx.clearRect(0, 0, w, h);
          rafRef.current = 0;
        }
      };

      rafRef.current = requestAnimationFrame(tick);
    };

    startLoop();
  }, [fxQueue, consumeFx, reduced]);

  useEffect(() => {
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 h-full w-full"
    />
  );
}
