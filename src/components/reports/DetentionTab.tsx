'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import type { DetentionList, DetentionStudent, DetentionSubject } from '@/types';
import { downloadCsv } from '@/lib/csv';
import { MIN_ATTENDANCE_PERCENT } from '@/lib/rules';
import { Badge, Button, Card, EmptyState, Modal, Notice, type NoticeTone, PageHeader, formatDate } from '@/components/ui';
import { CheckCircle2, Download, Lock, Undo2, UserX } from 'lucide-react';

type Notify = (n: { tone: NoticeTone; text: string }) => void;

const exportList = (l: DetentionList) =>
  downloadCsv(`Detention ${l.courseCode} ${l.termName}`, [
    ['Roll number', 'Name', 'Subject', 'Periods attended', 'Periods held', 'Attendance %', 'Required %', 'Term', 'Finalised by', 'Finalised on'],
    ...l.students.map((s) => [
      s.enrollmentNumber, s.fullName, `${l.courseCode} ${l.courseTitle}`, s.attendedPeriods, s.totalPeriods, s.percentage,
      l.threshold, l.termName, l.finalisedByName, l.finalisedAt.slice(0, 10),
    ]),
  ]);

function StudentTable({ students, label }: { students: DetentionStudent[]; label: string }) {
  if (!students.length) return <EmptyState icon={CheckCircle2} title={`Nobody is below ${MIN_ATTENDANCE_PERCENT}%`} />;
  return (
    <TableContainer tabIndex={0} aria-label={label}>
      <Table size="small" sx={{ minWidth: 480 }}>
        <TableHead>
          <TableRow>
            <TableCell>Roll no.</TableCell>
            <TableCell>Student</TableCell>
            <TableCell>Periods</TableCell>
            <TableCell>Attendance</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {students.map((s) => (
            <TableRow key={s.studentId}>
              <TableCell className="font-mono text-xs text-slate-500">{s.enrollmentNumber}</TableCell>
              <TableCell className="font-semibold text-slate-800">{s.fullName}</TableCell>
              <TableCell className="text-slate-600">{s.attendedPeriods} of {s.totalPeriods}</TableCell>
              <TableCell className="font-bold text-rose-600">{s.percentage}%</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function FinalisedInfo({ list }: { list: DetentionList }) {
  return (
    <p className="text-sm text-slate-500">
      Finalised on {formatDate(list.finalisedAt.slice(0, 10))} by {list.finalisedByName} · {list.students.length} of {list.enrolled} students
    </p>
  );
}

/** HOD: check each subject's students below the requirement, finalise the list, export it. */
export function DetentionTab({ notify }: { notify: Notify }) {
  const [subjects, setSubjects] = useState<DetentionSubject[] | null>(null);
  const [error, setError] = useState(false);
  const [confirm, setConfirm] = useState<{ subject: DetentionSubject; action: 'finalise' | 'withdraw' } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/detention');
    if (res.ok) setSubjects((await res.json()).subjects);
    setError(!res.ok);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const submit = async () => {
    if (!confirm) return;
    const { subject: s, action } = confirm;
    setBusy(true);
    try {
      const res = action === 'finalise'
        ? await fetch('/api/detention', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ courseId: s.courseId, trimesterId: s.trimesterId }),
          })
        : await fetch(`/api/detention/${s.finalised!.id}`, { method: 'DELETE' });
      const data = await res.json();
      notify(
        res.ok
          ? { tone: 'success', text: action === 'finalise' ? `${s.courseCode} detention list finalised. The admin office can now see it.` : `${s.courseCode} detention list withdrawn.` }
          : { tone: 'error', text: data.error || 'Could not save.' }
      );
      setConfirm(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (error) return <Notice tone="error">Could not load the detention lists.</Notice>;
  if (!subjects) return <Card><p className="text-sm text-slate-500">Loading detention lists…</p></Card>;

  return (
    <>
      <PageHeader
        title="Detention list"
        description={`Students below ${MIN_ATTENDANCE_PERCENT}% in a subject, theory and lab together. Finalise at the end of term; the admin office then sees the list. Defaulters and board reports count each class separately, so their figures can differ.`}
      />
      {subjects.length === 0 && <Card><EmptyState icon={UserX} title="No subjects in this department" /></Card>}
      <div className="space-y-5">
        {subjects.map((s) => {
          const list = s.finalised;
          const students = list?.students ?? s.students;
          return (
            <Card key={`${s.courseId}-${s.trimesterId}`} padded={false}>
              <div className="p-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-semibold text-slate-800">{s.courseCode} {s.courseTitle}</h2>
                  <p className="text-sm text-slate-500">{s.termName}</p>
                  {list ? <FinalisedInfo list={list} /> : (
                    <p className="text-sm text-slate-500">{s.students.length} of {s.enrolled} students below {MIN_ATTENDANCE_PERCENT}% · {s.locked} submitted lectures</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {list ? (
                    <>
                      <Badge tone="good" icon={Lock}>Finalised</Badge>
                      <Button size="sm" icon={Download} onClick={() => exportList(list)}>Download CSV</Button>
                      <Button size="sm" variant="danger" icon={Undo2} onClick={() => setConfirm({ subject: s, action: 'withdraw' })}>Withdraw</Button>
                    </>
                  ) : (
                    <Button size="sm" variant="primary" icon={Lock} disabled={!s.locked} onClick={() => setConfirm({ subject: s, action: 'finalise' })}>
                      {s.locked ? 'Finalise' : 'No lectures yet'}
                    </Button>
                  )}
                </div>
              </div>
              {(list || s.locked > 0) && <StudentTable students={students} label={`${s.courseCode} students below the requirement`} />}
            </Card>
          );
        })}
      </div>

      <Modal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        icon={confirm?.action === 'withdraw' ? Undo2 : Lock}
        title={confirm?.action === 'withdraw' ? 'Withdraw detention list' : 'Finalise detention list'}
        description={confirm && `${confirm.subject.courseCode} ${confirm.subject.courseTitle}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant={confirm?.action === 'withdraw' ? 'danger' : 'primary'} loading={busy} onClick={submit}>
              {confirm?.action === 'withdraw' ? 'Withdraw' : 'Finalise'}
            </Button>
          </>
        }
      >
        {confirm?.action === 'withdraw' ? (
          <p className="text-sm text-slate-700">The admin office will no longer see this list. You can finalise a new one with current figures.</p>
        ) : (
          confirm && (
            <>
              {confirm.subject.drafts > 0 && (
                <Notice tone="warn" className="mb-4">
                  {confirm.subject.drafts} {confirm.subject.drafts === 1 ? 'lecture is' : 'lectures are'} still a draft and not counted.
                </Notice>
              )}
              <p className="text-sm text-slate-700">
                <strong>{confirm.subject.students.length}</strong> {confirm.subject.students.length === 1 ? 'student' : 'students'} will be listed. Decide pending leave
                requests first: later approvals and corrections don&apos;t change a finalised list.
              </p>
            </>
          )
        )}
      </Modal>
    </>
  );
}

/** Admin office: finalised lists of every department, for the exam section. */
export function FinalisedDetentionLists() {
  const [lists, setLists] = useState<DetentionList[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch('/api/detention')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((d) => alive && setLists(d.lists))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <>
      <h2 className="mt-8 mb-3 text-base font-semibold text-slate-800">Detention lists</h2>
      {error ? (
        <Notice tone="error">Could not load the detention lists.</Notice>
      ) : !lists ? (
        <Card><p className="text-sm text-slate-500">Loading detention lists…</p></Card>
      ) : lists.length === 0 ? (
        <Card><EmptyState icon={UserX} title="No finalised lists yet" description="Lists appear here once a head of department finalises them." /></Card>
      ) : (
        <div className="space-y-3">
          {lists.map((l) => (
            <Card key={l.id} className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold text-slate-800">{l.courseCode} {l.courseTitle}</h3>
                <p className="text-sm text-slate-500">{l.termName}</p>
                <FinalisedInfo list={l} />
              </div>
              <Button size="sm" icon={Download} onClick={() => exportList(l)}>Download CSV</Button>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
