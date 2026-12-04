export type FlowToolId =
  | 'claude-cowork'
  | 'claude-code'
  | 'aistudio'
  | 'antigravity'
  | 'gemini'
  | 'codex'
  | 'grok'
  | 'brain';

export type OutputFormatId = 'mp4' | 'mp3' | 'image' | 'any-text' | 'zip';

export type TaskTypeId =
  | 'markdown'
  | 'python'
  | 'skill-creation'
  | 'video'
  | 'website'
  | 'research';

export type FlowCardStatus = 'completed' | 'incomplete';

export type FlowCardStage = 'draft' | 'in-progress' | 'in-review';

export type FlowCardVisualKind =
  | 'completed'
  | 'progress'
  | 'in-review'
  | 'in-progress'
  | 'ready'
  | 'draft';

export type FlowSubStepStatus = 'done' | 'active' | 'pending';

export interface FlowSubStep {
  id: string;
  text: string;
  status: FlowSubStepStatus;
}

export interface FlowArtifact {
  name: string;
  format: OutputFormatId;
}

/**
 * Minimal canonical card structure stored in Supabase and rendered directly.
 * `input` is persisted faithfully in JSON and intentionally not rendered on the card.
 */
export interface FlowCard {
  id: string;
  tool: FlowToolId;
  task: string;
  status: FlowCardStatus;
  stage?: FlowCardStage;
  type?: TaskTypeId[];
  account?: string;
  input?: FlowArtifact;
  output?: FlowArtifact;
  actionable_step?: string;
  steps?: FlowSubStep[];
  x: number;
  y: number;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
}

export interface FlowViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface FlowProject {
  id: string;
  name: string;
  slug: string;
  cards: FlowCard[];
  edges: FlowEdge[];
  viewport: FlowViewport;
  createdAt: string;
  updatedAt: string;
}

export interface FlowCollectionPayload {
  flows: FlowProject[];
  accounts: string[];
  activeFlowId?: string;
}

export const FLOW_TOOLS: readonly FlowToolId[] = [
  'claude-cowork',
  'claude-code',
  'aistudio',
  'antigravity',
  'gemini',
  'codex',
  'grok',
  'brain',
] as const;

export const OUTPUT_FORMATS: readonly OutputFormatId[] = [
  'mp4',
  'mp3',
  'image',
  'any-text',
  'zip',
] as const;

export const TASK_TYPES: readonly TaskTypeId[] = [
  'markdown',
  'python',
  'skill-creation',
  'video',
  'website',
  'research',
] as const;

export const DEFAULT_ACCOUNTS: readonly string[] = [
  'handoff',
  'devagents',
  'founder',
] as const;

export const CARD_WIDTH = 368;
export const CARD_EXPANDED_WIDTH = 448;
export const CARD_MIN_HEIGHT = 198;
export const CARD_HORIZONTAL_GAP = 88;
export const CARD_HORIZONTAL_PITCH = CARD_WIDTH + CARD_HORIZONTAL_GAP;
export const CARD_VERTICAL_PITCH = 286;

export function isFlowToolId(value: unknown): value is FlowToolId {
  return typeof value === 'string' && (FLOW_TOOLS as readonly string[]).includes(value);
}

export function isFlowCardStage(value: unknown): value is FlowCardStage {
  return value === 'draft' || value === 'in-progress' || value === 'in-review';
}

export function isFlowSubStepStatus(value: unknown): value is FlowSubStepStatus {
  return value === 'done' || value === 'active' || value === 'pending';
}

export function isOutputFormatId(value: unknown): value is OutputFormatId {
  return (
    typeof value === 'string' &&
    (OUTPUT_FORMATS as readonly string[]).includes(value)
  );
}

export function isTaskTypeId(value: unknown): value is TaskTypeId {
  return typeof value === 'string' && (TASK_TYPES as readonly string[]).includes(value);
}

export function sanitizeAccountName(raw: string): string {
  const firstWord = raw.trim().split(/\s+/)[0] ?? '';
  return firstWord.replace(/[^\w.-]/g, '').slice(0, 32);
}
