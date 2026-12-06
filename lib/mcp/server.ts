import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
  SUPPORTED_PROTOCOL_VERSIONS,
  type ServerCapabilities,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  FLOW_TOOLS,
  OUTPUT_FORMATS,
  TASK_TYPES,
  type FlowToolId,
  type OutputFormatId,
  type TaskTypeId,
} from '@/lib/flow/types';
import type { NfaMcpRepository } from '@/lib/mcp/repository';
import { McpToolError, NfaMcpService } from '@/lib/mcp/service';
import { FLOW_TASTE_NAME, NFA_FLOWS_NAME } from '@/lib/skills/frontmatter';
import { loadNfaFlowsSkill } from '@/lib/skills/taste';

export const MCP_SKILLS_PROTOCOL_VERSION = '2026-07-28';

// Enable MCP Skills protocol version 2026-07-28 alongside 2025-11-25 across server & transport.
if (!SUPPORTED_PROTOCOL_VERSIONS.includes(MCP_SKILLS_PROTOCOL_VERSION)) {
  SUPPORTED_PROTOCOL_VERSIONS.unshift(MCP_SKILLS_PROTOCOL_VERSION);
}

export const NFA_MCP_INSTRUCTIONS = [
  'nfa is a personal visual workflow canvas that maps AI work as a directed acyclic graph of cards.',
  'Before creating, modifying, or structuring any flow, load both skills (`nfa-flows` and `flow-taste`) via `skills/list` + `resources/read`, or call `get_guide` for "flows" and "taste" if your client does not support MCP skills.',
  'Always call `list_accounts` before assigning accounts; never invent account names.',
  'Use `create_flow` with `dry_run: true` to check structural warnings before committing complex flows, and always pass `expected_version` when editing an existing flow.',
].join(' ');

const SkillsListRequestSchema = z.object({
  method: z.literal('skills/list'),
  params: z
    .object({
      cursor: z.string().optional(),
    })
    .optional(),
});

const SkillsGetRequestSchema = z.object({
  method: z.literal('skills/get'),
  params: z.object({
    name: z.string().min(1),
  }),
});

const ToolEnum = z.enum(FLOW_TOOLS as [FlowToolId, ...FlowToolId[]]);
const OutputFormatEnum = z.enum(
  OUTPUT_FORMATS as [OutputFormatId, ...OutputFormatId[]]
);
const TaskTypeEnum = z.enum(TASK_TYPES as [TaskTypeId, ...TaskTypeId[]]);
const UnifiedStatusEnum = z.enum([
  'draft',
  'in_progress',
  'in_review',
  'completed',
  'done',
]);

const ArtifactSchema = z.object({
  name: z.string().min(1).max(180),
  format: OutputFormatEnum.optional(),
});

const StepSchema = z.object({
  text: z.string().min(1).max(240),
  status: z.enum(['pending', 'active', 'done']).optional(),
});

const CreateCardInputSchema = z.object({
  ref: z.string().min(1).max(64).optional(),
  tool: ToolEnum,
  task: z.string().min(1).max(400),
  account: z.string().min(1).max(32).optional(),
  actionable_step: z.string().max(400).optional(),
  type: z.array(TaskTypeEnum).optional(),
  output: ArtifactSchema.optional(),
  outputs: z.array(ArtifactSchema).optional(),
  steps: z.array(StepSchema).optional(),
  after: z.array(z.string().min(1)).optional(),
});

const UpdateCardInputSchema = z.object({
  card_id: z.string().min(1),
  tool: ToolEnum.optional(),
  task: z.string().min(1).max(400).optional(),
  account: z.string().min(1).max(32).nullable().optional(),
  actionable_step: z.string().max(400).nullable().optional(),
  type: z.array(TaskTypeEnum).nullable().optional(),
  output: ArtifactSchema.nullable().optional(),
  outputs: z.array(ArtifactSchema).nullable().optional(),
  steps: z.array(StepSchema).nullable().optional(),
});

const TasteEditSchema = z.object({
  section: z.string().min(1).max(120),
  mode: z.enum(['append', 'replace', 'add']),
  content: z.string().min(1).max(20000),
});

function okResult(payload: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function errorResult(err: unknown) {
  if (err instanceof McpToolError) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              error: err.code,
              message: err.message,
              ...(err.details ? { details: err.details } : {}),
            },
            null,
            2
          ),
        },
      ],
    };
  }
  const message =
    err instanceof Error ? err.message : 'Unexpected server error.';
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({ error: 'internal_error', message }, null, 2),
      },
    ],
  };
}

async function runTool<T>(fn: () => Promise<T>) {
  try {
    return okResult(await fn());
  } catch (err) {
    return errorResult(err);
  }
}

/**
 * Creates a fresh stateless MCP server instance wired to the given repository and origin.
 * Registers all 21 tools, `resources/list`, `resources/read`, `skills/list`, and `skills/get`.
 */
export function createNfaMcpServer(
  repo: NfaMcpRepository,
  origin: string
): McpServer {
  const service = new NfaMcpService(repo, origin);

  const capabilities = {
    tools: {},
    resources: {},
    extensions: {
      'io.modelcontextprotocol/skills': {
        directoryRead: true,
      },
    },
  } as ServerCapabilities;

  const mcp = new McpServer(
    {
      name: 'nfa',
      version: '1.0.0',
    },
    {
      capabilities,
      instructions: NFA_MCP_INSTRUCTIONS,
    }
  );

  // =========================================================
  // SKILLS EXTENSION (io.modelcontextprotocol/skills) & RESOURCES
  // =========================================================
  mcp.server.setRequestHandler(SkillsListRequestSchema, async () => {
    const flowsSkill = loadNfaFlowsSkill();
    const taste = await repo.readTaste();
    return {
      skills: [flowsSkill.manifest, taste.manifest],
    };
  });

  mcp.server.setRequestHandler(SkillsGetRequestSchema, async (req) => {
    const requestedName = req.params.name;
    if (requestedName === NFA_FLOWS_NAME) {
      const flowsSkill = loadNfaFlowsSkill();
      return { skill: flowsSkill.manifest };
    }
    if (requestedName === FLOW_TASTE_NAME) {
      const taste = await repo.readTaste();
      return { skill: taste.manifest };
    }
    throw new Error(`Unknown skill "${requestedName}". Available skills: nfa-flows, flow-taste.`);
  });

  mcp.server.setRequestHandler(ListResourcesRequestSchema, async () => {
    const flowsSkill = loadNfaFlowsSkill();
    const taste = await repo.readTaste();
    return {
      resources: [
        {
          uri: flowsSkill.manifest.uri,
          name: flowsSkill.manifest.name,
          description: flowsSkill.manifest.description,
          mimeType: 'text/markdown',
        },
        {
          uri: taste.manifest.uri,
          name: taste.manifest.name,
          description: taste.manifest.description,
          mimeType: 'text/markdown',
        },
      ],
    };
  });

  mcp.server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    const uri = req.params.uri;
    if (uri === 'skill://nfa-flows/SKILL.md') {
      const flowsSkill = loadNfaFlowsSkill();
      return {
        contents: [
          {
            uri,
            mimeType: 'text/markdown',
            text: flowsSkill.content,
          },
        ],
      };
    }
    if (uri === 'skill://flow-taste/SKILL.md') {
      const taste = await repo.readTaste();
      return {
        contents: [
          {
            uri,
            mimeType: 'text/markdown',
            text: taste.record.content,
          },
        ],
      };
    }
    throw new Error(`Resource not found: ${uri}`);
  });

  // =========================================================
  // 7 READ TOOLS
  // =========================================================
  mcp.registerTool(
    'get_guide',
    {
      title: 'Get nfa guide or personal flow taste',
      description:
        'Returns the full markdown guide for nfa flows ("flows") or the owner\'s live personal workflow taste ("taste"). Fallback when MCP skills are unavailable.',
      inputSchema: {
        topic: z.enum(['flows', 'taste']),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ topic }) => runTool(() => service.getGuide(topic))
  );

  mcp.registerTool(
    'list_flows',
    {
      title: 'List all active flows',
      description:
        'Lists all non-deleted workflow canvases with id, name, slug, version, progress counts, and direct URL.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => runTool(() => service.listFlows())
  );

  mcp.registerTool(
    'get_flow',
    {
      title: 'Get a flow graph',
      description:
        'Returns a flow by id. Use detail="summary" for a compact overview or detail="full" for all card fields, steps, outputs, and edges.',
      inputSchema: {
        flow_id: z.string().min(1),
        detail: z.enum(['summary', 'full']).default('summary'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ flow_id, detail }) => runTool(() => service.getFlow(flow_id, detail))
  );

  mcp.registerTool(
    'get_status',
    {
      title: 'Get actionable flow status',
      description:
        'Groups every card in a flow into done, in_progress, in_review, ready (all upstream done), and blocked (with blocking card IDs).',
      inputSchema: {
        flow_id: z.string().min(1),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ flow_id }) => runTool(() => service.getStatus(flow_id))
  );

  mcp.registerTool(
    'get_card',
    {
      title: 'Get a single card',
      description:
        'Returns full details for one card inside a flow, including upstream/downstream links, steps, outputs, and whether it can be completed.',
      inputSchema: {
        flow_id: z.string().min(1),
        card_id: z.string().min(1),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ flow_id, card_id }) => runTool(() => service.getCard(flow_id, card_id))
  );

  mcp.registerTool(
    'search_cards',
    {
      title: 'Search cards across flows',
      description:
        'Searches cards by text query, flow_id, tool, account, or unified status (draft, in_progress, in_review, completed).',
      inputSchema: {
        query: z.string().optional(),
        flow_id: z.string().optional(),
        tool: ToolEnum.optional(),
        account: z.string().optional(),
        status: UnifiedStatusEnum.optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) =>
      runTool(() =>
        service.searchCards({
          ...args,
          status: args.status === 'done' ? 'completed' : args.status,
        })
      )
  );

  mcp.registerTool(
    'list_accounts',
    {
      title: 'List known accounts',
      description:
        'Returns all valid one-word account names registered in this nfa instance. Call before assigning accounts.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => runTool(() => service.listAccounts())
  );

  // =========================================================
  // 14 WRITE TOOLS
  // =========================================================
  mcp.registerTool(
    'create_flow',
    {
      title: 'Create a flow',
      description:
        'Creates a new flow from cards connected via ref and after[]. Layout is computed automatically left-to-right in non-overlapping lanes. Supports dry_run warnings and idempotent request_id.',
      inputSchema: {
        name: z.string().min(1).max(64),
        cards: z.array(CreateCardInputSchema).min(1),
        dry_run: z.boolean().optional().default(false),
        request_id: z.string().min(1).max(128),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => runTool(() => service.createFlow(args))
  );

  mcp.registerTool(
    'duplicate_flow',
    {
      title: 'Duplicate a flow',
      description:
        'Creates a copy of an existing flow with a new name. When reset_status is true, all cards and sub-steps reset to draft/pending.',
      inputSchema: {
        flow_id: z.string().min(1),
        name: z.string().min(1).max(64),
        reset_status: z.boolean().default(true),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => runTool(() => service.duplicateFlow(args))
  );

  mcp.registerTool(
    'add_cards',
    {
      title: 'Add cards to a flow',
      description:
        'Atomically adds cards to an existing flow using ref and after[] (referencing existing card IDs or refs in this batch). Preserves manually dragged card positions.',
      inputSchema: {
        flow_id: z.string().min(1),
        cards: z.array(CreateCardInputSchema).min(1),
        expected_version: z.number().int().min(1),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => runTool(() => service.addCards(args))
  );

  mcp.registerTool(
    'update_cards',
    {
      title: 'Update cards in a flow',
      description:
        'Atomically updates fields on one or more cards in a flow. Pass null to clear optional fields.',
      inputSchema: {
        flow_id: z.string().min(1),
        updates: z.array(UpdateCardInputSchema).min(1),
        expected_version: z.number().int().min(1),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => runTool(() => service.updateCards(args))
  );

  mcp.registerTool(
    'connect_cards',
    {
      title: 'Add or remove connections between cards',
      description:
        'Atomically adds and/or removes directed edges between cards. Rejects cycles and duplicate edges.',
      inputSchema: {
        flow_id: z.string().min(1),
        add: z
          .array(z.object({ source: z.string().min(1), target: z.string().min(1) }))
          .optional(),
        remove: z
          .array(z.object({ source: z.string().min(1), target: z.string().min(1) }))
          .optional(),
        expected_version: z.number().int().min(1),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => runTool(() => service.connectCards(args))
  );

  mcp.registerTool(
    'set_status',
    {
      title: 'Set status on one or more cards',
      description:
        'Atomically sets card statuses (draft, in_progress, in_review, done). Enforces the upstream-only completion rule: a card can only be marked done when every upstream card is done; parallel branches never block each other.',
      inputSchema: {
        flow_id: z.string().min(1),
        changes: z
          .array(
            z.object({
              card_id: z.string().min(1),
              status: UnifiedStatusEnum,
            })
          )
          .min(1),
        expected_version: z.number().int().min(1),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => runTool(() => service.setStatus(args))
  );

  mcp.registerTool(
    'delete_cards',
    {
      title: 'Delete cards from a flow',
      description:
        'Deletes one or more cards from a flow. When reconnect is true, bridges surviving upstream predecessors directly to surviving downstream successors.',
      inputSchema: {
        flow_id: z.string().min(1),
        card_ids: z.array(z.string().min(1)).min(1),
        reconnect: z.boolean().default(true),
        expected_version: z.number().int().min(1),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => runTool(() => service.deleteCards(args))
  );

  mcp.registerTool(
    'rename_flow',
    {
      title: 'Rename a flow',
      description: 'Renames an existing flow and updates its URL slug.',
      inputSchema: {
        flow_id: z.string().min(1),
        name: z.string().min(1).max(64),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => runTool(() => service.renameFlow(args))
  );

  mcp.registerTool(
    'delete_flow',
    {
      title: 'Soft-delete a flow',
      description:
        'Soft-deletes a flow by setting deleted_at so it leaves active lists while remaining recoverable in the database.',
      inputSchema: {
        flow_id: z.string().min(1),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ flow_id }) => runTool(() => service.deleteFlow(flow_id))
  );

  mcp.registerTool(
    'undo_change',
    {
      title: 'Undo the last change to a flow',
      description:
        'Restores the previous saved snapshot of a flow from flow_versions.',
      inputSchema: {
        flow_id: z.string().min(1),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ flow_id }) => runTool(() => service.undoChange(flow_id))
  );

  mcp.registerTool(
    'create_account',
    {
      title: 'Create an account name',
      description:
        'Registers a new short one-word account name so it can be assigned to cards.',
      inputSchema: {
        name: z.string().min(1).max(32),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ name }) => runTool(() => service.createAccount(name))
  );

  mcp.registerTool(
    'delete_account',
    {
      title: 'Delete an unused account name',
      description:
        'Deletes a registered account name. Refuses if any card in an active flow still uses that account.',
      inputSchema: {
        name: z.string().min(1).max(32),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ name }) => runTool(() => service.deleteAccount(name))
  );

  mcp.registerTool(
    'update_taste',
    {
      title: 'Update personal flow-taste skill',
      description:
        'Updates the owner\'s flow-taste skill via targeted section edits[] or full_text. Enforces expected_version, max 100 KB, valid YAML frontmatter, and immutable name: flow-taste.',
      inputSchema: {
        expected_version: z.number().int().min(1),
        summary: z.string().min(1).max(200),
        edits: z.array(TasteEditSchema).min(1).optional(),
        full_text: z.string().min(1).optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => runTool(() => service.updateTaste(args))
  );

  mcp.registerTool(
    'restore_taste',
    {
      title: 'Restore an earlier flow-taste version',
      description:
        'Restores a prior saved version of flow-taste from version history.',
      inputSchema: {
        version: z.number().int().min(1),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ version }) => runTool(() => service.restoreTaste(version))
  );

  return mcp;
}
