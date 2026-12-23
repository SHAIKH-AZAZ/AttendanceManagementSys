import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { FacultyLeaveError, coverPlan, withdrawFacultyLeave } from '@/lib/services/faculty-leave';

/** HOD: the teacher's classes on the leave dates and who could cover each. */
export async function GET(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser('HOD');
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json(await coverPlan(auth, (await params).id));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof FacultyLeaveError ? e.status : 500 });
  }
}

/** Faculty: withdraw their own pending request. */
export async function DELETE(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser('FACULTY');
  if (auth instanceof NextResponse) return auth;
  try {
    await withdrawFacultyLeave(auth, (await params).id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof FacultyLeaveError ? e.status : 500 });
  }
}
