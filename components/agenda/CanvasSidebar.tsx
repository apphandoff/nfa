'use client';

import { useEffect, useRef, useState } from 'react';
import {
  closestCenter,
  DndContext,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Popover } from '@/components/ui/Popover';
import { icons } from '@/lib/icons';
import { ease, pickTransition, spring, t } from '@/lib/motion';
import { useCanvasesStore } from '@/lib/store/canvases';
import { useSettingsStore } from '@/lib/store/settings';
import { useUiStore } from '@/lib/store/ui';
import type { CanvasMeta } from '@/lib/types';

interface CanvasRowProps {
  canvas: CanvasMeta;
  active: boolean;
  collapsed: boolean;
  onSelect: () => void;
  onPrefetch: () => void;
}

function CanvasRenameInput({
  initialName,
  onCommit,
  onCancel,
}: {
  initialName: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initialName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <motion.div
      key="rename-input"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      className="relative flex w-full items-center"
    >
      <input
        ref={inputRef}
        type="text"
        aria-label="canvas name"
        value={draft}
        onPointerDown={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => onCommit(draft)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            onCommit(draft);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
        className="w-full bg-transparent text-[14px] leading-5 font-[450] text-[var(--text-1)] focus:outline-none focus-visible:outline-none"
      />
      <span
        aria-hidden="true"
        className="absolute bottom-0 left-0 right-0 h-px bg-[var(--accent)]"
      />
    </motion.div>
  );
}

function CanvasSidebarRow({
  canvas,
  active,
  collapsed,
  onSelect,
  onPrefetch,
}: CanvasRowProps) {
  const renamingCanvasId = useCanvasesStore((s) => s.renamingCanvasId);
  const setRenamingCanvasId = useCanvasesStore((s) => s.setRenamingCanvasId);
  const renameCanvas = useCanvasesStore((s) => s.renameCanvas);
  const duplicateCanvas = useCanvasesStore((s) => s.duplicateCanvas);
  const deleteCanvas = useCanvasesStore((s) => s.deleteCanvas);
  const reduced = useReducedMotion();

  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const isRenaming = renamingCanvasId === canvas.id;

  const {
    setNodeRef,
    attributes,
    listeners,
    transform,
    transition,
  } = useSortable({
    id: canvas.id,
    disabled: isRenaming || confirmingDelete || collapsed,
  });

  const dragProps =
    !isRenaming && !confirmingDelete && !collapsed
      ? { ...attributes, ...listeners }
      : {};

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <motion.div
      ref={setNodeRef}
      style={style}
      initial={reduced ? false : { opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 44 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
      transition={pickTransition(spring.soft, reduced)}
      onPointerEnter={onPrefetch}
      className="relative mb-1"
    >
      <div
        {...dragProps}
        className={`group relative flex h-11 items-center rounded-[14px] transition-colors duration-140 ${
          collapsed ? 'justify-center px-0' : 'px-2.5'
        } ${
          active
            ? 'text-[var(--text-1)]'
            : 'text-[var(--text-2)] hover:text-[var(--text-1)]'
        }`}
      >
        {active && (
          <motion.span
            layoutId="active-canvas-pill"
            transition={pickTransition(spring.morph, reduced)}
            aria-hidden="true"
            className="absolute inset-0 -z-10 rounded-[14px] border border-[var(--glass-edge)] bg-[var(--row-active)]"
          />
        )}

        <AnimatePresence mode="wait" initial={false}>
          {confirmingDelete && !collapsed ? (
            <motion.div
              key="confirm-delete"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: ease.out }}
              className="flex w-full items-center justify-between px-1 text-[13px]"
            >
              <span className="mono-hint text-[var(--text-2)]">delete?</span>
              <span className="flex items-center gap-2 mono-hint">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingDelete(false);
                    deleteCanvas(canvas.id);
                  }}
                  className="cursor-pointer text-[var(--text-1)] underline underline-offset-4 hover:opacity-80"
                >
                  yes
                </button>
                <span aria-hidden="true" className="text-[var(--text-3)]">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  className="cursor-pointer text-[var(--text-3)] hover:text-[var(--text-1)]"
                >
                  no
                </button>
              </span>
            </motion.div>
          ) : isRenaming && !collapsed ? (
            <CanvasRenameInput
              key={`rename-${canvas.id}`}
              initialName={canvas.name}
              onCommit={(value) => renameCanvas(canvas.id, value)}
              onCancel={() => setRenamingCanvasId(null)}
            />
          ) : (
            <motion.div
              key="normal-row"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              className="flex w-full min-w-0 items-center gap-2"
            >
              <button
                type="button"
                aria-label={canvas.name}
                aria-current={active ? 'page' : undefined}
                onClick={onSelect}
                onDoubleClick={() => {
                  if (!collapsed) setRenamingCanvasId(canvas.id);
                }}
                className={`flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left ${
                  collapsed ? 'justify-center' : ''
                }`}
              >
                <span className="shrink-0 opacity-80">
                  <HugeiconsIcon
                    icon={icons.agenda}
                    size={16}
                    strokeWidth={1.5}
                    color="currentColor"
                  />
                </span>
                {!collapsed && (
                  <span className="truncate text-[14px] leading-5 font-[450]">
                    {canvas.name}
                  </span>
                )}
              </button>

              {!collapsed && (
                <div className="relative">
                  <button
                    ref={menuBtnRef}
                    type="button"
                    aria-label={`options for ${canvas.name}`}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen((v) => !v);
                    }}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--text-3)] opacity-0 transition-opacity duration-140 hover:bg-[var(--row-hover)] hover:text-[var(--text-1)] group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <HugeiconsIcon
                      icon={icons.more}
                      size={16}
                      strokeWidth={1.5}
                      color="currentColor"
                    />
                  </button>

                  <Popover
                    open={menuOpen}
                    onClose={() => setMenuOpen(false)}
                    anchorRef={menuBtnRef}
                    origin="top right"
                    ariaLabel={`canvas options for ${canvas.name}`}
                    className="absolute right-0 top-[calc(100%+4px)] w-[148px] p-1.5"
                  >
                    <div role="menu" className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setRenamingCanvasId(canvas.id);
                        }}
                        className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-[12px] px-2.5 text-[14px] text-[var(--text-2)] transition-colors duration-140 hover:bg-[var(--row-hover)] hover:text-[var(--text-1)]"
                      >
                        <HugeiconsIcon
                          icon={icons.edit}
                          size={15}
                          strokeWidth={1.5}
                          color="currentColor"
                        />
                        <span>rename</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          void duplicateCanvas(canvas.id);
                        }}
                        className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-[12px] px-2.5 text-[14px] text-[var(--text-2)] transition-colors duration-140 hover:bg-[var(--row-hover)] hover:text-[var(--text-1)]"
                      >
                        <HugeiconsIcon
                          icon={icons.duplicate}
                          size={15}
                          strokeWidth={1.5}
                          color="currentColor"
                        />
                        <span>duplicate</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setConfirmingDelete(true);
                        }}
                        className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-[12px] px-2.5 text-[14px] text-[var(--text-2)] transition-colors duration-140 hover:bg-[var(--row-hover)] hover:text-[var(--text-1)]"
                      >
                        <HugeiconsIcon
                          icon={icons.delete}
                          size={15}
                          strokeWidth={1.5}
                          color="currentColor"
                        />
                        <span>delete</span>
                      </button>
                    </div>
                  </Popover>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

export function CanvasSidebar() {
  const canvases = useCanvasesStore((s) => s.canvases);
  const activeCanvasId = useCanvasesStore((s) => s.activeCanvasId);
  const setActiveCanvas = useCanvasesStore((s) => s.setActiveCanvas);
  const createCanvas = useCanvasesStore((s) => s.createCanvas);
  const reorderCanvas = useCanvasesStore((s) => s.reorderCanvas);
  const prefetchSnapshot = useCanvasesStore((s) => s.prefetchSnapshot);

  const collapsed = useSettingsStore((s) => s.settings.sidebarCollapsed);
  const setSidebarCollapsed = useSettingsStore((s) => s.setSidebarCollapsed);
  const view = useUiStore((s) => s.view);
  const mobileOpen = useUiStore((s) => s.mobileSidebarOpen);
  const setMobileOpen = useUiStore((s) => s.setMobileSidebarOpen);
  const reduced = useReducedMotion();

  const activeCanvas = canvases.find((c) => c.id === activeCanvasId) ?? canvases[0];

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } })
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const targetIdx = canvases.findIndex((c) => c.id === over.id);
    if (targetIdx >= 0) {
      reorderCanvas(String(active.id), targetIdx);
    }
  }

  const listBody = (isCollapsed: boolean, closeAfterSelect: boolean) => (
    <>
      <div
        className={`flex items-center pb-2 ${
          isCollapsed ? 'flex-col gap-2' : 'justify-between px-1'
        }`}
      >
        {!isCollapsed && (
          <span className="mono-label px-1.5 text-[var(--text-3)]">
            CANVASES
          </span>
        )}
        <div className={`flex items-center gap-1 ${isCollapsed ? 'flex-col' : ''}`}>
          <button
            type="button"
            aria-label="new canvas"
            onClick={() => {
              if (isCollapsed) setSidebarCollapsed(false);
              createCanvas('untitled', true);
            }}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--text-2)] transition-colors duration-140 hover:bg-[var(--row-hover)] hover:text-[var(--text-1)]"
          >
            <HugeiconsIcon
              icon={icons.add}
              size={18}
              strokeWidth={1.5}
              color="currentColor"
            />
          </button>
          {!closeAfterSelect && (
            <button
              type="button"
              aria-label={isCollapsed ? 'expand sidebar' : 'collapse sidebar'}
              aria-expanded={!isCollapsed}
              onClick={() => setSidebarCollapsed(!isCollapsed)}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--text-2)] transition-colors duration-140 hover:bg-[var(--row-hover)] hover:text-[var(--text-1)]"
            >
              <HugeiconsIcon
                icon={icons.sidebar}
                size={18}
                strokeWidth={1.5}
                color="currentColor"
              />
            </button>
          )}
        </div>
      </div>

      <div className="nfa-scroll flex-1 overflow-y-auto pt-1">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={canvases.map((c) => c.id)}
            strategy={verticalListSortingStrategy}
          >
            <AnimatePresence initial={false}>
              {canvases.map((canvas) => (
                <CanvasSidebarRow
                  key={canvas.id}
                  canvas={canvas}
                  active={canvas.id === activeCanvasId}
                  collapsed={isCollapsed}
                  onPrefetch={() => void prefetchSnapshot(canvas.id)}
                  onSelect={() => {
                    setActiveCanvas(canvas.id);
                    if (closeAfterSelect) setMobileOpen(false);
                  }}
                />
              ))}
            </AnimatePresence>
          </SortableContext>
        </DndContext>
      </div>
    </>
  );

  return (
    <>
      {/* Desktop sidebar inside agenda window (12px inset, radius 28, width 232 / 56) */}
      <motion.aside
        aria-label="canvases"
        data-testid="canvas-sidebar"
        data-collapsed={collapsed ? 'true' : 'false'}
        initial={false}
        animate={{
          width: collapsed ? 56 : 232,
          x: view === 'agenda' ? 0 : reduced ? 0 : -16,
          opacity: view === 'agenda' ? 1 : 0,
        }}
        transition={pickTransition(spring.morph, reduced)}
        className="glass absolute bottom-3 left-3 top-3 z-20 hidden flex-col overflow-hidden rounded-[28px] p-2.5 sm:flex"
      >
        {listBody(collapsed, false)}
      </motion.aside>

      {/* Mobile trigger pill top-left inside agenda window (spec B8) */}
      <button
        type="button"
        aria-label={`open canvases list — current: ${activeCanvas?.name ?? 'this week'}`}
        onClick={() => setMobileOpen(true)}
        className="glass absolute left-3 top-3 z-20 flex h-10 max-w-[200px] cursor-pointer items-center gap-2 rounded-full px-3.5 text-[14px] font-medium text-[var(--text-1)] sm:hidden"
      >
        <span className="truncate">{activeCanvas?.name ?? 'this week'}</span>
        <span className="shrink-0 text-[var(--text-2)]">
          <HugeiconsIcon
            icon={icons.arrowDown}
            size={16}
            strokeWidth={1.5}
            color="currentColor"
          />
        </span>
      </button>

      {/* Mobile left sheet */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              key="mobile-sidebar-scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: t.fade }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 z-40 bg-black/40 sm:hidden"
            />
            <motion.aside
              key="mobile-sidebar-sheet"
              aria-label="canvases"
              initial={reduced ? { opacity: 0 } : { x: '-100%' }}
              animate={{ x: 0, opacity: 1 }}
              exit={reduced ? { opacity: 0 } : { x: '-100%' }}
              transition={pickTransition(spring.morph, reduced)}
              className="glass-strong fixed bottom-2 left-2 top-2 z-50 flex w-[min(300px,84vw)] flex-col rounded-[28px] p-3 sm:hidden"
              style={{
                paddingTop: 'max(14px, env(safe-area-inset-top))',
                paddingBottom: 'max(14px, env(safe-area-inset-bottom))',
              }}
            >
              {listBody(false, true)}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
