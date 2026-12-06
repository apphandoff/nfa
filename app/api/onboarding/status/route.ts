import { NextResponse, type NextRequest } from 'next/server';
import { getActiveMcpTokenRecord } from '@/lib/auth/mcp-token';
import { hasValidPinSession } from '@/lib/auth/pin';
import { checkDatabaseHealth } from '@/lib/db/health';
import { getSetupSql } from '@/lib/db/setup-sql';

export async function GET(req: NextRequest) {
  const [health, unlocked] = await Promise.all([
    checkDatabaseHealth(),
    hasValidPinSession(req),
  ]);

  let mcpPath: string | null = null;
  if (unlocked) {
    const tokenRecord = await getActiveMcpTokenRecord();
    if (tokenRecord) {
      mcpPath = `/mcp/${tokenRecord.token}`;
    }
  }

  return NextResponse.json(
    {
      ...health,
      unlocked,
      mcpPath,
      setupSql: getSetupSql(),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
