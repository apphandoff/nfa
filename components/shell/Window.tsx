'use client';

import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ease, pickTransition, spring, t } from '@/lib/motion';
import { useUiStore } from '@/lib/store/ui';

interface WindowProps {
  tasksContent: React.ReactNode;
  agendaContent: React.ReactNode;
}

interface ViewportMetrics {
  width: number;
  isMobile: boolean;
  isTablet: boolean;
}

const DEFAULT_VIEWPORT: ViewportMetrics = {
  width: 1440,
  isMobile: false,
  isTablet: false,
};

function readViewportMetrics(): ViewportMetrics {
  const width = window.innerWidth;
  return {
    width,
    isMobile: width < 640,
    isTablet: width >= 640 && width < 1024,
  };
}

/**
 * Spec B10-2: Single window that morphs via `clip-path: inset(...) round R`
 * between tasks (640px centered card) and agenda (full-bleed minus 16px margins).
 * Both views remain mounted; agenda NEVER resizes mid-animation.
 */
export function Window({ tasksContent, agendaContent }: WindowProps) {
  const view = useUiStore((s) => s.view);
  const reduced = useReducedMotion();
  const [vp, setVp] = useState<ViewportMetrics>(DEFAULT_VIEWPORT);

  useEffect(() => {
    const onResize = () => setVp(readViewportMetrics());
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const radius = vp.isMobile ? 28 : 36;
  const outerHorizontalMargin = vp.isMobile ? 8 : 16;
  const fullWindowWidth = Math.max(320, vp.width - outerHorizontalMargin * 2);
  const targetTasksWidth = vp.isMobile
    ? fullWindowWidth
    : vp.isTablet
      ? Math.min(600, fullWindowWidth)
      : Math.min(640, fullWindowWidth);

  const sideInset = Math.max(0, Math.round((fullWindowWidth - targetTasksWidth) / 2));
  const bottomInset = vp.isMobile ? 88 : 96; // desktop: 112 - 16 = 96; mobile: 96 - 8 = 88

  const isTasks = view === 'tasks';
  const targetClipPath = isTasks
    ? `inset(0px ${sideInset}px ${bottomInset}px ${sideInset}px round ${radius}px)`
    : `inset(0px 0px 0px 0px round ${radius}px)`;

  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? t.reduced : 0.36, delay: 0.08, ease: ease.out }}
      className="fixed z-10"
      style={{
        top: vp.isMobile
          ? 'calc(72px + env(safe-area-inset-top))'
          : '88px',
        left: `${outerHorizontalMargin}px`,
        right: `${outerHorizontalMargin}px`,
        bottom: vp.isMobile
          ? 'calc(8px + env(safe-area-inset-bottom))'
          : '16px',
      }}
    >
      <motion.div
        data-window-surface
        initial={false}
        animate={{ clipPath: targetClipPath }}
        transition={pickTransition(spring.morph, reduced)}
        className="relative h-full w-full overflow-hidden bg-[var(--window)]"
        style={{ borderRadius: radius }}
      >
        {/* Agenda layer — always laid out at full size underneath so tldraw never re-measures */}
        <motion.section
          id="panel-agenda"
          role="tabpanel"
          aria-labelledby="tab-agenda"
          aria-hidden={isTasks}
          inert={isTasks || undefined}
          initial={false}
          animate={{
            opacity: isTasks ? 0 : 1,
          }}
          transition={{ duration: reduced ? t.reduced : 0.24, ease: ease.out }}
          className="absolute inset-0 overflow-hidden border border-[var(--hairline)] bg-[var(--window)]"
          style={{
            borderRadius: radius,
            visibility: isTasks ? 'hidden' : 'visible',
            pointerEvents: isTasks ? 'none' : 'auto',
            isolation: 'isolate',
            contain: 'layout paint',
          }}
        >
          {agendaContent}
        </motion.section>

        {/* Tasks layer — positioned at exact tasks rect inside the clip */}
        <motion.section
          id="panel-tasks"
          role="tabpanel"
          aria-labelledby="tab-tasks"
          aria-hidden={!isTasks}
          inert={!isTasks || undefined}
          initial={false}
          animate={
            reduced
              ? { opacity: isTasks ? 1 : 0 }
              : {
                  opacity: isTasks ? 1 : 0,
                  scale: isTasks ? 1 : 0.98,
                  filter: isTasks ? 'blur(0px)' : 'blur(4px)',
                }
          }
          transition={{ duration: reduced ? t.reduced : 0.22, ease: ease.out }}
          className="absolute top-0 overflow-hidden border border-[var(--hairline)] bg-[var(--window)]"
          style={{
            left: `${sideInset}px`,
            right: `${sideInset}px`,
            bottom: `${bottomInset}px`,
            borderRadius: radius,
            visibility: isTasks ? 'visible' : 'hidden',
            pointerEvents: isTasks ? 'auto' : 'none',
          }}
        >
          {tasksContent}
        </motion.section>
      </motion.div>
    </motion.div>
  );
}
