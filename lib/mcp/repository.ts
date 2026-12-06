import {
  collectAccounts,
  migrateFlowProject,
  toMinimalCardJson,
} from '@/lib/flow/engine';
import type { FlowCard, FlowEdge, FlowProject } from '@/lib/flow/types';
import {
  applyTasteSectionEdits,
  buildSkillManifest,
  DEFAULT_FLOW_TASTE,
  FLOW_TASTE_NAME,
  sha256Hex,
  utf8ByteLength,
  validateSkillMarkdown,
  type SkillManifest,
  type TasteSectionEdit,
} from '@/lib/skills/frontmatter';
import {
  readFlowTaste,
  restoreFlowTasteVersion,
  saveFlowTaste,
  type FlowTasteRecord,
  type FlowTasteVersionSummary,
} from '@/lib/skills/taste';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

export interface FlowSnapshot {
  version: number;
  summary: string;
  cards: FlowCard[];
  edges: FlowEdge[];
  createdAt: string;
}

export interface NfaMcpRepository {
  listFlows(): Promise<FlowProject[]>;
  getFlowById(flowId: string): Promise<FlowProject | null>;
  createFlow(flow: FlowProject, summary: string): Promise<FlowProject>;
  saveFlowWithSnapshot(params: {
    previous: FlowProject;
    next: FlowProject;
    summary: string;
  }): Promise<FlowProject>;
  softDeleteFlow(flowId: string): Promise<boolean>;
  popLatestFlowSnapshot(flowId: string): Promise<FlowSnapshot | null>;

  listAccounts(): Promise<string[]>;
  createAccount(name: string): Promise<string>;
  deleteAccount(name: string): Promise<boolean>;

  getIdempotentResult<T>(requestId: string): Promise<T | null>;
  saveIdempotentResult(
    requestId: string,
    toolName: string,
    response: unknown
  ): Promise<void>;

  readTaste(): Promise<{
    record: FlowTasteRecord;
    manifest: SkillManifest;
    history: FlowTasteVersionSummary[];
  }>;
  updateTaste(params: {
    expectedVersion: number;
    summary: string;
    fullText?: string;
    edits?: TasteSectionEdit[];
  }): Promise<
    | { ok: true; record: FlowTasteRecord }
    | { ok: false; status: number; error: string }
  >;
  restoreTaste(
    version: number
  ): Promise<
    | { ok: true; record: FlowTasteRecord }
    | { ok: false; status: number; error: string }
  >;
}

interface StoredHistoryEntry {
  version: number;
  summary: string;
  cards: unknown[];
  edges: unknown[];
  createdAt: string;
}

/**
 * Production repository backed by the 4-table Supabase schema (`flows` + `app_state`).
 */
export class SupabaseMcpRepository implements NfaMcpRepository {
  private getClient() {
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Supabase admin client is not configured.');
    }
    return admin;
  }

  private mapRow(row: Record<string, unknown>): FlowProject | null {
    return migrateFlowProject({
      id: row.id,
      name: row.name,
      slug: row.slug,
      cards: row.cards,
      edges: row.edges,
      viewport: row.viewport,
      version: typeof row.version === 'number' ? row.version : 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deletedAt: typeof row.deleted_at === 'string' ? row.deleted_at : null,
    });
  }

  private parseHistory(raw: unknown): StoredHistoryEntry[] {
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (item): item is StoredHistoryEntry =>
        Boolean(item && typeof item === 'object' && typeof (item as { version?: unknown }).version === 'number')
    );
  }

  async listFlows(): Promise<FlowProject[]> {
    const supabase = this.getClient();
    const { data, error } = await supabase
      .from('flows')
      .select(
        'id, name, slug, cards, edges, viewport, version, created_at, updated_at, deleted_at'
      )
      .is('deleted_at', null)
      .order('position', { ascending: true });

    if (error) throw new Error(error.message);
    return (data ?? [])
      .map((r) => this.mapRow(r as Record<string, unknown>))
      .filter((f): f is FlowProject => f !== null);
  }

  async getFlowById(flowId: string): Promise<FlowProject | null> {
    const supabase = this.getClient();
    const { data, error } = await supabase
      .from('flows')
      .select(
        'id, name, slug, cards, edges, viewport, version, created_at, updated_at, deleted_at'
      )
      .eq('id', flowId)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) return null;
    return this.mapRow(data as Record<string, unknown>);
  }

  async createFlow(flow: FlowProject, summary: string): Promise<FlowProject> {
    const supabase = this.getClient();
    const existing = await this.listFlows();
    const nextPosition = (existing.length + 1) * 1000;
    const minCards = flow.cards.map(toMinimalCardJson);
    const minEdges = flow.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
    }));

    const initialHistory: StoredHistoryEntry[] = [
      {
        version: flow.version ?? 1,
        summary,
        cards: minCards,
        edges: minEdges,
        createdAt: flow.createdAt,
      },
    ];

    const { error } = await supabase.from('flows').insert({
      id: flow.id,
      name: flow.name,
      slug: flow.slug,
      cards: minCards,
      edges: minEdges,
      viewport: flow.viewport,
      position: nextPosition,
      version: flow.version ?? 1,
      history: initialHistory,
      created_at: flow.createdAt,
      updated_at: flow.updatedAt,
      deleted_at: null,
    });

    if (error) throw new Error(error.message);
    return flow;
  }

  async saveFlowWithSnapshot(params: {
    previous: FlowProject;
    next: FlowProject;
    summary: string;
  }): Promise<FlowProject> {
    const supabase = this.getClient();
    const prevVersion = params.previous.version ?? 1;
    const nextVersion = prevVersion + 1;

    const { data: existingRow } = await supabase
      .from('flows')
      .select('history')
      .eq('id', params.previous.id)
      .maybeSingle();

    const history = this.parseHistory(existingRow?.history).filter(
      (h) => h.version !== prevVersion
    );
    history.push({
      version: prevVersion,
      summary: params.summary,
      cards: params.previous.cards.map(toMinimalCardJson),
      edges: params.previous.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
      })),
      createdAt: params.previous.updatedAt,
    });
    const trimmedHistory = history.slice(-30);

    const updatedAt = new Date().toISOString();
    const { data, error } = await supabase
      .from('flows')
      .update({
        name: params.next.name,
        slug: params.next.slug,
        cards: params.next.cards.map(toMinimalCardJson),
        edges: params.next.edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
        })),
        viewport: params.next.viewport,
        version: nextVersion,
        history: trimmedHistory,
        updated_at: updatedAt,
      })
      .eq('id', params.next.id)
      .eq('version', prevVersion)
      .is('deleted_at', null)
      .select('id')
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) {
      throw new Error(
        `Version conflict while saving flow "${params.next.id}". Re-read the flow and try again.`
      );
    }

    return {
      ...params.next,
      version: nextVersion,
      updatedAt,
    };
  }

  async softDeleteFlow(flowId: string): Promise<boolean> {
    const supabase = this.getClient();
    const { data, error } = await supabase
      .from('flows')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', flowId)
      .is('deleted_at', null)
      .select('id')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return Boolean(data?.id);
  }

  async popLatestFlowSnapshot(flowId: string): Promise<FlowSnapshot | null> {
    const supabase = this.getClient();
    const { data, error } = await supabase
      .from('flows')
      .select('id, name, slug, cards, edges, viewport, version, history, created_at, updated_at')
      .eq('id', flowId)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) return null;

    const current = this.mapRow(data as Record<string, unknown>);
    if (!current) return null;

    const curVer = current.version ?? 1;
    const history = this.parseHistory(data.history);
    let bestIdx = -1;
    let bestVer = -1;
    for (let i = 0; i < history.length; i += 1) {
      if (history[i]!.version < curVer && history[i]!.version > bestVer) {
        bestVer = history[i]!.version;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) return null;

    const [popped] = history.splice(bestIdx, 1);
    await supabase
      .from('flows')
      .update({ history })
      .eq('id', flowId);

    const migrated = migrateFlowProject({
      ...current,
      cards: popped!.cards,
      edges: popped!.edges,
    });

    return {
      version: Number(popped!.version),
      summary: typeof popped!.summary === 'string' ? popped!.summary : '',
      cards: migrated?.cards ?? [],
      edges: migrated?.edges ?? [],
      createdAt:
        typeof popped!.createdAt === 'string'
          ? popped!.createdAt
          : new Date().toISOString(),
    };
  }

  private async readFlowsMeta(): Promise<{ accounts: string[]; activeFlowId: string | null }> {
    const supabase = this.getClient();
    const { data } = await supabase
      .from('app_state')
      .select('value')
      .eq('key', 'flows_meta')
      .maybeSingle();
    const val = (data?.value as { accounts?: unknown; activeFlowId?: unknown } | null) ?? {};
    const accounts = Array.isArray(val.accounts)
      ? val.accounts.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
      : [];
    const activeFlowId = typeof val.activeFlowId === 'string' ? val.activeFlowId : null;
    return { accounts, activeFlowId };
  }

  private async writeFlowsMeta(meta: { accounts: string[]; activeFlowId: string | null }) {
    const supabase = this.getClient();
    const { error } = await supabase.from('app_state').upsert(
      {
        key: 'flows_meta',
        value: meta,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
    if (error) throw new Error(error.message);
  }

  async listAccounts(): Promise<string[]> {
    const [meta, flows] = await Promise.all([this.readFlowsMeta(), this.listFlows()]);
    return collectAccounts(flows, meta.accounts).sort();
  }

  async createAccount(name: string): Promise<string> {
    const meta = await this.readFlowsMeta();
    const next = Array.from(new Set([...meta.accounts, name])).sort();
    await this.writeFlowsMeta({ ...meta, accounts: next });
    return name;
  }

  async deleteAccount(name: string): Promise<boolean> {
    const meta = await this.readFlowsMeta();
    if (!meta.accounts.includes(name)) return false;
    const next = meta.accounts.filter((a) => a !== name);
    await this.writeFlowsMeta({ ...meta, accounts: next });
    return true;
  }

  async getIdempotentResult<T>(requestId: string): Promise<T | null> {
    const supabase = this.getClient();
    const { data } = await supabase
      .from('app_state')
      .select('value')
      .eq('key', 'mcp_requests')
      .maybeSingle();
    const map =
      (data?.value as Record<string, { response?: T }> | null) ?? {};
    return map[requestId]?.response ?? null;
  }

  async saveIdempotentResult(
    requestId: string,
    toolName: string,
    response: unknown
  ): Promise<void> {
    const supabase = this.getClient();
    const { data } = await supabase
      .from('app_state')
      .select('value')
      .eq('key', 'mcp_requests')
      .maybeSingle();

    const map =
      data?.value && typeof data.value === 'object'
        ? { ...(data.value as Record<string, { toolName: string; response: unknown; createdAt: string }>) }
        : {};

    map[requestId] = {
      toolName,
      response,
      createdAt: new Date().toISOString(),
    };

    // Keep latest 200 idempotent request receipts
    const entries = Object.entries(map);
    if (entries.length > 200) {
      entries.sort((a, b) =>
        (b[1]?.createdAt ?? '').localeCompare(a[1]?.createdAt ?? '')
      );
      const pruned = Object.fromEntries(entries.slice(0, 200));
      await supabase.from('app_state').upsert(
        { key: 'mcp_requests', value: pruned, updated_at: new Date().toISOString() },
        { onConflict: 'key' }
      );
      return;
    }

    await supabase.from('app_state').upsert(
      { key: 'mcp_requests', value: map, updated_at: new Date().toISOString() },
      { onConflict: 'key' }
    );
  }

  async readTaste() {
    return readFlowTaste();
  }

  async updateTaste(params: {
    expectedVersion: number;
    summary: string;
    fullText?: string;
    edits?: TasteSectionEdit[];
  }) {
    return saveFlowTaste(params);
  }

  async restoreTaste(version: number) {
    return restoreFlowTasteVersion(version);
  }
}

/**
 * Pure in-memory repository for unit and end-to-end MCP protocol testing.
 */
export class MemoryMcpRepository implements NfaMcpRepository {
  private flows = new Map<string, FlowProject>();
  private snapshots = new Map<string, FlowSnapshot[]>();
  private accounts = new Set<string>();
  private requests = new Map<string, unknown>();
  private tasteRecord: FlowTasteRecord;
  private tasteHistory: FlowTasteVersionSummary[];

  constructor(seed?: {
    flows?: FlowProject[];
    accounts?: string[];
    taste?: string;
  }) {
    for (const flow of seed?.flows ?? []) {
      this.flows.set(flow.id, structuredClone(flow));
    }
    for (const acc of seed?.accounts ?? []) {
      this.accounts.add(acc);
    }
    const content = seed?.taste ?? DEFAULT_FLOW_TASTE;
    const now = new Date().toISOString();
    this.tasteRecord = {
      content,
      version: 1,
      updatedAt: now,
      byteLength: utf8ByteLength(content),
      sha256: sha256Hex(content),
    };
    this.tasteHistory = [
      {
        version: 1,
        summary: 'Initial taste',
        createdAt: now,
        content,
      },
    ];
  }

  async listFlows(): Promise<FlowProject[]> {
    return [...this.flows.values()]
      .filter((f) => !f.deletedAt)
      .map((f) => structuredClone(f));
  }

  async getFlowById(flowId: string): Promise<FlowProject | null> {
    const f = this.flows.get(flowId);
    if (!f || f.deletedAt) return null;
    return structuredClone(f);
  }

  async createFlow(flow: FlowProject, summary: string): Promise<FlowProject> {
    const saved = structuredClone({ ...flow, version: flow.version ?? 1 });
    this.flows.set(saved.id, saved);
    this.snapshots.set(saved.id, [
      {
        version: saved.version ?? 1,
        summary,
        cards: structuredClone(saved.cards),
        edges: structuredClone(saved.edges),
        createdAt: saved.createdAt,
      },
    ]);
    return structuredClone(saved);
  }

  async saveFlowWithSnapshot(params: {
    previous: FlowProject;
    next: FlowProject;
    summary: string;
  }): Promise<FlowProject> {
    const current = this.flows.get(params.next.id);
    if (!current || current.deletedAt) {
      throw new Error(`Flow "${params.next.id}" not found.`);
    }
    const prevVersion = current.version ?? 1;
    if ((params.previous.version ?? 1) !== prevVersion) {
      throw new Error(`Version conflict on flow "${params.next.id}".`);
    }

    const list = this.snapshots.get(current.id) ?? [];
    list.push({
      version: prevVersion,
      summary: params.summary,
      cards: structuredClone(current.cards),
      edges: structuredClone(current.edges),
      createdAt: current.updatedAt,
    });
    this.snapshots.set(current.id, list);

    const saved: FlowProject = structuredClone({
      ...params.next,
      version: prevVersion + 1,
      updatedAt: new Date().toISOString(),
    });
    this.flows.set(saved.id, saved);
    return structuredClone(saved);
  }

  async softDeleteFlow(flowId: string): Promise<boolean> {
    const f = this.flows.get(flowId);
    if (!f || f.deletedAt) return false;
    f.deletedAt = new Date().toISOString();
    return true;
  }

  async popLatestFlowSnapshot(flowId: string): Promise<FlowSnapshot | null> {
    const list = this.snapshots.get(flowId);
    if (!list || list.length === 0) return null;
    const current = this.flows.get(flowId);
    const curVer = current?.version ?? 1;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (list[i]!.version < curVer) {
        const [snap] = list.splice(i, 1);
        return structuredClone(snap!);
      }
    }
    return null;
  }

  async listAccounts(): Promise<string[]> {
    const flows = await this.listFlows();
    return collectAccounts(flows, [...this.accounts]).sort();
  }

  async createAccount(name: string): Promise<string> {
    this.accounts.add(name);
    return name;
  }

  async deleteAccount(name: string): Promise<boolean> {
    return this.accounts.delete(name);
  }

  async getIdempotentResult<T>(requestId: string): Promise<T | null> {
    return (this.requests.get(requestId) as T) ?? null;
  }

  async saveIdempotentResult(
    requestId: string,
    _toolName: string,
    response: unknown
  ): Promise<void> {
    this.requests.set(requestId, structuredClone(response));
  }

  async readTaste() {
    return {
      record: structuredClone(this.tasteRecord),
      manifest: buildSkillManifest(this.tasteRecord.content, FLOW_TASTE_NAME),
      history: [...this.tasteHistory].sort((a, b) => b.version - a.version),
    };
  }

  async updateTaste(params: {
    expectedVersion: number;
    summary: string;
    fullText?: string;
    edits?: TasteSectionEdit[];
  }) {
    if (params.expectedVersion !== this.tasteRecord.version) {
      return {
        ok: false as const,
        status: 409,
        error: `Version conflict: expected flow-taste v${params.expectedVersion}, current is v${this.tasteRecord.version}.`,
      };
    }

    let nextContent: string;
    if (typeof params.fullText === 'string') {
      const valid = validateSkillMarkdown(params.fullText, FLOW_TASTE_NAME);
      if (!valid.ok) {
        return { ok: false as const, status: 400, error: valid.error };
      }
      nextContent = params.fullText;
    } else if (params.edits && params.edits.length > 0) {
      const edited = applyTasteSectionEdits(this.tasteRecord.content, params.edits);
      if (!edited.ok) {
        return { ok: false as const, status: 400, error: edited.error };
      }
      nextContent = edited.nextMarkdown;
    } else {
      return {
        ok: false as const,
        status: 400,
        error: 'Provide either full_text or edits.',
      };
    }

    const nextVersion = this.tasteRecord.version + 1;
    const now = new Date().toISOString();
    this.tasteRecord = {
      content: nextContent,
      version: nextVersion,
      updatedAt: now,
      byteLength: utf8ByteLength(nextContent),
      sha256: sha256Hex(nextContent),
    };
    this.tasteHistory.push({
      version: nextVersion,
      summary: params.summary || 'Updated taste',
      createdAt: now,
      content: nextContent,
    });
    return { ok: true as const, record: structuredClone(this.tasteRecord) };
  }

  async restoreTaste(version: number) {
    const match = this.tasteHistory.find((h) => h.version === version);
    if (!match) {
      return {
        ok: false as const,
        status: 404,
        error: `flow-taste version v${version} not found.`,
      };
    }
    return this.updateTaste({
      expectedVersion: this.tasteRecord.version,
      summary: `Restored from v${version}`,
      fullText: match.content,
    });
  }
}
