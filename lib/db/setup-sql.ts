import fs from 'node:fs';
import path from 'node:path';

export const CURRENT_SCHEMA_VERSION = 4;

export const REQUIRED_TABLES = [
  'app_meta',
  'tasks',
  'boards',
  'board_records',
  'personal_settings',
  'flows',
  'flow_versions',
  'flow_accounts',
  'flow_taste',
  'flow_taste_versions',
  'mcp_requests',
  'oauth_clients',
  'oauth_codes',
] as const;

let cachedSetupSql: string | null = null;

/**
 * Reads the committed `/db/setup.sql` file from disk on the server so the
 * onboarding & schema-upgrade cards always display the exact committed SQL.
 */
export function getSetupSql(): string {
  if (cachedSetupSql !== null) return cachedSetupSql;
  const setupPath = path.resolve(process.cwd(), 'db', 'setup.sql');
  cachedSetupSql = fs.readFileSync(setupPath, 'utf8');
  return cachedSetupSql;
}
