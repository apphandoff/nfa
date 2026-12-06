import crypto from 'node:crypto';
import { getSupabaseSecretKey, hasFullServerSupabaseConfig } from '@/lib/env';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

const MCP_TOKEN_STATE_KEY = 'mcp_token';
const MCP_TOKEN_PREFIX = 'nfa_';

export interface McpTokenRecord {
  token: string;
  rotatedAt: string | null;
}

/**
 * Derives a deterministic 192-bit URL-safe capability token from the server-only
 * SUPABASE_SECRET_KEY so `/mcp/<token>` is protected out of the box before any
 * manual rotation, with zero extra `.env` variables required.
 */
export function deriveDefaultMcpToken(secretKey: string): string {
  const digest = crypto
    .createHmac('sha256', secretKey)
    .update('nfa-mcp-capability-token-v1')
    .digest()
    .subarray(0, 24);
  return `${MCP_TOKEN_PREFIX}${digest.toString('base64url')}`;
}

/**
 * Generates a fresh cryptographically random 192-bit URL-safe token for rotation.
 */
export function generateRandomMcpToken(): string {
  return `${MCP_TOKEN_PREFIX}${crypto.randomBytes(24).toString('base64url')}`;
}

/**
 * Constant-time token comparison using SHA-256 digests so token length never leaks.
 */
export function verifyMcpTokenConstantTime(
  candidate: string | null | undefined,
  expected: string | null | undefined
): boolean {
  const a = (candidate ?? '').trim();
  const b = (expected ?? '').trim();
  if (!a || !b || a.length > 256 || b.length > 256) return false;
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Extracts `Authorization: Bearer <token>` if present.
 */
export function extractBearerToken(req: Request): string | null {
  const header = req.headers.get('authorization')?.trim();
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim() || null;
}

/**
 * Reads the active private MCP token from `app_state` (`key = 'mcp_token'`),
 * falling back to the HMAC-derived default token when not manually rotated yet.
 */
export async function getActiveMcpTokenRecord(): Promise<McpTokenRecord | null> {
  const secretKey = getSupabaseSecretKey();
  if (!secretKey) return null;

  if (hasFullServerSupabaseConfig()) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data, error } = await supabase
          .from('app_state')
          .select('value')
          .eq('key', MCP_TOKEN_STATE_KEY)
          .maybeSingle();

        if (!error && data?.value && typeof data.value === 'object') {
          const val = data.value as { token?: unknown; rotatedAt?: unknown };
          if (typeof val.token === 'string' && val.token.trim().length >= 16) {
            return {
              token: val.token.trim(),
              rotatedAt:
                typeof val.rotatedAt === 'string' ? val.rotatedAt : null,
            };
          }
        }
      }
    } catch {
      // Fall back to HMAC-derived default token if app_state isn't initialized yet
    }
  }

  return {
    token: deriveDefaultMcpToken(secretKey),
    rotatedAt: null,
  };
}

/**
 * Generates and persists a brand-new MCP token in `app_state`, immediately
 * invalidating the previous private MCP URL.
 */
export async function rotateMcpToken(): Promise<McpTokenRecord> {
  if (!hasFullServerSupabaseConfig()) {
    throw new Error('Supabase is not configured.');
  }

  const token = generateRandomMcpToken();
  const rotatedAt = new Date().toISOString();
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    throw new Error('Supabase admin client is unavailable.');
  }

  const { error } = await supabase.from('app_state').upsert(
    {
      key: MCP_TOKEN_STATE_KEY,
      value: { token, rotatedAt },
      updated_at: rotatedAt,
    },
    { onConflict: 'key' }
  );

  if (error) {
    throw new Error(error.message);
  }

  return { token, rotatedAt };
}

/**
 * Authorizes an incoming MCP HTTP request via either:
 *  - Private capability URL `/mcp/<token>` (ideal for Claude Web & Desktop Custom Connectors)
 *  - `Authorization: Bearer <token>` header (supported for CLI / script clients)
 */
export async function isMcpRequestAuthorized(
  req: Request,
  pathToken?: string | null
): Promise<boolean> {
  const record = await getActiveMcpTokenRecord();
  if (!record) return false;

  if (pathToken && verifyMcpTokenConstantTime(pathToken, record.token)) {
    return true;
  }

  const bearer = extractBearerToken(req);
  if (bearer && verifyMcpTokenConstantTime(bearer, record.token)) {
    return true;
  }

  return false;
}
