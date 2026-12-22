import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { pickableTerms, viewedPastTerm } from '@/lib/services/terms';

/** Semesters this user may look at, and the past one they are looking at (null = current). */
export async function GET() {
  const auth = await requireUser('STUDENT', 'FACULTY', 'HOD', 'ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  const [terms, viewing] = await Promise.all([pickableTerms(auth), viewedPastTerm(auth)]);
  return NextResponse.json({ terms, viewing: viewing?.id ?? null });
}
