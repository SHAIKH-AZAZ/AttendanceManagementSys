import { randomBytes } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import type { AttendanceCorrection, AttendanceRecord, AttendanceStatus, CorrectionStatus, User } from '@/types';
import { AttendanceAuditModel, AttendanceCorrectionModel, CourseModel, LectureSessionModel, UserModel } from '@/models';
import { connectToDatabase } from '../mongodb';
import { dbService } from '../db-service';
import { notify } from './notifications';
import { isTermClosed, TERM_CLOSED } from './terms';

/*
 * Corrections to locked attendance. The teacher who took the lecture asks; the
 * HOD of its department approves (records change, each change is audited with
 * who asked and who approved) or rejects with a comment.
 */

export class CorrectionError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const STATUSES: AttendanceStatus[] = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'MEDICAL_LEAVE', 'ON_DUTY'];
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const out = (d: any): AttendanceCorrection => {
  const { _id, ...rest } = d;
  return { id: _id, ...rest };
};
const isDuplicateKey = (err: unknown) => (err as { code?: number })?.code === 11000;
const lectureName = (c: { sessionNumber: number; lectureDate: string }) => `lecture ${c.sessionNumber} (${c.lectureDate})`;

/** Faculty: their own requests. HOD: their department's. ?status filters. */
export async function listCorrections(user: User, status?: string) {
  await connectToDatabase();
  const filter: Record<string, unknown> = user.role === 'HOD' ? { departmentId: user.departmentId } : { facultyId: user.id };
  if (status && ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'].includes(status)) filter.status = status;
  const docs = await AttendanceCorrectionModel.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  const courses = await CourseModel.find({ _id: { $in: [...new Set(docs.map((d) => d.courseId))] } }, { code: 1, title: 1 }).lean();
  const byId = new Map(courses.map((c) => [c._id, c]));
  return docs.map((d) => ({ ...out(d), courseCode: byId.get(d.courseId)?.code ?? '', courseTitle: byId.get(d.courseId)?.title ?? '' }));
}

export async function requestCorrection(user: User, sessionId: string, b: { changes: unknown; reason: unknown }) {
  await connectToDatabase();
  const session = await LectureSessionModel.findById(sessionId).lean();
  if (!session) throw new CorrectionError('Lecture not found.', 404);
  // The teacher who took (and locked) the lecture is the one who knows what really happened.
  if (session.facultyId !== user.id) throw new CorrectionError('Only the teacher who took this lecture can request a correction.', 403);
  if (!session.isLocked) throw new CorrectionError('This lecture is still a draft: edit it directly.');
  if (await isTermClosed(session.trimesterId)) throw new CorrectionError(TERM_CLOSED, 409);

  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
  if (!reason || reason.length > 500) throw new CorrectionError('Give a reason (up to 500 characters).');
  if (!Array.isArray(b.changes) || !b.changes.length) throw new CorrectionError('Change at least one student.');
  if (b.changes.length > 200) throw new CorrectionError('Too many changes in one request.');

  const records = new Map((session.records as AttendanceRecord[]).map((r) => [r.studentId, r]));
  const seen = new Set<string>();
  const changes = b.changes.map((c) => {
    const { studentId, to } = (c ?? {}) as { studentId?: unknown; to?: unknown };
    const rec = typeof studentId === 'string' ? records.get(studentId) : undefined;
    if (!rec) throw new CorrectionError('A student in the request is not on this lecture.');
    if (seen.has(rec.studentId)) throw new CorrectionError(`${rec.studentName} appears twice.`);
    seen.add(rec.studentId);
    if (typeof to !== 'string' || !STATUSES.includes(to as AttendanceStatus)) throw new CorrectionError(`Choose a valid status for ${rec.studentName}.`);
    if (to === rec.status) throw new CorrectionError(`${rec.studentName} is already marked ${to.toLowerCase().replace('_', ' ')}.`);
    // `from` comes from the locked record, never from the request.
    return { studentId: rec.studentId, studentName: rec.studentName, from: rec.status, to: to as AttendanceStatus };
  });

  if (await AttendanceCorrectionModel.exists({ sessionId, status: 'PENDING' })) {
    throw new CorrectionError('This lecture already has a correction waiting for the HOD.', 409);
  }
  const correction: AttendanceCorrection = {
    id: newId('corr'),
    sessionId,
    sectionId: session.sectionId,
    courseId: session.courseId,
    departmentId: session.departmentId,
    lectureDate: session.lectureDate,
    sessionNumber: session.sessionNumber,
    facultyId: user.id,
    facultyName: user.fullName,
    changes,
    reason,
    status: 'PENDING',
    createdAt: new Date().toISOString(),
  };
  const { id: _id, ...rest } = correction;
  try {
    await AttendanceCorrectionModel.create({ _id, ...rest });
  } catch (err) {
    if (isDuplicateKey(err)) throw new CorrectionError('This lecture already has a correction waiting for the HOD.', 409);
    throw err;
  }

  const course = await CourseModel.findById(session.courseId, { code: 1 }).lean();
  await dbService.addSystemAudit({
    userId: user.id,
    userName: user.fullName,
    action: 'ATTENDANCE_CORRECTION_REQUESTED',
    entityName: 'AttendanceCorrection',
    entityId: correction.id,
    details: `${course?.code ?? ''} ${lectureName(correction)}: ${changes.map((c) => `${c.studentName} ${c.from} → ${c.to}`).join(', ')}. Reason: ${reason}`,
  });
  const hods = await UserModel.find({ role: 'HOD', departmentId: session.departmentId, isActive: true }, { _id: 1 }).lean();
  await notify(hods.map((h) => h._id), {
    title: 'Attendance correction requested',
    body: `${user.fullName}: ${course?.code ?? ''} ${lectureName(correction)}, ${changes.length} student(s).`,
    tab: 'hod-corrections',
  });
  return correction;
}

/** The teacher takes back their own pending request (e.g. it was wrong). */
export async function withdrawCorrection(user: User, id: string) {
  await connectToDatabase();
  const c = await AttendanceCorrectionModel.findOneAndUpdate(
    { _id: id, facultyId: user.id, status: 'PENDING' },
    { $set: { status: 'WITHDRAWN' } },
    { returnDocument: 'after' }
  ).lean();
  if (!c) {
    const exists = await AttendanceCorrectionModel.exists({ _id: id, facultyId: user.id });
    throw new CorrectionError(exists ? 'This request has already been decided.' : 'Request not found.', exists ? 409 : 404);
  }
  await dbService.addSystemAudit({ userId: user.id, userName: user.fullName, action: 'ATTENDANCE_CORRECTION_WITHDRAWN', entityName: 'AttendanceCorrection', entityId: id, details: `Withdrew correction for ${lectureName(c)}` });
}

/**
 * HOD decision. Approval rewrites the records in one transaction, after checking
 * every student is still marked as the request says (a leave approval may have
 * changed it since); otherwise it is refused, never silently overwritten.
 */
export async function reviewCorrection(user: User, id: string, decision: unknown, comments: unknown) {
  if (decision !== 'APPROVED' && decision !== 'REJECTED') throw new CorrectionError('Decision must be APPROVED or REJECTED.');
  const comment = typeof comments === 'string' ? comments.trim().slice(0, 500) : '';
  if (decision === 'REJECTED' && !comment) throw new CorrectionError('Say why the correction is rejected.');

  const conn = await connectToDatabase();
  const existing = await AttendanceCorrectionModel.findById(id).lean();
  if (!existing) throw new CorrectionError('Request not found.', 404);
  if (existing.departmentId !== user.departmentId) throw new CorrectionError('This request belongs to another department.', 403);
  // A finished semester's records never change; rejecting a leftover request is still allowed.
  if (decision === 'APPROVED') {
    const lecture = await LectureSessionModel.findById(existing.sessionId, { trimesterId: 1 }).lean();
    if (await isTermClosed(lecture?.trimesterId)) throw new CorrectionError(`${TERM_CLOSED} Reject this request instead.`, 409);
  }

  let decided: AttendanceCorrection | undefined;
  await conn.connection.transaction(async (tx: ClientSession) => {
    const c = await AttendanceCorrectionModel.findOneAndUpdate(
      { _id: id, status: 'PENDING' },
      { $set: { status: decision as CorrectionStatus, reviewedBy: user.id, reviewedByName: user.fullName, reviewComments: comment || undefined, reviewedAt: new Date().toISOString() } },
      { returnDocument: 'after', session: tx }
    ).lean();
    if (!c) throw new CorrectionError('This request has already been decided or withdrawn.', 409);

    if (decision === 'APPROVED') {
      const session = await LectureSessionModel.findById(c.sessionId, null, { session: tx }).lean();
      if (!session) throw new CorrectionError('The lecture no longer exists.', 409);
      const byStudent = new Map(c.changes.map((ch) => [ch.studentId, ch]));
      const onLecture = new Set((session.records as AttendanceRecord[]).map((r) => r.studentId));
      const missing = c.changes.find((ch) => !onLecture.has(ch.studentId));
      if (missing) throw new CorrectionError(`${missing.studentName} is no longer on this lecture. Reject this request.`, 409);
      const records = (session.records as AttendanceRecord[]).map((r) => {
        const ch = byStudent.get(r.studentId);
        if (!ch) return r;
        if (r.status !== ch.from) {
          throw new CorrectionError(`${r.studentName} is now marked ${r.status.toLowerCase().replace('_', ' ')}, not ${ch.from.toLowerCase().replace('_', ' ')} as requested. Reject this request and ask the teacher to send a new one.`, 409);
        }
        return { ...r, status: ch.to, remarks: `Corrected (request ${c._id})` };
      });
      await LectureSessionModel.updateOne({ _id: session._id }, { $set: { records, summary: dbService._calculateSummary(records) } }, { session: tx });
      const now = new Date().toISOString();
      await AttendanceAuditModel.create(
        c.changes.map((ch) => ({
          _id: newId('audit-att'),
          sessionId: c.sessionId,
          studentId: ch.studentId,
          studentName: ch.studentName,
          previousStatus: ch.from,
          newStatus: ch.to,
          reason: `Correction ${c._id}: ${c.reason}`,
          changedBy: c.facultyId,
          changedByName: c.facultyName,
          approvedBy: user.id,
          createdAt: now,
        })),
        { session: tx, ordered: true }
      );
    }
    await dbService.addSystemAudit(
      {
        userId: user.id,
        userName: user.fullName,
        action: `ATTENDANCE_CORRECTION_${decision}`,
        entityName: 'AttendanceCorrection',
        entityId: id,
        details: `${decision === 'APPROVED' ? 'Approved' : 'Rejected'} ${c.facultyName}'s correction for ${lectureName(c)} (${c.changes.length} student(s))${comment ? `: ${comment}` : ''}`,
      },
      tx
    );
    decided = out(c);
  });

  const c = decided!;
  await notify([c.facultyId], {
    title: `Correction ${decision === 'APPROVED' ? 'approved' : 'rejected'}`,
    body: `${lectureName(c)}${decision === 'REJECTED' ? `: ${comment}` : `, ${c.changes.length} student(s) updated.`}`,
    tab: 'faculty-sessions',
  });
  if (decision === 'APPROVED') {
    await notify(c.changes.map((ch) => ch.studentId), {
      title: 'Attendance corrected',
      body: `Your attendance for ${lectureName(c)} was corrected.`,
      tab: 'student-history',
    });
  }
  return c;
}
