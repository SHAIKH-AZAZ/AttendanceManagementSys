import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { CorrectionError, reviewCorrection } from '@/lib/services/corrections';

/** HOD: { status: 'APPROVED' | 'REJECTED', reviewComments } — a rejection needs a comment. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser('HOD');
  if (auth instanceof NextResponse) return auth;
  try {
    const b = await request.json().catch(() => ({}));
    const correction = await reviewCorrection(auth, (await params).id, b.status, b.reviewComments);
    return NextResponse.json({ correction });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof CorrectionError ? e.status : 500 });
  }
}
