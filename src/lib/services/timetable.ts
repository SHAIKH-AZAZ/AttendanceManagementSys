import { randomBytes } from 'node:crypto';
import type { Section, TimetableEntry, TimetableSlot, User } from '@/types';
import { CourseModel, SectionModel, TimetableSlotModel, UserModel } from '@/models';
import { connectToDatabase } from '../mongodb';
import { dbService } from '../db-service';
import { PERIODS_PER_DAY, TEACHING_DAYS, periodLabel, todayIST, weekdayOf } from '../rules';
import { holidayOn, ScheduleError } from './schedule';
import { isTermClosed, TERM_CLOSED, visibleTermIds } from './terms';

/*
 * Weekly timetable. Admin enters slots per class; everyone sees the slots of the
 * classes that concern them (students: enrolled; teachers: taught; HOD: department).
 */

const newId = (p: string) => `${p}-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const out = <T>(d: any): T => {
  const { _id, ...rest } = d;
  return { id: _id, ...rest } as T;
};

/** Classes whose timetable this user may see. */
async function visibleSections(user: User): Promise<Section[]> {
  const filter =
    user.role === 'STUDENT' ? { 'enrolledStudents.studentId': user.id }
    : user.role === 'FACULTY' ? { facultyId: user.id }
    : user.role === 'HOD' ? { departmentId: user.departmentId }
    : {};
  const terms = await visibleTermIds(user);
  return (await SectionModel.find({ ...filter, trimesterId: { $in: terms } }, { enrolledStudents: 0 }).lean()).map((s) => out<Section>(s));
}

/** Slots joined with their class, subject and teacher. Slots of deleted classes are dropped. */
async function withClassInfo(slots: TimetableSlot[], sections: Section[]): Promise<TimetableEntry[]> {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const [courses, teachers] = await Promise.all([
    CourseModel.find({ _id: { $in: [...new Set(sections.map((s) => s.courseId))] } }, { code: 1, title: 1 }).lean(),
    UserModel.find({ _id: { $in: [...new Set(sections.map((s) => s.facultyId))] } }, { fullName: 1 }).lean(),
  ]);
  const course = new Map(courses.map((c) => [c._id, c]));
  const teacher = new Map(teachers.map((t) => [t._id, t.fullName]));
  return slots.flatMap((slot) => {
    const s = byId.get(slot.sectionId);
    if (!s) return [];
    return [{
      ...slot,
      courseId: s.courseId,
      courseCode: course.get(s.courseId)?.code ?? '',
      courseTitle: course.get(s.courseId)?.title ?? '',
      sectionName: s.name,
      kind: s.kind ?? 'THEORY',
      divisions: s.divisions ?? [],
      batch: s.batch,
      facultyId: s.facultyId,
      facultyName: teacher.get(s.facultyId) ?? 'Unassigned',
    }];
  });
}

/** The user's weekly timetable, plus today's date, weekday and holiday (if any). */
export async function getTimetable(user: User) {
  await connectToDatabase();
  const sections = await visibleSections(user);
  const slots = (await TimetableSlotModel.find({ sectionId: { $in: sections.map((s) => s.id) } }).sort({ day: 1, period: 1 }).lean()).map((s) => out<TimetableSlot>(s));
  const date = todayIST();
  const holiday = await holidayOn(date);
  return {
    slots: await withClassInfo(slots, sections),
    today: { date, day: weekdayOf(date), holiday: holiday?.title ?? null },
  };
}

const overlaps = (a: { period: number; periods: number }, b: { period: number; periods: number }) =>
  a.period < b.period + b.periods && b.period < a.period + a.periods;

/** Two classes can't share a slot if they share a division, except lab batches of it running in parallel. */
const sameStudents = (a: Section, b: Section) =>
  (a.divisions ?? []).some((d) => (b.divisions ?? []).includes(d)) &&
  !(a.kind === 'LAB' && b.kind === 'LAB' && a.batch && b.batch && a.batch !== b.batch);

export async function addSlot(user: User, b: { sectionId: string; day: number; period: number; periods?: number; room?: string }) {
  await connectToDatabase();
  const section = await SectionModel.findById(b.sectionId, { enrolledStudents: 0 }).lean();
  if (!section) throw new ScheduleError('Class not found.', 404);
  const periods = b.periods ?? section.defaultPeriods ?? 1;
  if (!Number.isInteger(b.day) || b.day < 1 || b.day > TEACHING_DAYS.length) throw new ScheduleError('Choose a day from Monday to Saturday.');
  if (!Number.isInteger(b.period) || b.period < 1 || b.period > PERIODS_PER_DAY) throw new ScheduleError(`Choose a period from 1 to ${PERIODS_PER_DAY}.`);
  if (!Number.isInteger(periods) || periods < 1 || periods > 3) throw new ScheduleError('A slot covers 1, 2 or 3 periods.');
  if (b.period + periods - 1 > PERIODS_PER_DAY) throw new ScheduleError(`The day has only ${PERIODS_PER_DAY} periods.`);
  const room = (b.room ?? '').trim().slice(0, 20);
  const slot = { day: b.day, period: b.period, periods };
  const me = out<Section>(section);
  if (await isTermClosed(me.trimesterId)) throw new ScheduleError(TERM_CLOSED, 409);

  // Clashes with slots that overlap on the same day: same class, same teacher, same students, or same room.
  const sameDay = (await TimetableSlotModel.find({ day: b.day }).lean()).map((s) => out<TimetableSlot>(s)).filter((s) => overlaps(s, slot));
  if (sameDay.length) {
    // Only classes of the same semester can clash (last term's slots don't block this term's).
    const sections = (await SectionModel.find({ _id: { $in: sameDay.map((s) => s.sectionId) }, trimesterId: me.trimesterId }, { enrolledStudents: 0 }).lean()).map((s) => out<Section>(s));
    const sectionOf = new Map(sections.map((s) => [s.id, s]));
    const others = await withClassInfo(sameDay.filter((s) => sectionOf.has(s.sectionId)), sections);
    const at = (o: TimetableEntry) => `${o.courseCode} (${o.sectionName}) at ${periodLabel(o)}`;
    for (const o of others) {
      if (o.sectionId === me.id) throw new ScheduleError(`This class is already timetabled at ${periodLabel(o)} that day.`, 409);
      if (o.facultyId === me.facultyId) throw new ScheduleError(`${o.facultyName} already teaches ${at(o)} that day.`, 409);
      if (sameStudents(me, sectionOf.get(o.sectionId)!)) throw new ScheduleError(`${o.divisions.join(', ')}${o.batch ? ` ${o.batch}` : ''} already has ${at(o)} that day.`, 409);
      if (room && o.room.toUpperCase() === room.toUpperCase()) throw new ScheduleError(`Room ${room} is already booked for ${at(o)} that day.`, 409);
    }
  }

  const created: TimetableSlot = { id: newId('slot'), sectionId: me.id, ...slot, room, createdBy: user.id, createdAt: new Date().toISOString() };
  const { id: _id, ...rest } = created;
  await TimetableSlotModel.create({ _id, ...rest });
  const [entry] = await withClassInfo([created], [me]);
  await dbService.addSystemAudit({
    userId: user.id,
    userName: user.fullName,
    action: 'TIMETABLE_SLOT_ADDED',
    entityName: 'TimetableSlot',
    entityId: created.id,
    details: `${entry.courseCode} ${me.name}: ${TEACHING_DAYS[b.day - 1]} ${periodLabel(slot)}${room ? `, room ${room}` : ''}`,
  });
  return entry;
}

export async function removeSlot(user: User, id: string) {
  await connectToDatabase();
  const slot = await TimetableSlotModel.findById(id, { sectionId: 1 }).lean();
  if (!slot) throw new ScheduleError('Timetable slot not found.', 404);
  const section = await SectionModel.findById(slot.sectionId, { trimesterId: 1 }).lean();
  if (await isTermClosed(section?.trimesterId)) throw new ScheduleError(TERM_CLOSED, 409);
  const s = await TimetableSlotModel.findByIdAndDelete(id).lean();
  if (!s) throw new ScheduleError('Timetable slot not found.', 404);
  await dbService.addSystemAudit({
    userId: user.id,
    userName: user.fullName,
    action: 'TIMETABLE_SLOT_REMOVED',
    entityName: 'TimetableSlot',
    entityId: id,
    details: `Removed ${TEACHING_DAYS[s.day - 1]} ${periodLabel(s)} slot of class ${s.sectionId}`,
  });
}
