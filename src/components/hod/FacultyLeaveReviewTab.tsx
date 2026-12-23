'use client';

import React, { useCallback, useEffect, useState } from 'react';
import TextField from '@mui/material/TextField';
import type { FacultyLeave } from '@/types';
import { Badge, Button, Card, EmptyState, Modal, Notice, type NoticeTone, PageHeader, SegmentedControl, SelectField, formatDate } from '@/components/ui';
import { CalendarOff, Check, CheckCircle2, Inbox, UserRoundCheck, X } from 'lucide-react';

interface Plan {
  leave: FacultyLeave;
  classes: { sectionId: string; label: string; lectures: string[]; noTimetable: boolean; openDraft: boolean; clashes: Record<string, string[]> }[];
  candidates: { id: string; fullName: string; onLeave: boolean }[];
}
type Filter = 'PENDING' | 'APPROVED' | 'REJECTED';
const TONE = { PENDING: 'warn', APPROVED: 'good', REJECTED: 'bad', WITHDRAWN: 'neutral' } as const;
const range = (a: string, b: string) => (a === b ? formatDate(a) : `${formatDate(a)} – ${formatDate(b)}`);

/** HOD: approve teachers' leave and pick a substitute for each of their classes. */
export function FacultyLeaveReviewTab({ classLabel, notify }: { classLabel: (id: string) => string; notify: (n: { tone: NoticeTone; text: string }) => void }) {
  const [rows, setRows] = useState<FacultyLeave[]>([]);
  const [filter, setFilter] = useState<Filter>('PENDING');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/faculty-leaves');
    if (res.ok) setRows((await res.json()).leaves ?? []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const openReview = async (row: FacultyLeave) => {
    setError(null);
    setComment('');
    const res = await fetch(`/api/faculty-leaves/${row.id}`);
    const d = await res.json();
    if (!res.ok) return notify({ tone: 'error', text: d.error || 'Could not open this request.' });
    setChoice(Object.fromEntries((d as Plan).classes.map((c) => [c.sectionId, ''])));
    setPlan(d);
  };

  const decide = async (status: 'APPROVED' | 'REJECTED') => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/faculty-leaves/${plan.leave.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          reviewComments: comment,
          cover: plan.classes.map((c) => ({ sectionId: c.sectionId, substituteId: choice[c.sectionId] || null })),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || 'Could not save the decision.');
        load();
        return;
      }
      const covered = (d.leave as FacultyLeave).cover.filter((c) => c.substituteId).length;
      notify({
        tone: 'success',
        text: status === 'APPROVED' ? `Approved. ${covered} of ${plan.classes.length} class(es) have a substitute; everyone involved is notified.` : 'Rejected. The teacher has been told why.',
      });
      setPlan(null);
      load();
    } finally {
      setBusy(false);
    }
  };

  const list = rows.filter((r) => r.status === filter);
  const name = (id: string) => plan?.candidates.find((c) => c.id === id)?.fullName ?? '';

  return (
    <>
      <PageHeader
        title="Teacher leave"
        description="Teachers' leave requests. Approving one asks you to pick a substitute for each of their classes, who can then take attendance on those dates."
        actions={
          <SegmentedControl
            label="Leave status"
            value={filter}
            onChange={setFilter}
            options={(['PENDING', 'APPROVED', 'REJECTED'] as const).map((v) => ({
              value: v,
              label: v === 'PENDING' ? 'Pending' : v === 'APPROVED' ? 'Approved' : 'Rejected',
              count: rows.filter((r) => r.status === v).length,
            }))}
          />
        }
      />

      {list.length === 0 ? (
        <Card>
          <EmptyState
            icon={filter === 'PENDING' ? CheckCircle2 : Inbox}
            title={filter === 'PENDING' ? 'All caught up' : 'Nothing here'}
            description={filter === 'PENDING' ? 'No teacher leave is waiting for you.' : undefined}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {list.map((r) => (
            <Card key={r.id} className="animate-enter">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-slate-800">{r.facultyName}</h3>
                    <Badge tone={TONE[r.status]}>{r.status.toLowerCase()}</Badge>
                  </div>
                  <p className="text-sm text-slate-500 mt-0.5">
                    {range(r.startDate, r.endDate)} · asked {formatDate(r.createdAt)}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">{r.reason}</p>
                  {r.reviewComments && <p className="mt-1 text-sm text-slate-500">Your comment: {r.reviewComments}</p>}
                </div>
                {r.status === 'PENDING' && (
                  <Button variant="primary" size="sm" onClick={() => openReview(r)}>
                    Review
                  </Button>
                )}
              </div>
              {r.status === 'APPROVED' && r.cover.length > 0 && (
                <ul className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm">
                  {r.cover.map((c) => (
                    <li key={c.sectionId} className="flex flex-wrap items-center gap-2">
                      <span className="text-slate-700">{classLabel(c.sectionId)}</span>
                      {c.substituteName ? <Badge tone="good" icon={UserRoundCheck}>{c.substituteName}</Badge> : <Badge>No substitute: not held</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={!!plan}
        onClose={() => setPlan(null)}
        size="lg"
        icon={CalendarOff}
        title={plan ? `Leave for ${plan.leave.facultyName}` : ''}
        description={plan ? `${range(plan.leave.startDate, plan.leave.endDate)} · ${plan.leave.reason}` : undefined}
        footer={
          <>
            <Button variant="danger" icon={X} loading={busy} disabled={!comment.trim()} onClick={() => decide('REJECTED')}>
              Reject
            </Button>
            <Button variant="primary" icon={Check} loading={busy} onClick={() => decide('APPROVED')}>
              Approve
            </Button>
          </>
        }
      >
        {plan && (
          <div className="space-y-4">
            {plan.classes.length === 0 && <p className="text-sm text-slate-600">This teacher has no classes this semester, so there is nothing to cover.</p>}
            {plan.classes.map((c) => {
              const picked = choice[c.sectionId];
              const clashes = picked ? c.clashes[picked] ?? [] : [];
              const onLeave = picked && plan.candidates.find((x) => x.id === picked)?.onLeave;
              return (
                <div key={c.sectionId} className="rounded-lg border border-slate-200 p-3">
                  <p className="font-semibold text-slate-800">{c.label}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {c.noTimetable
                      ? 'Not in the timetable, so its lecture dates are unknown.'
                      : c.lectures.length
                        ? `${c.lectures.length} lecture(s): ${c.lectures.slice(0, 4).join(', ')}${c.lectures.length > 4 ? `, +${c.lectures.length - 4} more` : ''}`
                        : 'No lectures on these dates.'}
                  </p>
                  <div className="mt-3">
                    <SelectField
                      id={`sub-${c.sectionId}`}
                      label="Substitute"
                      value={picked}
                      onChange={(v) => setChoice((p) => ({ ...p, [c.sectionId]: v }))}
                      options={[
                        { value: '', label: 'No substitute (class not held)' },
                        ...plan.candidates.map((x) => ({
                          value: x.id,
                          label: `${x.fullName}${x.onLeave ? ' · on leave' : ''}${(c.clashes[x.id] ?? []).length ? ' · clash' : ''}`,
                        })),
                      ]}
                    />
                  </div>
                  {onLeave && <Notice tone="warn" className="mt-2">{name(picked)} has leave of their own on some of these dates.</Notice>}
                  {clashes.length > 0 && (
                    <Notice tone="warn" className="mt-2">
                      {name(picked)} already teaches at {clashes.length === 1 ? 'this time' : 'these times'}: {clashes.slice(0, 3).join('; ')}
                      {clashes.length > 3 ? `; +${clashes.length - 3} more` : ''}
                    </Notice>
                  )}
                  {c.openDraft && picked && (
                    <Notice tone="info" className="mt-2">This class has an open draft. The substitute can start lectures once it is submitted.</Notice>
                  )}
                </div>
              );
            })}
            <TextField
              label="Comment (needed to reject)"
              fullWidth
              multiline
              minRows={2}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: 500 } }}
            />
            {error && <p className="text-sm text-rose-600" role="alert">{error}</p>}
          </div>
        )}
      </Modal>
    </>
  );
}
