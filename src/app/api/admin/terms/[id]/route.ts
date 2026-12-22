import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { deleteTerm, TermError } from '@/lib/services/terms';

/** Admin: delete an upcoming semester that has no classes. */
export async function DELETE(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser('ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  try {
    await deleteTerm(auth, (await params).id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof TermError ? e.status : 500 });
  }
}
