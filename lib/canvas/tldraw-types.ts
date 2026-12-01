/**
 * Exact tldraw record & style definitions matching `@tldraw/tlschema` and `tldraw-data-spec.md`.
 * Never invent field names — every field here maps 1:1 to tldraw's store records.
 */

export const TLDRAW_COLORS = [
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
  'white',
] as const;

export type TLColorStyle = (typeof TLDRAW_COLORS)[number];

export const TLDRAW_DASHES = ['draw', 'solid', 'dashed', 'dotted'] as const;
export type TLDashStyle = (typeof TLDRAW_DASHES)[number] | 'none';

export const TLDRAW_FILLS = ['none', 'semi', 'solid', 'pattern'] as const;
export type TLFillStyle = (typeof TLDRAW_FILLS)[number] | 'fill' | 'lined-fill';

export const TLDRAW_SIZES = ['s', 'm', 'l', 'xl'] as const;
export type TLSizeStyle = (typeof TLDRAW_SIZES)[number];

export const TLDRAW_FONTS = ['draw', 'sans', 'serif', 'mono'] as const;
export type TLFontStyle = (typeof TLDRAW_FONTS)[number];

export const TLDRAW_ALIGNS = ['start', 'middle', 'end'] as const;
export type TLAlignStyle =
  | (typeof TLDRAW_ALIGNS)[number]
  | 'start-legacy'
  | 'middle-legacy'
  | 'end-legacy';

export const TLDRAW_VERTICAL_ALIGNS = ['start', 'middle', 'end'] as const;
export type TLVerticalAlignStyle = (typeof TLDRAW_VERTICAL_ALIGNS)[number];

export const TLDRAW_GEO_VARIANTS = [
  'rectangle',
  'ellipse',
  'triangle',
  'diamond',
  'pentagon',
  'hexagon',
  'octagon',
  'star',
  'rhombus',
  'rhombus-2',
  'oval',
  'trapezoid',
  'cloud',
  'heart',
  'arrow-right',
  'arrow-left',
  'arrow-up',
  'arrow-down',
  'x-box',
  'check-box',
] as const;

export type TLGeoVariant = (typeof TLDRAW_GEO_VARIANTS)[number];

export const TLDRAW_ARROWHEADS = [
  'none',
  'arrow',
  'triangle',
  'square',
  'dot',
  'pipe',
  'diamond',
  'inverted',
  'bar',
] as const;

export type TLArrowheadStyle = (typeof TLDRAW_ARROWHEADS)[number];

export type TLArrowKind = 'arc' | 'elbow';
export type TLLineSpline = 'line' | 'cubic';

export const SESSION_RECORD_TYPES = new Set([
  'instance',
  'camera',
  'pointer',
  'instance_page_state',
  'instance_presence',
  'user',
]);

export const DOCUMENT_RECORD_TYPES = new Set([
  'document',
  'page',
  'shape',
  'binding',
  'asset',
]);

export interface TLSchemaSerialized {
  schemaVersion: number;
  sequences: Record<string, number>;
}

/**
 * Exact `createTLSchema().serialize()` captured from `@tldraw/tlschema` (tldraw@5.6.2).
 */
export const DEFAULT_TLDRAW_SCHEMA: TLSchemaSerialized = {
  schemaVersion: 2,
  sequences: {
    'com.tldraw.store': 5,
    'com.tldraw.asset': 1,
    'com.tldraw.camera': 1,
    'com.tldraw.document': 2,
    'com.tldraw.instance': 26,
    'com.tldraw.instance_page_state': 5,
    'com.tldraw.page': 1,
    'com.tldraw.instance_presence': 6,
    'com.tldraw.pointer': 1,
    'com.tldraw.shape': 4,
    'com.tldraw.user': 1,
    'com.tldraw.asset.image': 6,
    'com.tldraw.asset.video': 5,
    'com.tldraw.asset.bookmark': 2,
    'com.tldraw.shape.arrow': 8,
    'com.tldraw.shape.bookmark': 4,
    'com.tldraw.shape.draw': 5,
    'com.tldraw.shape.embed': 4,
    'com.tldraw.shape.frame': 1,
    'com.tldraw.shape.geo': 14,
    'com.tldraw.shape.group': 0,
    'com.tldraw.shape.highlight': 4,
    'com.tldraw.shape.image': 7,
    'com.tldraw.shape.line': 5,
    'com.tldraw.shape.note': 15,
    'com.tldraw.shape.text': 4,
    'com.tldraw.shape.video': 6,
    'com.tldraw.binding.arrow': 1,
  },
};

export interface TLVec {
  x: number;
  y: number;
}

export interface TLDrawPoint {
  x: number;
  y: number;
  z?: number;
}

export interface TLDrawSegment {
  type: 'free' | 'straight';
  points: TLDrawPoint[] | string;
}

export interface TLLinePoint {
  id: string;
  index: string;
  x: number;
  y: number;
}

export interface TLRichTextDoc {
  type: 'doc';
  content?: Array<{
    type: string;
    content?: Array<{ type: string; text?: string; [k: string]: unknown }>;
    [k: string]: unknown;
  }>;
  [k: string]: unknown;
}

export interface TLDocumentRecord {
  id: 'document:document';
  typeName: 'document';
  gridSize: number;
  name: string;
  meta: Record<string, unknown>;
}

export interface TLPageRecord {
  id: string;
  typeName: 'page';
  name: string;
  index: string;
  meta: Record<string, unknown>;
}

export interface TLGeoProps {
  w: number;
  h: number;
  geo: TLGeoVariant;
  dash: TLDashStyle;
  url: string;
  scale: number;
  color: TLColorStyle;
  labelColor: TLColorStyle;
  fill: TLFillStyle;
  size: TLSizeStyle;
  font: TLFontStyle;
  align: TLAlignStyle;
  verticalAlign: TLVerticalAlignStyle;
  growY?: number;
  flipX?: boolean;
  flipY?: boolean;
  text?: string;
  richText?: TLRichTextDoc;
  [k: string]: unknown;
}

export interface TLNoteProps {
  color: TLColorStyle;
  size: TLSizeStyle;
  font: TLFontStyle;
  align: TLAlignStyle;
  verticalAlign: TLVerticalAlignStyle;
  labelColor: TLColorStyle;
  growY: number;
  fontSizeAdjustment: number;
  url: string;
  scale: number;
  textLastEditedBy?: string | null;
  text?: string;
  richText?: TLRichTextDoc;
  [k: string]: unknown;
}

export interface TLTextProps {
  color: TLColorStyle;
  size: TLSizeStyle;
  w: number;
  font: TLFontStyle;
  textAlign: TLAlignStyle;
  autoSize: boolean;
  scale: number;
  text?: string;
  richText?: TLRichTextDoc;
  h?: number;
  [k: string]: unknown;
}

export interface TLArrowProps {
  kind: TLArrowKind;
  elbowMidPoint: number;
  dash: TLDashStyle;
  size: TLSizeStyle;
  fill: TLFillStyle;
  color: TLColorStyle;
  labelColor: TLColorStyle;
  bend: number;
  start: TLVec;
  end: TLVec;
  arrowheadStart: TLArrowheadStyle;
  arrowheadEnd: TLArrowheadStyle;
  labelPosition: number;
  font: TLFontStyle;
  scale: number;
  text?: string;
  richText?: TLRichTextDoc;
  [k: string]: unknown;
}

export interface TLLineProps {
  dash: TLDashStyle;
  size: TLSizeStyle;
  color: TLColorStyle;
  spline: TLLineSpline;
  points: Record<string, TLLinePoint>;
  scale: number;
  [k: string]: unknown;
}

export interface TLDrawProps {
  color: TLColorStyle;
  fill: TLFillStyle;
  dash: TLDashStyle;
  size: TLSizeStyle;
  segments: TLDrawSegment[];
  isComplete: boolean;
  isClosed: boolean;
  isPen: boolean;
  scale: number;
  scaleX?: number;
  scaleY?: number;
  [k: string]: unknown;
}

export interface TLFrameProps {
  w: number;
  h: number;
  name: string;
  color: TLColorStyle;
  [k: string]: unknown;
}

export type TLGroupProps = Record<string, unknown>;

export interface TLImageProps {
  w: number;
  h: number;
  assetId: string | null;
  playing: boolean;
  url: string;
  crop: {
    topLeft: TLVec;
    bottomRight: TLVec;
    isCircle?: boolean;
  } | null;
  flipX: boolean;
  flipY: boolean;
  altText: string;
  [k: string]: unknown;
}

export interface TLBaseShape<TType extends string, TProps> {
  id: string;
  typeName: 'shape';
  type: TType;
  parentId: string;
  x: number;
  y: number;
  rotation: number;
  isLocked: boolean;
  opacity: number;
  index: string;
  meta: Record<string, unknown>;
  props: TProps;
}

export type TLGeoShape = TLBaseShape<'geo', TLGeoProps>;
export type TLNoteShape = TLBaseShape<'note', TLNoteProps>;
export type TLTextShape = TLBaseShape<'text', TLTextProps>;
export type TLArrowShape = TLBaseShape<'arrow', TLArrowProps>;
export type TLLineShape = TLBaseShape<'line', TLLineProps>;
export type TLDrawShape = TLBaseShape<'draw', TLDrawProps>;
export type TLFrameShape = TLBaseShape<'frame', TLFrameProps>;
export type TLGroupShape = TLBaseShape<'group', TLGroupProps>;
export type TLImageShape = TLBaseShape<'image', TLImageProps>;
export type TLUnknownShape = TLBaseShape<string, Record<string, unknown>>;

export type TLShapeRecord =
  | TLGeoShape
  | TLNoteShape
  | TLTextShape
  | TLArrowShape
  | TLLineShape
  | TLDrawShape
  | TLFrameShape
  | TLGroupShape
  | TLImageShape
  | TLUnknownShape;

export interface TLArrowBindingProps {
  terminal: 'start' | 'end';
  normalizedAnchor: TLVec;
  isExact: boolean;
  isPrecise: boolean;
  snap?: 'none' | 'edge-point' | 'edge' | 'center';
  [k: string]: unknown;
}

export interface TLBindingRecord {
  id: string;
  typeName: 'binding';
  type: 'arrow' | string;
  fromId: string;
  toId: string;
  props: TLArrowBindingProps;
  meta: Record<string, unknown>;
}

export interface TLAssetRecord {
  id: string;
  typeName: 'asset';
  type: 'image' | 'video' | 'bookmark' | string;
  props: {
    name: string;
    src: string | null;
    w: number;
    h: number;
    mimeType: string | null;
    isAnimated: boolean;
    fileSize?: number;
    [k: string]: unknown;
  };
  meta: Record<string, unknown>;
}

export interface TLGenericRecord {
  id: string;
  typeName: string;
  [k: string]: unknown;
}

export type TLRecord =
  | TLDocumentRecord
  | TLPageRecord
  | TLShapeRecord
  | TLBindingRecord
  | TLAssetRecord
  | TLGenericRecord;

export interface TLStoreSnapshot {
  store: Record<string, TLRecord>;
  schema: TLSchemaSerialized;
}

/**
 * Style token lookups (tldraw-data-spec.md Section 4).
 * No raw pixel values are ever stored in records.
 */
export const STROKE_WIDTH_BY_SIZE: Record<TLSizeStyle, number> = {
  s: 2,
  m: 3.5,
  l: 5,
  xl: 10,
};

export const FONT_SIZE_BY_SIZE: Record<TLSizeStyle, number> = {
  s: 16,
  m: 22,
  l: 32,
  xl: 42,
};

export const FONT_FAMILY_BY_TOKEN: Record<TLFontStyle, string> = {
  draw: 'var(--font-display), "Cormorant Upright", Georgia, serif',
  sans: 'var(--font-sans), "Maven Pro", ui-sans-serif, sans-serif',
  serif: 'var(--font-display), "Cormorant Upright", Georgia, serif',
  mono: 'var(--font-mono), ui-monospace, SFMono-Regular, monospace',
};

export interface TLColorSwatch {
  solid: string;
  semi: string;
  pattern: string;
  noteBg: string;
  noteText: string;
}

export const COLOR_PALETTE_LIGHT: Record<TLColorStyle, TLColorSwatch> = {
  black: {
    solid: '#1d1d1d',
    semi: '#e8e8e8',
    pattern: '#d8d8d8',
    noteBg: '#f1f1f1',
    noteText: '#1d1d1d',
  },
  grey: {
    solid: '#9fa8b2',
    semi: '#eceff2',
    pattern: '#dfe4ea',
    noteBg: '#dfe4ea',
    noteText: '#1d1d1d',
  },
  'light-violet': {
    solid: '#e085f4',
    semi: '#f9e6fd',
    pattern: '#f2cef9',
    noteBg: '#f2c8fa',
    noteText: '#1d1d1d',
  },
  violet: {
    solid: '#ae3ec9',
    semi: '#f1dcf7',
    pattern: '#e4bff0',
    noteBg: '#db9bf0',
    noteText: '#1d1d1d',
  },
  blue: {
    solid: '#4465e9',
    semi: '#dde4fc',
    pattern: '#c4d0fa',
    noteBg: '#b8c8fa',
    noteText: '#1d1d1d',
  },
  'light-blue': {
    solid: '#4ba1f1',
    semi: '#ddf0fd',
    pattern: '#c2e2fb',
    noteBg: '#a9d7fb',
    noteText: '#1d1d1d',
  },
  yellow: {
    solid: '#f1ac4b',
    semi: '#fdf1dc',
    pattern: '#fae2bc',
    noteBg: '#fde49b',
    noteText: '#1d1d1d',
  },
  orange: {
    solid: '#e16919',
    semi: '#fbe4d3',
    pattern: '#f6cab0',
    noteBg: '#f9b98b',
    noteText: '#1d1d1d',
  },
  green: {
    solid: '#099268',
    semi: '#d5f2e8',
    pattern: '#b4e5d5',
    noteBg: '#9ee0ca',
    noteText: '#1d1d1d',
  },
  'light-green': {
    solid: '#4cb05e',
    semi: '#dff4e2',
    pattern: '#c3e9c8',
    noteBg: '#b1e5b8',
    noteText: '#1d1d1d',
  },
  'light-red': {
    solid: '#f87777',
    semi: '#fee4e4',
    pattern: '#fccbcb',
    noteBg: '#fcbaba',
    noteText: '#1d1d1d',
  },
  red: {
    solid: '#e03131',
    semi: '#fbd9d9',
    pattern: '#f6b8b8',
    noteBg: '#f6a8a8',
    noteText: '#1d1d1d',
  },
  white: {
    solid: '#ffffff',
    semi: '#ffffff',
    pattern: '#f5f5f5',
    noteBg: '#ffffff',
    noteText: '#1d1d1d',
  },
};

export const COLOR_PALETTE_DARK: Record<TLColorStyle, TLColorSwatch> = {
  black: {
    solid: '#f2f2f2',
    semi: '#25262b',
    pattern: '#2f3138',
    noteBg: '#272930',
    noteText: '#f5f5f5',
  },
  grey: {
    solid: '#8c949e',
    semi: '#25282e',
    pattern: '#32363e',
    noteBg: '#373c44',
    noteText: '#f5f5f5',
  },
  'light-violet': {
    solid: '#e085f4',
    semi: '#3a2240',
    pattern: '#4e2c57',
    noteBg: '#532b5e',
    noteText: '#f5f5f5',
  },
  violet: {
    solid: '#b855d6',
    semi: '#331c3d',
    pattern: '#452452',
    noteBg: '#4c265c',
    noteText: '#f5f5f5',
  },
  blue: {
    solid: '#5f82f7',
    semi: '#1c2646',
    pattern: '#263561',
    noteBg: '#253564',
    noteText: '#f5f5f5',
  },
  'light-blue': {
    solid: '#5cb0fa',
    semi: '#182b3e',
    pattern: '#203b55',
    noteBg: '#1e3e5c',
    noteText: '#f5f5f5',
  },
  yellow: {
    solid: '#f4bc5c',
    semi: '#3a2e16',
    pattern: '#4f3e1e',
    noteBg: '#5c481c',
    noteText: '#f5f5f5',
  },
  orange: {
    solid: '#ed7d31',
    semi: '#3b2416',
    pattern: '#50311d',
    noteBg: '#5c3318',
    noteText: '#f5f5f5',
  },
  green: {
    solid: '#2bb88a',
    semi: '#133128',
    pattern: '#1b4437',
    noteBg: '#1a4738',
    noteText: '#f5f5f5',
  },
  'light-green': {
    solid: '#5fc470',
    semi: '#1a3320',
    pattern: '#24472c',
    noteBg: '#22492a',
    noteText: '#f5f5f5',
  },
  'light-red': {
    solid: '#f78888',
    semi: '#3e2123',
    pattern: '#542c2f',
    noteBg: '#5d2c30',
    noteText: '#f5f5f5',
  },
  red: {
    solid: '#eb4b4b',
    semi: '#3d191b',
    pattern: '#542124',
    noteBg: '#5b2023',
    noteText: '#f5f5f5',
  },
  white: {
    solid: '#ffffff',
    semi: '#2a2c32',
    pattern: '#383b42',
    noteBg: '#f5f5f5',
    noteText: '#0a0a0a',
  },
};

export function getColorSwatch(
  color: TLColorStyle,
  theme: 'space' | 'paper'
): TLColorSwatch {
  const palette = theme === 'space' ? COLOR_PALETTE_DARK : COLOR_PALETTE_LIGHT;
  return palette[color] ?? palette.black;
}
