import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { FacultyLeaveError, applyFacultyLeave, listFacultyLeaves, myCovers } from '@/lib/services/faculty-leave';

/** Faculty: own requests, plus the classes they cover for colleagues. HOD: the department's requests. */
export async function GET() {
  const auth = await requireUser('FACULTY', 'HOD');
  if (auth instanceof NextResponse) return auth;
  const [leaves, covers] = await Promise.all([listFacultyLeaves(auth), auth.role === 'FACULTY' ? myCovers(auth) : []]);
  return NextResponse.json({ leaves, covers });
}

/** Faculty: { startDate, endDate, reason } */
export async function POST(request: Request) {
  const auth = await requireUser('FACULTY');
  if (auth instanceof NextResponse) return auth;
  try {
    const leave = await applyFacultyLeave(auth, await request.json().catch(() => ({})));
    return NextResponse.json({ leave }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof FacultyLeaveError ? e.status : 500 });
  }
}
