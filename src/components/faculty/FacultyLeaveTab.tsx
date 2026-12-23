'use client';

import React, { useCallback, useEffect, useState } from 'react';
import TextField from '@mui/material/TextField';
import type { FacultyLeave } from '@/types';
import { Badge, Button, Card, CardHeader, DateInput, EmptyState, type NoticeTone, PageHeader, formatDate } from '@/components/ui';
import { ATTENDANCE_ENTRY_WINDOW_DAYS, daysBefore, todayIST } from '@/lib/rules';
import { CalendarOff, ClipboardCheck, Send, Undo2, UserRoundCheck } from 'lucide-react';

/** A class this teacher covers for a colleague on leave. */
export interface Cover {
  leaveId: string;
  sectionId: string;
  facultyId: string;
  facultyName: string;
  startDate: string;
  endDate: string;
}

const TONE = { PENDING: 'warn', APPROVED: 'good', REJECTED: 'bad', WITHDRAWN: 'neutral' } as const;
const range = (a: string, b: string) => (a === b ? formatDate(a) : `${formatDate(a)} – ${formatDate(b)}`);

/** The dates a substitute may enter for a class: inside its cover, and no older than the entry window. */
export function coverDates(covers: Cover[], sectionId: string) {
  const mine = covers.filter((c) => c.sectionId === sectionId);
  if (!mine.length) return null;
  const today = todayIST();
  const oldest = daysBefore(today, ATTENDANCE_ENTRY_WINDOW_DAYS);
  const from = mine.map((c) => c.startDate).sort()[0];
  const to = mine.map((c) => c.endDate).sort().at(-1)!;
  return { min: from > oldest ? from : oldest, max: to < today ? to : today };
}

/** Faculty overview: the classes they take attendance for while a colleague is on leave. */
export function CoveringCard({ covers, classLabel, onTake }: { covers: Cover[]; classLabel: (id: string) => string; onTake: (sectionId: string) => void }) {
  if (!covers.length) return null;
  const today = todayIST();
  return (
    <Card className="mb-6 animate-enter">
      <CardHeader title="Classes you're covering" description="The HOD assigned you these while their teacher is on leave. You take attendance only." />
      <ul className="mt-4 divide-y divide-slate-200">
        {covers.map((c) => (
          <li key={`${c.leaveId}-${c.sectionId}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-semibold text-slate-800">{classLabel(c.sectionId)}</p>
              <p className="text-sm text-slate-500">For {c.facultyName} · {range(c.startDate, c.endDate)}</p>
            </div>
            {c.startDate <= today ? (
              <Button variant="primary" size="sm" icon={ClipboardCheck} onClick={() => onTake(c.sectionId)}>
                Take attendance
              </Button>
            ) : (
              <Badge tone="info">Starts {formatDate(c.startDate)}</Badge>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Faculty: ask the HOD for leave, see decisions and who covers each class. */
export function FacultyLeaveTab({
  classLabel,
  notify,
}: {
  classLabel: (id: string) => string;
  notify: (n: { tone: NoticeTone; text: string }) => void;
}) {
  const today = todayIST();
  const [leaves, setLeaves] = useState<FacultyLeave[]>([]);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/faculty-leaves');
    if (res.ok) setLeaves((await res.json()).leaves ?? []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const apply = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/faculty-leaves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startDate: from, endDate: to, reason }),
      });
      const d = await res.json();
      if (!res.ok) return notify({ tone: 'error', text: d.error || 'Could not send the request.' });
      notify({ tone: 'success', text: 'Sent to your HOD. You will get a notification when it is decided.' });
      setReason('');
      load();
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (id: string) => {
    const res = await fetch(`/api/faculty-leaves/${id}`, { method: 'DELETE' });
    const d = await res.json();
    notify(res.ok ? { tone: 'success', text: 'Request withdrawn.' } : { tone: 'error', text: d.error || 'Could not withdraw it.' });
    load();
  };

  return (
    <>
      <PageHeader
        title="My leave"
        description="Ask your HOD for leave. When it is approved, the HOD picks a substitute for each of your classes, who takes attendance on those dates."
      />
      <Card className="max-w-2xl">
        <CardHeader title="Request leave" />
        <div className="mt-5 grid sm:grid-cols-2 gap-4">
          <DateInput id="fl-from" label="First day" value={from} onChange={(v) => { setFrom(v); if (v > to) setTo(v); }} min={daysBefore(today, ATTENDANCE_ENTRY_WINDOW_DAYS)} />
          <DateInput id="fl-to" label="Last day" value={to} onChange={setTo} min={from || undefined} />
        </div>
        <TextField
          className="mt-4"
          label="Reason"
          required
          fullWidth
          multiline
          minRows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: 500 } }}
        />
        <div className="mt-4 flex justify-end">
          <Button variant="primary" icon={Send} loading={busy} disabled={!from || !to || !reason.trim()} onClick={apply}>
            Send to HOD
          </Button>
        </div>
      </Card>

      <h2 className="mt-8 mb-3 text-base font-semibold text-slate-800">Your requests</h2>
      {leaves.length === 0 ? (
        <Card>
          <EmptyState icon={CalendarOff} title="No leave requests yet" />
        </Card>
      ) : (
        <div className="space-y-3">
          {leaves.map((l) => (
            <Card key={l.id} className="animate-enter">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-slate-800">{range(l.startDate, l.endDate)}</h3>
                    <Badge tone={TONE[l.status]}>{l.status.toLowerCase()}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{l.reason}</p>
                  {l.reviewComments && (
                    <p className="mt-1 text-sm text-slate-500">
                      {l.reviewedByName}: {l.reviewComments}
                    </p>
                  )}
                </div>
                {l.status === 'PENDING' && (
                  <Button variant="ghost" size="sm" icon={Undo2} onClick={() => withdraw(l.id)}>
                    Withdraw
                  </Button>
                )}
              </div>
              {l.status === 'APPROVED' && (
                <ul className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm">
                  {l.cover.length === 0 && <li className="text-slate-500">You had no classes this semester to cover.</li>}
                  {l.cover.map((c) => (
                    <li key={c.sectionId} className="flex flex-wrap items-center gap-2">
                      <span className="text-slate-700">{classLabel(c.sectionId)}</span>
                      {c.substituteName ? (
                        <Badge tone="good" icon={UserRoundCheck}>{c.substituteName}</Badge>
                      ) : (
                        <Badge>No substitute: not held</Badge>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
