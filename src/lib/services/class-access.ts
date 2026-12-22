import type { Section, User } from '@/types';
import { SectionModel } from '@/models';
import { connectToDatabase } from '../mongodb';

/**
 * The class, if this staff member may read its records: its own teacher, the
 * HOD of its department, or admin staff. Null otherwise; answer 404, so ids
 * can't be probed.
 */
export async function readableSection(user: User, sectionId: string): Promise<Section | null> {
  await connectToDatabase();
  const s = await SectionModel.findById(sectionId).lean();
  if (!s) return null;
  const allowed =
    user.role === 'ADMIN_STAFF' ||
    (user.role === 'HOD' && s.departmentId === user.departmentId) ||
    (user.role === 'FACULTY' && s.facultyId === user.id);
  if (!allowed) return null;
  const { _id, ...rest } = s;
  return { id: _id, ...rest };
}
