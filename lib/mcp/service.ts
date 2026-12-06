import {
  analyzeFlowDryRun,
  applyUnifiedCardStatuses,
  canCompleteCard,
  canConnectEdge,
  getBlockingAncestors,
  getUnifiedCardStatus,
  inferOutputFormat,
  layoutFlowCards,
  normalizeUnifiedStatusInput,
} from '@/lib/flow/engine';
import {
  getCardOutputs,
  sanitizeAccountName,
  type FlowArtifact,
  type FlowCard,
  type FlowEdge,
  type FlowProject,
  type FlowSubStep,
  type FlowToolId,
  type FlowUnifiedStatus,
  type OutputFormatId,
  type TaskTypeId,
} from '@/lib/flow/types';
import type { NfaMcpRepository } from '@/lib/mcp/repository';
import type { TasteSectionEdit } from '@/lib/skills/frontmatter';
import { loadNfaFlowsSkill } from '@/lib/skills/taste';
import { slugifyName } from '@/lib/slug';

export interface McpArtifactInput {
  name: string;
  format?: OutputFormatId;
}

export interface McpStepInput {
  text: string;
  status?: 'pending' | 'active' | 'done';
}

export interface McpCreateCardInput {
  ref?: string;
  tool: FlowToolId;
  task: string;
  account?: string;
  actionable_step?: string;
  type?: TaskTypeId[];
  output?: McpArtifactInput;
  outputs?: McpArtifactInput[];
  steps?: McpStepInput[];
  after?: string[];
}

export interface McpUpdateCardInput {
  card_id: string;
  tool?: FlowToolId;
  task?: string;
  account?: string | null;
  actionable_step?: string | null;
  type?: TaskTypeId[] | null;
  output?: McpArtifactInput | null;
  outputs?: McpArtifactInput[] | null;
  steps?: McpStepInput[] | null;
}

export class McpToolError extends Error {
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'McpToolError';
    this.code = code;
    this.details = details;
  }
}

function normalizeArtifact(input: McpArtifactInput): FlowArtifact {
  const name = input.name.trim();
  return {
    name,
    format: input.format ?? inferOutputFormat(name),
  };
}

function normalizeSteps(steps: McpStepInput[] | undefined): FlowSubStep[] | undefined {
  if (!steps || steps.length === 0) return undefined;
  return steps
    .map((s) => ({
      id: `st-${crypto.randomUUID().slice(0, 8)}`,
      text: s.text.trim(),
      status: s.status ?? 'pending',
    }))
    .filter((s) => s.text.length > 0);
}

function formatCardCompact(card: FlowCard, cards: FlowCard[], edges: FlowEdge[]) {
  const outputs = getCardOutputs(card);
  const upstream = edges.filter((e) => e.target === card.id).map((e) => e.source);
  const downstream = edges.filter((e) => e.source === card.id).map((e) => e.target);
  return {
    id: card.id,
    tool: card.tool,
    task: card.task,
    ...(card.account ? { account: card.account } : {}),
    status: getUnifiedCardStatus(card),
    can_complete: canCompleteCard(card.id, cards, edges),
    ...(card.actionable_step ? { actionable_step: card.actionable_step } : {}),
    ...(card.type && card.type.length > 0 ? { type: card.type } : {}),
    ...(outputs.length === 1 && card.tool !== 'output'
      ? { output: outputs[0] }
      : outputs.length > 0
        ? { outputs }
        : {}),
    ...(card.steps && card.steps.length > 0 ? { steps: card.steps } : {}),
    upstream,
    downstream,
  };
}

export class NfaMcpService {
  constructor(
    private readonly repo: NfaMcpRepository,
    private readonly origin: string
  ) {}

  private flowUrl(slug: string): string {
    return `${this.origin.replace(/\/+$/, '')}/flow/${slug}`;
  }

  private async ensureUniqueSlug(
    baseName: string,
    excludeId?: string
  ): Promise<string> {
    const existing = await this.repo.listFlows();
    const base = slugifyName(baseName);
    let slug = base;
    let counter = 2;
    while (existing.some((f) => f.id !== excludeId && f.slug === slug)) {
      slug = `${base}-${counter++}`;
    }
    return slug;
  }

  private async validateAccountsExist(
    candidates: Array<string | undefined | null>
  ): Promise<void> {
    const needed = new Set<string>();
    for (const raw of candidates) {
      if (!raw) continue;
      const clean = sanitizeAccountName(raw);
      if (clean) needed.add(clean);
    }
    if (needed.size === 0) return;
    const known = new Set(await this.repo.listAccounts());
    const unknown = [...needed].filter((acc) => !known.has(acc));
    if (unknown.length > 0) {
      throw new McpToolError(
        'unknown_account',
        `Unknown account(s): ${unknown.join(', ')}. Call list_accounts to see valid accounts or create_account to register one first.`,
        { unknown_accounts: unknown, valid_accounts: [...known] }
      );
    }
  }

  private buildCardFromInput(input: McpCreateCardInput): FlowCard {
    const id = `c-${crypto.randomUUID().slice(0, 8)}`;
    const isOutput = input.tool === 'output';
    if (isOutput && input.account) {
      throw new McpToolError(
        'invalid_output_card',
        'Output cards cannot have an account. Remove the account field on output cards.'
      );
    }

    const outputs = input.outputs
      ? input.outputs
          .map(normalizeArtifact)
          .filter((o) => o.name.length > 0)
      : undefined;
    const singleOutput = input.output
      ? normalizeArtifact(input.output)
      : outputs && outputs.length > 0
        ? outputs[0]
        : undefined;

    return {
      id,
      tool: input.tool,
      task: input.task.trim(),
      status: 'incomplete',
      stage: 'draft',
      ...(input.account ? { account: sanitizeAccountName(input.account) } : {}),
      ...(input.actionable_step?.trim()
        ? { actionable_step: input.actionable_step.trim() }
        : {}),
      ...(input.type && input.type.length > 0 ? { type: input.type } : {}),
      ...(singleOutput && singleOutput.name ? { output: singleOutput } : {}),
      ...(outputs && outputs.length > 0 ? { outputs } : {}),
      ...(input.steps ? { steps: normalizeSteps(input.steps) } : {}),
      x: 0,
      y: 0,
    };
  }

  private assertVersion(flow: FlowProject, expectedVersion: number): void {
    const actual = flow.version ?? 1;
    if (actual !== expectedVersion) {
      throw new McpToolError(
        'version_conflict',
        `Flow "${flow.name}" (${flow.id}) is at version ${actual}, but expected_version was ${expectedVersion}. Call get_flow first and retry with version ${actual}.`,
        { flow_id: flow.id, actual_version: actual, expected_version: expectedVersion }
      );
    }
  }

  // ===================== READ TOOLS (7) =====================

  async getGuide(topic: 'flows' | 'taste') {
    if (topic === 'flows') {
      const skill = loadNfaFlowsSkill();
      return {
        topic: 'flows',
        name: skill.manifest.name,
        content: skill.content,
        sha256: skill.manifest.files[0]?.sha256,
      };
    }
    const taste = await this.repo.readTaste();
    return {
      topic: 'taste',
      name: taste.manifest.name,
      version: taste.record.version,
      updated_at: taste.record.updatedAt,
      sha256: taste.manifest.files[0]?.sha256,
      content: taste.record.content,
    };
  }

  async listFlows() {
    const flows = await this.repo.listFlows();
    return {
      flows: flows.map((f) => {
        const doneCount = f.cards.filter((c) => c.status === 'completed').length;
        return {
          id: f.id,
          name: f.name,
          slug: f.slug,
          version: f.version ?? 1,
          card_count: f.cards.length,
          done_count: doneCount,
          updated_at: f.updatedAt,
          url: this.flowUrl(f.slug),
        };
      }),
    };
  }

  async getFlow(flowId: string, detail: 'summary' | 'full' = 'summary') {
    const flow = await this.repo.getFlowById(flowId);
    if (!flow) {
      throw new McpToolError('flow_not_found', `Flow "${flowId}" was not found.`);
    }

    if (detail === 'summary') {
      return {
        id: flow.id,
        name: flow.name,
        slug: flow.slug,
        version: flow.version ?? 1,
        url: this.flowUrl(flow.slug),
        cards: flow.cards.map((c) => ({
          id: c.id,
          tool: c.tool,
          task: c.task,
          ...(c.account ? { account: c.account } : {}),
          status: getUnifiedCardStatus(c),
        })),
        edges: flow.edges.map((e) => ({ source: e.source, target: e.target })),
      };
    }

    return {
      id: flow.id,
      name: flow.name,
      slug: flow.slug,
      version: flow.version ?? 1,
      updated_at: flow.updatedAt,
      url: this.flowUrl(flow.slug),
      cards: flow.cards.map((c) => formatCardCompact(c, flow.cards, flow.edges)),
      edges: flow.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
      })),
    };
  }

  async getStatus(flowId: string) {
    const flow = await this.repo.getFlowById(flowId);
    if (!flow) {
      throw new McpToolError('flow_not_found', `Flow "${flowId}" was not found.`);
    }

    const done: Array<{ id: string; task: string; tool: FlowToolId }> = [];
    const in_progress: Array<{ id: string; task: string; tool: FlowToolId }> = [];
    const in_review: Array<{ id: string; task: string; tool: FlowToolId }> = [];
    const ready: Array<{ id: string; task: string; tool: FlowToolId }> = [];
    const blocked: Array<{
      id: string;
      task: string;
      tool: FlowToolId;
      blocked_by: Array<{ id: string; task: string }>;
    }> = [];

    for (const card of flow.cards) {
      const status = getUnifiedCardStatus(card);
      if (status === 'completed') {
        done.push({ id: card.id, task: card.task, tool: card.tool });
      } else if (status === 'in_progress') {
        in_progress.push({ id: card.id, task: card.task, tool: card.tool });
      } else if (status === 'in_review') {
        in_review.push({ id: card.id, task: card.task, tool: card.tool });
      } else {
        const blockers = getBlockingAncestors(card.id, flow.cards, flow.edges);
        if (blockers.length === 0) {
          ready.push({ id: card.id, task: card.task, tool: card.tool });
        } else {
          blocked.push({
            id: card.id,
            task: card.task,
            tool: card.tool,
            blocked_by: blockers.map((b) => ({ id: b.id, task: b.task })),
          });
        }
      }
    }

    return {
      flow_id: flow.id,
      name: flow.name,
      version: flow.version ?? 1,
      url: this.flowUrl(flow.slug),
      done,
      in_progress,
      in_review,
      ready,
      blocked,
    };
  }

  async getCard(flowId: string, cardId: string) {
    const flow = await this.repo.getFlowById(flowId);
    if (!flow) {
      throw new McpToolError('flow_not_found', `Flow "${flowId}" was not found.`);
    }
    const card = flow.cards.find((c) => c.id === cardId);
    if (!card) {
      throw new McpToolError(
        'card_not_found',
        `Card "${cardId}" was not found in flow "${flow.name}".`
      );
    }
    return {
      flow_id: flow.id,
      flow_version: flow.version ?? 1,
      url: this.flowUrl(flow.slug),
      card: formatCardCompact(card, flow.cards, flow.edges),
    };
  }

  async searchCards(params: {
    query?: string;
    flow_id?: string;
    tool?: FlowToolId;
    account?: string;
    status?: FlowUnifiedStatus;
  }) {
    const flows = params.flow_id
      ? [await this.repo.getFlowById(params.flow_id)].filter(
          (f): f is FlowProject => f !== null
        )
      : await this.repo.listFlows();

    const q = params.query?.trim().toLowerCase() ?? '';
    const targetAccount = params.account
      ? sanitizeAccountName(params.account)
      : undefined;

    const matches: Array<{
      flow_id: string;
      flow_name: string;
      url: string;
      card: ReturnType<typeof formatCardCompact>;
    }> = [];

    for (const flow of flows) {
      for (const card of flow.cards) {
        if (params.tool && card.tool !== params.tool) continue;
        if (targetAccount && card.account !== targetAccount) continue;
        if (params.status && getUnifiedCardStatus(card) !== params.status) continue;
        if (q) {
          const outputsText = getCardOutputs(card)
            .map((o) => o.name)
            .join(' ');
          const stepsText = (card.steps ?? []).map((s) => s.text).join(' ');
          const haystack = `${card.task} ${card.actionable_step ?? ''} ${outputsText} ${stepsText}`.toLowerCase();
          if (!haystack.includes(q)) continue;
        }
        matches.push({
          flow_id: flow.id,
          flow_name: flow.name,
          url: this.flowUrl(flow.slug),
          card: formatCardCompact(card, flow.cards, flow.edges),
        });
      }
    }

    return { count: matches.length, matches };
  }

  async listAccounts() {
    const accounts = await this.repo.listAccounts();
    return { accounts };
  }

  // ===================== WRITE TOOLS (14) =====================

  async createFlow(params: {
    name: string;
    cards: McpCreateCardInput[];
    dry_run?: boolean;
    request_id: string;
  }) {
    const cleanRequestId = params.request_id.trim();
    if (!params.dry_run) {
      const prior = await this.repo.getIdempotentResult<Record<string, unknown>>(
        cleanRequestId
      );
      if (prior) {
        return { ...prior, idempotent_replay: true };
      }
    }

    await this.validateAccountsExist(params.cards.map((c) => c.account));

    const refToCardId = new Map<string, string>();
    const rawCards: FlowCard[] = [];

    for (const input of params.cards) {
      const card = this.buildCardFromInput(input);
      if (input.ref) {
        const refKey = input.ref.trim();
        if (refToCardId.has(refKey)) {
          throw new McpToolError(
            'duplicate_ref',
            `Duplicate card ref "${refKey}" in create_flow.`
          );
        }
        refToCardId.set(refKey, card.id);
      }
      rawCards.push(card);
    }

    const edges: FlowEdge[] = [];
    for (let i = 0; i < params.cards.length; i += 1) {
      const input = params.cards[i];
      const targetId = rawCards[i].id;
      for (const afterRef of input.after ?? []) {
        const sourceId = refToCardId.get(afterRef.trim());
        if (!sourceId) {
          throw new McpToolError(
            'unknown_ref',
            `Card "${input.ref ?? input.task}" references unknown upstream ref "${afterRef}".`,
            { unknown_ref: afterRef }
          );
        }
        if (!canConnectEdge(sourceId, targetId, edges)) {
          throw new McpToolError(
            'cycle_detected',
            `Connecting "${afterRef}" -> "${input.ref ?? input.task}" creates a cycle or duplicate edge.`
          );
        }
        edges.push({
          id: `e-${crypto.randomUUID().slice(0, 8)}`,
          source: sourceId,
          target: targetId,
        });
      }
    }

    const laidOutCards = layoutFlowCards(rawCards, edges, {
      preserveManual: false,
    });
    const warnings = analyzeFlowDryRun(laidOutCards, edges);

    if (params.dry_run) {
      return {
        dry_run: true,
        valid: true,
        card_count: laidOutCards.length,
        edge_count: edges.length,
        warnings,
        ref_map: Object.fromEntries(refToCardId),
      };
    }

    const cleanName = params.name.trim().slice(0, 64) || 'new flow';
    const slug = await this.ensureUniqueSlug(cleanName);
    const now = new Date().toISOString();
    const flow: FlowProject = {
      id: `flow-${crypto.randomUUID().slice(0, 8)}`,
      name: cleanName,
      slug,
      cards: laidOutCards,
      edges,
      viewport: { x: 48, y: 80, zoom: 0.84 },
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    const created = await this.repo.createFlow(flow, 'Created flow via MCP');
    const result = {
      flow_id: created.id,
      name: created.name,
      slug: created.slug,
      version: created.version ?? 1,
      url: this.flowUrl(created.slug),
      card_count: created.cards.length,
      edge_count: created.edges.length,
      ref_map: Object.fromEntries(refToCardId),
      warnings,
    };

    await this.repo.saveIdempotentResult(cleanRequestId, 'create_flow', result);
    return result;
  }

  async duplicateFlow(params: {
    flow_id: string;
    name: string;
    reset_status: boolean;
  }) {
    const source = await this.repo.getFlowById(params.flow_id);
    if (!source) {
      throw new McpToolError(
        'flow_not_found',
        `Flow "${params.flow_id}" was not found.`
      );
    }

    const cleanName = params.name.trim().slice(0, 64) || `${source.name} copy`;
    const slug = await this.ensureUniqueSlug(cleanName);
    const now = new Date().toISOString();

    const idMap = new Map<string, string>();
    const clonedCards: FlowCard[] = source.cards.map((c) => {
      const nextId = `c-${crypto.randomUUID().slice(0, 8)}`;
      idMap.set(c.id, nextId);
      const copy: FlowCard = {
        ...structuredClone(c),
        id: nextId,
      };
      if (params.reset_status) {
        copy.status = 'incomplete';
        copy.stage = 'draft';
        if (copy.steps) {
          copy.steps = copy.steps.map((s) => ({ ...s, status: 'pending' }));
        }
      }
      return copy;
    });

    const clonedEdges: FlowEdge[] = source.edges
      .map((e) => {
        const s = idMap.get(e.source);
        const t = idMap.get(e.target);
        if (!s || !t) return null;
        return {
          id: `e-${crypto.randomUUID().slice(0, 8)}`,
          source: s,
          target: t,
        };
      })
      .filter((e): e is FlowEdge => e !== null);

    const created = await this.repo.createFlow(
      {
        id: `flow-${crypto.randomUUID().slice(0, 8)}`,
        name: cleanName,
        slug,
        cards: clonedCards,
        edges: clonedEdges,
        viewport: { ...source.viewport },
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      `Duplicated from ${source.name}`
    );

    return {
      flow_id: created.id,
      name: created.name,
      slug: created.slug,
      version: created.version ?? 1,
      url: this.flowUrl(created.slug),
      card_count: created.cards.length,
      reset_status: params.reset_status,
    };
  }

  async addCards(params: {
    flow_id: string;
    cards: McpCreateCardInput[];
    expected_version: number;
  }) {
    const flow = await this.repo.getFlowById(params.flow_id);
    if (!flow) {
      throw new McpToolError('flow_not_found', `Flow "${params.flow_id}" was not found.`);
    }
    this.assertVersion(flow, params.expected_version);
    await this.validateAccountsExist(params.cards.map((c) => c.account));

    const existingIds = new Set(flow.cards.map((c) => c.id));
    const refToCardId = new Map<string, string>();
    const newCards: FlowCard[] = [];

    for (const input of params.cards) {
      const card = this.buildCardFromInput(input);
      if (input.ref) {
        const key = input.ref.trim();
        if (refToCardId.has(key) || existingIds.has(key)) {
          throw new McpToolError('duplicate_ref', `Ref "${key}" collides with an existing card.`);
        }
        refToCardId.set(key, card.id);
      }
      newCards.push(card);
    }

    const nextEdges: FlowEdge[] = [...flow.edges];
    for (let i = 0; i < params.cards.length; i += 1) {
      const input = params.cards[i];
      const targetId = newCards[i].id;
      for (const afterIdOrRef of input.after ?? []) {
        const key = afterIdOrRef.trim();
        const sourceId = existingIds.has(key) ? key : refToCardId.get(key);
        if (!sourceId) {
          throw new McpToolError(
            'unknown_ref',
            `Card "${input.ref ?? input.task}" references unknown card or ref "${afterIdOrRef}".`
          );
        }
        if (!canConnectEdge(sourceId, targetId, nextEdges)) {
          throw new McpToolError(
            'cycle_detected',
            `Connecting "${afterIdOrRef}" -> "${input.ref ?? input.task}" creates a cycle or duplicate edge.`
          );
        }
        nextEdges.push({
          id: `e-${crypto.randomUUID().slice(0, 8)}`,
          source: sourceId,
          target: targetId,
        });
      }
    }

    const combinedCards = layoutFlowCards([...flow.cards, ...newCards], nextEdges, {
      preserveManual: true,
    });

    const saved = await this.repo.saveFlowWithSnapshot({
      previous: flow,
      next: { ...flow, cards: combinedCards, edges: nextEdges },
      summary: `Added ${newCards.length} card(s)`,
    });

    return {
      flow_id: saved.id,
      version: saved.version ?? 1,
      url: this.flowUrl(saved.slug),
      added_card_ids: newCards.map((c) => c.id),
      ref_map: Object.fromEntries(refToCardId),
    };
  }

  async updateCards(params: {
    flow_id: string;
    updates: McpUpdateCardInput[];
    expected_version: number;
  }) {
    const flow = await this.repo.getFlowById(params.flow_id);
    if (!flow) {
      throw new McpToolError('flow_not_found', `Flow "${params.flow_id}" was not found.`);
    }
    this.assertVersion(flow, params.expected_version);
    await this.validateAccountsExist(params.updates.map((u) => u.account));

    const updateById = new Map(params.updates.map((u) => [u.card_id, u]));
    for (const u of params.updates) {
      if (!flow.cards.some((c) => c.id === u.card_id)) {
        throw new McpToolError(
          'card_not_found',
          `Card "${u.card_id}" does not exist in flow "${flow.name}".`
        );
      }
    }

    const nextCards = flow.cards.map((card) => {
      const patch = updateById.get(card.id);
      if (!patch) return card;

      const next: FlowCard = structuredClone(card);
      if (patch.tool !== undefined) next.tool = patch.tool;
      if (patch.task !== undefined) next.task = patch.task.trim();
      if (patch.account === null) delete next.account;
      else if (patch.account !== undefined) {
        if (next.tool === 'output') {
          throw new McpToolError(
            'invalid_output_card',
            'Output cards cannot have an account.'
          );
        }
        next.account = sanitizeAccountName(patch.account);
      }
      if (next.tool === 'output') delete next.account;

      if (patch.actionable_step === null) delete next.actionable_step;
      else if (patch.actionable_step !== undefined) {
        const clean = patch.actionable_step.trim();
        if (clean) next.actionable_step = clean;
        else delete next.actionable_step;
      }

      if (patch.type === null) delete next.type;
      else if (patch.type !== undefined) {
        if (patch.type.length > 0) next.type = patch.type;
        else delete next.type;
      }

      if (patch.output === null) delete next.output;
      else if (patch.output !== undefined) {
        const art = normalizeArtifact(patch.output);
        if (art.name) next.output = art;
        else delete next.output;
      }

      if (patch.outputs === null) {
        delete next.outputs;
      } else if (patch.outputs !== undefined) {
        const list = patch.outputs
          .map(normalizeArtifact)
          .filter((a) => a.name.length > 0);
        if (list.length > 0) {
          next.outputs = list;
          next.output = list[0];
        } else {
          delete next.outputs;
          delete next.output;
        }
      }

      if (patch.steps === null) delete next.steps;
      else if (patch.steps !== undefined) {
        const list = normalizeSteps(patch.steps);
        if (list && list.length > 0) next.steps = list;
        else delete next.steps;
      }

      return next;
    });

    const saved = await this.repo.saveFlowWithSnapshot({
      previous: flow,
      next: { ...flow, cards: nextCards },
      summary: `Updated ${params.updates.length} card(s)`,
    });

    return {
      flow_id: saved.id,
      version: saved.version ?? 1,
      url: this.flowUrl(saved.slug),
      updated_card_ids: params.updates.map((u) => u.card_id),
    };
  }

  async connectCards(params: {
    flow_id: string;
    add?: Array<{ source: string; target: string }>;
    remove?: Array<{ source: string; target: string }>;
    expected_version: number;
  }) {
    const flow = await this.repo.getFlowById(params.flow_id);
    if (!flow) {
      throw new McpToolError('flow_not_found', `Flow "${params.flow_id}" was not found.`);
    }
    this.assertVersion(flow, params.expected_version);

    const cardIds = new Set(flow.cards.map((c) => c.id));
    let nextEdges = [...flow.edges];

    for (const rem of params.remove ?? []) {
      nextEdges = nextEdges.filter(
        (e) => !(e.source === rem.source && e.target === rem.target)
      );
    }

    for (const add of params.add ?? []) {
      if (!cardIds.has(add.source) || !cardIds.has(add.target)) {
        throw new McpToolError(
          'card_not_found',
          `Cannot connect "${add.source}" -> "${add.target}": both cards must exist in this flow.`
        );
      }
      if (!canConnectEdge(add.source, add.target, nextEdges)) {
        throw new McpToolError(
          'cycle_detected',
          `Cannot connect "${add.source}" -> "${add.target}": would create a cycle or duplicate edge.`
        );
      }
      nextEdges.push({
        id: `e-${crypto.randomUUID().slice(0, 8)}`,
        source: add.source,
        target: add.target,
      });
    }

    // Re-layout non-manual cards cleanly after topology changes
    const laidOut = layoutFlowCards(flow.cards, nextEdges, {
      preserveManual: true,
    });

    const saved = await this.repo.saveFlowWithSnapshot({
      previous: flow,
      next: { ...flow, cards: laidOut, edges: nextEdges },
      summary: 'Updated card connections',
    });

    return {
      flow_id: saved.id,
      version: saved.version ?? 1,
      url: this.flowUrl(saved.slug),
      edge_count: saved.edges.length,
    };
  }

  async setStatus(params: {
    flow_id: string;
    changes: Array<{ card_id: string; status: string }>;
    expected_version: number;
  }) {
    const flow = await this.repo.getFlowById(params.flow_id);
    if (!flow) {
      throw new McpToolError('flow_not_found', `Flow "${params.flow_id}" was not found.`);
    }
    this.assertVersion(flow, params.expected_version);

    const normalizedChanges = params.changes.map((c) => {
      const norm = normalizeUnifiedStatusInput(c.status);
      if (!norm) {
        throw new McpToolError(
          'invalid_status',
          `Invalid status "${c.status}". Use draft, in_progress, in_review, or completed.`
        );
      }
      return { card_id: c.card_id, status: norm };
    });

    // Uses the exact same shared invariant engine as the UI!
    const result = applyUnifiedCardStatuses(
      flow.cards,
      flow.edges,
      normalizedChanges
    );

    if (!result.ok) {
      throw new McpToolError('status_blocked', result.error, {
        card_id: result.cardId,
        blocking_card_ids: result.blockingCardIds,
      });
    }

    const saved = await this.repo.saveFlowWithSnapshot({
      previous: flow,
      next: { ...flow, cards: result.cards },
      summary: `Updated status on ${normalizedChanges.length} card(s)`,
    });

    return {
      flow_id: saved.id,
      version: saved.version ?? 1,
      url: this.flowUrl(saved.slug),
      updated: normalizedChanges.map((c) => {
        const card = saved.cards.find((item) => item.id === c.card_id);
        return {
          card_id: c.card_id,
          status: card ? getUnifiedCardStatus(card) : c.status,
        };
      }),
    };
  }

  async deleteCards(params: {
    flow_id: string;
    card_ids: string[];
    reconnect: boolean;
    expected_version: number;
  }) {
    const flow = await this.repo.getFlowById(params.flow_id);
    if (!flow) {
      throw new McpToolError('flow_not_found', `Flow "${params.flow_id}" was not found.`);
    }
    this.assertVersion(flow, params.expected_version);

    const removeSet = new Set(params.card_ids);
    const missing = params.card_ids.filter(
      (id) => !flow.cards.some((c) => c.id === id)
    );
    if (missing.length > 0) {
      throw new McpToolError(
        'card_not_found',
        `Card(s) not found in flow "${flow.name}": ${missing.join(', ')}.`
      );
    }

    const remainingCards = flow.cards.filter((c) => !removeSet.has(c.id));
    const nextEdges = flow.edges.filter(
      (e) => !removeSet.has(e.source) && !removeSet.has(e.target)
    );

    if (params.reconnect) {
      // Find surviving nearest upstream predecessors and surviving downstream successors across deleted nodes
      const parents = new Map<string, string[]>();
      const children = new Map<string, string[]>();
      for (const e of flow.edges) {
        const p = parents.get(e.target) ?? [];
        p.push(e.source);
        parents.set(e.target, p);
        const ch = children.get(e.source) ?? [];
        ch.push(e.target);
        children.set(e.source, ch);
      }

      const findSurvivingUpstream = (startId: string): Set<string> => {
        const result = new Set<string>();
        const stack = [...(parents.get(startId) ?? [])];
        const visited = new Set<string>();
        while (stack.length > 0) {
          const cur = stack.pop()!;
          if (visited.has(cur)) continue;
          visited.add(cur);
          if (removeSet.has(cur)) {
            for (const p of parents.get(cur) ?? []) stack.push(p);
          } else {
            result.add(cur);
          }
        }
        return result;
      };

      const findSurvivingDownstream = (startId: string): Set<string> => {
        const result = new Set<string>();
        const stack = [...(children.get(startId) ?? [])];
        const visited = new Set<string>();
        while (stack.length > 0) {
          const cur = stack.pop()!;
          if (visited.has(cur)) continue;
          visited.add(cur);
          if (removeSet.has(cur)) {
            for (const c of children.get(cur) ?? []) stack.push(c);
          } else {
            result.add(cur);
          }
        }
        return result;
      };

      for (const deletedId of removeSet) {
        const ups = findSurvivingUpstream(deletedId);
        const downs = findSurvivingDownstream(deletedId);
        for (const u of ups) {
          for (const d of downs) {
            if (canConnectEdge(u, d, nextEdges)) {
              nextEdges.push({
                id: `e-${crypto.randomUUID().slice(0, 8)}`,
                source: u,
                target: d,
              });
            }
          }
        }
      }
    }

    const laidOut = layoutFlowCards(remainingCards, nextEdges, {
      preserveManual: true,
    });

    const saved = await this.repo.saveFlowWithSnapshot({
      previous: flow,
      next: { ...flow, cards: laidOut, edges: nextEdges },
      summary: `Deleted ${params.card_ids.length} card(s)`,
    });

    return {
      flow_id: saved.id,
      version: saved.version ?? 1,
      url: this.flowUrl(saved.slug),
      deleted_card_ids: params.card_ids,
      remaining_card_count: saved.cards.length,
    };
  }

  async renameFlow(params: { flow_id: string; name: string }) {
    const flow = await this.repo.getFlowById(params.flow_id);
    if (!flow) {
      throw new McpToolError('flow_not_found', `Flow "${params.flow_id}" was not found.`);
    }
    const cleanName = params.name.trim().slice(0, 64);
    if (!cleanName) {
      throw new McpToolError('invalid_name', 'Flow name cannot be empty.');
    }
    const slug = await this.ensureUniqueSlug(cleanName, flow.id);
    const saved = await this.repo.saveFlowWithSnapshot({
      previous: flow,
      next: { ...flow, name: cleanName, slug },
      summary: `Renamed flow to "${cleanName}"`,
    });

    return {
      flow_id: saved.id,
      name: saved.name,
      slug: saved.slug,
      version: saved.version ?? 1,
      url: this.flowUrl(saved.slug),
    };
  }

  async deleteFlow(flowId: string) {
    const flow = await this.repo.getFlowById(flowId);
    if (!flow) {
      throw new McpToolError('flow_not_found', `Flow "${flowId}" was not found.`);
    }
    const deleted = await this.repo.softDeleteFlow(flowId);
    return {
      flow_id: flowId,
      name: flow.name,
      soft_deleted: deleted,
    };
  }

  async undoChange(flowId: string) {
    const flow = await this.repo.getFlowById(flowId);
    if (!flow) {
      throw new McpToolError('flow_not_found', `Flow "${flowId}" was not found.`);
    }
    const snap = await this.repo.popLatestFlowSnapshot(flowId);
    if (!snap) {
      throw new McpToolError(
        'nothing_to_undo',
        `Flow "${flow.name}" has no earlier snapshot to restore.`
      );
    }

    const saved = await this.repo.saveFlowWithSnapshot({
      previous: flow,
      next: {
        ...flow,
        cards: snap.cards,
        edges: snap.edges,
      },
      summary: `Undid change (restored v${snap.version})`,
    });

    return {
      flow_id: saved.id,
      version: saved.version ?? 1,
      restored_from_version: snap.version,
      url: this.flowUrl(saved.slug),
      card_count: saved.cards.length,
    };
  }

  async createAccount(rawName: string) {
    const clean = sanitizeAccountName(rawName);
    if (!clean) {
      throw new McpToolError(
        'invalid_account',
        'Account name must be a non-empty short single word (no spaces).'
      );
    }
    await this.repo.createAccount(clean);
    return { account: clean, accounts: await this.repo.listAccounts() };
  }

  async deleteAccount(rawName: string) {
    const clean = sanitizeAccountName(rawName);
    if (!clean) {
      throw new McpToolError('invalid_account', 'Provide a valid account name.');
    }

    const flows = await this.repo.listFlows();
    const inUse: Array<{ flow_id: string; flow_name: string; card_id: string; task: string }> = [];
    for (const flow of flows) {
      for (const card of flow.cards) {
        if (card.account === clean) {
          inUse.push({
            flow_id: flow.id,
            flow_name: flow.name,
            card_id: card.id,
            task: card.task,
          });
        }
      }
    }

    if (inUse.length > 0) {
      throw new McpToolError(
        'account_in_use',
        `Cannot delete account "${clean}" because it is still used by ${inUse.length} card(s). Reassign or clear those cards first.`,
        { account: clean, used_by: inUse }
      );
    }

    const deleted = await this.repo.deleteAccount(clean);
    if (!deleted) {
      throw new McpToolError(
        'account_not_found',
        `Account "${clean}" was not found.`
      );
    }
    return { deleted: clean, accounts: await this.repo.listAccounts() };
  }

  async updateTaste(params: {
    expected_version: number;
    summary: string;
    edits?: TasteSectionEdit[];
    full_text?: string;
  }) {
    const res = await this.repo.updateTaste({
      expectedVersion: params.expected_version,
      summary: params.summary,
      edits: params.edits,
      fullText: params.full_text,
    });
    if (!res.ok) {
      throw new McpToolError(
        res.status === 409 ? 'version_conflict' : 'invalid_taste',
        res.error
      );
    }
    return {
      version: res.record.version,
      updated_at: res.record.updatedAt,
      byte_length: res.record.byteLength,
      sha256: `sha256:${res.record.sha256}`,
      settings_url: `${this.origin.replace(/\/+$/, '')}/settings`,
    };
  }

  async restoreTaste(version: number) {
    const res = await this.repo.restoreTaste(version);
    if (!res.ok) {
      throw new McpToolError(
        res.status === 404 ? 'version_not_found' : 'restore_failed',
        res.error
      );
    }
    return {
      restored_from_version: version,
      version: res.record.version,
      updated_at: res.record.updatedAt,
      sha256: `sha256:${res.record.sha256}`,
    };
  }
}
