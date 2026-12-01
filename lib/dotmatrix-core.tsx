"use client";

import "@/components/dotmatrix-loader.css";

export type DotMatrixPhase = "idle" | "collapse" | "hoverRipple" | "loadingRipple";
export type DotMatrixShape = "circle" | "square" | "rounded" | "diamond";
export type DotMatrixColorPreset =
  | "current"
  | "cyan"
  | "emerald"
  | "amber"
  | "rose"
  | "violet"
  | "slate";

export interface DotMatrixCommonProps {
  size?: number;
  dotSize?: number;
  color?: string;
  colorPreset?: DotMatrixColorPreset;
  ariaLabel?: string;
  className?: string;
  muted?: boolean;
  bloom?: boolean;
  halo?: number;
  dotClassName?: string;
  dotShape?: DotMatrixShape;
  speed?: number;
  animated?: boolean;
  hoverAnimated?: boolean;
  cellPadding?: number;
  opacityBase?: number;
  opacityMid?: number;
  opacityPeak?: number;
}

const COLOR_PRESET_MAP: Record<DotMatrixColorPreset, string> = {
  current: "currentColor",
  cyan: "#22d3ee",
  emerald: "#34d399",
  amber: "#fbbf24",
  rose: "#fb7185",
  violet: "#a78bfa",
  slate: "#94a3b8",
};

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export function stylePx(value: number): string {
  return `${Math.round(value * 100) / 100}px`;
}

export function styleOpacity(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, Math.round(value * 1000) / 1000));
}

export function resolveDmxColorTokens(
  color?: string,
  colorPreset?: DotMatrixColorPreset
): { resolvedColor: string; dotFill: string } {
  const resolvedColor =
    colorPreset && colorPreset in COLOR_PRESET_MAP
      ? COLOR_PRESET_MAP[colorPreset]
      : color || "currentColor";
  return {
    resolvedColor,
    dotFill: resolvedColor === "currentColor" ? "currentColor" : resolvedColor,
  };
}

export function remapOpacityToTriplet(
  opacity: number,
  opacityBase?: number,
  opacityMid?: number,
  opacityPeak?: number
): number {
  if (opacity <= 0) return 0;
  if (opacityBase == null && opacityMid == null && opacityPeak == null) {
    return opacity;
  }
  const base = opacityBase ?? 0.1;
  const mid = opacityMid ?? 0.45;
  const peak = opacityPeak ?? 0.96;
  const clamped = Math.max(0, Math.min(1, opacity));
  if (clamped < 0.5) {
    return base + (mid - base) * (clamped / 0.5);
  }
  return mid + (peak - mid) * ((clamped - 0.5) / 0.5);
}

export function dmxBloomRootActive(bloom?: boolean, halo?: number): boolean {
  return Boolean(bloom || (typeof halo === "number" && halo > 0));
}

export function dmxBloomHaloSpreadClass(halo?: number): string {
  if (!halo || halo <= 0) return "";
  if (halo >= 2) return "dmx-halo-wide";
  return "dmx-halo-soft";
}

export function dmxDotBloomParts(
  isActive: boolean,
  opacity: number,
  bloom?: boolean,
  halo?: number,
  opacityBase?: number,
  opacityMid?: number,
  opacityPeak?: number
): { bloomDot: boolean; level: number } {
  if (!isActive || (!bloom && (!halo || halo <= 0))) {
    return { bloomDot: false, level: 0 };
  }
  const remapped = remapOpacityToTriplet(opacity, opacityBase, opacityMid, opacityPeak);
  const threshold = 0.45;
  if (remapped <= threshold) {
    return { bloomDot: false, level: 0 };
  }
  const level = Math.min(1, (remapped - threshold) / (1 - threshold));
  return { bloomDot: true, level: Math.round(level * 100) / 100 };
}
