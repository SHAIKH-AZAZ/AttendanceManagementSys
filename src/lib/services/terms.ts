import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import type { ClientSession } from 'mongoose';
import type { EnrolledStudent, Section, Trimester, User } from '@/types';
import { AssessmentModel, AssignmentModel, AttendanceCorrectionModel, LeaveApplicationModel, LectureSessionModel, SectionModel, SubmissionModel, TrimesterModel, UserModel } from '@/models';
import { connectToDatabase } from '../mongodb';
import { dbService } from '../db-service';
import { notify } from './notifications';

/*
 * Semesters (stored as "trimesters" for old records). One is ACTIVE; the admin
 * prepares the next one as UPCOMING (with its classes), then rolls over: the
 * active one becomes COMPLETED and read-only, the upcoming one ACTIVE, and
 * promoted students are enrolled in its classes by division.
 */

export class TermError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Shown when a write targets a class of a finished semester. */
export const TERM_CLOSED = 'This class belongs to a finished semester. Its records are read-only.';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const out = <T>(d: any): T => {
  const { _id, ...rest } = d;
  return { id: _id, ...rest } as T;
};

export async function listTerms(): Promise<Trimester[]> {
  await connectToDatabase();
  return (await TrimesterModel.find().sort({ startDate: -1 }).lean()).map((t) => out<Trimester>(t));
}

export async function activeTermId(): Promise<string | null> {
  await connectToDatabase();
  return (await TrimesterModel.findOne({ status: 'ACTIVE' }, { _id: 1 }).lean())?._id ?? null;
}

/**
 * Semesters whose classes this user sees by default: the active one, plus the
 * upcoming one for admin staff (who build its classes ahead of rollover).
 */
export async function visibleTermIds(user: Pick<User, 'role'>): Promise<string[]> {
  await connectToDatabase();
  const statuses: Trimester['status'][] = user.role === 'ADMIN_STAFF' ? ['ACTIVE', 'UPCOMING'] : ['ACTIVE'];
  return (await TrimesterModel.find({ status: { $in: statuses } }, { _id: 1 }).lean()).map((t) => t._id);
}

/** Cookie naming the semester a user is looking at (a view preference; checked on every read). */
export const VIEW_TERM_COOKIE = 'amsys_view_term';

/**
 * Semesters this user may look at: those they have records in (students: classes
 * they were in; teachers: classes they taught; HOD: their department's), all for
 * admin staff. Upcoming semesters only for admin staff. Newest first.
 */
export async function pickableTerms(user: Pick<User, 'id' | 'role' | 'departmentId'>): Promise<Trimester[]> {
  await connectToDatabase();
  const sectionFilter =
    user.role === 'STUDENT' ? { 'enrolledStudents.studentId': user.id }
    : user.role === 'FACULTY' ? { facultyId: user.id }
    : user.role === 'HOD' ? { departmentId: user.departmentId }
    : null;
  const ids = sectionFilter ? await SectionModel.distinct('trimesterId', sectionFilter) : null;
  const terms = await TrimesterModel.find({
    ...(ids && { $or: [{ _id: { $in: ids } }, { status: 'ACTIVE' }] }),
    ...(user.role !== 'ADMIN_STAFF' && { status: { $ne: 'UPCOMING' } }),
  }).sort({ startDate: -1 }).lean();
  return terms.map((t) => out<Trimester>(t));
}

/** The past semester the user chose to look at, if any and if they may see it. */
export async function viewedPastTerm(user: Pick<User, 'id' | 'role' | 'departmentId'>): Promise<Trimester | null> {
  const id = (await cookies()).get(VIEW_TERM_COOKIE)?.value;
  if (!id) return null;
  const t = (await pickableTerms(user)).find((x) => x.id === id);
  return t && t.status === 'COMPLETED' ? t : null;
}

/** Semesters whose records lists and summaries show: the chosen past one, else the current default. */
export async function viewedTermIds(user: Pick<User, 'id' | 'role' | 'departmentId'>): Promise<string[]> {
  const past = await viewedPastTerm(user);
  return past ? [past.id] : visibleTermIds(user);
}

/** True when the semester is finished, so its classes take no more writes. */
export async function isTermClosed(trimesterId: string | undefined): Promise<boolean> {
  if (!trimesterId) return false;
  await connectToDatabase();
  return (await TrimesterModel.exists({ _id: trimesterId, status: 'COMPLETED' })) !== null;
}

/** Admin: announce the next semester so its classes can be created before rollover. */
export async function createTerm(user: User, b: { name?: unknown; academicSession?: unknown; startDate?: unknown; endDate?: unknown }) {
  await connectToDatabase();
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const academicSession = typeof b.academicSession === 'string' ? b.academicSession.trim() : '';
  const startDate = typeof b.startDate === 'string' ? b.startDate : '';
  const endDate = typeof b.endDate === 'string' ? b.endDate : '';
  if (!name || name.length > 60) throw new TermError('Enter a semester name (up to 60 characters).');
  if (!academicSession || academicSession.length > 20) throw new TermError('Enter the academic year, e.g. 2026-27.');
  if (!DATE.test(startDate) || !DATE.test(endDate) || endDate <= startDate) throw new TermError('Enter a start date before the end date.');
  if (await TrimesterModel.exists({ status: 'UPCOMING' })) throw new TermError('An upcoming semester already exists. Roll over to it, or delete it first.', 409);
  const active = await TrimesterModel.findOne({ status: 'ACTIVE' }).lean();
  if (active && startDate <= active.startDate) throw new TermError(`The new semester must start after the current one (${active.startDate}).`);

  const term: Trimester = { id: `term-${Date.now().toString(36)}-${randomBytes(2).toString('hex')}`, name, academicSession, status: 'UPCOMING', startDate, endDate };
  const { id: _id, ...rest } = term;
  await TrimesterModel.create({ _id, ...rest });
  await dbService.addSystemAudit({ userId: user.id, userName: user.fullName, action: 'SEMESTER_CREATED', entityName: 'Trimester', entityId: term.id, details: `${name} (${academicSession}), ${startDate} to ${endDate}` });
  return term;
}

/** Admin: remove an upcoming semester that has no classes yet. */
export async function deleteTerm(user: User, id: string) {
  await connectToDatabase();
  const t = await TrimesterModel.findById(id).lean();
  if (!t) throw new TermError('Semester not found.', 404);
  if (t.status !== 'UPCOMING') throw new TermError('Only an upcoming semester can be deleted.', 409);
  if (await SectionModel.exists({ trimesterId: id })) throw new TermError('Remove its classes first.', 409);
  await TrimesterModel.deleteOne({ _id: id });
  await dbService.addSystemAudit({ userId: user.id, userName: user.fullName, action: 'SEMESTER_DELETED', entityName: 'Trimester', entityId: id, details: `Deleted upcoming ${t.name}` });
}

/** "5CEA" → "6CEA"; a name without a leading number stays as it is. */
export const bumpDivision = (d: string) => d.replace(/^(\d+)/, (n) => String(Number(n) + 1));

type StudentPlacement = EnrolledStudent & { divisions: string[]; batches: string[]; ambiguous: boolean };

/**
 * Every student of the active semester with their division(s) and lab batches.
 * A student's division comes from their single-division classes: a combined
 * class (5CEA + 5CEB) doesn't make a 5CEA student a 5CEB student too. Only a
 * student seen in combined classes alone keeps all of them, flagged ambiguous.
 */
function placements(sections: Section[]): Map<string, StudentPlacement> {
  const own = new Map<string, Set<string>>();
  const combined = new Map<string, Set<string>>();
  const byStudent = new Map<string, StudentPlacement>();
  for (const s of sections) {
    const divs = s.divisions ?? [];
    for (const e of s.enrolledStudents) {
      const p = byStudent.get(e.studentId) ?? { ...e, divisions: [], batches: [], ambiguous: false };
      const into = divs.length === 1 ? own : combined;
      const set = into.get(e.studentId) ?? new Set<string>();
      divs.forEach((d) => set.add(d));
      into.set(e.studentId, set);
      if (s.kind === 'LAB' && s.batch && !p.batches.includes(s.batch)) p.batches.push(s.batch);
      byStudent.set(e.studentId, p);
    }
  }
  for (const [id, p] of byStudent) {
    const mine = own.get(id);
    p.divisions = [...(mine?.size ? mine : combined.get(id) ?? [])].sort();
    p.ambiguous = !mine?.size && p.divisions.length > 1;
  }
  return byStudent;
}

/**
 * New-semester classes a promoted student joins: every theory class sharing one
 * of their new divisions, and the lab class of that division for their batch.
 */
function classesFor(p: StudentPlacement, mapping: Record<string, string>, target: Section[]) {
  const divisions = p.divisions.map((d) => mapping[d]).filter(Boolean);
  return target.filter((s) =>
    (s.divisions ?? []).some((d) => divisions.includes(d)) && (s.kind !== 'LAB' || (!!s.batch && p.batches.includes(s.batch)))
  );
}

async function rolloverContext() {
  const [from, to] = await Promise.all([TrimesterModel.findOne({ status: 'ACTIVE' }).lean(), TrimesterModel.findOne({ status: 'UPCOMING' }).lean()]);
  if (!from) throw new TermError('There is no active semester.', 409);
  if (!to) throw new TermError('Create the next semester first, and its classes.', 409);
  const [fromSections, toSections, drafts] = await Promise.all([
    SectionModel.find({ trimesterId: from._id }).lean(),
    SectionModel.find({ trimesterId: to._id }).lean(),
    LectureSessionModel.countDocuments({ trimesterId: from._id, isLocked: false }),
  ]);
  const oldIds = fromSections.map((s) => s._id);
  const assignmentIds = (await AssignmentModel.find({ sectionId: { $in: oldIds } }, { _id: 1 }).lean()).map((a) => a._id);
  const markedIds = (await AssignmentModel.find({ _id: { $in: assignmentIds }, maxMarks: { $ne: null } }, { _id: 1 }).lean()).map((a) => a._id);
  const [unfinishedMarks, ungraded, pendingLeaves, pendingCorrections] = await Promise.all([
    // Marks still in draft or waiting for the HOD would be stuck once the semester is read-only.
    AssessmentModel.countDocuments({ sectionId: { $in: oldIds }, status: { $ne: 'PUBLISHED' } }),
    SubmissionModel.countDocuments({ assignmentId: { $in: markedIds }, gradedAt: { $exists: false } }),
    // Approving these later couldn't excuse absences in a read-only semester.
    LeaveApplicationModel.countDocuments({ status: 'PENDING', startDate: { $lte: from.endDate } }),
    // Approving these later would rewrite a read-only semester.
    AttendanceCorrectionModel.countDocuments({ status: 'PENDING', sectionId: { $in: oldIds } }),
  ]);
  return {
    from: out<Trimester>(from),
    to: out<Trimester>(to),
    fromSections: fromSections.map((s) => out<Section>(s)),
    toSections: toSections.map((s) => out<Section>(s)),
    drafts,
    unfinishedMarks,
    ungraded,
    pendingLeaves,
    pendingCorrections,
  };
}

/** What rollover would do, with the suggested division mapping. Changes nothing. */
export async function rolloverPreview() {
  await connectToDatabase();
  const { from, to, fromSections, toSections, drafts, unfinishedMarks, ungraded, pendingLeaves, pendingCorrections } = await rolloverContext();
  const students = placements(fromSections);
  const divisions = [...new Set(fromSections.flatMap((s) => s.divisions ?? []))].sort();
  const mapping = Object.fromEntries(divisions.map((d) => [d, bumpDivision(d)]));
  return {
    from,
    to,
    // Blockers: rollover is refused until these are 0.
    openDrafts: drafts,
    unfinishedMarks,
    pendingLeaves,
    pendingCorrections,
    // Warning only: these submissions stay ungraded for good.
    ungradedSubmissions: ungraded,
    newClasses: toSections.map(({ enrolledStudents, ...s }) => ({ ...s, studentCount: enrolledStudents.length })),
    divisions: divisions.map((d) => ({
      from: d,
      suggested: mapping[d],
      students: [...students.values()]
        .filter((p) => p.divisions.includes(d))
        .sort((a, b) => a.enrollmentNumber.localeCompare(b.enrollmentNumber))
        .map((p) => ({ studentId: p.studentId, enrollmentNumber: p.enrollmentNumber, fullName: p.fullName, batches: p.batches, ambiguous: p.ambiguous })),
    })),
  };
}

/**
 * Close the active semester and open the upcoming one. `mapping` gives each old
 * division its new name ('' = graduating, no new classes); `heldBack` students
 * are not promoted. All in one transaction.
 */
export async function rollover(user: User, b: { mapping?: unknown; heldBack?: unknown }) {
  const conn = await connectToDatabase();
  const raw = (b.mapping && typeof b.mapping === 'object' ? b.mapping : {}) as Record<string, unknown>;
  const heldBack = new Set(Array.isArray(b.heldBack) ? b.heldBack.filter((x): x is string => typeof x === 'string') : []);

  let result: { promoted: number; heldBack: number; graduated: number; enrolments: number; from: Trimester; to: Trimester; unplaced: string[] } | undefined;
  await conn.connection.transaction(async (tx: ClientSession) => {
    const { from, to, fromSections, toSections, drafts, unfinishedMarks, pendingLeaves, pendingCorrections } = await rolloverContext();
    if (drafts) throw new TermError(`${drafts} lecture(s) of ${from.name} are still drafts. Teachers must submit them before rollover.`, 409);
    if (pendingCorrections) throw new TermError(`${pendingCorrections} attendance correction(s) in ${from.name} are waiting for the HOD. They must be decided before rollover.`, 409);
    if (pendingLeaves) throw new TermError(`${pendingLeaves} leave request(s) covering ${from.name} are still pending. The HOD must decide them before rollover.`, 409);
    if (unfinishedMarks) throw new TermError(`${unfinishedMarks} set(s) of marks in ${from.name} are not published yet. Teachers must submit them and the HOD approve them before rollover.`, 409);
    const oldDivisions = [...new Set(fromSections.flatMap((s) => s.divisions ?? []))];
    const mapping: Record<string, string> = {};
    for (const d of oldDivisions) {
      const v = raw[d];
      if (typeof v !== 'string') throw new TermError(`Give ${d} its new division name, or leave it blank if it graduates.`);
      mapping[d] = v.trim().toUpperCase().slice(0, 12);
    }

    const add = new Map<string, EnrolledStudent[]>(); // new sectionId → students to enrol
    const joined = new Map<string, string[]>(); // studentId → new sectionIds
    let promoted = 0, graduated = 0, held = 0;
    const unplaced: string[] = [];
    for (const p of placements(fromSections).values()) {
      if (heldBack.has(p.studentId)) { held++; continue; }
      if (!p.divisions.some((d) => mapping[d])) { graduated++; continue; }
      const classes = classesFor(p, mapping, toSections);
      if (!classes.length) { unplaced.push(p.fullName); continue; }
      promoted++;
      const { studentId, enrollmentNumber, fullName, email } = p;
      for (const s of classes) {
        if (s.enrolledStudents.some((e) => e.studentId === studentId)) continue;
        add.set(s.id, [...(add.get(s.id) ?? []), { studentId, enrollmentNumber, fullName, email }]);
        joined.set(studentId, [...(joined.get(studentId) ?? []), s.id]);
      }
    }
    // A mapped division with no class in the new semester would silently drop its students.
    if (unplaced.length) {
      throw new TermError(`No class in ${to.name} for: ${unplaced.slice(0, 5).join(', ')}${unplaced.length > 5 ? ` and ${unplaced.length - 5} more` : ''}. Add the classes, untick them, or leave their division blank.`, 409);
    }

    for (const [sectionId, students] of add) {
      await SectionModel.updateOne({ _id: sectionId }, { $push: { enrolledStudents: { $each: students } } }, { session: tx });
    }
    for (const [studentId, sectionIds] of joined) {
      await UserModel.updateOne({ _id: studentId }, { $addToSet: { 'studentProfile.enrolledSections': { $each: sectionIds } } }, { session: tx });
    }
    // Order matters: the one-active-term index allows a single ACTIVE at any moment.
    const closed = await TrimesterModel.updateOne({ _id: from.id, status: 'ACTIVE' }, { $set: { status: 'COMPLETED' } }, { session: tx });
    const opened = await TrimesterModel.updateOne({ _id: to.id, status: 'UPCOMING' }, { $set: { status: 'ACTIVE' } }, { session: tx });
    // Someone else rolled over meanwhile: abort everything above.
    if (!closed.modifiedCount || !opened.modifiedCount) throw new TermError('The semester changed while you were working. Reload and try again.', 409);

    const enrolments = [...add.values()].reduce((n, s) => n + s.length, 0);
    const mapText = Object.entries(mapping).map(([a, z]) => `${a}→${z || 'graduated'}`).join(', ');
    await dbService.addSystemAudit(
      {
        userId: user.id,
        userName: user.fullName,
        action: 'SEMESTER_ROLLOVER',
        entityName: 'Trimester',
        entityId: to.id,
        details: `${from.name} closed, ${to.name} opened. ${promoted} promoted (${enrolments} class enrolments), ${held} held back, ${graduated} graduated. ${mapText}`,
      },
      tx
    );
    result = { promoted, heldBack: held, graduated, enrolments, from: { ...from, status: 'COMPLETED' }, to: { ...to, status: 'ACTIVE' }, unplaced };
  });

  // Tell staff once the transaction is committed.
  const staff = await UserModel.find({ role: { $in: ['FACULTY', 'HOD'] }, isActive: true }, { _id: 1 }).lean();
  await notify(staff.map((s) => s._id), { title: 'New semester started', body: `${result!.to.name} is now the current semester.` });
  return result!;
}
