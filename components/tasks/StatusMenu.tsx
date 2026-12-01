'use client';

import { useEffect } from 'react';
import { StatusGlyph } from '@/components/tasks/StatusGlyph';
import { TaskModeLoader } from '@/components/tasks/TaskModeLoader';
import { Kbd } from '@/components/ui/Kbd';
import { Popover } from '@/components/ui/Popover';
import { TASK_STATUS_ORDER, type TaskMode, type TaskStatus } from '@/lib/types';

interface StatusMenuProps {
  open: boolean;
  currentStatus: TaskStatus;
  onSelect: (status: TaskStatus) => void;
  currentMode?: TaskMode | null;
  onSelectMode?: (mode: TaskMode | null) => void;
  onClose: () => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
  align?: 'left' | 'right';
}

export function StatusMenu({
  open,
  currentStatus,
  onSelect,
  currentMode = null,
  onSelectMode,
  onClose,
  anchorRef,
  align = 'right',
}: StatusMenuProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '1') {
        e.preventDefault();
        onSelect('now');
        onClose();
      } else if (e.key === '2') {
        e.preventDefault();
        onSelect('next');
        onClose();
      } else if (e.key === '3') {
        e.preventDefault();
        onSelect('later');
        onClose();
      } else if (e.key === '4') {
        e.preventDefault();
        onSelect('waiting');
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onSelect, onClose]);

  return (
    <Popover
      open={open}
      onClose={onClose}
      anchorRef={anchorRef}
      origin={align === 'left' ? 'top left' : 'top right'}
      ariaLabel="change task status"
      className={`absolute top-[calc(100%+6px)] w-[196px] p-1.5 ${
        align === 'left' ? 'left-0' : 'right-0'
      }`}
    >
      <div role="menu" className="flex flex-col gap-0.5">
        {TASK_STATUS_ORDER.map((status, index) => {
          const active = status === currentStatus;
          return (
            <button
              key={status}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              onClick={() => {
                onSelect(status);
                onClose();
              }}
              className={`flex h-10 w-full cursor-pointer items-center justify-between rounded-[14px] px-2.5 text-[14px] leading-5 transition-colors duration-140 ${
                active
                  ? 'bg-[var(--row-active)] text-[var(--text-1)]'
                  : 'text-[var(--text-2)] hover:bg-[var(--row-hover)] hover:text-[var(--text-1)]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <StatusGlyph status={status} animateChange={false} />
                <span className="font-[450]">{status}</span>
              </span>
              <Kbd>{index + 1}</Kbd>
            </button>
          );
        })}

        {onSelectMode && (
          <>
            <div className="my-1 h-px bg-[var(--hairline)]" role="separator" />
            {(['working', 'thinking'] as const).map((m) => {
              const active = currentMode === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={active}
                  onClick={() => {
                    onSelectMode(active ? null : m);
                    onClose();
                  }}
                  className={`flex h-9 w-full cursor-pointer items-center justify-between rounded-[12px] px-2.5 text-[13px] leading-5 transition-colors duration-140 ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--text-1)]'
                      : 'text-[var(--text-2)] hover:bg-[var(--row-hover)] hover:text-[var(--text-1)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <TaskModeLoader mode={m} variant="chip" />
                    <span className="font-[450]">{m}</span>
                  </span>
                  {active && (
                    <span className="mono-hint text-[var(--accent)]">on</span>
                  )}
                </button>
              );
            })}
          </>
        )}
      </div>
    </Popover>
  );
}
