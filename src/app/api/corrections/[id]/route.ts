import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { CorrectionError, withdrawCorrection } from '@/lib/services/corrections';

/** Faculty: withdraw their own pending request. */
export async function DELETE(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser('FACULTY');
  if (auth instanceof NextResponse) return auth;
  try {
    await withdrawCorrection(auth, (await params).id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof CorrectionError ? e.status : 500 });
  }
}
