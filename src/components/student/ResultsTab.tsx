'use client';

import React, { useEffect, useState } from 'react';
import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import MuiButton from '@mui/material/Button';
import type { StudentResult } from '@/types';
import { COLLEGE, COLLEGE_FULL_NAME } from '@/lib/college';
import { Badge, Button, Card, CollegeSeal, EmptyState, PageHeader, StatCard, formatDate } from '@/components/ui';
import { GRADE_SCALE } from '@/lib/rules';
import { Award, FileText, GraduationCap, Printer, X } from 'lucide-react';

type Result = StudentResult & { cgpa: number | null };
const fmt = (n: number | null) => (n === null ? '—' : n.toFixed(2));

/** Student: declared semester results with SGPA and CGPA, and a printable marksheet. */
export function StudentResultsTab() {
  const [results, setResults] = useState<Result[] | null>(null);
  const [open, setOpen] = useState<Result | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/student/results')
      .then((r) => (r.ok ? r.json() : { results: [] }))
      .then((d) => alive && setResults(d.results ?? []));
    return () => {
      alive = false;
    };
  }, []);

  if (!results) return <Card><p className="text-sm text-slate-500">Loading results…</p></Card>;
  const latest = results.at(-1);

  return (
    <>
      <PageHeader title="Results" description="Your declared semester results. Grades use the GTU 10-point scale; SGPA and CGPA are weighted by credits." />
      {results.length === 0 ? (
        <Card>
          <EmptyState icon={GraduationCap} title="No results declared yet" description="Your grades appear here once the college declares a semester's results." />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 mb-5 max-w-xl">
            <StatCard label="CGPA" value={fmt(latest!.cgpa)} icon={Award} hint={`Over ${results.length} semester${results.length === 1 ? '' : 's'}`} />
            <StatCard label={`SGPA · ${latest!.termName}`} value={fmt(latest!.sgpa)} icon={GraduationCap} />
          </div>
          <div className="space-y-3">
            {[...results].reverse().map((r) => (
              <Card key={r.id} className="animate-enter">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-slate-800">{r.termName}</h3>
                    <p className="text-sm text-slate-500">
                      {r.academicSession} · {r.subjects.length} subject(s) · {r.credits} credits · declared {formatDate(r.declaredAt)}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {r.subjects.map((s) => (
                        <Badge key={s.courseId} tone={s.grade === 'FF' ? 'bad' : s.grade ? 'good' : 'warn'}>
                          {s.code} {s.grade ?? '—'}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-2xs text-slate-500">SGPA</p>
                    <p className="text-2xl font-bold tracking-tight text-slate-800">{fmt(r.sgpa)}</p>
                    <Button size="sm" variant="ghost" icon={FileText} onClick={() => setOpen(r)}>
                      Marksheet
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}
      {open && <Marksheet result={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Printable semester marksheet. Uses the `report-dialog` print rules in globals.css. */
function Marksheet({ result: r, onClose }: { result: Result; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} scroll="body" fullWidth maxWidth="md" aria-labelledby="marksheet-title" className="report-dialog">
      <div>
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 print:hidden">
          <span className="flex items-center gap-2 text-sm font-semibold text-slate-700">
            <FileText className="h-4 w-4 text-brand-600" aria-hidden />
            Marksheet
          </span>
          <span className="flex items-center gap-1">
            <MuiButton variant="outlined" size="small" startIcon={<Printer size={14} />} onClick={() => window.print()}>
              Print or save PDF
            </MuiButton>
            <IconButton aria-label="Close marksheet" onClick={onClose} size="small" sx={{ color: 'text.secondary' }}>
              <X size={18} />
            </IconButton>
          </span>
        </div>

        <article className="bg-white px-5 py-6 text-sm text-slate-800 sm:px-9 sm:py-8 [print-color-adjust:exact]">
          <header className="border-b border-slate-200 pb-4">
            <div className="mb-4 flex items-center gap-3 border-b border-slate-200 pb-4">
              <CollegeSeal size={44} />
              <div className="min-w-0">
                <p className="font-semibold leading-snug text-slate-900">{COLLEGE_FULL_NAME}</p>
                <p className="text-xs text-slate-500">Affiliated to {COLLEGE.affiliation}</p>
              </div>
            </div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Statement of semester result</p>
            <h2 id="marksheet-title" className="mt-1 text-lg font-bold text-slate-900">
              {r.termName} · {r.academicSession}
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
              <dt className="text-slate-500">Student</dt>
              <dd className="font-medium">{r.studentName}</dd>
              <dt className="text-slate-500">Roll no.</dt>
              <dd className="font-medium">{r.enrollmentNumber}</dd>
            </dl>
          </header>

          <div className="overflow-x-auto">
            <table className="mt-4 w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-300 text-left text-xs text-slate-500">
                  <th className="py-2 pr-2 font-semibold">Code</th>
                  <th className="py-2 pr-2 font-semibold">Subject</th>
                  <th className="py-2 pr-2 text-right font-semibold">Credits</th>
                  <th className="py-2 pr-2 text-right font-semibold">Marks</th>
                  <th className="py-2 pr-2 text-right font-semibold">%</th>
                  <th className="py-2 pr-2 font-semibold">Grade</th>
                  <th className="py-2 text-right font-semibold">Points</th>
                </tr>
              </thead>
              <tbody>
                {r.subjects.map((s) => (
                  <tr key={s.courseId} className="border-b border-slate-200">
                    <td className="py-2 pr-2 font-mono text-xs">{s.code}</td>
                    <td className="py-2 pr-2">
                      {s.title}
                      {s.detained && <span className="block text-xs text-rose-600">Detained: attendance below 75%</span>}
                    </td>
                    <td className="py-2 pr-2 text-right">{s.credits}</td>
                    <td className="py-2 pr-2 text-right">{s.max ? `${s.obtained}/${s.max}` : '—'}</td>
                    <td className="py-2 pr-2 text-right">{s.percentage === null ? '—' : s.percentage.toFixed(2)}</td>
                    <td className="py-2 pr-2 font-semibold">{s.grade ?? 'Not graded'}</td>
                    <td className="py-2 text-right">{s.points ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="mt-4 flex flex-wrap justify-end gap-x-8 gap-y-1 text-sm">
            <div className="flex gap-2"><dt className="text-slate-500">Credits</dt><dd className="font-semibold">{r.credits}</dd></div>
            <div className="flex gap-2"><dt className="text-slate-500">SGPA</dt><dd className="font-semibold">{fmt(r.sgpa)}</dd></div>
            <div className="flex gap-2"><dt className="text-slate-500">CGPA</dt><dd className="font-semibold">{fmt(r.cgpa)}</dd></div>
          </dl>

          <footer className="mt-6 border-t border-slate-200 pt-3 text-xs text-slate-500">
            <p>Grade points: {GRADE_SCALE.map((g, i) => `${g.grade} ${g.points} (${g.min ? `${g.min}%+` : `below ${GRADE_SCALE[i - 1]?.min ?? 0}%`})`).join(' · ')}.</p>
            <p className="mt-1">Declared {formatDate(r.declaredAt)} by {r.declaredByName}. Issued by the college from its own records; not a university grade sheet.</p>
          </footer>
        </article>
      </div>
    </Dialog>
  );
}
