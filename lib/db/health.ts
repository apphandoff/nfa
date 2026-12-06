import {
  CURRENT_SCHEMA_VERSION,
  REQUIRED_TABLES,
  type RequiredTableName,
} from '@/lib/db/setup-sql';
import {
  getAppPin,
  getMissingServerEnv,
  getSupabaseUrl,
  hasFullServerSupabaseConfig,
} from '@/lib/env';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

export interface DatabaseHealth {
  configured: boolean;
  supabaseConfigured: boolean;
  ready: boolean;
  needsSetup: boolean;
  needsUpgrade: boolean;
  onboardingCompleted: boolean;
  hasPin: boolean;
  pinLength: 4 | 6;
  schemaVersion: number;
  requiredVersion: number;
  missingEnv: string[];
  missingTables: RequiredTableName[];
  tableStatus: Record<RequiredTableName, boolean>;
  hasDefaultTaste: boolean;
  supabaseSqlEditorUrl: string;
  error?: string;
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = (err.message ?? '').toLowerCase();
  return msg.includes('does not exist') || msg.includes('could not find the table');
}

function buildSupabaseSqlEditorUrl(projectUrl: string): string {
  const match = projectUrl.match(/^https?:\/\/([a-z0-9-]+)\.supabase\.co/i);
  if (match && match[1]) {
    return `https://supabase.com/dashboard/project/${match[1]}/sql/new`;
  }
  return 'https://supabase.com/dashboard';
}

/**
 * Inspects the configured Supabase database (4 tables: flows, tasks, boards, app_state)
 * to determine setup / upgrade readiness. Server-only.
 */
export async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  const missingEnv = getMissingServerEnv();
  const supabaseConfigured = hasFullServerSupabaseConfig();
  const admin = getSupabaseAdmin();
  const envPin = getAppPin();
  const pinLength: 4 | 6 = envPin.length === 6 ? 6 : 4;
  const supabaseSqlEditorUrl = buildSupabaseSqlEditorUrl(getSupabaseUrl());

  const initialTableStatus: Record<RequiredTableName, boolean> = {
    flows: false,
    tasks: false,
    boards: false,
    app_state: false,
  };

  if (!supabaseConfigured || !admin) {
    return {
      configured: false,
      supabaseConfigured: false,
      ready: false,
      needsSetup: true,
      needsUpgrade: false,
      onboardingCompleted: false,
      hasPin: envPin.length > 0,
      pinLength,
      schemaVersion: 0,
      requiredVersion: CURRENT_SCHEMA_VERSION,
      missingEnv,
      missingTables: [...REQUIRED_TABLES],
      tableStatus: initialTableStatus,
      hasDefaultTaste: false,
      supabaseSqlEditorUrl,
    };
  }

  const tableStatus: Record<RequiredTableName, boolean> = { ...initialTableStatus };

  await Promise.all(
    REQUIRED_TABLES.map(async (table) => {
      try {
        const { error } = await admin
          .from(table)
          .select('*', { count: 'exact', head: true });
        tableStatus[table] = !(error && isMissingTableError(error));
      } catch {
        tableStatus[table] = false;
      }
    })
  );

  const missingTables = REQUIRED_TABLES.filter((t) => !tableStatus[t]);

  let schemaVersion = 0;
  let onboardingCompleted = false;
  let hasPin = envPin.length > 0;
  let hasDefaultTaste = false;
  let errorMessage: string | undefined;

  if (tableStatus.app_state) {
    const { data, error } = await admin
      .from('app_state')
      .select('key, value')
      .in('key', ['schema', 'flow_taste', 'pin']);

    if (error) {
      errorMessage = error.message;
    } else if (Array.isArray(data)) {
      for (const row of data) {
        const val = (row.value as Record<string, unknown> | null) ?? {};
        if (row.key === 'schema') {
          if (typeof val.version === 'number' && Number.isFinite(val.version)) {
            schemaVersion = val.version;
          }
          onboardingCompleted = val.onboardingCompleted === true;
        }
        if (row.key === 'flow_taste') {
          hasDefaultTaste =
            typeof val.content === 'string' && val.content.trim().length > 0;
        }
        if (row.key === 'pin') {
          if (typeof val.hash === 'string' && val.hash.length > 0) {
            hasPin = true;
          }
        }
      }
    }
  }

  const needsSetup = missingTables.length > 0 || !hasDefaultTaste;
  const needsUpgrade = !needsSetup && schemaVersion < CURRENT_SCHEMA_VERSION;
  const ready = !needsSetup && !needsUpgrade;

  return {
    configured: missingEnv.length === 0,
    supabaseConfigured,
    ready,
    needsSetup,
    needsUpgrade,
    onboardingCompleted,
    hasPin,
    pinLength,
    schemaVersion,
    requiredVersion: CURRENT_SCHEMA_VERSION,
    missingEnv,
    missingTables,
    tableStatus,
    hasDefaultTaste,
    supabaseSqlEditorUrl,
    ...(errorMessage ? { error: errorMessage } : {}),
  };
}

/**
 * Marks onboarding completed inside app_state ('schema').
 */
export async function markOnboardingCompleted(): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  const now = new Date().toISOString();
  await admin.from('app_state').upsert(
    {
      key: 'schema',
      value: {
        version: CURRENT_SCHEMA_VERSION,
        onboardingCompleted: true,
        completedAt: now,
      },
      updated_at: now,
    },
    { onConflict: 'key' }
  );
}
