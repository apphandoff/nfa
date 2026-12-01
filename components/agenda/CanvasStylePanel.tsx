'use client';

import { useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { motion, AnimatePresence } from 'motion/react';
import { icons } from '@/lib/icons';
import { spring } from '@/lib/motion';
import { useCanvasStore } from '@/lib/canvas/store';
import {
  getColorSwatch,
  TLDRAW_ARROWHEADS,
  TLDRAW_DASHES,
  TLDRAW_FILLS,
  TLDRAW_FONTS,
  TLDRAW_SIZES,
  type TLAlignStyle,
  type TLArrowheadStyle,
  type TLColorStyle,
  type TLDashStyle,
  type TLFillStyle,
  type TLFontStyle,
  type TLGeoVariant,
  type TLShapeRecord,
  type TLSizeStyle,
} from '@/lib/canvas/tldraw-types';
import { useSettingsStore } from '@/lib/store/settings';

const PANEL_COLORS: TLColorStyle[] = [
  'black',
  'grey',
  'light-violet',
  'violet',
  'blue',
  'light-blue',
  'yellow',
  'orange',
  'green',
  'light-green',
  'light-red',
  'red',
];

const QUICK_GEO_VARIANTS: Array<{ id: TLGeoVariant; label: string; icon: keyof typeof icons }> = [
  { id: 'rectangle', label: 'Rectangle', icon: 'rectangle' },
  { id: 'ellipse', label: 'Ellipse', icon: 'ellipse' },
  { id: 'triangle', label: 'Triangle', icon: 'triangle' },
  { id: 'diamond', label: 'Diamond', icon: 'diamond' },
  { id: 'hexagon', label: 'Hexagon', icon: 'hexagon' },
  { id: 'star', label: 'Star', icon: 'star' },
  { id: 'cloud', label: 'Cloud', icon: 'cloud' },
  { id: 'heart', label: 'Heart', icon: 'heart' },
];

function FillGlyph({ fill }: { fill: TLFillStyle }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {fill === 'none' && (
        <rect
          x="2.5"
          y="2.5"
          width="11"
          height="11"
          rx="2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      )}
      {fill === 'semi' && (
        <rect
          x="2.5"
          y="2.5"
          width="11"
          height="11"
          rx="2"
          fill="currentColor"
          fillOpacity="0.22"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      )}
      {fill === 'solid' && (
        <rect
          x="2.5"
          y="2.5"
          width="11"
          height="11"
          rx="2"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      )}
      {fill === 'pattern' && (
        <>
          <rect
            x="2.5"
            y="2.5"
            width="11"
            height="11"
            rx="2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M4.5 11.5 L11.5 4.5 M4.5 7.5 L7.5 4.5 M8.5 11.5 L11.5 8.5"
            stroke="currentColor"
            strokeWidth="1.2"
          />
        </>
      )}
    </svg>
  );
}

function DashGlyph({ dash }: { dash: TLDashStyle }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {dash === 'draw' && (
        <circle
          cx="8"
          cy="8"
          r="5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        />
      )}
      {dash === 'solid' && (
        <circle
          cx="8"
          cy="8"
          r="5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.35"
        />
      )}
      {dash === 'dashed' && (
        <circle
          cx="8"
          cy="8"
          r="5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="3.2 2.2"
        />
      )}
      {dash === 'dotted' && (
        <circle
          cx="8"
          cy="8"
          r="5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeDasharray="0.5 3.1"
        />
      )}
    </svg>
  );
}

export function CanvasStylePanel() {
  const theme = useSettingsStore((s) => s.resolvedTheme);
  const style = useCanvasStore((s) => s.style);
  const tool = useCanvasStore((s) => s.tool);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const records = useCanvasStore((s) => s.records);
  const applyStyle = useCanvasStore((s) => s.applyStyle);
  const [mobileOpen, setMobileOpen] = useState(false);

  const selectedShapes = selectedIds
    .map((id) => records[id])
    .filter((r): r is TLShapeRecord => Boolean(r && r.typeName === 'shape'));

  const showGeo =
    tool === 'geo' || selectedShapes.some((s) => s.type === 'geo');
  const showArrow =
    tool === 'arrow' || selectedShapes.some((s) => s.type === 'arrow');
  const showLine =
    tool === 'line' || selectedShapes.some((s) => s.type === 'line');
  const showTextStyle =
    tool === 'text' ||
    tool === 'note' ||
    tool === 'geo' ||
    tool === 'arrow' ||
    selectedShapes.some(
      (s) =>
        s.type === 'text' ||
        s.type === 'note' ||
        s.type === 'geo' ||
        s.type === 'arrow'
    );

  const panelBody = (
    <div
      className="glass-strong flex w-[212px] flex-col gap-2.5 rounded-[18px] p-3 text-[var(--text-1)]"
      data-testid="canvas-style-panel"
    >
      {/* 4x3 Color Dot Grid (matches tldraw reference layout) */}
      <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Shape color">
        {PANEL_COLORS.map((color) => {
          const swatch = getColorSwatch(color, theme);
          const active = style.color === color;
          return (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`Color ${color}`}
              onClick={() => applyStyle({ color })}
              className="flex h-7 w-full items-center justify-center rounded-lg transition-transform hover:scale-105 active:scale-95"
              style={{
                background: active ? 'var(--row-hover)' : 'transparent',
                boxShadow: active ? 'inset 0 0 0 1px var(--accent)' : undefined,
              }}
            >
              <span
                className="block h-4 w-4 rounded-full"
                style={{
                  backgroundColor: swatch.solid,
                  boxShadow:
                    color === 'black' && theme === 'space'
                      ? 'inset 0 0 0 1px rgba(0,0,0,0.2)'
                      : 'inset 0 0 0 1px rgba(255,255,255,0.16)',
                }}
              />
            </button>
          );
        })}
      </div>

      {/* Opacity Slider */}
      <div className="flex items-center gap-2 px-1 py-0.5">
        <input
          type="range"
          min={0.1}
          max={1}
          step={0.05}
          value={style.opacity}
          aria-label="Shape opacity"
          onChange={(e) => applyStyle({ opacity: Number(e.target.value) })}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[var(--hairline)] accent-[var(--accent)]"
        />
        <span className="w-7 text-right font-mono text-[10px] text-[var(--text-2)]">
          {Math.round(style.opacity * 100)}
        </span>
      </div>

      <div className="h-px w-full bg-[var(--hairline)]" />

      {/* Fill Row */}
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Shape fill">
        {TLDRAW_FILLS.map((fill) => {
          const active = style.fill === fill;
          return (
            <button
              key={fill}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`Fill ${fill}`}
              onClick={() => applyStyle({ fill })}
              className={`flex h-8 items-center justify-center rounded-lg transition-colors ${
                active
                  ? 'bg-[var(--row-hover)] text-[var(--text-1)] ring-1 ring-[var(--glass-edge)]'
                  : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
              }`}
            >
              <FillGlyph fill={fill} />
            </button>
          );
        })}
      </div>

      {/* Dash Row */}
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Stroke style">
        {TLDRAW_DASHES.map((dash) => {
          const active = style.dash === dash;
          return (
            <button
              key={dash}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`Stroke ${dash}`}
              onClick={() => applyStyle({ dash })}
              className={`flex h-8 items-center justify-center rounded-lg transition-colors ${
                active
                  ? 'bg-[var(--row-hover)] text-[var(--text-1)] ring-1 ring-[var(--glass-edge)]'
                  : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
              }`}
            >
              <DashGlyph dash={dash} />
            </button>
          );
        })}
      </div>

      {/* Size Row (S / M / L / XL) */}
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Stroke size">
        {TLDRAW_SIZES.map((size: TLSizeStyle) => {
          const active = style.size === size;
          return (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`Size ${size.toUpperCase()}`}
              onClick={() => applyStyle({ size })}
              className={`flex h-8 items-center justify-center rounded-lg text-[12px] font-medium uppercase tracking-wide transition-colors ${
                active
                  ? 'bg-[var(--row-hover)] text-[var(--text-1)] ring-1 ring-[var(--glass-edge)]'
                  : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
              }`}
            >
              {size}
            </button>
          );
        })}
      </div>

      {/* Font & Align when relevant */}
      {showTextStyle && (
        <>
          <div className="h-px w-full bg-[var(--hairline)]" />
          <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Font family">
            {TLDRAW_FONTS.map((font: TLFontStyle) => {
              const active = style.font === font;
              const label =
                font === 'draw'
                  ? 'Dr'
                  : font === 'sans'
                  ? 'Aa'
                  : font === 'serif'
                  ? 'Se'
                  : 'Mo';
              return (
                <button
                  key={font}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={`Font ${font}`}
                  onClick={() => applyStyle({ font })}
                  className={`flex h-7 items-center justify-center rounded-lg text-[11px] transition-colors ${
                    font === 'mono'
                      ? 'font-mono'
                      : font === 'serif' || font === 'draw'
                      ? 'font-display text-[13px]'
                      : 'font-sans'
                  } ${
                    active
                      ? 'bg-[var(--row-hover)] text-[var(--text-1)] ring-1 ring-[var(--glass-edge)]'
                      : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Text alignment">
            {(
              [
                { id: 'start', icon: 'alignLeft', label: 'Align left' },
                { id: 'middle', icon: 'alignCenter', label: 'Align center' },
                { id: 'end', icon: 'alignRight', label: 'Align right' },
              ] as Array<{ id: TLAlignStyle; icon: keyof typeof icons; label: string }>
            ).map((opt) => {
              const active = style.align === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={opt.label}
                  onClick={() => applyStyle({ align: opt.id })}
                  className={`flex h-7 items-center justify-center rounded-lg transition-colors ${
                    active
                      ? 'bg-[var(--row-hover)] text-[var(--text-1)] ring-1 ring-[var(--glass-edge)]'
                      : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
                  }`}
                >
                  <HugeiconsIcon icon={icons[opt.icon]} size={14} strokeWidth={1.6} />
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Contextual Geo Variant Picker */}
      {showGeo && (
        <>
          <div className="h-px w-full bg-[var(--hairline)]" />
          <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Geo shape">
            {QUICK_GEO_VARIANTS.map((v) => {
              const active = style.geo === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={v.label}
                  onClick={() => applyStyle({ geo: v.id })}
                  className={`flex h-7 items-center justify-center rounded-lg transition-colors ${
                    active
                      ? 'bg-[var(--row-hover)] text-[var(--text-1)] ring-1 ring-[var(--glass-edge)]'
                      : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
                  }`}
                >
                  <HugeiconsIcon icon={icons[v.icon]} size={14} strokeWidth={1.6} />
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Contextual Arrow Controls */}
      {showArrow && (
        <>
          <div className="h-px w-full bg-[var(--hairline)]" />
          <div className="grid grid-cols-2 gap-1">
            {(['arc', 'elbow'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                aria-label={`Arrow style ${kind}`}
                onClick={() => applyStyle({ arrowKind: kind })}
                className={`h-7 rounded-lg text-[11px] capitalize transition-colors ${
                  style.arrowKind === kind
                    ? 'bg-[var(--row-hover)] text-[var(--text-1)] ring-1 ring-[var(--glass-edge)]'
                    : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
                }`}
              >
                {kind}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10px] text-[var(--text-2)]">
              <span>start</span>
              <select
                aria-label="Arrowhead start"
                value={style.arrowheadStart}
                onChange={(e) =>
                  applyStyle({ arrowheadStart: e.target.value as TLArrowheadStyle })
                }
                className="h-7 rounded-lg border border-[var(--hairline)] bg-[var(--row)] px-1.5 text-[11px] text-[var(--text-1)]"
              >
                {TLDRAW_ARROWHEADS.map((ah) => (
                  <option key={ah} value={ah} className="bg-[#121214] text-white">
                    {ah}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5 text-[10px] text-[var(--text-2)]">
              <span>end</span>
              <select
                aria-label="Arrowhead end"
                value={style.arrowheadEnd}
                onChange={(e) =>
                  applyStyle({ arrowheadEnd: e.target.value as TLArrowheadStyle })
                }
                className="h-7 rounded-lg border border-[var(--hairline)] bg-[var(--row)] px-1.5 text-[11px] text-[var(--text-1)]"
              >
                {TLDRAW_ARROWHEADS.map((ah) => (
                  <option key={ah} value={ah} className="bg-[#121214] text-white">
                    {ah}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </>
      )}

      {/* Contextual Line Spline Controls */}
      {showLine && (
        <>
          <div className="h-px w-full bg-[var(--hairline)]" />
          <div className="grid grid-cols-2 gap-1">
            {(['line', 'cubic'] as const).map((spline) => (
              <button
                key={spline}
                type="button"
                aria-label={`Line spline ${spline}`}
                onClick={() => applyStyle({ spline })}
                className={`h-7 rounded-lg text-[11px] capitalize transition-colors ${
                  style.spline === spline
                    ? 'bg-[var(--row-hover)] text-[var(--text-1)] ring-1 ring-[var(--glass-edge)]'
                    : 'text-[var(--text-2)] hover:bg-[var(--row)] hover:text-[var(--text-1)]'
                }`}
              >
                {spline === 'line' ? 'straight' : 'cubic'}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop: always visible top-right floating style panel (below sync dot) */}
      <div className="pointer-events-auto absolute right-4 top-12 z-20 hidden sm:block">
        {panelBody}
      </div>

      {/* Mobile: compact toggle pill + popover */}
      <div className="pointer-events-auto absolute right-3 top-12 z-20 sm:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-expanded={mobileOpen}
          aria-label="Toggle style panel"
          className="glass-strong flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] text-[var(--text-1)]"
        >
          <span
            className="h-3.5 w-3.5 rounded-full"
            style={{ backgroundColor: getColorSwatch(style.color, theme).solid }}
          />
          <span>style</span>
        </button>

        <AnimatePresence>
          {mobileOpen && (
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              transition={spring.snap}
              className="absolute right-0 top-11"
            >
              {panelBody}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
