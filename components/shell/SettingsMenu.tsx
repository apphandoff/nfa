'use client';

import { useRef } from 'react';
import { useRouter } from 'next/navigation';
import { motion, useReducedMotion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { IconButton } from '@/components/ui/IconButton';
import { Popover } from '@/components/ui/Popover';
import { icons } from '@/lib/icons';
import { pickTransition, spring } from '@/lib/motion';
import { useSettingsStore } from '@/lib/store/settings';
import { useUiStore } from '@/lib/store/ui';
import type { ThemePref } from '@/lib/types';

const THEME_OPTIONS: ReadonlyArray<{
  id: ThemePref;
  label: string;
  icon: typeof icons.auto;
}> = [
  { id: 'auto', label: 'auto', icon: icons.auto },
  { id: 'space', label: 'space', icon: icons.moon },
  { id: 'paper', label: 'paper', icon: icons.sun },
];

export function SettingsMenu() {
  const router = useRouter();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const open = useUiStore((s) => s.settingsOpen);
  const setOpen = useUiStore((s) => s.setSettingsOpen);
  const previewMode = useUiStore((s) => s.previewMode);
  const theme = useSettingsStore((s) => s.settings.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const reduced = useReducedMotion();

  async function handleSignOut() {
    setOpen(false);
    if (previewMode) {
      router.replace('/login');
      return;
    }
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.replace('/login');
      router.refresh();
    }
  }

  return (
    <div className="relative">
      <IconButton
        ref={triggerRef}
        variant="glass"
        size="md"
        label="settings"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        <HugeiconsIcon
          icon={icons.settings}
          size={18}
          strokeWidth={1.5}
          color="currentColor"
        />
      </IconButton>

      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        origin="top right"
        ariaLabel="settings"
        className="absolute right-0 top-[calc(100%+8px)] w-[240px] p-2"
      >
        <div className="px-2 pb-1.5 pt-1">
          <span className="mono-label text-[var(--text-3)]">THEME</span>
        </div>

        <div
          role="radiogroup"
          aria-label="theme"
          className="relative grid grid-cols-3 rounded-full bg-[var(--row)] p-1"
        >
          {THEME_OPTIONS.map((opt) => {
            const selected = theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setTheme(opt.id)}
                className={`relative z-10 flex h-9 cursor-pointer items-center justify-center gap-1 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors duration-140 ${
                  selected
                    ? 'text-[var(--on-island)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
                }`}
              >
                {selected && (
                  <motion.span
                    layoutId="settings-theme-thumb"
                    transition={pickTransition(spring.snap, reduced)}
                    className="absolute inset-0 -z-10 rounded-full bg-[var(--island)]"
                  />
                )}
                <HugeiconsIcon
                  icon={opt.icon}
                  size={15}
                  strokeWidth={1.5}
                  color="currentColor"
                />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <div className="my-2 h-px bg-[var(--hairline)]" role="separator" />

        <button
          type="button"
          onClick={handleSignOut}
          className="flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-[14px] px-3 text-[14px] leading-5 font-[450] text-[var(--text-2)] transition-colors duration-140 hover:bg-[var(--row-hover)] hover:text-[var(--text-1)]"
        >
          <HugeiconsIcon
            icon={icons.logout}
            size={18}
            strokeWidth={1.5}
            color="currentColor"
          />
          <span>sign out</span>
        </button>
      </Popover>
    </div>
  );
}
