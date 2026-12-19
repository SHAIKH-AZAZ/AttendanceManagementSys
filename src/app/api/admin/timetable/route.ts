import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { ScheduleError } from '@/lib/services/schedule';
import { addSlot } from '@/lib/services/timetable';

/** Admin: add a weekly timetable slot for a class. Clashes are refused with 409. */
export async function POST(request: Request) {
  const auth = await requireUser('ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  try {
    const b = await request.json();
    const slot = await addSlot(auth, {
      sectionId: String(b.sectionId ?? ''),
      day: Number(b.day),
      period: Number(b.period),
      periods: b.periods === undefined ? undefined : Number(b.periods),
      room: typeof b.room === 'string' ? b.room : '',
    });
    return NextResponse.json({ slot }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof ScheduleError ? e.status : 500 });
  }
}
