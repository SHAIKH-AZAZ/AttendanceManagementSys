'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import type { MetaSection } from '@/hooks/useMeta';
import type { SubmissionMonitoring } from '@/types';
import { ATTENDANCE_ENTRY_WINDOW_DAYS, periodLabel, slotTime } from '@/lib/rules';
import { Badge, Card, CardHeader, EmptyState, Notice, PageHeader, SelectField, StatCard, formatDate, lectureName } from '@/components/ui';
import { CalendarX2, CheckCircle2, FileClock, NotebookPen } from 'lucide-react';

const ALL = 'ALL';

/** HOD: timetabled lectures nobody entered, drafts never submitted, and marks still missing. */
export function SubmissionsTab({ sections, classLabel }: { sections: MetaSection[]; classLabel: (id: string) => string }) {
  const [data, setData] = useState<SubmissionMonitoring | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [teacher, setTeacher] = useState(ALL);

  useEffect(() => {
    let alive = true;
    fetch('/api/monitoring')
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json()).error))))
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message || 'Could not load submissions.'));
    return () => {
      alive = false;
    };
  }, []);

  const teachers = useMemo(() => [...new Map(sections.map((s) => [s.facultyId, s.facultyName]))], [sections]);
  const teacherOf = (sectionId: string) => sections.find((s) => s.id === sectionId);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Card><p className="text-sm text-slate-500">Loading submissions…</p></Card>;

  const mine = (facultyId?: string) => teacher === ALL || facultyId === teacher;
  const missing = data.missing.filter((m) => mine(m.facultyId));
  const drafts = data.drafts.filter((d) => mine(d.facultyId));
  const marks = data.marks.filter((m) => mine(teacherOf(m.sectionId)?.facultyId));
  const late = missing.filter((m) => !m.canStillEnter).length;

  return (
    <>
      <PageHeader
        title="Submissions"
        description={`Timetabled lectures from ${formatDate(data.from)} to ${formatDate(data.to)} without attendance, plus lectures and marks left as drafts. Holidays are skipped${data.notHeld ? `, and so are ${data.notHeld} lecture(s) not held because their teacher was on leave with no substitute` : ''}.`}
        actions={
          <SelectField
            ariaLabel="Teacher"
            value={teacher}
            onChange={setTeacher}
            minWidth={220}
            options={[{ value: ALL, label: 'All teachers' }, ...teachers.map(([value, label]) => ({ value, label }))]}
          />
        }
      />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
        <StatCard
          label="Lectures not entered"
          value={missing.length}
          icon={CalendarX2}
          tone={missing.length ? 'bad' : 'good'}
          hint={late ? `${late} past the ${ATTENDANCE_ENTRY_WINDOW_DAYS}-day limit` : undefined}
        />
        <StatCard label="Drafts not submitted" value={drafts.length} icon={FileClock} tone={drafts.length ? 'warn' : 'good'} />
        <StatCard label="Marks not submitted" value={marks.length} icon={NotebookPen} tone={marks.length ? 'warn' : 'good'} />
      </div>

      <Card padded={false}>
        <div className="p-4 border-b border-slate-200">
          <CardHeader title="Lectures not entered" description="Shown under the teacher the class is allocated to now, or under the substitute covering it during leave." />
        </div>
        {missing.length === 0 ? (
          <EmptyState icon={CheckCircle2} title="Every timetabled lecture has attendance" />
        ) : (
          <TableContainer tabIndex={0} aria-label="Lectures not entered">
            <Table size="small" sx={{ minWidth: 720 }}>
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Period</TableCell>
                  <TableCell>Class</TableCell>
                  <TableCell>Teacher</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {missing.map((m) => (
                  <TableRow key={`${m.sectionId}-${m.date}-${m.period}`}>
                    <TableCell className="whitespace-nowrap">{formatDate(m.date)}</TableCell>
                    <TableCell className="whitespace-nowrap text-slate-600">{periodLabel(m)} · {slotTime(m)}</TableCell>
                    <TableCell className="text-slate-600">{classLabel(m.sectionId)}</TableCell>
                    <TableCell className="text-slate-600">
                      {m.facultyName}
                      {m.coveringFor && <span className="block text-xs text-slate-500">Covering for {m.coveringFor}</span>}
                    </TableCell>
                    <TableCell>{m.canStillEnter ? <Badge tone="warn">Can still enter</Badge> : <Badge tone="bad">Too late to enter</Badge>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      {drafts.length > 0 && (
        <Card className="mt-5">
          <CardHeader title="Drafts not submitted" description="They don't count towards attendance until the teacher submits them." />
          <ul className="mt-3 divide-y divide-slate-100">
            {drafts.map((d) => (
              <li key={d.id} className="py-3 text-sm text-slate-700">
                <strong>{lectureName(d)}</strong> · {formatDate(d.lectureDate)}
                <div className="text-slate-500">{classLabel(d.sectionId)} · {teachers.find(([id]) => id === d.facultyId)?.[1] ?? 'Previous teacher'}</div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {marks.length > 0 && (
        <Card className="mt-5">
          <CardHeader title="Marks not submitted" description="Assessments whose date has passed and are still a draft." />
          <ul className="mt-3 divide-y divide-slate-100">
            {marks.map((m) => (
              <li key={m.id} className="py-3 text-sm text-slate-700">
                <strong>{m.title}</strong> · {formatDate(m.date)} · {m.notEntered ? `${m.notEntered} of ${m.students} students without marks` : 'all marks entered, not submitted'}
                <div className="text-slate-500">{classLabel(m.sectionId)} · {teacherOf(m.sectionId)?.facultyName}</div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
