'use client';

import { DotmTriangle1 } from '@/components/ui/dotm-triangle-1';
import { DotmTriangle11 } from '@/components/ui/dotm-triangle-11';
import { useUiStore } from '@/lib/store/ui';
import type { TaskMode } from '@/lib/types';

interface TaskModeLoaderProps {
  mode: TaskMode;
  variant?: 'hero' | 'row' | 'chip';
  className?: string;
}

/**
 * Renders the requested @dotmatrix triangle loaders in front of open tasks:
 * - working  -> @dotmatrix/dotm-triangle-1
 * - thinking -> @dotmatrix/dotm-triangle-11
 */
export function TaskModeLoader({
  mode,
  variant = 'row',
  className = '',
}: TaskModeLoaderProps) {
  const isTasksView = useUiStore((s) => s.view === 'tasks');

  const dims =
    variant === 'hero'
      ? { size: 26, dotSize: 3, cellPadding: 0.9 }
      : variant === 'chip'
        ? { size: 16, dotSize: 1.9, cellPadding: 0.5 }
        : { size: 20, dotSize: 2.3, cellPadding: 0.7 };

  const loaderColor = variant === 'hero' ? 'var(--blue-600)' : 'var(--accent)';
  const baseOpacity = variant === 'hero' ? 0.24 : 0.14;
  const midOpacity = variant === 'hero' ? 0.56 : 0.44;
  const peakOpacity = 1;

  if (mode === 'working') {
    return (
      <span
        data-testid="task-mode-loader-working"
        className={`inline-flex shrink-0 items-center justify-center ${className}`}
      >
        <DotmTriangle1
          size={dims.size}
          dotSize={dims.dotSize}
          cellPadding={dims.cellPadding}
          color={loaderColor}
          opacityBase={baseOpacity}
          opacityMid={midOpacity}
          opacityPeak={peakOpacity}
          ariaLabel="working"
          speed={4.5}
          animated={isTasksView}
        />
      </span>
    );
  }

  return (
    <span
      data-testid="task-mode-loader-thinking"
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
    >
      <DotmTriangle11
        size={dims.size}
        dotSize={dims.dotSize}
        cellPadding={dims.cellPadding}
        color={loaderColor}
        opacityBase={baseOpacity}
        opacityMid={midOpacity}
        opacityPeak={peakOpacity}
        ariaLabel="thinking"
        speed={1.75}
        animated={isTasksView}
      />
    </span>
  );
}
