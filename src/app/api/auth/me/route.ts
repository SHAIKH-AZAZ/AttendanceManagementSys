import { NextResponse } from 'next/server';
import { getSessionUser, toPublicUser } from '@/lib/auth';

// Not requireUser: a user with a pending password change must still learn that from here.
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Not authenticated.' }, { status: 401 });
  // Same guard as requireUser: an HOD without a department would be unscoped.
  if (user.role === 'HOD' && !user.departmentId) {
    return NextResponse.json({ error: 'You do not have access to this resource.' }, { status: 403 });
  }

  return NextResponse.json({
    user: toPublicUser(user),
    scope: {
      role: user.role,
      campusId: user.campusId,
      departmentId: user.departmentId,
    },
  });
}
