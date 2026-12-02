'use client';

import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useUiStore } from '@/lib/store/ui';
import { ease, t } from '@/lib/motion';
import { syncAllFromCloud } from '@/lib/sync/cloud-sync';

interface SyncDotProps {
  mode?: 'global' | 'agenda';
}

export function SyncDot({ mode = 'global' }: SyncDotProps) {
  const syncStatus = useUiStore((s) => s.syncStatus);
  const canvasSaveState = useUiStore((s) => s.canvasSaveState);
  const view = useUiStore((s) => s.view);
  const previewMode = useUiStore((s) => s.previewMode);
  const reduced = useReducedMotion();

  const isAgendaMode = mode === 'agenda' || view === 'agenda';
  const isOffline = syncStatus === 'offline' || canvasSaveState === 'offline';
  const isPending =
    !isOffline &&
    (syncStatus === 'pending' || (isAgendaMode && canvasSaveState === 'saving'));
  const showSaved =
    !isOffline && !isPending && isAgendaMode && canvasSaveState === 'saved';

  const label = isOffline
    ? 'offline'
    : isPending && isAgendaMode
      ? 'saving…'
      : showSaved
        ? 'saved'
        : null;

  const ariaStatus = isOffline
    ? 'offline — changes are kept locally and sent later'
    : isPending
      ? 'syncing changes'
      : 'cached locally — click to sync with cloud';

  return (
    <button
      type="button"
      onClick={() => {
        if (!previewMode) void syncAllFromCloud({ fresh: true, silent: false });
      }}
      title={ariaStatus}
      className="flex cursor-pointer items-center gap-2 rounded-full px-1.5 py-1 select-none transition-opacity duration-140 hover:opacity-100"
      role="status"
      aria-label={ariaStatus}
    >
      <AnimatePresence mode="wait">
        {label && (
          <motion.span
            key={label}
            initial={{ opacity: 0, x: reduced ? 0 : 4 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: reduced ? 0 : 4 }}
            transition={{ duration: t.fade, ease: ease.out }}
            className="mono-hint text-[var(--text-3)] whitespace-nowrap"
          >
            {label}
          </motion.span>
        )}
      </AnimatePresence>
      <span
        aria-hidden="true"
        className={`block h-1.5 w-1.5 rounded-full transition-colors duration-200 ${
          isPending
            ? 'sync-dot-pulse bg-[var(--accent)]'
            : 'bg-[var(--text-3)]'
        }`}
      />
    </button>
  );
}
