import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { FacultyLeaveError, reviewFacultyLeave } from '@/lib/services/faculty-leave';

/** HOD: { status: 'APPROVED' | 'REJECTED', reviewComments, cover: [{ sectionId, substituteId | null }] } */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser('HOD');
  if (auth instanceof NextResponse) return auth;
  try {
    const leave = await reviewFacultyLeave(auth, (await params).id, await request.json().catch(() => ({})));
    return NextResponse.json({ leave });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof FacultyLeaveError ? e.status : 500 });
  }
}
