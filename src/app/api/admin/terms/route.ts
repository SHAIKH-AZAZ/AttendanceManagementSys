import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { createTerm, listTerms, TermError } from '@/lib/services/terms';

/** Admin: all semesters, newest first. */
export async function GET() {
  const auth = await requireUser('ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ terms: await listTerms() });
}

/** Admin: create the next (upcoming) semester. */
export async function POST(request: Request) {
  const auth = await requireUser('ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  try {
    const term = await createTerm(auth, await request.json().catch(() => ({})));
    return NextResponse.json({ term }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof TermError ? e.status : 500 });
  }
}
