export type AgentModelId =
  | 'claude-code'
  | 'claude-cowork'
  | 'gemini-chat'
  | 'gemini-aistudio'
  | 'gemini-antigravity'
  | 'openai-codex'
  | 'grok-bots';

export type WorkKindId =
  | 'website'
  | 'video'
  | 'skill'
  | 'markdown'
  | 'using-skills'
  | 'python'
  | 'research';

export type ManualKindId =
  | 'thinking'
  | 'github'
  | 'vercel'
  | 'figma'
  | 'x'
  | 'instagram'
  | 'doomscrolling'
  | 'orchestration';

export type BrainKindId = 'think' | 'review-outputs' | 'brainstorm';

export type FlowNodeKind = 'agent' | 'output' | 'brain' | 'manual' | 'decision';

export type FlowNodeStatus = 'idle' | 'handed_off' | 'done';

export interface FlowNode {
  id: string;
  kind: FlowNodeKind;
  title: string;
  subtitle?: string;
  notes?: string;
  x: number;
  y: number;
  status: FlowNodeStatus;
  /** For kind === 'agent' */
  model?: AgentModelId;
  workKind?: WorkKindId;
  /** For kind === 'output' — expected files/deliverables from upstream agent */
  artifacts?: string[];
  /** For kind === 'brain' */
  brainKind?: BrainKindId;
  /** For kind === 'manual' */
  manualKind?: ManualKindId;
  /** For kind === 'decision' — quick note on decision criteria */
  decisionPrompt?: string;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  /** Optional branch label (e.g. "looks clean → ship", "needs tweak") */
  label?: string;
  /** True when the edge carries a required output artifact gate */
  isOutputGate?: boolean;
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
  description: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  viewport: FlowViewport;
  createdAt: string;
  updatedAt: string;
}

export interface AgentModelMeta {
  id: AgentModelId;
  family: 'claude' | 'gemini' | 'openai' | 'grok';
  label: string;
  shortLabel: string;
  surface: string;
  accent: string;
}

export const AGENT_MODELS: readonly AgentModelMeta[] = [
  {
    id: 'claude-code',
    family: 'claude',
    label: 'Claude Code',
    shortLabel: 'claude · code',
    surface: 'terminal agent',
    accent: '#D97757',
  },
  {
    id: 'claude-cowork',
    family: 'claude',
    label: 'Claude Cowork',
    shortLabel: 'claude · cowork',
    surface: 'desktop cowork',
    accent: '#E08A6B',
  },
  {
    id: 'gemini-aistudio',
    family: 'gemini',
    label: 'Gemini AI Studio',
    shortLabel: 'gemini · aistudio',
    surface: 'ai studio build',
    accent: '#5B9BFF',
  },
  {
    id: 'gemini-antigravity',
    family: 'gemini',
    label: 'Gemini Antigravity',
    shortLabel: 'gemini · antigravity',
    surface: 'agentic ide',
    accent: '#7C8CFF',
  },
  {
    id: 'gemini-chat',
    family: 'gemini',
    label: 'Gemini Chat',
    shortLabel: 'gemini · chat',
    surface: 'conversational',
    accent: '#4FA8FF',
  },
  {
    id: 'openai-codex',
    family: 'openai',
    label: 'OpenAI Codex',
    shortLabel: 'openai · codex',
    surface: 'code runner',
    accent: '#10B981',
  },
  {
    id: 'grok-bots',
    family: 'grok',
    label: 'Grok Bots',
    shortLabel: 'grok · bots',
    surface: 'x + research bots',
    accent: '#A1A1AA',
  },
] as const;

export const WORK_KINDS: ReadonlyArray<{
  id: WorkKindId;
  label: string;
  short: string;
}> = [
  { id: 'website', label: 'website creation', short: 'web' },
  { id: 'video', label: 'video editing', short: 'video' },
  { id: 'skill', label: 'skill creation', short: 'new skill' },
  { id: 'markdown', label: '.md creation', short: '.md' },
  { id: 'using-skills', label: 'using skills', short: '/skill' },
  { id: 'python', label: 'python work', short: 'python' },
  { id: 'research', label: 'research', short: 'research' },
] as const;

export const MANUAL_KINDS: ReadonlyArray<{
  id: ManualKindId;
  label: string;
  hint: string;
  accent: string;
}> = [
  { id: 'thinking', label: 'thinking 💀', hint: 'stare at the ceiling', accent: '#A78BFA' },
  { id: 'orchestration', label: 'orchestration', hint: 'direct the agents', accent: '#60A5FA' },
  { id: 'github', label: 'github', hint: 'commit · branch · pr', accent: '#E4E4E7' },
  { id: 'vercel', label: 'vercel', hint: 'deploy · check logs', accent: '#F4F4F5' },
  { id: 'figma', label: 'figma', hint: 'frames · layout · polish', accent: '#F24E1E' },
  { id: 'x', label: 'x', hint: 'post · thread · launch', accent: '#E4E4E7' },
  { id: 'instagram', label: 'instagram', hint: 'reel · carousel · story', accent: '#EC4899' },
  { id: 'doomscrolling', label: 'doomscrolling 💀💀', hint: 'tactical side quest', accent: '#F59E0B' },
] as const;

export const BRAIN_KINDS: ReadonlyArray<{
  id: BrainKindId;
  label: string;
  prompt: string;
}> = [
  {
    id: 'review-outputs',
    label: 'review outputs',
    prompt: 'inspect what the agents built before unlocking next branch',
  },
  {
    id: 'think',
    label: 'deep think',
    prompt: 'pause, zoom out, decide taste & direction manually',
  },
  {
    id: 'brainstorm',
    label: 'brainstorm',
    prompt: 'sketch fresh angles or new skill ideas before handing off',
  },
] as const;

export function getAgentModelMeta(id?: AgentModelId): AgentModelMeta {
  return AGENT_MODELS.find((m) => m.id === id) ?? AGENT_MODELS[0];
}

export function getWorkKindMeta(id?: WorkKindId) {
  return WORK_KINDS.find((w) => w.id === id) ?? WORK_KINDS[0];
}

export function getManualKindMeta(id?: ManualKindId) {
  return MANUAL_KINDS.find((m) => m.id === id) ?? MANUAL_KINDS[0];
}

export function getBrainKindMeta(id?: BrainKindId) {
  return BRAIN_KINDS.find((b) => b.id === id) ?? BRAIN_KINDS[0];
}
