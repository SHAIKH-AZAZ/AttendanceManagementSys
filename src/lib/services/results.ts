import type { ClientSession } from 'mongoose';
import type { ResultSubject, StudentResult, Trimester, User } from '@/types';
import { AssessmentModel, CourseModel, DetentionListModel, SectionModel, StudentResultModel, TrimesterModel } from '@/models';
import { connectToDatabase } from '../mongodb';
import { dbService } from '../db-service';
import { gradeFor, todayIST } from '../rules';
import { notify } from './notifications';

/*
 * Semester results. A subject's percentage is the student's total marks over the
 * total maximum of its published assessments (theory and lab sections together);
 * the GTU scale in rules.ts turns it into a grade. A student on the subject's
 * finalised detention list gets FF. SGPA is the credit-weighted mean of grade
 * points. Admin declares a semester's results once: they are stored as a copy,
 * and later changes to marks don't touch them.
 */

export class ResultsError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const out = <T>(d: any): T => {
  const { _id, ...rest } = d;
  return { id: _id, ...rest } as T;
};
/** Two decimals, never rounded up: a displayed 85.00 always means the grade's bound was reached. */
const floor2 = (n: number) => Math.floor(n * 100 + 1e-9) / 100;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Credit-weighted grade points; null if any subject is not graded or nothing carries credit. */
export function gpa(subjects: Pick<ResultSubject, 'credits' | 'points'>[]) {
  if (subjects.some((s) => s.points === null)) return null;
  const credits = subjects.reduce((n, s) => n + s.credits, 0);
  return credits > 0 ? round2(subjects.reduce((n, s) => n + s.credits * s.points!, 0) / credits) : null;
}

type Draft = Omit<StudentResult, 'id' | 'declaredAt' | 'declaredByName'>;

/** Every student's result for a semester, from its rosters, published marks and detention lists. */
async function compute(term: Trimester) {
  const sections = await SectionModel.find({ trimesterId: term.id }).lean();
  const sectionIds = sections.map((s) => s._id);
  const [courses, assessments, detention] = await Promise.all([
    CourseModel.find({ _id: { $in: [...new Set(sections.map((s) => s.courseId))] } }).lean(),
    AssessmentModel.find({ sectionId: { $in: sectionIds } }, { sectionId: 1, courseId: 1, status: 1, maxMarks: 1, entries: 1 }).lean(),
    DetentionListModel.find({ trimesterId: term.id }, { courseId: 1, students: 1 }).lean(),
  ]);
  const course = new Map(courses.map((c) => [c._id, c]));
  const published = assessments.filter((a) => a.status === 'PUBLISHED');
  const detained = new Set(detention.flatMap((d) => d.students.map((s) => `${d.courseId}|${s.studentId}`)));
  const finalised = new Set(detention.map((d) => d.courseId));

  // Subjects come from the rosters, so one with no marks still shows (as not graded).
  const students = new Map<string, { name: string; enrollmentNumber: string; departmentId: string; courses: Set<string> }>();
  for (const s of sections) {
    for (const e of s.enrolledStudents) {
      const st = students.get(e.studentId) ?? { name: e.fullName, enrollmentNumber: e.enrollmentNumber, departmentId: s.departmentId, courses: new Set<string>() };
      st.courses.add(s.courseId);
      students.set(e.studentId, st);
    }
  }

  const results: Draft[] = [...students].map(([studentId, st]) => {
    const subjects: ResultSubject[] = [...st.courses].map((courseId) => {
      const c = course.get(courseId);
      let obtained = 0;
      let max = 0;
      for (const a of published) {
        if (a.courseId !== courseId) continue;
        const e = a.entries.find((x) => x.studentId === studentId);
        if (!e) continue; // joined the class after this assessment
        max += a.maxMarks;
        if (!e.absent && e.marks !== null) obtained += e.marks;
      }
      // Multiply first: (obtained * 100) / max is exact for whole marks, so 35% is never 34.999….
      const pct = max > 0 ? (obtained * 100) / max : null;
      const isDetained = detained.has(`${courseId}|${studentId}`);
      const g = isDetained ? { grade: 'FF', points: 0 } : pct === null ? null : gradeFor(pct);
      return {
        courseId,
        code: c?.code ?? '',
        title: c?.title ?? '',
        credits: c?.credits ?? 0,
        obtained: round2(obtained),
        max,
        percentage: pct === null ? null : floor2(pct),
        grade: g?.grade ?? null,
        points: g?.points ?? null,
        detained: isDetained,
      };
    }).sort((a, b) => a.code.localeCompare(b.code));
    return {
      trimesterId: term.id,
      termName: term.name,
      academicSession: term.academicSession,
      termStartDate: term.startDate,
      studentId,
      studentName: st.name,
      enrollmentNumber: st.enrollmentNumber,
      departmentId: st.departmentId,
      subjects,
      credits: subjects.reduce((n, s) => n + s.credits, 0),
      sgpa: gpa(subjects),
    };
  }).sort((a, b) => a.enrollmentNumber.localeCompare(b.enrollmentNumber));

  return {
    results,
    unpublished: assessments.length - published.length,
    noDetentionList: [...new Set(sections.map((s) => s.courseId))].filter((id) => !finalised.has(id)).map((id) => course.get(id)?.code ?? id).sort(),
  };
}

async function termOrThrow(termId: unknown) {
  if (typeof termId !== 'string' || !termId) throw new ResultsError('Choose a semester.');
  const t = await TrimesterModel.findById(termId).lean();
  if (!t) throw new ResultsError('Semester not found.', 404);
  const term = out<Trimester>(t);
  if (term.status === 'UPCOMING') throw new ResultsError(`${term.name} has not started, so it has no results.`, 409);
  return term;
}

/** Admin: the semester's results, as declared, or as they would be declared now. */
export async function resultsPreview(termId: unknown) {
  await connectToDatabase();
  const term = await termOrThrow(termId);
  if (term.resultsDeclaredAt) {
    const results = (await StudentResultModel.find({ trimesterId: term.id }).sort({ enrollmentNumber: 1 }).lean()).map((r) => out<StudentResult>(r));
    return { term, declared: true, unpublished: 0, noDetentionList: [] as string[], notEnded: false, results };
  }
  const c = await compute(term);
  return { term, declared: false, unpublished: c.unpublished, noDetentionList: c.noDetentionList, notEnded: term.endDate > todayIST(), results: c.results };
}

/** Admin: freeze the semester's results and show them to students. Once only. */
export async function declareResults(user: User, termId: unknown) {
  const conn = await connectToDatabase();
  const term = await termOrThrow(termId);
  if (term.resultsDeclaredAt) throw new ResultsError(`${term.name}'s results are already declared.`, 409);
  const { results, unpublished } = await compute(term);
  if (unpublished) throw new ResultsError(`${unpublished} set(s) of marks in ${term.name} are not published yet. Teachers must submit them and the HOD approve them first.`, 409);
  if (!results.length) throw new ResultsError(`${term.name} has no students.`, 409);

  const declaredAt = new Date().toISOString();
  await conn.connection.transaction(async (tx: ClientSession) => {
    // Conditional: two declarations can't both land.
    const marked = await TrimesterModel.updateOne(
      { _id: term.id, resultsDeclaredAt: { $exists: false } },
      { $set: { resultsDeclaredAt: declaredAt, resultsDeclaredByName: user.fullName } },
      { session: tx }
    );
    if (!marked.modifiedCount) throw new ResultsError(`${term.name}'s results are already declared.`, 409);
    await StudentResultModel.insertMany(
      results.map((r) => ({ _id: `result-${term.id}-${r.studentId}`, ...r, declaredAt, declaredByName: user.fullName })),
      { session: tx }
    );
    await dbService.addSystemAudit(
      {
        userId: user.id,
        userName: user.fullName,
        action: 'RESULTS_DECLARED',
        entityName: 'Trimester',
        entityId: term.id,
        details: `${term.name}: results of ${results.length} student(s) declared`,
      },
      tx
    );
  });
  await notify(results.map((r) => r.studentId), {
    title: 'Results declared',
    body: `Your ${term.name} result is out. Open Results to see your grades and SGPA.`,
    tab: 'student-results',
  });
  return { declared: results.length };
}

/**
 * A student's declared results, oldest first, each with the CGPA up to that
 * semester. CGPA weighs every subject by its credits; a subject taken again
 * counts once, with its latest grade.
 */
export async function studentResults(user: User) {
  await connectToDatabase();
  const docs = (await StudentResultModel.find({ studentId: user.id }).sort({ termStartDate: 1 }).lean()).map((r) => out<StudentResult>(r));
  const latest = new Map<string, ResultSubject>();
  return docs.map((r) => {
    for (const s of r.subjects) latest.set(s.courseId, s);
    return { ...r, cgpa: gpa([...latest.values()]) };
  });
}
