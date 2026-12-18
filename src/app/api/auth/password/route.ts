import { NextResponse } from 'next/server';
import { dbService } from '@/lib/db-service';
import {
  SESSION_COOKIE,
  createSessionToken,
  getSessionUser,
  sessionCookieOptions,
  toPublicUser,
} from '@/lib/auth';

// Not requireUser: this is the one write a user with a temporary password may make.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 });

  let currentPassword: unknown, newPassword: unknown;
  try {
    ({ currentPassword, newPassword } = await request.json());
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword || !newPassword) {
    return NextResponse.json({ error: 'Current and new password are required.' }, { status: 400 });
  }

  try {
    const updated = await dbService.changePassword(user.id, currentPassword, newPassword);
    const response = NextResponse.json({ message: 'Password changed.', user: toPublicUser(updated) });
    // Older sessions are now rejected; keep this one signed in with a fresh token.
    response.cookies.set(SESSION_COOKIE, createSessionToken(user.id), sessionCookieOptions);
    return response;
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 });
  }
}
