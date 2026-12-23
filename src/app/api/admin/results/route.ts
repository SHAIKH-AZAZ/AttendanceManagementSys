import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { ResultsError, declareResults, resultsPreview } from '@/lib/services/results';

const fail = (e: unknown) => NextResponse.json({ error: (e as Error).message }, { status: e instanceof ResultsError ? e.status : 500 });

/** Admin: ?termId= — the semester's results, declared or as they would be declared now. */
export async function GET(request: Request) {
  const auth = await requireUser('ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json(await resultsPreview(new URL(request.url).searchParams.get('termId')));
  } catch (e) {
    return fail(e);
  }
}

/** Admin: { termId } — declare the semester's results. Final. */
export async function POST(request: Request) {
  const auth = await requireUser('ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  try {
    const b = await request.json().catch(() => ({}));
    return NextResponse.json(await declareResults(auth, b.termId));
  } catch (e) {
    return fail(e);
  }
}
