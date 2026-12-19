import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { getTimetable } from '@/lib/services/timetable';

/** Weekly timetable for the signed-in user, plus today's weekday and holiday. */
export async function GET() {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json(await getTimetable(auth));
}
