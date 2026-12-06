export type FlowToolId =
  | 'hand'
  | 'brain'
  | 'claude-chat'
  | 'claude-cowork'
  | 'claude-code'
  | 'aistudio'
  | 'antigravity'
  | 'gemini'
  | 'codex'
  | 'grok'
  | 'output';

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

export type FlowUnifiedStatus = 'draft' | 'in_progress' | 'in_review' | 'completed';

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
 * Canonical card structure stored in Supabase and rendered directly.
 * - `input` is persisted faithfully in JSON and intentionally not rendered on the card.
 * - `tool === 'output'` cards hold branch deliverables (`outputs[]`) with no tool icon or account.
 * - `manualPosition` locks hand-dragged coordinates against automatic relayouts.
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
  outputs?: FlowArtifact[];
  actionable_step?: string;
  steps?: FlowSubStep[];
  manualPosition?: boolean;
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
  version?: number;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FlowCollectionPayload {
  flows: FlowProject[];
  accounts: string[];
  activeFlowId?: string;
}

export const FLOW_TOOLS: readonly FlowToolId[] = [
  'hand',
  'brain',
  'claude-chat',
  'claude-cowork',
  'claude-code',
  'aistudio',
  'antigravity',
  'gemini',
  'codex',
  'grok',
  'output',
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

/**
 * Open-source default starts with zero hardcoded personal account names.
 * Accounts are created by each owner and persisted in Supabase.
 */
export const DEFAULT_ACCOUNTS: readonly string[] = [] as const;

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

export function isFlowUnifiedStatus(value: unknown): value is FlowUnifiedStatus {
  return (
    value === 'draft' ||
    value === 'in_progress' ||
    value === 'in_review' ||
    value === 'completed'
  );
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

export function getCardOutputs(card: Pick<FlowCard, 'tool' | 'output' | 'outputs'>): FlowArtifact[] {
  if (Array.isArray(card.outputs) && card.outputs.length > 0) {
    return card.outputs;
  }
  return card.output ? [card.output] : [];
}
