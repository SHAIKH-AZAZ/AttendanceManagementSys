import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { DetentionError, withdraw } from '@/lib/services/detention';

/** HOD: withdraw a finalised list so it can be finalised again with new figures. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser('HOD');
  if (auth instanceof NextResponse) return auth;
  try {
    await withdraw(auth, (await params).id);
    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof DetentionError ? e.status : 500 });
  }
}
