import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { rollover, rolloverPreview, TermError } from '@/lib/services/terms';

/** Admin: what rollover would do (division mapping, students, new classes). Changes nothing. */
export async function GET() {
  const auth = await requireUser('ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json(await rolloverPreview());
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof TermError ? e.status : 500 });
  }
}

/** Admin: close the active semester and open the upcoming one. Body: { mapping: { "5CEA": "6CEA" }, heldBack: [studentId] }. */
export async function POST(request: Request) {
  const auth = await requireUser('ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json(await rollover(auth, await request.json().catch(() => ({}))));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof TermError ? e.status : 500 });
  }
}
