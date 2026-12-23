import type { SubmissionMonitoring, User } from '@/types';
import { AssessmentModel, CalendarEventModel, FacultyLeaveModel, LectureSessionModel, SectionModel, TrimesterModel } from '@/models';
import { connectToDatabase } from '../mongodb';
import { ATTENDANCE_ENTRY_WINDOW_DAYS, MONITORING_LOOKBACK_DAYS, daysBefore, weekdayOf } from '../rules';
import { getTimetable } from './timetable';

const istDate = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/**
 * HOD: what the department's teachers still owe.
 *  - missing: timetabled lectures of the last days with no attendance at all
 *  - drafts: lectures started but never submitted
 *  - marks: assessments whose date has passed and are still a draft
 *
 * A class whose teacher is on approved leave is owed by its substitute; with no
 * substitute it was not held, and is counted apart instead of as missing.
 *
 * Uses the timetable as it is now: a slot removed since then is not checked.
 */
export async function getSubmissionMonitoring(user: User): Promise<SubmissionMonitoring> {
  await connectToDatabase();
  const { slots, today } = await getTimetable(user);
  const to = daysBefore(today.date, 1);
  const from = daysBefore(today.date, MONITORING_LOOKBACK_DAYS);
  const enterableFrom = daysBefore(today.date, ATTENDANCE_ENTRY_WINDOW_DAYS);

  const [sections, terms, holidays, held, drafts, marks, leaves] = await Promise.all([
    SectionModel.find({ departmentId: user.departmentId }, { trimesterId: 1 }).lean(),
    TrimesterModel.find().lean(),
    CalendarEventModel.find({ kind: 'HOLIDAY', date: { $lte: to } }, { date: 1, endDate: 1 }).lean(),
    LectureSessionModel.find({ departmentId: user.departmentId, lectureDate: { $gte: from, $lte: to } }, { sectionId: 1, lectureDate: 1, periods: 1 }).lean(),
    LectureSessionModel.find({ departmentId: user.departmentId, isLocked: false, lectureDate: { $lte: to } }, { records: 0 }).sort({ lectureDate: 1 }).lean(),
    AssessmentModel.find({ departmentId: user.departmentId, status: 'DRAFT', date: { $lte: to } }).sort({ date: 1 }).lean(),
    FacultyLeaveModel.find({ departmentId: user.departmentId, status: 'APPROVED', startDate: { $lte: to }, endDate: { $gte: from } }).lean(),
  ]);
  const term = new Map(terms.map((t) => [t._id, t]));
  const termOf = new Map(sections.map((s) => [s._id, term.get(s.trimesterId)]));

  const missing: SubmissionMonitoring['missing'] = [];
  let notHeld = 0;
  for (let n = MONITORING_LOOKBACK_DAYS; n >= 1; n--) {
    const date = daysBefore(today.date, n);
    if (holidays.some((h) => h.date === date || (h.endDate && h.date <= date && h.endDate >= date))) continue;
    // Slots this class was due to have that day. A slot counts from the day after it was added.
    const due = slots.filter((s) => {
      const t = termOf.get(s.sectionId);
      return s.day === weekdayOf(date) && date > istDate(s.createdAt) && (!t || (date >= t.startDate && date <= t.endDate));
    });
    for (const [sectionId, list] of Map.groupBy(due, (s) => s.sectionId)) {
      const taken = held.filter((h) => h.sectionId === sectionId && h.lectureDate === date);
      const sum = (xs: { periods?: number }[]) => xs.reduce((p, x) => p + (x.periods ?? 1), 0);
      if (sum(taken) >= sum(list)) continue; // e.g. one 2-period lecture entered for two 1-period slots
      // Lectures don't record their slot, so they are taken to fill the day's slots in order.
      const owed = list.slice(taken.length);
      // The class teacher on leave: the substitute owes it, or with none it was not held.
      const leave = leaves.find((l) => l.facultyId === list[0].facultyId && l.startDate <= date && l.endDate >= date);
      const cover = leave?.cover.find((c) => c.sectionId === sectionId);
      if (leave && !cover?.substituteId) {
        notHeld += owed.length;
        continue;
      }
      for (const s of owed) {
        missing.push({
          date,
          period: s.period,
          periods: s.periods,
          sectionId,
          facultyId: cover?.substituteId ?? s.facultyId,
          facultyName: cover?.substituteName ?? s.facultyName,
          ...(cover && { coveringFor: s.facultyName }),
          canStillEnter: date >= enterableFrom,
        });
      }
    }
  }

  return {
    from,
    to,
    missing: missing.reverse(),
    notHeld,
    drafts: drafts.map((d) => ({
      id: d._id,
      sectionId: d.sectionId,
      facultyId: d.facultyId,
      lectureDate: d.lectureDate,
      sessionNumber: d.sessionNumber,
      sessionTitle: d.sessionTitle,
    })),
    marks: marks.map((a) => ({
      id: a._id,
      sectionId: a.sectionId,
      title: a.title,
      date: a.date,
      students: a.entries.length,
      notEntered: a.entries.filter((e) => !e.absent && e.marks === null).length,
    })),
  };
}
