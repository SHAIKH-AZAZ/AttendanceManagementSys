import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { listCorrections } from '@/lib/services/corrections';

/** Faculty: own correction requests. HOD: the department's. ?status=PENDING|APPROVED|REJECTED|WITHDRAWN */
export async function GET(request: Request) {
  const auth = await requireUser('FACULTY', 'HOD');
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ corrections: await listCorrections(auth, new URL(request.url).searchParams.get('status') ?? undefined) });
}
