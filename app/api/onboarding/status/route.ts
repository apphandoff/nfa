import { NextResponse, type NextRequest } from 'next/server';
import { hasValidPinSession } from '@/lib/auth/pin';
import { checkDatabaseHealth } from '@/lib/db/health';
import { getSetupSql } from '@/lib/db/setup-sql';

export async function GET(req: NextRequest) {
  const [health, unlocked] = await Promise.all([
    checkDatabaseHealth(),
    hasValidPinSession(req),
  ]);

  return NextResponse.json(
    {
      ...health,
      unlocked,
      setupSql: health.needsSetup || health.needsUpgrade ? getSetupSql() : null,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
