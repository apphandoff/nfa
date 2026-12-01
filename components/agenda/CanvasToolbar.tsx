'use client';

import { useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { AnimatePresence, motion } from 'motion/react';
import { icons, type IconName } from '@/lib/icons';
import { spring } from '@/lib/motion';
import { useCanvasStore, type CanvasTool } from '@/lib/canvas/store';
import type { TLGeoVariant, TLShapeRecord } from '@/lib/canvas/tldraw-types';
import { useUiStore } from '@/lib/store/ui';

interface PrimaryToolDef {
  id: CanvasTool;
  label: string;
  shortcut: string;
  icon: IconName;
}

const PRIMARY_TOOLS: PrimaryToolDef[] = [
  { id: 'select', label: 'Select', shortcut: 'V', icon: 'cursor' },
  { id: 'hand', label: 'Hand', shortcut: 'H', icon: 'hand' },
  { id: 'draw', label: 'Draw', shortcut: 'D', icon: 'pen' },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: 'eraser' },
  { id: 'arrow', label: 'Arrow', shortcut: 'A', icon: 'arrowTool' },
  { id: 'text', label: 'Text', shortcut: 'T', icon: 'text' },
  { id: 'note', label: 'Note', shortcut: 'N', icon: 'note' },
  { id: 'image', label: 'Image', shortcut: 'I', icon: 'image' },
  { id: 'geo', label: 'Shape', shortcut: 'R', icon: 'rectangle' },
];

const EXTRA_SHAPES: Array<{
  kind: 'geo' | 'line' | 'frame';
  geo?: TLGeoVariant;
  label: string;
  shortcut?: string;
  icon: IconName;
}> = [
  { kind: 'geo', geo: 'rectangle', label: 'Rectangle', shortcut: 'R', icon: 'rectangle' },
  { kind: 'geo', geo: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: 'ellipse' },
  { kind: 'geo', geo: 'triangle', label: 'Triangle', icon: 'triangle' },
  { kind: 'geo', geo: 'diamond', label: 'Diamond', icon: 'diamond' },
  { kind: 'geo', geo: 'hexagon', label: 'Hexagon', icon: 'hexagon' },
  { kind: 'geo', geo: 'star', label: 'Star', icon: 'star' },
  { kind: 'geo', geo: 'cloud', label: 'Cloud', icon: 'cloud' },
  { kind: 'geo', geo: 'heart', label: 'Heart', icon: 'heart' },
  { kind: 'geo', geo: 'x-box', label: 'X-Box', icon: 'xBox' },
  { kind: 'geo', geo: 'check-box', label: 'Check-Box', icon: 'checkBox' },
  { kind: 'geo', geo: 'arrow-right', label: 'Arrow Right', icon: 'arrowRight' },
  { kind: 'geo', geo: 'arrow-left', label: 'Arrow Left', icon: 'arrowLeft' },
  { kind: 'geo', geo: 'arrow-up', label: 'Arrow Up', icon: 'arrowUp' },
  { kind: 'geo', geo: 'arrow-down', label: 'Arrow Down', icon: 'arrowDown' },
  { kind: 'line', label: 'Line', shortcut: 'L', icon: 'line' },
  { kind: 'frame', label: 'Frame', shortcut: 'F', icon: 'frame' },
];

interface CanvasToolbarProps {
  onPickImageFile: (file: File) => void;
  viewportSize: { w: number; h: number };
}

export function CanvasToolbar({ onPickImageFile, viewportSize }: CanvasToolbarProps) {
  const tool = useCanvasStore((s) => s.tool);
  const styleGeo = useCanvasStore((s) => s.style.geo);
  const camera = useCanvasStore((s) => s.camera);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const records = useCanvasStore((s) => s.records);
  const historyPast = useCanvasStore((s) => s.historyPast);
  const historyFuture = useCanvasStore((s) => s.historyFuture);
  const gridVisible = useCanvasStore((s) => s.gridVisible);
  const snapEnabled = useCanvasStore((s) => s.snapEnabled);

  const setTool = useCanvasStore((s) => s.setTool);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);
  const duplicateSelected = useCanvasStore((s) => s.duplicateSelected);
  const groupSelected = useCanvasStore((s) => s.groupSelected);
  const ungroupSelected = useCanvasStore((s) => s.ungroupSelected);
  const toggleLockSelected = useCanvasStore((s) => s.toggleLockSelected);
  const bringForward = useCanvasStore((s) => s.bringForward);
  const sendBackward = useCanvasStore((s) => s.sendBackward);
  const zoomIn = useCanvasStore((s) => s.zoomIn);
  const zoomOut = useCanvasStore((s) => s.zoomOut);
  const zoomReset = useCanvasStore((s) => s.zoomReset);
  const zoomToFit = useCanvasStore((s) => s.zoomToFit);
  const setGridVisible = useCanvasStore((s) => s.setGridVisible);
  const setSnapEnabled = useCanvasStore((s) => s.setSnapEnabled);

  const openCapture = useUiStore((s) => s.openCapture);

  const [hovered, setHovered] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const hoverTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const scheduleTooltip = (id: string) => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => setHovered(id), 350);
  };

  const clearTooltip = () => {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    setHovered(null);
  };

  const hasSelection = selectedIds.length > 0;
  const canGroup = selectedIds.length >= 2;
  const hasGroupSelected = selectedIds.some((id) => {
    const r = records[id];
    return r && r.typeName === 'shape' && (r as TLShapeRecord).type === 'group';
  });
  const isAnyLocked = selectedIds.some((id) => {
    const r = records[id];
    return r && r.typeName === 'shape' && (r as TLShapeRecord).isLocked;
  });

  const center = { x: viewportSize.w / 2, y: viewportSize.h / 2 };

  const handleSelectTool = (id: CanvasTool) => {
    setMoreOpen(false);
    if (id === 'image') {
      fileInputRef.current?.click();
      return;
    }
    setTool(id);
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPickImageFile(file);
          e.target.value = '';
        }}
      />

      {/* Bottom-left Zoom & Grid/Snap Pill (offset cleanly right of desktop sidebar) */}
      <div
        className="pointer-events-auto absolute bottom-5 left-3 z-20 hidden items-center gap-0.5 rounded-full px-1.5 py-1 sm:flex glass-strong"
        style={{
          left: 'var(--nfa-sidebar-offset, 260px)',
          transition: 'left 260ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        data-testid="canvas-zoom-bar"
      >
        <button
          type="button"
          onClick={() => zoomOut(center)}
          aria-label="Zoom out"
          className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)]"
        >
          <HugeiconsIcon icon={icons.minus} size={13} strokeWidth={1.7} />
        </button>
        <button
          type="button"
          onClick={() => zoomReset(center)}
          aria-label="Reset zoom to 100%"
          className="flex h-7 min-w-[44px] items-center justify-center rounded-full px-1.5 font-mono text-[11px] text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)]"
        >
          {Math.round(camera.z * 100)}%
        </button>
        <button
          type="button"
          onClick={() => zoomIn(center)}
          aria-label="Zoom in"
          className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)]"
        >
          <HugeiconsIcon icon={icons.add} size={13} strokeWidth={1.7} />
        </button>
        <span className="mx-0.5 h-3.5 w-px bg-[var(--hairline)]" aria-hidden="true" />
        <button
          type="button"
          onClick={() => zoomToFit(viewportSize.w, viewportSize.h)}
          aria-label="Zoom to fit"
          className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)]"
        >
          <HugeiconsIcon icon={icons.fit} size={13} strokeWidth={1.6} />
        </button>
        <button
          type="button"
          onClick={() => setGridVisible(!gridVisible)}
          aria-pressed={gridVisible}
          aria-label="Toggle grid"
          className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
            gridVisible
              ? 'bg-[var(--row-hover)] text-[var(--text-1)]'
              : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
          }`}
        >
          <HugeiconsIcon icon={icons.grid} size={13} strokeWidth={1.6} />
        </button>
        <button
          type="button"
          onClick={() => setSnapEnabled(!snapEnabled)}
          aria-pressed={snapEnabled}
          aria-label="Toggle snap"
          className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
            snapEnabled
              ? 'bg-[var(--row-hover)] text-[var(--text-1)]'
              : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
          }`}
        >
          <HugeiconsIcon icon={icons.magnet} size={13} strokeWidth={1.6} />
        </button>
      </div>

      {/* Bottom-center stacked Quick Actions mini-pill + Main Toolbar pill */}
      <div
        className="pointer-events-auto absolute bottom-5 left-1/2 z-20 flex max-w-[calc(100%-24px)] -translate-x-1/2 flex-col items-center gap-2"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {/* Expandable Extra Shapes / Line / Frame Popover */}
        <AnimatePresence>
          {moreOpen && (
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.96 }}
              transition={spring.snap}
              className="glass-strong grid grid-cols-4 gap-1 rounded-[16px] p-2"
              role="menu"
              aria-label="More shapes and tools"
            >
              {EXTRA_SHAPES.map((item) => {
                const isActive =
                  item.kind === 'geo'
                    ? tool === 'geo' && styleGeo === item.geo
                    : tool === item.kind;
                return (
                  <button
                    key={`${item.kind}-${item.geo ?? ''}`}
                    type="button"
                    role="menuitem"
                    aria-label={item.label}
                    onClick={() => {
                      if (item.kind === 'geo' && item.geo) {
                        setTool('geo', item.geo);
                      } else {
                        setTool(item.kind);
                      }
                      setMoreOpen(false);
                    }}
                    className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                      isActive
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
                    }`}
                    title={item.shortcut ? `${item.label} (${item.shortcut})` : item.label}
                  >
                    <HugeiconsIcon icon={icons[item.icon]} size={16} strokeWidth={1.6} />
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Quick Actions Mini-Pill (matches reference image directly above main toolbar) */}
        <div
          className="glass flex items-center gap-0.5 rounded-full px-1.5 py-1"
          data-testid="canvas-quick-actions"
        >
          <button
            type="button"
            onClick={undo}
            disabled={historyPast.length === 0}
            aria-label="Undo"
            title="Undo (⌘Z)"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)] disabled:opacity-35"
          >
            <HugeiconsIcon icon={icons.undo} size={14} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={historyFuture.length === 0}
            aria-label="Redo"
            title="Redo (⇧⌘Z)"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)] disabled:opacity-35"
          >
            <HugeiconsIcon icon={icons.redo} size={14} strokeWidth={1.6} />
          </button>
          <span className="mx-0.5 h-3.5 w-px bg-[var(--hairline)]" aria-hidden="true" />
          <button
            type="button"
            onClick={deleteSelected}
            disabled={!hasSelection}
            aria-label="Delete selected"
            title="Delete (⌫)"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)] disabled:opacity-35"
          >
            <HugeiconsIcon icon={icons.delete} size={14} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={duplicateSelected}
            disabled={!hasSelection}
            aria-label="Duplicate selected"
            title="Duplicate (⌘D)"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)] disabled:opacity-35"
          >
            <HugeiconsIcon icon={icons.duplicate} size={14} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={hasGroupSelected ? ungroupSelected : groupSelected}
            disabled={!canGroup && !hasGroupSelected}
            aria-label={hasGroupSelected ? 'Ungroup selected' : 'Group selected'}
            title={hasGroupSelected ? 'Ungroup (⇧⌘G)' : 'Group (⌘G)'}
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)] disabled:opacity-35"
          >
            <HugeiconsIcon
              icon={hasGroupSelected ? icons.ungroup : icons.group}
              size={14}
              strokeWidth={1.6}
            />
          </button>
          <button
            type="button"
            onClick={toggleLockSelected}
            disabled={!hasSelection}
            aria-label={isAnyLocked ? 'Unlock selected' : 'Lock selected'}
            title={isAnyLocked ? 'Unlock' : 'Lock'}
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors disabled:opacity-35 ${
              isAnyLocked
                ? 'bg-[var(--row-hover)] text-[var(--text-1)]'
                : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
            }`}
          >
            <HugeiconsIcon
              icon={isAnyLocked ? icons.lock : icons.unlock}
              size={14}
              strokeWidth={1.6}
            />
          </button>
          <button
            type="button"
            onClick={bringForward}
            disabled={!hasSelection}
            aria-label="Bring forward"
            title="Bring forward"
            className="hidden h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)] disabled:opacity-35 sm:flex"
          >
            <HugeiconsIcon icon={icons.arrowUp} size={14} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={sendBackward}
            disabled={!hasSelection}
            aria-label="Send backward"
            title="Send backward"
            className="hidden h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)] disabled:opacity-35 sm:flex"
          >
            <HugeiconsIcon icon={icons.arrowDown} size={14} strokeWidth={1.6} />
          </button>
        </div>

        {/* Main Floating Tool Pill */}
        <div
          className="glass-strong flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full px-1.5 py-1.5"
          role="toolbar"
          aria-label="Canvas tools"
          data-testid="canvas-toolbar"
        >
          {PRIMARY_TOOLS.map((item) => {
            const isActive = tool === item.id;
            return (
              <div
                key={item.id}
                className="relative flex items-center"
                onMouseEnter={() => scheduleTooltip(item.id)}
                onMouseLeave={clearTooltip}
              >
                <button
                  type="button"
                  onClick={() => handleSelectTool(item.id)}
                  aria-label={`${item.label} (${item.shortcut})`}
                  aria-pressed={isActive}
                  className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                    isActive
                      ? 'text-[var(--on-island)]'
                      : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="canvas-tool-thumb"
                      transition={spring.snap}
                      className="absolute inset-0 rounded-full bg-[var(--island)] shadow-sm"
                    />
                  )}
                  <span className="relative z-10 flex items-center justify-center">
                    <HugeiconsIcon icon={icons[item.icon]} size={17} strokeWidth={1.65} />
                  </span>
                </button>

                {hovered === item.id && (
                  <div
                    role="tooltip"
                    className="glass-strong pointer-events-none absolute bottom-[calc(100%+10px)] left-1/2 z-40 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] text-[var(--text-1)]"
                  >
                    <span>{item.label}</span>
                    <span className="font-mono text-[10px] text-[var(--text-2)]">
                      {item.shortcut}
                    </span>
                  </div>
                )}
              </div>
            );
          })}

          {/* Expandable Chevron for Extra Shapes / Line / Frame */}
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-label="More shapes and tools"
            aria-expanded={moreOpen}
            className={`flex h-9 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
              moreOpen || tool === 'line' || tool === 'frame'
                ? 'bg-[var(--row-hover)] text-[var(--text-1)]'
                : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
            }`}
          >
            <HugeiconsIcon
              icon={moreOpen ? icons.arrowDown : icons.arrowUp}
              size={14}
              strokeWidth={1.7}
            />
          </button>

          {/* Hairline divider + Capture task trigger */}
          <div className="mx-1 h-5 w-px shrink-0 bg-[var(--hairline)]" aria-hidden="true" />
          <div
            className="relative flex items-center"
            onMouseEnter={() => scheduleTooltip('capture')}
            onMouseLeave={clearTooltip}
          >
            <button
              type="button"
              onClick={() => openCapture()}
              aria-label="Add task (⌘K)"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--row)] hover:text-[var(--text-1)] active:scale-95"
            >
              <HugeiconsIcon icon={icons.add} size={17} strokeWidth={1.7} />
            </button>
            {hovered === 'capture' && (
              <div
                role="tooltip"
                className="glass-strong pointer-events-none absolute bottom-[calc(100%+10px)] left-1/2 z-40 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] text-[var(--text-1)]"
              >
                <span>add task</span>
                <span className="font-mono text-[10px] text-[var(--text-2)]">⌘K</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
