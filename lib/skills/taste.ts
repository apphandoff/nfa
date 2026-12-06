import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  applyTasteSectionEdits,
  buildSkillManifest,
  DEFAULT_FLOW_TASTE,
  FLOW_TASTE_NAME,
  NFA_FLOWS_NAME,
  sha256Hex,
  utf8ByteLength,
  validateSkillMarkdown,
  type SkillManifest,
  type TasteSectionEdit,
} from '@/lib/skills/frontmatter';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

export interface FlowTasteRecord {
  content: string;
  version: number;
  updatedAt: string;
  byteLength: number;
  sha256: string;
}

export interface FlowTasteVersionSummary {
  version: number;
  summary: string;
  createdAt: string;
  content: string;
}

// Dev-preview in-memory state when running locally without a Supabase project
const globalTaste = globalThis as unknown as {
  __nfaDevTaste?: {
    current: FlowTasteRecord;
    history: FlowTasteVersionSummary[];
  };
};

function getDevTasteState() {
  if (!globalTaste.__nfaDevTaste) {
    const now = new Date().toISOString();
    globalTaste.__nfaDevTaste = {
      current: {
        content: DEFAULT_FLOW_TASTE,
        version: 1,
        updatedAt: now,
        byteLength: utf8ByteLength(DEFAULT_FLOW_TASTE),
        sha256: sha256Hex(DEFAULT_FLOW_TASTE),
      },
      history: [
        {
          version: 1,
          summary: 'Default taste',
          createdAt: now,
          content: DEFAULT_FLOW_TASTE,
        },
      ],
    };
  }
  return globalTaste.__nfaDevTaste;
}

let cachedNfaFlowsContent: string | null = null;

/**
 * Loads the committed read-only `nfa-flows` skill from `/skills/nfa-flows/SKILL.md`.
 */
export function loadNfaFlowsSkill(): {
  content: string;
  manifest: SkillManifest;
} {
  if (!cachedNfaFlowsContent) {
    const filePath = path.join(process.cwd(), 'skills', 'nfa-flows', 'SKILL.md');
    cachedNfaFlowsContent = readFileSync(filePath, 'utf8');
  }
  return {
    content: cachedNfaFlowsContent,
    manifest: buildSkillManifest(cachedNfaFlowsContent, NFA_FLOWS_NAME),
  };
}

/**
 * Reads `flow-taste` fresh from Supabase on every call so agent/settings updates
 * immediately reflect in `skills/list`, `skills/get`, and `resources/read`.
 */
export async function readFlowTaste(options?: {
  useDevMemory?: boolean;
}): Promise<{
  record: FlowTasteRecord;
  manifest: SkillManifest;
  history: FlowTasteVersionSummary[];
}> {
  const admin = options?.useDevMemory ? null : getSupabaseAdmin();
  if (!admin) {
    const dev = getDevTasteState();
    return {
      record: dev.current,
      manifest: buildSkillManifest(dev.current.content, FLOW_TASTE_NAME),
      history: [...dev.history].sort((a, b) => b.version - a.version),
    };
  }

  const [currentRes, historyRes] = await Promise.all([
    admin
      .from('flow_taste')
      .select('content, version, updated_at')
      .eq('id', 'default')
      .maybeSingle(),
    admin
      .from('flow_taste_versions')
      .select('version, summary, content, created_at')
      .order('version', { ascending: false })
      .limit(30),
  ]);

  const rawContent =
    typeof currentRes.data?.content === 'string' &&
    currentRes.data.content.trim().length > 0
      ? currentRes.data.content
      : DEFAULT_FLOW_TASTE;

  const validated = validateSkillMarkdown(rawContent, FLOW_TASTE_NAME);
  const safeContent = validated.ok ? rawContent : DEFAULT_FLOW_TASTE;
  const version =
    typeof currentRes.data?.version === 'number' ? currentRes.data.version : 1;
  const updatedAt =
    typeof currentRes.data?.updated_at === 'string'
      ? currentRes.data.updated_at
      : new Date().toISOString();

  const record: FlowTasteRecord = {
    content: safeContent,
    version,
    updatedAt,
    byteLength: utf8ByteLength(safeContent),
    sha256: sha256Hex(safeContent),
  };

  const history: FlowTasteVersionSummary[] = Array.isArray(historyRes.data)
    ? historyRes.data.map((row) => ({
        version: Number(row.version),
        summary: typeof row.summary === 'string' ? row.summary : '',
        content: typeof row.content === 'string' ? row.content : '',
        createdAt:
          typeof row.created_at === 'string'
            ? row.created_at
            : new Date().toISOString(),
      }))
    : [];

  return {
    record,
    manifest: buildSkillManifest(safeContent, FLOW_TASTE_NAME),
    history,
  };
}

export async function saveFlowTaste(params: {
  fullText?: string;
  edits?: TasteSectionEdit[];
  summary?: string;
  expectedVersion?: number;
  useDevMemory?: boolean;
}): Promise<
  | { ok: true; record: FlowTasteRecord }
  | { ok: false; status: number; error: string }
> {
  const { record: current } = await readFlowTaste({
    useDevMemory: params.useDevMemory,
  });

  if (
    typeof params.expectedVersion === 'number' &&
    params.expectedVersion !== current.version
  ) {
    return {
      ok: false,
      status: 409,
      error: `Version conflict: expected flow-taste v${params.expectedVersion}, but current version is v${current.version}. Read the latest version and try again.`,
    };
  }

  let nextContent: string;
  if (typeof params.fullText === 'string') {
    const valid = validateSkillMarkdown(params.fullText, FLOW_TASTE_NAME);
    if (!valid.ok) {
      return { ok: false, status: 400, error: valid.error };
    }
    nextContent = params.fullText;
  } else if (Array.isArray(params.edits) && params.edits.length > 0) {
    const edited = applyTasteSectionEdits(current.content, params.edits);
    if (!edited.ok) {
      return { ok: false, status: 400, error: edited.error };
    }
    nextContent = edited.nextMarkdown;
  } else {
    return {
      ok: false,
      status: 400,
      error: 'Provide either full_text or a non-empty edits list.',
    };
  }

  const nextVersion = current.version + 1;
  const now = new Date().toISOString();
  const cleanSummary = (params.summary ?? '').trim().slice(0, 200) || 'Updated taste';

  const admin = params.useDevMemory ? null : getSupabaseAdmin();
  if (!admin) {
    const dev = getDevTasteState();
    // Preserve prior version if not yet recorded
    if (!dev.history.some((h) => h.version === current.version)) {
      dev.history.push({
        version: current.version,
        summary: 'Previous version',
        createdAt: current.updatedAt,
        content: current.content,
      });
    }
    dev.current = {
      content: nextContent,
      version: nextVersion,
      updatedAt: now,
      byteLength: utf8ByteLength(nextContent),
      sha256: sha256Hex(nextContent),
    };
    dev.history.push({
      version: nextVersion,
      summary: cleanSummary,
      createdAt: now,
      content: nextContent,
    });
    return { ok: true, record: dev.current };
  }

  // Save prior snapshot into flow_taste_versions if missing, then update current & record new version
  await admin.from('flow_taste_versions').upsert(
    {
      version: current.version,
      content: current.content,
      summary: 'Saved snapshot',
      created_at: current.updatedAt,
    },
    { onConflict: 'version', ignoreDuplicates: true }
  );

  const { error: updateError } = await admin
    .from('flow_taste')
    .upsert(
      {
        id: 'default',
        content: nextContent,
        version: nextVersion,
        updated_at: now,
      },
      { onConflict: 'id' }
    );

  if (updateError) {
    return { ok: false, status: 500, error: updateError.message };
  }

  await admin.from('flow_taste_versions').upsert(
    {
      version: nextVersion,
      content: nextContent,
      summary: cleanSummary,
      created_at: now,
    },
    { onConflict: 'version' }
  );

  return {
    ok: true,
    record: {
      content: nextContent,
      version: nextVersion,
      updatedAt: now,
      byteLength: utf8ByteLength(nextContent),
      sha256: sha256Hex(nextContent),
    },
  };
}

export async function restoreFlowTasteVersion(
  targetVersion: number,
  options?: { useDevMemory?: boolean }
): Promise<
  | { ok: true; record: FlowTasteRecord }
  | { ok: false; status: number; error: string }
> {
  const { history } = await readFlowTaste({ useDevMemory: options?.useDevMemory });
  const match = history.find((h) => h.version === targetVersion);
  if (!match) {
    return {
      ok: false,
      status: 404,
      error: `flow-taste version v${targetVersion} was not found.`,
    };
  }
  return saveFlowTaste({
    fullText: match.content,
    summary: `Restored from v${targetVersion}`,
    useDevMemory: options?.useDevMemory,
  });
}

export async function resetFlowTasteToDefault(options?: {
  useDevMemory?: boolean;
}): Promise<
  | { ok: true; record: FlowTasteRecord }
  | { ok: false; status: number; error: string }
> {
  return saveFlowTaste({
    fullText: DEFAULT_FLOW_TASTE,
    summary: 'Reset to default taste',
    useDevMemory: options?.useDevMemory,
  });
}
