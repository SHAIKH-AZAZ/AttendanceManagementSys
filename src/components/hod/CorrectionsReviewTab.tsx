'use client';

import React, { useCallback, useEffect, useState } from 'react';
import TextField from '@mui/material/TextField';
import type { AttendanceCorrection } from '@/types';
import { Badge, Button, Card, EmptyState, Modal, type NoticeTone, PageHeader, SegmentedControl, StatusBadge, formatDate } from '@/components/ui';
import { Check, CheckCircle2, FilePen, Inbox, X } from 'lucide-react';

type Row = AttendanceCorrection & { courseCode: string; courseTitle: string };
type Filter = 'PENDING' | 'APPROVED' | 'REJECTED';
const DECIDED_TONE = { APPROVED: 'good', REJECTED: 'bad', WITHDRAWN: 'neutral', PENDING: 'warn' } as const;

/** HOD: approve or reject teachers' corrections to locked lectures in the department. */
export function CorrectionsReviewTab({ classLabel, notify }: { classLabel: (id: string) => string; notify: (n: { tone: NoticeTone; text: string }) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<Filter>('PENDING');
  const [review, setReview] = useState<{ row: Row; decision: 'APPROVED' | 'REJECTED' } | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/corrections');
    if (res.ok) setRows((await res.json()).corrections ?? []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const decide = async () => {
    if (!review) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/corrections/${review.row.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: review.decision, reviewComments: comment }),
      });
      const d = await res.json();
      if (!res.ok) {
        // A stale or already-decided request: show why and refresh the list.
        setError(d.error || 'Could not save the decision.');
        load();
        return;
      }
      notify({
        tone: 'success',
        text: review.decision === 'APPROVED' ? `Approved: ${review.row.changes.length} record(s) updated and logged.` : 'Rejected. The teacher has been told why.',
      });
      setReview(null);
      load();
    } finally {
      setBusy(false);
    }
  };

  const list = rows.filter((r) => r.status === filter);

  return (
    <>
      <PageHeader
        title="Attendance corrections"
        description="Teachers ask to change locked lectures here. Approving updates the attendance and keeps the old value in the audit log."
        actions={
          <SegmentedControl
            label="Correction status"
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
            description={filter === 'PENDING' ? 'No corrections are waiting for you.' : undefined}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {list.map((r) => (
            <Card key={r.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-slate-800">{classLabel(r.sectionId)}</h3>
                    <Badge tone={DECIDED_TONE[r.status]}>{r.status.toLowerCase()}</Badge>
                  </div>
                  <p className="text-sm text-slate-500 mt-0.5">
                    Lecture {r.sessionNumber} on {formatDate(r.lectureDate)} · {r.facultyName} · asked {formatDate(r.createdAt)}
                  </p>
                </div>
                {r.status === 'PENDING' && (
                  <div className="flex gap-2">
                    <Button variant="danger" size="sm" icon={X} onClick={() => { setComment(''); setError(null); setReview({ row: r, decision: 'REJECTED' }); }}>
                      Reject
                    </Button>
                    <Button variant="primary" size="sm" icon={Check} onClick={() => { setComment(''); setError(null); setReview({ row: r, decision: 'APPROVED' }); }}>
                      Approve
                    </Button>
                  </div>
                )}
              </div>
              <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
                {r.changes.map((c) => (
                  <li key={c.studentId} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                    <span className="flex-1 min-w-[10rem] font-semibold text-slate-800">{c.studentName}</span>
                    <StatusBadge status={c.from} />
                    <span aria-label="changes to" className="text-slate-400">→</span>
                    <StatusBadge status={c.to} />
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-slate-700">“{r.reason}”</p>
              {r.status !== 'PENDING' && r.reviewedAt && (
                <p className="mt-2 text-xs text-slate-500">
                  {r.status === 'APPROVED' ? 'Approved' : 'Rejected'} by {r.reviewedByName ?? 'HOD'} on {formatDate(r.reviewedAt)}
                  {r.reviewComments && <> · “{r.reviewComments}”</>}
                </p>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={!!review}
        onClose={() => setReview(null)}
        icon={FilePen}
        title={review?.decision === 'APPROVED' ? 'Approve this correction?' : 'Reject this correction?'}
        description={
          review?.decision === 'APPROVED'
            ? `${review.row.changes.length} record(s) in lecture ${review.row.sessionNumber} will change. Students are notified; the old values stay in the audit log.`
            : 'The lecture stays as it is. Tell the teacher why.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setReview(null)}>Cancel</Button>
            <Button
              variant={review?.decision === 'APPROVED' ? 'primary' : 'danger'}
              loading={busy}
              disabled={review?.decision === 'REJECTED' && !comment.trim()}
              onClick={decide}
            >
              {review?.decision === 'APPROVED' ? 'Approve' : 'Reject'}
            </Button>
          </>
        }
      >
        <TextField
          label={review?.decision === 'REJECTED' ? 'Reason for rejecting' : 'Comment (optional)'}
          required={review?.decision === 'REJECTED'}
          fullWidth
          multiline
          minRows={2}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: 500 } }}
        />
        {error && <p className="mt-3 text-sm text-rose-600" role="alert">{error}</p>}
      </Modal>
    </>
  );
}
