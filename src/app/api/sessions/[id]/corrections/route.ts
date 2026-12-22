import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { CorrectionError, requestCorrection } from '@/lib/services/corrections';

/** Faculty: ask the HOD to change statuses in a locked lecture. Body: { changes: [{ studentId, to }], reason }. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser('FACULTY');
  if (auth instanceof NextResponse) return auth;
  try {
    const b = await request.json().catch(() => ({}));
    const correction = await requestCorrection(auth, (await params).id, { changes: b.changes, reason: b.reason });
    return NextResponse.json({ correction }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof CorrectionError ? e.status : 500 });
  }
}
