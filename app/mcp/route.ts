import { NextResponse, type NextRequest } from 'next/server';
import { handleAuthenticatedMcpRequest } from '@/lib/mcp/http-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Bare `/mcp` endpoint. Requires `Authorization: Bearer <token>` — rejects
 * unauthenticated requests with 401 so knowing the domain name alone never
 * grants read or write access.
 */
export async function POST(req: NextRequest) {
  return handleAuthenticatedMcpRequest(req, null);
}

export async function GET(req: NextRequest) {
  return handleAuthenticatedMcpRequest(req, null);
}

export async function DELETE(req: NextRequest) {
  return handleAuthenticatedMcpRequest(req, null);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204 });
}
