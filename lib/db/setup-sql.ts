import fs from 'node:fs';
import path from 'node:path';

export const CURRENT_SCHEMA_VERSION = 5;

export const REQUIRED_TABLES = [
  'flows',
  'tasks',
  'boards',
  'app_state',
] as const;

export type RequiredTableName = (typeof REQUIRED_TABLES)[number];

let cachedSetupSql: string | null = null;

/**
 * Reads the committed `/db/setup.sql` file from disk on the server so onboarding
 * always serves the exact 4-table setup script.
 */
export function getSetupSql(): string {
  if (cachedSetupSql !== null) return cachedSetupSql;
  const setupPath = path.resolve(process.cwd(), 'db', 'setup.sql');
  cachedSetupSql = fs.readFileSync(setupPath, 'utf8');
  return cachedSetupSql;
}
