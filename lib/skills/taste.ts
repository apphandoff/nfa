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

interface StoredTasteBlob {
  content?: string;
  version?: number;
  updatedAt?: string;
  history?: FlowTasteVersionSummary[];
}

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
 * Reads `flow-taste` + version history fresh from `app_state` (key = 'flow_taste').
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

  const { data } = await admin
    .from('app_state')
    .select('value, updated_at')
    .eq('key', 'flow_taste')
    .maybeSingle();

  const blob = (data?.value as StoredTasteBlob | null) ?? {};
  const rawContent =
    typeof blob.content === 'string' && blob.content.trim().length > 0
      ? blob.content
      : DEFAULT_FLOW_TASTE;

  const validated = validateSkillMarkdown(rawContent, FLOW_TASTE_NAME);
  const safeContent = validated.ok ? rawContent : DEFAULT_FLOW_TASTE;
  const version = typeof blob.version === 'number' ? blob.version : 1;
  const updatedAt =
    typeof blob.updatedAt === 'string'
      ? blob.updatedAt
      : typeof data?.updated_at === 'string'
        ? data.updated_at
        : new Date().toISOString();

  const record: FlowTasteRecord = {
    content: safeContent,
    version,
    updatedAt,
    byteLength: utf8ByteLength(safeContent),
    sha256: sha256Hex(safeContent),
  };

  const history: FlowTasteVersionSummary[] = Array.isArray(blob.history)
    ? blob.history
        .filter(
          (row): row is FlowTasteVersionSummary =>
            Boolean(row && typeof row.version === 'number' && typeof row.content === 'string')
        )
        .sort((a, b) => b.version - a.version)
        .slice(0, 30)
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
  const { record: current, history: existingHistory } = await readFlowTaste({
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

  const nextHistory: FlowTasteVersionSummary[] = [...existingHistory];
  if (!nextHistory.some((h) => h.version === current.version)) {
    nextHistory.push({
      version: current.version,
      summary: 'Saved snapshot',
      createdAt: current.updatedAt,
      content: current.content,
    });
  }
  nextHistory.push({
    version: nextVersion,
    summary: cleanSummary,
    createdAt: now,
    content: nextContent,
  });

  const trimmedHistory = nextHistory
    .sort((a, b) => b.version - a.version)
    .slice(0, 30);

  const { error: updateError } = await admin.from('app_state').upsert(
    {
      key: 'flow_taste',
      value: {
        content: nextContent,
        version: nextVersion,
        updatedAt: now,
        history: trimmedHistory,
      },
      updated_at: now,
    },
    { onConflict: 'key' }
  );

  if (updateError) {
    return { ok: false, status: 500, error: updateError.message };
  }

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
