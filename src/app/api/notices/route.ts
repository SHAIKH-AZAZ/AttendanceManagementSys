import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { manageableNotices, NoticeError, noticesFor, postNotice } from '@/lib/services/notices';

const fail = (e: unknown) =>
  NextResponse.json({ error: (e as Error).message }, { status: e instanceof NoticeError ? e.status : 500 });

/** Current notices for the signed-in user. ?manage=1 (HOD, admin): all they oversee, finished ones included. */
export async function GET(request: Request) {
  const manage = new URL(request.url).searchParams.get('manage') === '1';
  const auth = await (manage ? requireUser('HOD', 'ADMIN_STAFF') : requireUser());
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json({ notices: manage ? await manageableNotices(auth) : await noticesFor(auth) });
  } catch (e) {
    return fail(e);
  }
}

/** HOD (own department) or admin: { title, body, audience, departmentId?, division?, showUntil } */
export async function POST(request: Request) {
  const auth = await requireUser('HOD', 'ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  try {
    return NextResponse.json({ notice: await postNotice(auth, await request.json()) }, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
