'use client';

import { motion, useReducedMotion } from 'motion/react';
import { Logo } from '@/components/ui/Logo';
import { SettingsMenu } from '@/components/shell/SettingsMenu';
import { SyncDot } from '@/components/shell/SyncDot';
import { ViewToggle } from '@/components/shell/ViewToggle';
import { ease, t } from '@/lib/motion';
import { useUiStore } from '@/lib/store/ui';

export function TopBar() {
  const hasBootedFromCache = useUiStore((s) => s.hasBootedFromCache);
  const reduced = useReducedMotion();

  return (
    <motion.header
      initial={
        reduced
          ? { opacity: 0 }
          : {
              opacity: 0,
              y: 8,
              filter: hasBootedFromCache ? 'blur(0px)' : 'blur(6px)',
            }
      }
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      transition={{ duration: reduced ? t.reduced : 0.36, delay: 0.04, ease: ease.out }}
      className="fixed inset-x-0 top-0 z-30 flex h-[64px] items-center justify-between px-3 pt-3 sm:h-[72px] sm:px-6 sm:pt-4"
      style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}
    >
      {/* Left: mark + wordmark (mobile: mark only per B3/B8) */}
      <div className="flex items-center">
        <div className="hidden sm:block">
          <Logo
            markSize={24}
            wordmarkSize={18}
            showWordmark
            layoutId="nfa-logo-mark"
          />
        </div>
        <div className="block sm:hidden">
          <Logo
            markSize={24}
            showWordmark={false}
            layoutId="nfa-logo-mark-mobile"
          />
        </div>
      </div>

      {/* Center: tasks | agenda toggle */}
      <div className="pointer-events-auto absolute left-1/2 -translate-x-1/2">
        <ViewToggle />
      </div>

      {/* Right: sync dot + settings */}
      <div className="flex items-center gap-3">
        <SyncDot mode="global" />
        <SettingsMenu />
      </div>
    </motion.header>
  );
}
