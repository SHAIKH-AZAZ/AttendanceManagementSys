import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { DetentionError, finalise, listDetentionSubjects, listFinalised } from '@/lib/services/detention';

const fail = (e: unknown) =>
  NextResponse.json({ error: (e as Error).message }, { status: e instanceof DetentionError ? e.status : 500 });

/** HOD: { subjects } with live figures. Admin: { lists }, finalised only. */
export async function GET() {
  const auth = await requireUser('HOD', 'ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json(auth.role === 'HOD' ? { subjects: await listDetentionSubjects(auth) } : { lists: await listFinalised() });
  } catch (e) {
    return fail(e);
  }
}

/** HOD: finalise a subject's list. { courseId, trimesterId } */
export async function POST(request: Request) {
  const auth = await requireUser('HOD');
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json({ list: await finalise(auth, await request.json()) }, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
