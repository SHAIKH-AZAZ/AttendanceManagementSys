import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { getSubmissionMonitoring } from '@/lib/services/monitoring';

/** HOD: lectures and marks the department's teachers have not submitted. */
export async function GET() {
  const auth = await requireUser('HOD');
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json(await getSubmissionMonitoring(auth));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
