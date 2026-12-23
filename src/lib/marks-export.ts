import type { Assessment } from '@/types';
import { type CsvCell, downloadCsv } from './csv';

/** One row per student, one column per assessment. AB = absent, empty = not entered, 0 = scored zero. */
export function marksRows(assessments: Assessment[]): CsvCell[][] {
  const list = [...assessments].sort((a, b) => a.date.localeCompare(b.date));
  const students = new Map(list.flatMap((a) => a.entries.map((e) => [e.studentId, e] as const)));
  const byAssessment = list.map((a) => new Map(a.entries.map((e) => [e.studentId, e])));
  return [
    ['Roll number', 'Name', ...list.map((a) => `${a.title} (${a.date}, out of ${a.maxMarks})${a.status === 'PUBLISHED' ? '' : ' - awaiting approval'}`)],
    ...[...students.values()]
      .sort((a, b) => a.enrollmentNumber.localeCompare(b.enrollmentNumber))
      .map((s) => [
        s.enrollmentNumber,
        s.studentName,
        ...byAssessment.map((m) => {
          const e = m.get(s.studentId);
          return e?.absent ? 'AB' : e?.marks;
        }),
      ]),
  ];
}

/** Download a class's submitted and published marks. Returns an error message, or null when saved. */
export async function exportMarks(sectionId: string, label: string): Promise<string | null> {
  const res = await fetch(`/api/assessments?sectionId=${encodeURIComponent(sectionId)}`);
  if (!res.ok) return 'Could not load the marks.';
  const done = ((await res.json()).assessments as Assessment[]).filter((a) => a.status !== 'DRAFT');
  if (!done.length) return 'No submitted marks for this class yet.';
  downloadCsv(`Marks ${label}`, marksRows(done));
  return null;
}
