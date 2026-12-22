'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import TextField from '@mui/material/TextField';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Collapse from '@mui/material/Collapse';
import type { Section, Trimester } from '@/types';
import { Badge, Button, Card, CardHeader, DateInput, EmptyState, Modal, Notice, type NoticeTone, PageHeader, formatDate } from '@/components/ui';
import { CalendarPlus, CalendarRange, ChevronRight, GraduationCap, Trash2 } from 'lucide-react';

const STATUS = { ACTIVE: ['good', 'Current'], UPCOMING: ['info', 'Next'], COMPLETED: ['neutral', 'Finished'] } as const;

interface Preview {
  from: Trimester;
  to: Trimester;
  openDrafts: number;
  unfinishedMarks: number;
  pendingLeaves: number;
  pendingCorrections: number;
  ungradedSubmissions: number;
  newClasses: (Omit<Section, 'enrolledStudents'> & { studentCount: number })[];
  divisions: { from: string; suggested: string; students: { studentId: string; enrollmentNumber: string; fullName: string; batches: string[]; ambiguous: boolean }[] }[];
}

/** Admin: semesters, preparing the next one, and rolling over to it. */
export function SemestersTab({ notify, onChanged }: { notify: (n: { tone: NoticeTone; text: string }) => void; onChanged: () => void }) {
  const [terms, setTerms] = useState<Trimester[] | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [rolloverOpen, setRolloverOpen] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/terms');
    setTerms(res.ok ? (await res.json()).terms : []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const current = terms?.find((t) => t.status === 'ACTIVE');
  const next = terms?.find((t) => t.status === 'UPCOMING');

  const remove = async (t: Trimester) => {
    const res = await fetch(`/api/admin/terms/${t.id}`, { method: 'DELETE' });
    const d = await res.json();
    notify(res.ok ? { tone: 'success', text: `${t.name} deleted.` } : { tone: 'error', text: d.error || 'Could not delete the semester.' });
    load();
  };

  return (
    <>
      <PageHeader
        title="Semesters"
        description="Prepare the next semester and its classes, then roll over: the current semester becomes read-only and students move up by division."
        actions={
          <>
            <Button icon={CalendarPlus} disabled={!!next} onClick={() => setAddOpen(true)}>Add next semester</Button>
            <Button variant="primary" icon={GraduationCap} disabled={!current || !next} onClick={() => setRolloverOpen(true)}>
              {next ? `Start ${next.name}` : 'Start next semester'}
            </Button>
          </>
        }
      />

      {next && (
        <Notice tone="info" className="mb-5 animate-enter">
          Next: add {next.name}&apos;s classes under Academic structure (choose &ldquo;{next.name}&rdquo; as the semester), then start it here.
          Students are enrolled in those classes when you roll over.
        </Notice>
      )}

      <Card padded={false}>
        <div className="p-5 pb-3"><CardHeader title="All semesters" /></div>
        {terms === null ? (
          <p className="px-5 pb-5 text-sm text-slate-500">Loading…</p>
        ) : terms.length === 0 ? (
          <EmptyState icon={CalendarRange} title="No semesters" />
        ) : (
          <ul className="divide-y divide-slate-100 border-t border-slate-200">
            {terms.map((t, i) => (
              <li key={t.id} className="animate-enter px-5 py-3 flex flex-wrap items-center gap-3 transition-colors hover:bg-slate-50" style={{ '--i': i } as React.CSSProperties}>
                <Badge tone={STATUS[t.status][0]}>{STATUS[t.status][1]}</Badge>
                <span className="flex-1 min-w-[12rem]">
                  <span className="font-semibold text-slate-800">{t.name}</span>
                  <span className="text-sm text-slate-500"> · {t.academicSession} · {formatDate(t.startDate)} to {formatDate(t.endDate)}</span>
                </span>
                {t.status === 'UPCOMING' && (
                  <IconButton aria-label={`Delete ${t.name}`} onClick={() => remove(t)}>
                    <Trash2 size={16} />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {addOpen && (
        <AddSemesterDialog
          after={current}
          onClose={() => setAddOpen(false)}
          onDone={(t) => {
            setAddOpen(false);
            notify({ tone: 'success', text: `${t.name} added. Now add its classes under Academic structure.` });
            load();
            onChanged();
          }}
        />
      )}
      {rolloverOpen && (
        <RolloverDialog
          onClose={() => setRolloverOpen(false)}
          onDone={(text) => {
            setRolloverOpen(false);
            notify({ tone: 'success', text });
            load();
            onChanged();
          }}
        />
      )}
    </>
  );
}

function AddSemesterDialog({ after, onClose, onDone }: { after?: Trimester; onClose: () => void; onDone: (t: Trimester) => void }) {
  const [form, setForm] = useState({ name: '', academicSession: after?.academicSession ?? '', startDate: '', endDate: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/terms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const d = await res.json();
      if (!res.ok) return setError(d.error || 'Could not add the semester.');
      onDone(d.term);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      icon={CalendarPlus}
      title="Add next semester"
      description={after ? `Starts after ${after.name} (ends ${formatDate(after.endDate)}). Nothing changes for anyone until you start it.` : undefined}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="add-term" loading={busy}>Add semester</Button>
        </>
      }
    >
      <form id="add-term" className="grid sm:grid-cols-2 gap-4 pt-1" onSubmit={save}>
        <TextField label="Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Semester 6 (even term 2026-27)" slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: 60 } }} />
        <TextField label="Academic year" required value={form.academicSession} onChange={(e) => setForm({ ...form, academicSession: e.target.value })} placeholder="2026-27" slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: 20 } }} />
        <DateInput label="Starts" required value={form.startDate} onChange={(v) => setForm({ ...form, startDate: v })} />
        <DateInput label="Ends" required value={form.endDate} onChange={(v) => setForm({ ...form, endDate: v })} />
        {error && <p className="sm:col-span-2 text-sm text-rose-600" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}

function RolloverDialog({ onClose, onDone }: { onClose: () => void; onDone: (text: string) => void }) {
  const [p, setP] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [held, setHeld] = useState<Set<string>>(new Set());
  const [openDiv, setOpenDiv] = useState<string | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/admin/rollover')
      .then(async (r) => ({ ok: r.ok, d: await r.json() }))
      .then(({ ok, d }) => {
        if (!ok) return setLoadError(d.error || 'Could not prepare the rollover.');
        setP(d);
        setMapping(Object.fromEntries((d as Preview).divisions.map((x) => [x.from, x.suggested])));
      });
  }, []);

  // Students counted once even when they sit in two divisions (e.g. a combined class).
  const totals = useMemo(() => {
    if (!p) return { promoted: 0, held: 0, graduating: 0 };
    const all = new Map<string, string[]>();
    for (const d of p.divisions) for (const s of d.students) all.set(s.studentId, [...(all.get(s.studentId) ?? []), d.from]);
    let promoted = 0, graduating = 0;
    for (const [id, divs] of all) {
      if (held.has(id)) continue;
      if (divs.some((d) => mapping[d]?.trim())) promoted++;
      else graduating++;
    }
    return { promoted, held: held.size, graduating };
  }, [p, held, mapping]);

  const classesFor = (division: string) => p?.newClasses.filter((c) => (c.divisions ?? []).includes(division.trim().toUpperCase())) ?? [];
  const blocked = !!p && (p.openDrafts > 0 || p.unfinishedMarks > 0 || p.pendingLeaves > 0 || p.pendingCorrections > 0);
  // Lab batches of a division with no lab of that batch under its new name: those students get no lab.
  const missingLabs = (d: Preview['divisions'][number], target: string) => {
    const t = target.trim().toUpperCase();
    const have = new Set(p?.newClasses.filter((c) => c.kind === 'LAB' && (c.divisions ?? []).includes(t)).map((c) => c.batch));
    return [...new Set(d.students.filter((s) => !held.has(s.studentId)).flatMap((s) => s.batches))].filter((b) => !have.has(b)).sort();
  };

  const toggle = (id: string) =>
    setHeld((h) => {
      const n = new Set(h);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/rollover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mapping, heldBack: [...held] }),
      });
      const d = await res.json();
      if (!res.ok) return setError(d.error || 'Rollover failed. Nothing was changed.');
      onDone(`${d.to.name} has started. ${d.promoted} student(s) promoted into ${d.enrolments} class place(s); ${d.heldBack} held back; ${d.graduated} graduated. ${d.from.name} is now read-only.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      icon={GraduationCap}
      size="xl"
      title={p ? `Start ${p.to.name}` : 'Start next semester'}
      description={p ? `${p.from.name} becomes read-only. Students move up into ${p.to.name}'s classes by division.` : undefined}
      footer={
        p && (
          <>
            <span className="mr-auto text-sm text-slate-600 tabular-nums">
              {totals.promoted} promoted · {totals.held} held back · {totals.graduating} graduating
            </span>
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={blocked || !understood} onClick={confirm}>Start semester</Button>
          </>
        )
      }
    >
      {loadError ? (
        <Notice tone="error">{loadError}</Notice>
      ) : !p ? (
        <p className="text-sm text-slate-500">Checking the current semester…</p>
      ) : (
        <div className="space-y-4 pt-1 animate-enter">
          {p.openDrafts > 0 && <Notice tone="error">{p.openDrafts} lecture(s) are still drafts. Teachers must submit them first.</Notice>}
          {p.unfinishedMarks > 0 && <Notice tone="error">{p.unfinishedMarks} set(s) of marks are not published yet. Teachers must submit them and the HOD approve them first.</Notice>}
          {p.pendingCorrections > 0 && <Notice tone="error">{p.pendingCorrections} attendance correction(s) are waiting for the HOD. They must be decided first.</Notice>}
          {p.pendingLeaves > 0 && <Notice tone="error">{p.pendingLeaves} leave request(s) covering {p.from.name} are still pending. The HOD must decide them first.</Notice>}
          {p.ungradedSubmissions > 0 && <Notice tone="warn">{p.ungradedSubmissions} assignment submission(s) are not graded. They stay ungraded once the semester is read-only.</Notice>}
          {p.newClasses.length === 0 && <Notice tone="warn">{p.to.name} has no classes yet. Add them under Academic structure, or every division must be left blank (graduating).</Notice>}

          <div>
            <h3 className="text-sm font-semibold text-slate-700 mb-2">Divisions</h3>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {p.divisions.map((d) => {
                const target = mapping[d.from] ?? '';
                const classes = target.trim() ? classesFor(target) : [];
                const heldHere = d.students.filter((s) => held.has(s.studentId)).length;
                const noLab = target.trim() && classes.length ? missingLabs(d, target) : [];
                const expanded = openDiv === d.from;
                return (
                  <li key={d.from} className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-sm font-semibold text-slate-800 min-w-[7rem]"
                        aria-expanded={expanded}
                        onClick={() => setOpenDiv(expanded ? null : d.from)}
                      >
                        <ChevronRight size={16} className={`transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`} /> {d.from}
                      </button>
                      <span className="text-slate-400" aria-hidden>→</span>
                      <TextField
                        size="small"
                        sx={{ width: 120 }}
                        value={target}
                        onChange={(e) => setMapping({ ...mapping, [d.from]: e.target.value.toUpperCase() })}
                        placeholder="graduates"
                        slotProps={{ htmlInput: { 'aria-label': `New division for ${d.from}`, maxLength: 12 } }}
                      />
                      <span className="flex-1 text-xs text-slate-500">
                        {d.students.length - heldHere} of {d.students.length} students ·{' '}
                        {!target.trim() ? 'graduating, no new classes' : classes.length ? `${classes.length} class(es) in ${p.to.name}` : <span className="text-rose-600 font-semibold">no classes for {target} yet</span>}
                      </span>
                    </div>
                    <Collapse in={noLab.length > 0}>
                      <p className="mt-1 ml-[7.75rem] text-xs text-amber-700">
                        No {target} lab for batch {noLab.join(', ')} yet: those students will get no lab.
                      </p>
                    </Collapse>
                    <Collapse in={expanded} unmountOnExit>
                      <ul className="mt-2 grid sm:grid-cols-2 gap-x-4">
                        {d.students.map((s) => (
                          <li key={s.studentId}>
                            <FormControlLabel
                              control={<Checkbox size="small" checked={!held.has(s.studentId)} onChange={() => toggle(s.studentId)} />}
                              label={
                                <span className="text-sm">
                                  {s.fullName} <span className="font-mono text-2xs text-slate-500">{s.enrollmentNumber}{s.batches.length ? ` · ${s.batches.join(', ')}` : ''}</span>
                                  {s.ambiguous && <span className="ml-1 text-2xs text-amber-700">only in combined classes: moves with both divisions</span>}
                                </span>
                              }
                            />
                          </li>
                        ))}
                      </ul>
                    </Collapse>
                  </li>
                );
              })}
            </ul>
            <p className="mt-1 text-xs text-slate-500">Open a division to untick students who are not moving up. Leave a division blank if it graduates.</p>
          </div>

          <FormControlLabel
            control={<Checkbox checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />}
            label={<span className="text-sm">I understand {p.from.name}&apos;s lectures, marks and assignments become read-only. This can&apos;t be undone here.</span>}
          />
          {error && <Notice tone="error">{error}</Notice>}
        </div>
      )}
    </Modal>
  );
}
