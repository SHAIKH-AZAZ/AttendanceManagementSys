import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { studentResults } from '@/lib/services/results';

/** Student: their own declared results, every semester, with CGPA. */
export async function GET() {
  const auth = await requireUser('STUDENT');
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ results: await studentResults(auth) });
}
