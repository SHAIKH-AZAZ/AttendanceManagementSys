import { randomBytes } from 'node:crypto';
import type { AttendanceRecord, DetentionList, DetentionStudent, DetentionSubject, User } from '@/types';
import { CourseModel, DetentionListModel, LectureSessionModel, SectionModel, TrimesterModel } from '@/models';
import { connectToDatabase } from '../mongodb';
import { dbService } from '../db-service';
import { MIN_ATTENDANCE_PERCENT } from '../rules';

/*
 * Detention list: students below the attendance requirement in a subject.
 * Theory and lab are combined per subject, from the lectures each student was
 * on the roster for, exactly as on the student's own overview.
 * The HOD finalises it, which stores a copy: later corrections or leave
 * approvals don't change a finalised list. To update it, withdraw and finalise again.
 */

export class DetentionError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const out = (d: any): DetentionList => {
  const { _id, ...rest } = d;
  return { id: _id, ...rest };
};

type SubjectKey = { departmentId: string; courseId: string; trimesterId: string };

async function calculate(key: SubjectKey) {
  const [sections, lectures] = await Promise.all([
    SectionModel.find(key, { enrolledStudents: 1 }).lean(),
    LectureSessionModel.find(key, { isLocked: 1, periods: 1, records: 1 }).lean(),
  ]);
  const totals = new Map<string, { total: number; attended: number }>();
  for (const l of lectures) {
    if (!l.isLocked) continue;
    for (const r of l.records as AttendanceRecord[]) {
      const t = totals.get(r.studentId) ?? { total: 0, attended: 0 };
      t.total += l.periods ?? 1;
      if (r.status !== 'ABSENT') t.attended += l.periods ?? 1;
      totals.set(r.studentId, t);
    }
  }
  // Theory and lab rosters overlap: one entry per student.
  const enrolled = new Map(sections.flatMap((s) => s.enrolledStudents ?? []).map((s) => [s.studentId, s]));
  const students: DetentionStudent[] = [];
  for (const s of enrolled.values()) {
    const t = totals.get(s.studentId);
    if (!t) continue; // no locked lecture yet
    const percentage = Number(((t.attended / t.total) * 100).toFixed(1));
    if (percentage < MIN_ATTENDANCE_PERCENT) {
      students.push({
        studentId: s.studentId,
        enrollmentNumber: s.enrollmentNumber,
        fullName: s.fullName,
        attendedPeriods: t.attended,
        totalPeriods: t.total,
        percentage,
      });
    }
  }
  students.sort((a, b) => a.enrollmentNumber.localeCompare(b.enrollmentNumber));
  return {
    students,
    enrolled: enrolled.size,
    locked: lectures.filter((l) => l.isLocked).length,
    drafts: lectures.filter((l) => !l.isLocked).length,
  };
}

/** HOD: each of the department's subjects with its current figures and finalised list, if any. */
export async function listDetentionSubjects(user: User): Promise<DetentionSubject[]> {
  await connectToDatabase();
  const departmentId = user.departmentId!;
  const [sections, lists, courses, terms] = await Promise.all([
    SectionModel.find({ departmentId }, { courseId: 1, trimesterId: 1 }).lean(),
    DetentionListModel.find({ departmentId }).lean(),
    CourseModel.find({}, { code: 1, title: 1 }).lean(),
    TrimesterModel.find({}, { name: 1, academicSession: 1 }).lean(),
  ]);
  const course = new Map(courses.map((c) => [c._id, c]));
  const term = new Map(terms.map((t) => [t._id, t]));
  const keys = new Map(sections.map((s) => [`${s.courseId}|${s.trimesterId}`, { departmentId, courseId: s.courseId, trimesterId: s.trimesterId }]));
  const rows = await Promise.all(
    [...keys.values()].map(async (k) => {
      const list = lists.find((l) => l.courseId === k.courseId && l.trimesterId === k.trimesterId);
      const t = term.get(k.trimesterId);
      return {
        courseId: k.courseId,
        trimesterId: k.trimesterId,
        courseCode: course.get(k.courseId)?.code ?? k.courseId,
        courseTitle: course.get(k.courseId)?.title ?? '',
        termName: !t ? '' : t.name.includes(t.academicSession) ? t.name : `${t.name}, ${t.academicSession}`,
        ...(await calculate(k)),
        finalised: list ? out(list) : null,
      };
    })
  );
  return rows.sort((a, b) => a.courseCode.localeCompare(b.courseCode));
}

/** Admin office (exam section): finalised lists of every department. */
export async function listFinalised(): Promise<DetentionList[]> {
  await connectToDatabase();
  return (await DetentionListModel.find().sort({ finalisedAt: -1 }).lean()).map(out);
}

export async function finalise(user: User, b: { courseId?: unknown; trimesterId?: unknown }): Promise<DetentionList> {
  if (typeof b.courseId !== 'string' || typeof b.trimesterId !== 'string') throw new DetentionError('Choose a subject.');
  const subject = (await listDetentionSubjects(user)).find((s) => s.courseId === b.courseId && s.trimesterId === b.trimesterId);
  if (!subject) throw new DetentionError('Subject not found.', 404);
  if (!subject.locked) throw new DetentionError('This subject has no submitted lectures yet.');
  const list = {
    departmentId: user.departmentId!,
    courseId: subject.courseId,
    trimesterId: subject.trimesterId,
    courseCode: subject.courseCode,
    courseTitle: subject.courseTitle,
    termName: subject.termName,
    threshold: MIN_ATTENDANCE_PERCENT,
    enrolled: subject.enrolled,
    students: subject.students,
    finalisedBy: user.id,
    finalisedByName: user.fullName,
    finalisedAt: new Date().toISOString(),
  };
  const id = `det-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
  try {
    await DetentionListModel.create({ _id: id, ...list });
  } catch (e) {
    // The unique index allows one list per subject and term, even for two clicks at once.
    if ((e as { code?: number }).code === 11000) throw new DetentionError('This list is already finalised.', 409);
    throw e;
  }
  await dbService.addSystemAudit({
    userId: user.id,
    userName: user.fullName,
    action: 'DETENTION_LIST_FINALISED',
    entityName: 'DetentionList',
    entityId: id,
    details: `${list.courseCode} (${list.termName}): ${list.students.length} of ${list.enrolled} students below ${list.threshold}%`,
  });
  return { id, ...list };
}

export async function withdraw(user: User, id: string) {
  await connectToDatabase();
  const list = await DetentionListModel.findOneAndDelete({ _id: id, departmentId: user.departmentId }).lean();
  if (!list) throw new DetentionError('Detention list not found.', 404);
  // The list itself is gone, so the audit entry keeps who was on it.
  await dbService.addSystemAudit({
    userId: user.id,
    userName: user.fullName,
    action: 'DETENTION_LIST_WITHDRAWN',
    entityName: 'DetentionList',
    entityId: id,
    details: `${list.courseCode} (${list.termName}), finalised ${list.finalisedAt.slice(0, 10)}. Students: ${list.students.map((s) => s.enrollmentNumber).join(', ') || 'none'}`,
  });
}
