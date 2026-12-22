import { randomBytes } from 'node:crypto';
import type { ListedNotice, NoticeItem, User, UserRole } from '@/types';
import { DepartmentModel, NoticeModel, SectionModel, UserModel } from '@/models';
import { connectToDatabase } from '../mongodb';
import { dbService } from '../db-service';
import { todayIST } from '../rules';
import { notify } from './notifications';
import { activeTermId } from './terms';

/*
 * Notices: short announcements shown on overviews until a chosen date.
 * An HOD posts to their own department; admin staff to any department or the
 * whole college. A notice can be narrowed to students, staff, or one division
 * (its students in the current semester).
 */

export class NoticeError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const out = (d: any): NoticeItem => {
  const { _id, ...rest } = d;
  return { id: _id, ...rest };
};

const READERS: Record<NoticeItem['audience'], UserRole[]> = {
  ALL: ['STUDENT', 'FACULTY', 'HOD'],
  STUDENTS: ['STUDENT'],
  STAFF: ['FACULTY', 'HOD'],
};

const canRemove = (user: User, n: Pick<NoticeItem, 'createdBy'>) =>
  user.role === 'ADMIN_STAFF' || (user.role === 'HOD' && n.createdBy === user.id);

/** Current notices addressed to this user, newest first. */
export async function noticesFor(user: User): Promise<NoticeItem[]> {
  await connectToDatabase();
  const audience = (Object.keys(READERS) as NoticeItem['audience'][]).filter((a) => READERS[a].includes(user.role));
  const docs = await NoticeModel.find({
    showUntil: { $gte: todayIST() },
    audience: { $in: audience },
    departmentId: { $in: [null, user.departmentId ?? null] },
  })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  const list = docs.map(out);
  if (user.role !== 'STUDENT' || !list.some((n) => n.division)) return list;
  const mine = await SectionModel.find({ 'enrolledStudents.studentId': user.id, trimesterId: await activeTermId() }, { divisions: 1, departmentId: 1 }).lean();
  return list.filter((n) => !n.division || mine.some((s) => s.departmentId === n.departmentId && s.divisions?.includes(n.division!)));
}

/** For the Notices tab: the department's notices and college-wide ones (HOD), or all (admin), finished ones included. */
export async function manageableNotices(user: User): Promise<ListedNotice[]> {
  await connectToDatabase();
  const filter = user.role === 'HOD' ? { departmentId: { $in: [null, user.departmentId!] } } : {};
  const docs = await NoticeModel.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  return docs.map((d) => ({ ...out(d), canRemove: canRemove(user, d) }));
}

/** Everyone a notice is shown to. Keep in step with noticesFor. */
async function recipients(n: NoticeItem) {
  const q: Record<string, unknown> = { role: { $in: READERS[n.audience] }, isActive: true };
  if (n.departmentId) q.departmentId = n.departmentId;
  if (n.division) {
    const secs = await SectionModel.find({ departmentId: n.departmentId!, divisions: n.division, trimesterId: await activeTermId() }, { enrolledStudents: 1 }).lean();
    q._id = { $in: secs.flatMap((s) => s.enrolledStudents.map((e) => e.studentId)) };
  }
  return UserModel.find(q, { role: 1 }).lean();
}

export async function postNotice(user: User, b: Record<string, unknown>): Promise<NoticeItem> {
  await connectToDatabase();
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const title = text(b.title);
  const body = text(b.body);
  const showUntil = text(b.showUntil);
  const audience = b.audience as NoticeItem['audience'];
  const division = text(b.division).toUpperCase() || null;
  if (!title || title.length > 100) throw new NoticeError('Give a title (up to 100 characters).');
  if (!body || body.length > 1000) throw new NoticeError('Write the notice (up to 1000 characters).');
  if (!Object.hasOwn(READERS, String(audience))) throw new NoticeError('Choose who should see the notice.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(showUntil) || Number.isNaN(Date.parse(showUntil))) throw new NoticeError('Choose the last day to show the notice.');
  if (showUntil < todayIST()) throw new NoticeError("The last day can't be in the past.");

  // An HOD always posts to their own department, whatever the request says.
  const departmentId = user.role === 'HOD' ? user.departmentId! : text(b.departmentId) || null;
  if (departmentId && !(await DepartmentModel.exists({ _id: departmentId }))) throw new NoticeError('Department not found.', 404);
  if (division) {
    if (audience !== 'STUDENTS') throw new NoticeError('A notice for one division goes to students.');
    if (!departmentId) throw new NoticeError('Choose the department of the division.');
    if (!(await SectionModel.exists({ departmentId, divisions: division, trimesterId: await activeTermId() }))) {
      throw new NoticeError('That division has no classes this semester.');
    }
  }

  const notice: NoticeItem = {
    id: `notice-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`,
    title,
    body,
    audience,
    departmentId,
    division,
    showUntil,
    createdBy: user.id,
    createdByName: user.fullName,
    createdAt: new Date().toISOString(),
  };
  const { id: _id, ...rest } = notice;
  await NoticeModel.create({ _id, ...rest });
  await dbService.addSystemAudit({
    userId: user.id,
    userName: user.fullName,
    action: 'NOTICE_POSTED',
    entityName: 'Notice',
    entityId: _id,
    details: `"${title}" to ${[departmentId ?? 'whole college', division, audience.toLowerCase()].filter(Boolean).join(', ')}, until ${showUntil}`,
  });

  const people = (await recipients(notice)).filter((p) => p._id !== user.id);
  const preview = body.length > 140 ? `${body.slice(0, 139)}…` : body;
  // Each role's overview has its own tab id.
  for (const role of READERS[audience]) {
    await notify(people.filter((p) => p.role === role).map((p) => p._id), { title: `Notice: ${title}`, body: preview, tab: `${role.toLowerCase()}-overview` });
  }
  return notice;
}

export async function removeNotice(user: User, id: string) {
  await connectToDatabase();
  const n = await NoticeModel.findById(id).lean();
  if (!n || !canRemove(user, n)) throw new NoticeError('Notice not found.', 404);
  await NoticeModel.deleteOne({ _id: id });
  await dbService.addSystemAudit({
    userId: user.id,
    userName: user.fullName,
    action: 'NOTICE_REMOVED',
    entityName: 'Notice',
    entityId: id,
    details: `"${n.title}", posted by ${n.createdByName} on ${n.createdAt.slice(0, 10)}: ${n.body}`,
  });
}
