'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import type { StudentResult, Trimester } from '@/types';
import { Badge, Button, Card, EmptyState, Modal, Notice, type NoticeTone, PageHeader, SelectField, StatCard, formatDate } from '@/components/ui';
import { Award, BadgeCheck, GraduationCap, TriangleAlert, Users } from 'lucide-react';

interface Preview {
  term: Trimester;
  declared: boolean;
  unpublished: number;
  noDetentionList: string[];
  notEnded: boolean;
  results: Omit<StudentResult, 'id' | 'declaredAt' | 'declaredByName'>[];
}

/** Admin: preview a semester's grades and SGPA, then declare them to students. */
export function ResultsTab({ terms, notify }: { terms: Trimester[]; notify: (n: { tone: NoticeTone; text: string }) => void }) {
  // Semesters that have run, newest first. Not tied to the semester picker: finished ones are declared too.
  const options = useMemo(() => terms.filter((t) => t.status !== 'UPCOMING').sort((a, b) => b.startDate.localeCompare(a.startDate)), [terms]);
  const [termId, setTermId] = useState(options[0]?.id ?? '');
  const [data, setData] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!termId) return;
    setData(null);
    setError(null);
    const res = await fetch(`/api/admin/results?termId=${encodeURIComponent(termId)}`);
    const d = await res.json();
    if (res.ok) setData(d);
    else setError(d.error || 'Could not load results.');
  }, [termId]);
  useEffect(() => {
    load();
  }, [load]);
  // The semester list can arrive after the first render.
  useEffect(() => {
    if (!termId && options[0]) setTermId(options[0].id);
  }, [termId, options]);

  const declare = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/results', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ termId }),
      });
      const d = await res.json();
      setConfirm(false);
      notify(res.ok ? { tone: 'success', text: `Results declared for ${d.declared} student(s). They have been notified.` } : { tone: 'error', text: d.error || 'Could not declare results.' });
      load();
    } finally {
      setBusy(false);
    }
  };

  const rows = data?.results ?? [];
  const graded = rows.filter((r) => r.sgpa !== null);
  const notGraded = rows.length - graded.length;
  const withFF = rows.filter((r) => r.subjects.some((s) => s.grade === 'FF')).length;
  const average = graded.length ? (graded.reduce((n, r) => n + r.sgpa!, 0) / graded.length).toFixed(2) : '—';

  return (
    <>
      <PageHeader
        title="Results"
        description="Grades come from each subject's published marks on the GTU 10-point scale; students on a finalised detention list get FF. Declaring makes the results final and shows them to students."
        actions={
          <SelectField
            ariaLabel="Semester"
            value={termId}
            onChange={setTermId}
            minWidth={260}
            options={options.map((t) => ({ value: t.id, label: `${t.name}${t.resultsDeclaredAt ? ' · declared' : ''}` }))}
          />
        }
      />

      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Card><p className="text-sm text-slate-500">Loading results…</p></Card>}

      {data && (
        <div className="space-y-4 animate-enter">
          {data.declared ? (
            <Notice tone="success">
              Declared on {formatDate(data.term.resultsDeclaredAt!)} by {data.term.resultsDeclaredByName}. These results are final.
            </Notice>
          ) : (
            <>
              {data.unpublished > 0 && (
                <Notice tone="error">{data.unpublished} set(s) of marks are not published yet. Teachers must submit them and the HOD approve them before results can be declared.</Notice>
              )}
              {data.notEnded && <Notice tone="warn">{data.term.name} runs until {formatDate(data.term.endDate)}. Marks published after declaring won&apos;t change the results.</Notice>}
              {data.noDetentionList.length > 0 && (
                <Notice tone="warn">No finalised detention list for {data.noDetentionList.join(', ')}: nobody is detained in {data.noDetentionList.length === 1 ? 'that subject' : 'those subjects'}.</Notice>
              )}
              {notGraded > 0 && <Notice tone="warn">{notGraded} student(s) have a subject with no published marks. They will get no SGPA, and declaring is final, so check those subjects first.</Notice>}
            </>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Students" value={rows.length} icon={Users} />
            <StatCard label="Average SGPA" value={average} icon={Award} />
            <StatCard label="With an FF" value={withFF} icon={TriangleAlert} tone={withFF ? 'bad' : 'good'} />
            <StatCard label="Not graded" value={notGraded} icon={GraduationCap} tone={notGraded ? 'warn' : 'good'} />
          </div>

          <Card padded={false}>
            {rows.length === 0 ? (
              <EmptyState icon={Users} title="No students in this semester" />
            ) : (
              <TableContainer tabIndex={0} aria-label="Semester results">
                <Table size="small" sx={{ minWidth: 640 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Roll no.</TableCell>
                      <TableCell>Student</TableCell>
                      <TableCell>Grades</TableCell>
                      <TableCell align="right">Credits</TableCell>
                      <TableCell align="right">SGPA</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.studentId}>
                        <TableCell className="whitespace-nowrap text-slate-600">{r.enrollmentNumber}</TableCell>
                        <TableCell className="text-slate-800">{r.studentName}</TableCell>
                        <TableCell>
                          <span className="flex flex-wrap gap-1">
                            {r.subjects.map((s) => (
                              <Badge key={s.courseId} tone={s.grade === 'FF' ? 'bad' : s.grade ? 'neutral' : 'warn'}>
                                {s.code} {s.grade ?? '—'}
                                {s.detained ? ' (detained)' : ''}
                              </Badge>
                            ))}
                          </span>
                        </TableCell>
                        <TableCell align="right" className="text-slate-600">{r.credits}</TableCell>
                        <TableCell align="right" className="font-semibold text-slate-800">{r.sgpa?.toFixed(2) ?? 'Not graded'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Card>

          {!data.declared && (
            <div className="flex justify-end">
              <Button variant="primary" icon={BadgeCheck} disabled={data.unpublished > 0 || rows.length === 0} onClick={() => setConfirm(true)}>
                Declare results
              </Button>
            </div>
          )}
        </div>
      )}

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        icon={BadgeCheck}
        title={`Declare ${data?.term.name ?? ''} results?`}
        description={`${rows.length} student(s) will see their grades and SGPA. Declared results are final: later mark changes don't alter them.`}
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="primary" icon={BadgeCheck} loading={busy} onClick={declare}>
              Declare
            </Button>
          </>
        }
      >
        {notGraded > 0 && <Notice tone="warn">{notGraded} student(s) will have no SGPA because a subject has no published marks.</Notice>}
      </Modal>
    </>
  );
}
