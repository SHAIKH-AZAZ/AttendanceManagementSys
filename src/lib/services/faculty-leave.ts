import { randomBytes } from 'node:crypto';
import type { FacultyLeave, LeaveCover, LectureSession, TimetableSlot, User } from '@/types';
import { CalendarEventModel, CourseModel, FacultyLeaveModel, LectureSessionModel, SectionModel, TimetableSlotModel, UserModel } from '@/models';
import { connectToDatabase } from '../mongodb';
import { dbService } from '../db-service';
import { ATTENDANCE_ENTRY_WINDOW_DAYS, TEACHING_DAYS, daysBefore, periodLabel, todayIST, weekdayOf } from '../rules';
import { notify } from './notifications';
import { activeTermId } from './terms';

/*
 * Teacher leave. A teacher asks; the HOD of the department approves it and, for
 * each of the teacher's classes, picks a substitute from the department or leaves
 * the class uncovered. A substitute may take attendance for that class on the
 * leave dates only. The lectures stay the class teacher's: marks, assignments and
 * corrections are not the substitute's.
 */

export class FacultyLeaveError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Longest leave one request can cover. */
const MAX_LEAVE_DAYS = 60;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const out = <T>(d: any): T => {
  const { _id, ...rest } = d;
  return { id: _id, ...rest } as T;
};
const addDays = (date: string, n: number) => daysBefore(date, -n);
const datesBetween = (from: string, to: string) => {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
};
const overlaps = (a: { period: number; periods: number }, b: { period: number; periods: number }) =>
  a.period < b.period + b.periods && b.period < a.period + a.periods;
const dayName = (date: string) => TEACHING_DAYS[weekdayOf(date) - 1] ?? 'Sunday';

/** Faculty: their own requests. HOD: the department's. Newest first. */
export async function listFacultyLeaves(user: User): Promise<FacultyLeave[]> {
  await connectToDatabase();
  const filter = user.role === 'HOD' ? { departmentId: user.departmentId } : { facultyId: user.id };
  return (await FacultyLeaveModel.find(filter).sort({ createdAt: -1 }).limit(200).lean()).map((d) => out<FacultyLeave>(d));
}

export async function applyFacultyLeave(user: User, b: { startDate?: unknown; endDate?: unknown; reason?: unknown }) {
  await connectToDatabase();
  const startDate = typeof b.startDate === 'string' ? b.startDate : '';
  const endDate = typeof b.endDate === 'string' ? b.endDate : '';
  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
  if (!DATE.test(startDate) || !DATE.test(endDate)) throw new FacultyLeaveError('Give a start and an end date.');
  if (endDate < startDate) throw new FacultyLeaveError('The leave must end on or after its first day.');
  // Late requests (sick leave) may start in the past, as far back as attendance can still be entered.
  if (startDate < daysBefore(todayIST(), ATTENDANCE_ENTRY_WINDOW_DAYS)) {
    throw new FacultyLeaveError(`Leave can start at most ${ATTENDANCE_ENTRY_WINDOW_DAYS} days ago.`);
  }
  if (datesBetween(startDate, endDate).length > MAX_LEAVE_DAYS) throw new FacultyLeaveError(`One request can cover at most ${MAX_LEAVE_DAYS} days.`);
  if (!reason || reason.length > 500) throw new FacultyLeaveError('Give a reason (up to 500 characters).');
  if (!user.departmentId) throw new FacultyLeaveError('Your account has no department. Ask the admin office.', 409);

  const clash = await FacultyLeaveModel.findOne({
    facultyId: user.id,
    status: { $in: ['PENDING', 'APPROVED'] },
    startDate: { $lte: endDate },
    endDate: { $gte: startDate },
  }).lean();
  if (clash) throw new FacultyLeaveError(`You already have leave from ${clash.startDate} to ${clash.endDate} (${clash.status.toLowerCase()}).`, 409);

  const leave: FacultyLeave = {
    id: newId('fleave'),
    facultyId: user.id,
    facultyName: user.fullName,
    campusId: user.campusId,
    departmentId: user.departmentId,
    startDate,
    endDate,
    reason,
    status: 'PENDING',
    cover: [],
    createdAt: new Date().toISOString(),
  };
  const { id, ...doc } = leave;
  await FacultyLeaveModel.create({ _id: id, ...doc });
  await dbService.addSystemAudit({
    userId: user.id,
    userName: user.fullName,
    action: 'FACULTY_LEAVE_REQUESTED',
    entityName: 'FacultyLeave',
    entityId: id,
    details: `Leave ${startDate} to ${endDate}`,
  });
  const hods = await UserModel.find({ role: 'HOD', departmentId: user.departmentId, isActive: true }, { _id: 1 }).lean();
  await notify(hods.map((h) => h._id), {
    title: 'Teacher leave request',
    body: `${user.fullName} asked for leave from ${startDate} to ${endDate}. Approve it and pick substitutes.`,
    tab: 'hod-faculty-leave',
  });
  return leave;
}

export async function withdrawFacultyLeave(user: User, id: string) {
  await connectToDatabase();
  const done = await FacultyLeaveModel.findOneAndUpdate({ _id: id, facultyId: user.id, status: 'PENDING' }, { $set: { status: 'WITHDRAWN' } }).lean();
  if (!done) {
    const mine = await FacultyLeaveModel.exists({ _id: id, facultyId: user.id });
    throw mine ? new FacultyLeaveError('Only a pending request can be withdrawn.', 409) : new FacultyLeaveError('Request not found.', 404);
  }
  await dbService.addSystemAudit({
    userId: user.id,
    userName: user.fullName,
    action: 'FACULTY_LEAVE_WITHDRAWN',
    entityName: 'FacultyLeave',
    entityId: id,
    details: `Leave ${done.startDate} to ${done.endDate}`,
  });
}

async function departmentLeave(user: User, id: string) {
  await connectToDatabase();
  const d = await FacultyLeaveModel.findById(id).lean();
  if (!d || d.departmentId !== user.departmentId) throw new FacultyLeaveError('Request not found.', 404);
  return out<FacultyLeave>(d);
}

/** The teacher's classes in the current semester: the ones a leave can need cover for. */
async function teacherClasses(facultyId: string) {
  const term = await activeTermId();
  if (!term) return [];
  return SectionModel.find({ facultyId, trimesterId: term }, { enrolledStudents: 0 }).lean();
}

/**
 * What the HOD needs to approve a leave: each of the teacher's classes with the
 * lectures it has on the leave dates (timetable, minus holidays), and the
 * department's teachers who could cover it, with any clash.
 */
export async function coverPlan(user: User, id: string) {
  const leave = await departmentLeave(user, id);
  const classes = await teacherClasses(leave.facultyId);
  const term = await activeTermId();

  const holidays = await CalendarEventModel.find({ kind: 'HOLIDAY', date: { $lte: leave.endDate } }).lean();
  const isHoliday = (d: string) => holidays.some((h) => h.date <= d && (h.endDate ?? h.date) >= d);
  const days = datesBetween(leave.startDate, leave.endDate).filter((d) => !isHoliday(d));

  const candidates = await UserModel.find(
    { role: 'FACULTY', isActive: true, departmentId: leave.departmentId, _id: { $ne: leave.facultyId } },
    { fullName: 1 }
  ).sort({ fullName: 1 }).lean();
  const candidateIds = candidates.map((c) => c._id);

  // Other cover the candidates already have, and their own leave, in these dates.
  const busy = await FacultyLeaveModel.find({
    status: { $in: ['PENDING', 'APPROVED'] },
    _id: { $ne: leave.id },
    startDate: { $lte: leave.endDate },
    endDate: { $gte: leave.startDate },
    $or: [{ facultyId: { $in: candidateIds } }, { 'cover.substituteId': { $in: candidateIds } }],
  }).lean();
  const covering = busy.flatMap((b) =>
    b.status === 'APPROVED' ? b.cover.filter((c) => c.substituteId).map((c) => ({ by: c.substituteId!, sectionId: c.sectionId, from: b.startDate, to: b.endDate })) : []
  );

  // Every class whose slots matter: the teacher's, the candidates' own, and the ones they cover.
  const others = await SectionModel.find(
    { $or: [{ facultyId: { $in: candidateIds }, trimesterId: term }, { _id: { $in: covering.map((c) => c.sectionId) } }] },
    { facultyId: 1, courseId: 1, name: 1 }
  ).lean();
  const allSections = [...classes, ...others];
  const sectionById = new Map(allSections.map((s) => [s._id, s]));
  const slots = (await TimetableSlotModel.find({ sectionId: { $in: [...sectionById.keys()] } }).lean()).map((s) => out<TimetableSlot>(s));
  const courses = new Map((await CourseModel.find({ _id: { $in: [...new Set(allSections.map((s) => s.courseId))] } }, { code: 1 }).lean()).map((c) => [c._id, c.code]));
  const label = (sectionId: string) => {
    const s = sectionById.get(sectionId);
    return s ? `${courses.get(s.courseId) ?? ''} · ${s.name}` : sectionId;
  };
  /** Is candidate `who` already teaching (own class or cover) in this slot on this date? */
  const busyWith = (who: string, date: string, slot: TimetableSlot) =>
    slots
      .filter((t) => t.day === slot.day && overlaps(t, slot))
      .filter(
        (t) =>
          sectionById.get(t.sectionId)?.facultyId === who ||
          covering.some((c) => c.by === who && c.sectionId === t.sectionId && c.from <= date && c.to >= date)
      )
      .map((t) => `${dayName(date)} ${date} ${periodLabel(slot)}: ${label(t.sectionId)}`);

  const drafts = new Set(await LectureSessionModel.distinct('sectionId', { sectionId: { $in: classes.map((c) => c._id) }, isLocked: false }));

  const plan = classes.map((cls) => {
    const own = slots.filter((s) => s.sectionId === cls._id);
    const lectures = days.flatMap((date) => own.filter((s) => s.day === weekdayOf(date)).map((slot) => ({ date, slot })));
    return {
      sectionId: cls._id,
      label: label(cls._id),
      lectures: lectures.map(({ date, slot }) => `${dayName(date)} ${date} ${periodLabel(slot)}`),
      noTimetable: own.length === 0,
      openDraft: drafts.has(cls._id),
      // Per candidate, the lectures of this class they already have something else at.
      clashes: Object.fromEntries(
        candidates.map((c) => [c._id, [...new Set(lectures.flatMap(({ date, slot }) => busyWith(c._id, date, slot)))]])
      ) as Record<string, string[]>,
    };
  });

  return {
    leave,
    classes: plan,
    candidates: candidates.map((c) => ({
      id: c._id,
      fullName: c.fullName,
      onLeave: busy.some((b) => b.facultyId === c._id),
    })),
  };
}

/**
 * HOD decision. Approving needs a choice for every class of the teacher: a
 * substitute (an active teacher of the department) or none.
 */
export async function reviewFacultyLeave(user: User, id: string, b: { status?: unknown; reviewComments?: unknown; cover?: unknown }) {
  const leave = await departmentLeave(user, id);
  if (leave.status !== 'PENDING') throw new FacultyLeaveError('This request has already been decided.', 409);
  if (b.status !== 'APPROVED' && b.status !== 'REJECTED') throw new FacultyLeaveError('Choose approve or reject.');
  const comments = typeof b.reviewComments === 'string' ? b.reviewComments.trim().slice(0, 500) : '';
  if (b.status === 'REJECTED' && !comments) throw new FacultyLeaveError('Give a reason for rejecting.');

  let cover: LeaveCover[] = [];
  if (b.status === 'APPROVED') {
    const classes = await teacherClasses(leave.facultyId);
    const asked = new Map<string, string | null>();
    for (const c of Array.isArray(b.cover) ? b.cover : []) {
      const { sectionId, substituteId } = (c ?? {}) as { sectionId?: unknown; substituteId?: unknown };
      if (typeof sectionId !== 'string') continue;
      asked.set(sectionId, typeof substituteId === 'string' && substituteId ? substituteId : null);
    }
    const missing = classes.filter((c) => !asked.has(c._id));
    if (missing.length) throw new FacultyLeaveError(`Choose a substitute (or none) for every class. ${missing.length} class(es) have no choice.`);
    const ids = [...new Set([...asked.values()].filter((x): x is string => !!x))];
    const subs = new Map(
      (await UserModel.find({ _id: { $in: ids }, role: 'FACULTY', isActive: true, departmentId: user.departmentId }, { fullName: 1 }).lean()).map((u) => [u._id, u.fullName])
    );
    for (const sid of ids) {
      if (sid === leave.facultyId || !subs.has(sid)) throw new FacultyLeaveError('A substitute must be another active teacher of your department.');
    }
    cover = classes.map((c) => {
      const sub = asked.get(c._id);
      return sub ? { sectionId: c._id, substituteId: sub, substituteName: subs.get(sub) } : { sectionId: c._id };
    });
  }

  // Conditional update: only one decision can ever land.
  const updated = await FacultyLeaveModel.findOneAndUpdate(
    { _id: id, status: 'PENDING' },
    { $set: { status: b.status, cover, reviewedBy: user.id, reviewedByName: user.fullName, reviewComments: comments || undefined, reviewedAt: new Date().toISOString() } },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) throw new FacultyLeaveError('This request has already been decided.', 409);

  const covered = cover.filter((c) => c.substituteId);
  await dbService.addSystemAudit({
    userId: user.id,
    userName: user.fullName,
    action: b.status === 'APPROVED' ? 'FACULTY_LEAVE_APPROVED' : 'FACULTY_LEAVE_REJECTED',
    entityName: 'FacultyLeave',
    entityId: id,
    details:
      b.status === 'APPROVED'
        ? `${leave.facultyName}, ${leave.startDate} to ${leave.endDate}: ${covered.length} of ${cover.length} class(es) covered (${covered.map((c) => `${c.sectionId} → ${c.substituteName}`).join(', ') || 'none'})`
        : `${leave.facultyName}, ${leave.startDate} to ${leave.endDate}: ${comments}`,
  });
  await notify([leave.facultyId], {
    title: b.status === 'APPROVED' ? 'Leave approved' : 'Leave rejected',
    body:
      b.status === 'APPROVED'
        ? `Your leave from ${leave.startDate} to ${leave.endDate} is approved. ${covered.length} of ${cover.length} class(es) have a substitute.`
        : `Your leave from ${leave.startDate} to ${leave.endDate} was rejected: ${comments}`,
    tab: 'faculty-leave',
  });
  for (const sub of new Set(covered.map((c) => c.substituteId!))) {
    const n = covered.filter((c) => c.substituteId === sub).length;
    await notify([sub], {
      title: 'You are covering a class',
      body: `You take attendance for ${n} of ${leave.facultyName}'s class(es) from ${leave.startDate} to ${leave.endDate}.`,
      tab: 'faculty-overview',
    });
  }
  return out<FacultyLeave>(updated);
}

/**
 * The approved leave that lets `userId` take attendance for this class on this
 * date, if any. The leave must be the class's current teacher's, so moving the
 * class to another teacher ends the cover.
 */
export async function coverFor(userId: string, section: { id: string; facultyId: string }, date: string) {
  await connectToDatabase();
  return FacultyLeaveModel.findOne({
    status: 'APPROVED',
    facultyId: section.facultyId,
    startDate: { $lte: date },
    endDate: { $gte: date },
    cover: { $elemMatch: { sectionId: section.id, substituteId: userId } },
  }).lean();
}

/** May this teacher edit or submit this lecture: their class, or one they cover on its date. */
export async function mayTakeLecture(userId: string, s: Pick<LectureSession, 'facultyId' | 'substituteId' | 'sectionId' | 'lectureDate'>) {
  if (s.facultyId === userId) return true;
  return s.substituteId === userId && !!(await coverFor(userId, { id: s.sectionId, facultyId: s.facultyId }, s.lectureDate));
}

/** Classes this teacher covers for colleagues whose dates can still be entered. */
export async function myCovers(user: User) {
  await connectToDatabase();
  const docs = await FacultyLeaveModel.find({
    status: 'APPROVED',
    'cover.substituteId': user.id,
    endDate: { $gte: daysBefore(todayIST(), ATTENDANCE_ENTRY_WINDOW_DAYS) },
  }).sort({ startDate: 1 }).lean();
  return docs.flatMap((d) =>
    d.cover
      .filter((c) => c.substituteId === user.id)
      .map((c) => ({ leaveId: d._id, sectionId: c.sectionId, facultyId: d.facultyId, facultyName: d.facultyName, startDate: d.startDate, endDate: d.endDate }))
  );
}
