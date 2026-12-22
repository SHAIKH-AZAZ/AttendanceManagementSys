import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { NoticeError, removeNotice } from '@/lib/services/notices';

/** Remove a notice: HOD their own, admin any. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser('HOD', 'ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  try {
    await removeNotice(auth, (await params).id);
    return NextResponse.json({ success: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof NoticeError ? e.status : 500 });
  }
}
