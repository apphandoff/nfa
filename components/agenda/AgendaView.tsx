'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { CanvasSidebar } from '@/components/agenda/CanvasSidebar';
import { SyncDot } from '@/components/shell/SyncDot';
import { useSettingsStore } from '@/lib/store/settings';
import { useUiStore } from '@/lib/store/ui';

const loadCanvasAdapter = () => import('@/components/agenda/CanvasAdapter');

const CanvasAdapter = dynamic(loadCanvasAdapter, {
  ssr: false,
  loading: () => (
    <div className="relative h-full w-full bg-[var(--window)]" />
  ),
});

export function AgendaView() {
  const view = useUiStore((s) => s.view);
  const sidebarCollapsed = useSettingsStore((s) => s.settings.sidebarCollapsed);
  const [hasOpenedAgenda, setHasOpenedAgenda] = useState(view === 'agenda');
  const shouldMountEditor = view === 'agenda' || hasOpenedAgenda;

  useEffect(() => {
    if (hasOpenedAgenda) return;
    return useUiStore.subscribe((state) => {
      if (state.view === 'agenda') {
        setHasOpenedAgenda(true);
      }
    });
  }, [hasOpenedAgenda]);

  // Prefetch the canvas JS chunk on idle without firing board API egress while on Tasks
  useEffect(() => {
    if (shouldMountEditor) return;

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(
        () => {
          void loadCanvasAdapter();
        },
        { timeout: 1500 }
      );
      return () => win.cancelIdleCallback?.(id);
    }

    const timer = window.setTimeout(() => {
      void loadCanvasAdapter();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [shouldMountEditor]);

  const sidebarOffset = sidebarCollapsed ? '84px' : '260px';

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[var(--window)]"
      style={{ ['--nfa-sidebar-offset' as string]: sidebarOffset }}
    >
      {/* Canvas surface always laid out at full agenda size */}
      <div className="absolute inset-0">
        {shouldMountEditor ? (
          <CanvasAdapter />
        ) : (
          <div className="h-full w-full bg-[var(--window)]" />
        )}
      </div>

      {/* Left sidebar / mobile canvas sheet */}
      <CanvasSidebar />

      {/* Top-right save dot inside agenda window (spec B11-3) */}
      <div className="pointer-events-none absolute right-5 top-3.5 z-20">
        <SyncDot mode="agenda" />
      </div>
    </div>
  );
}
