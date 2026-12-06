import { CURRENT_SCHEMA_VERSION, REQUIRED_TABLES } from '@/lib/db/setup-sql';
import { getMissingServerEnv, hasAppPin } from '@/lib/env';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

export interface DatabaseHealth {
  configured: boolean;
  ready: boolean;
  needsSetup: boolean;
  needsUpgrade: boolean;
  onboardingCompleted: boolean;
  hasPin: boolean;
  schemaVersion: number;
  requiredVersion: number;
  missingEnv: string[];
  missingTables: string[];
  hasDefaultTaste: boolean;
  error?: string;
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = (err.message ?? '').toLowerCase();
  return msg.includes('does not exist') || msg.includes('could not find the table');
}

/**
 * Inspects the configured Supabase database to determine whether first-run setup
 * or a schema upgrade is needed. Server-only.
 */
export async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  const missingEnv = getMissingServerEnv();
  const admin = getSupabaseAdmin();

  if (missingEnv.length > 0 || !admin) {
    return {
      configured: false,
      ready: false,
      needsSetup: true,
      needsUpgrade: false,
      onboardingCompleted: false,
      hasPin: hasAppPin(),
      schemaVersion: 0,
      requiredVersion: CURRENT_SCHEMA_VERSION,
      missingEnv,
      missingTables: [...REQUIRED_TABLES],
      hasDefaultTaste: false,
    };
  }

  const missingTables: string[] = [];

  await Promise.all(
    REQUIRED_TABLES.map(async (table) => {
      try {
        const { error } = await admin
          .from(table)
          .select('*', { count: 'exact', head: true });
        if (error && isMissingTableError(error)) {
          missingTables.push(table);
        }
      } catch {
        missingTables.push(table);
      }
    })
  );

  const orderedMissing = REQUIRED_TABLES.filter((t) => missingTables.includes(t));

  let schemaVersion = 0;
  let onboardingCompleted = false;
  let hasPin = hasAppPin();
  let hasDefaultTaste = false;
  let errorMessage: string | undefined;

  if (!orderedMissing.includes('app_meta')) {
    const { data, error } = await admin
      .from('app_meta')
      .select('key, value')
      .in('key', ['schema_version', 'onboarding_completed', 'app_pin_hash']);

    if (error) {
      errorMessage = error.message;
    } else if (Array.isArray(data)) {
      for (const row of data) {
        if (row.key === 'schema_version') {
          const v = (row.value as { version?: unknown } | null)?.version;
          if (typeof v === 'number' && Number.isFinite(v)) {
            schemaVersion = v;
          }
        }
        if (row.key === 'onboarding_completed') {
          const c = (row.value as { completed?: unknown } | null)?.completed;
          onboardingCompleted = c === true;
        }
        if (row.key === 'app_pin_hash') {
          const hash = (row.value as { hash?: unknown } | null)?.hash;
          if (typeof hash === 'string' && hash.length > 0) {
            hasPin = true;
          }
        }
      }
    }
  }

  if (!orderedMissing.includes('flow_taste')) {
    const { data } = await admin
      .from('flow_taste')
      .select('id')
      .eq('id', 'default')
      .maybeSingle();
    hasDefaultTaste = Boolean(data?.id);
  }

  const needsSetup = orderedMissing.length > 0 || !hasDefaultTaste;
  const needsUpgrade =
    !needsSetup && schemaVersion < CURRENT_SCHEMA_VERSION;
  const ready = !needsSetup && !needsUpgrade;

  return {
    configured: true,
    ready,
    needsSetup,
    needsUpgrade,
    onboardingCompleted,
    hasPin,
    schemaVersion,
    requiredVersion: CURRENT_SCHEMA_VERSION,
    missingEnv: [],
    missingTables: orderedMissing,
    hasDefaultTaste,
    ...(errorMessage ? { error: errorMessage } : {}),
  };
}

/**
 * Records onboarding completion inside app_meta.
 */
export async function markOnboardingCompleted(ownerEmail?: string): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  const now = new Date().toISOString();
  const rows: Array<{ key: string; value: Record<string, unknown>; updated_at: string }> = [
    {
      key: 'onboarding_completed',
      value: { completed: true, at: now },
      updated_at: now,
    },
  ];
  if (ownerEmail && ownerEmail.trim()) {
    rows.push({
      key: 'owner_email',
      value: { email: ownerEmail.trim().toLowerCase() },
      updated_at: now,
    });
  }
  await admin.from('app_meta').upsert(rows, { onConflict: 'key' });
}
