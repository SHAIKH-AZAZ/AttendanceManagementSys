'use client';

import React, { useMemo, useState } from 'react';
import TextField from '@mui/material/TextField';
import type { AttendanceCorrection, AttendanceStatus, LectureSession } from '@/types';
import { ATTENDANCE_ORDER, ATTENDANCE_STATUS, Badge, Button, Modal, Notice, type NoticeTone, SelectField, StatusBadge } from '@/components/ui';
import { FilePen, Undo2 } from 'lucide-react';

const STATUS_OPTIONS = ATTENDANCE_ORDER.map((s) => ({ value: s, label: ATTENDANCE_STATUS[s].label }));

/**
 * Locked lecture: what happened to corrections for it, and a way to ask for one.
 * `corrections` are the teacher's own requests for this lecture, newest first.
 */
export function CorrectionPanel({
  session,
  corrections,
  onChanged,
  notify,
}: {
  session: LectureSession;
  corrections: AttendanceCorrection[];
  onChanged: () => void;
  notify: (n: { tone: NoticeTone; text: string }) => void;
}) {
  const pending = corrections.find((c) => c.status === 'PENDING');
  const lastDecided = corrections.find((c) => c.status === 'APPROVED' || c.status === 'REJECTED');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const withdraw = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/corrections/${pending.id}`, { method: 'DELETE' });
      const d = await res.json();
      notify(res.ok ? { tone: 'success', text: 'Correction request withdrawn.' } : { tone: 'error', text: d.error || 'Could not withdraw the request.' });
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-5 mb-4 space-y-2">
      <Notice tone="info">
        Submitted {session.submittedAt ? `on ${new Date(session.submittedAt).toLocaleString('en-IN')}` : 'earlier'}. Locked lectures can&apos;t be edited; corrections go
        through the HOD.
      </Notice>

      {pending ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[14rem] text-sm text-amber-900">
            <strong>Correction waiting for the HOD</strong> · {pending.changes.length} student(s): {pending.changes.map((c) => `${c.studentName} → ${ATTENDANCE_STATUS[c.to].label}`).join(', ')}
          </div>
          <Button size="sm" variant="ghost" icon={Undo2} loading={busy} onClick={withdraw}>Withdraw</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button icon={FilePen} onClick={() => setOpen(true)} disabled={!session.records.length}>Request correction</Button>
          {lastDecided && (
            <span className="text-sm text-slate-600">
              Last request{' '}
              <Badge tone={lastDecided.status === 'APPROVED' ? 'good' : 'bad'}>{lastDecided.status === 'APPROVED' ? 'approved' : 'rejected'}</Badge>
              {lastDecided.reviewComments && <> · “{lastDecided.reviewComments}”</>}
            </span>
          )}
        </div>
      )}

      {/* Mounted only while open, so a closed dialog never keeps half-entered changes. */}
      {open && (
        <RequestDialog
          session={session}
          onClose={() => setOpen(false)}
          onSent={() => {
            setOpen(false);
            notify({ tone: 'success', text: 'Correction sent to the HOD. The lecture changes when they approve it.' });
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function RequestDialog({ session, onClose, onSent }: { session: LectureSession; onClose: () => void; onSent: () => void }) {
  const [wanted, setWanted] = useState<Record<string, AttendanceStatus>>({});
  const [reason, setReason] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changes = session.records.filter((r) => wanted[r.studentId] && wanted[r.studentId] !== r.status);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? session.records.filter((r) => r.studentName.toLowerCase().includes(q) || r.enrollmentNumber.toLowerCase().includes(q)) : session.records;
  }, [session.records, query]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${session.id}/corrections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changes: changes.map((r) => ({ studentId: r.studentId, to: wanted[r.studentId] })), reason }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || 'Could not send the request.');
        return;
      }
      onSent();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      icon={FilePen}
      size="lg"
      title={`Request correction · lecture ${session.sessionNumber}`}
      description="Pick the right status for each student that was marked wrongly. Nothing changes until the HOD approves."
      footer={
        <>
          <span className="mr-auto text-sm text-slate-600">{changes.length} change(s)</span>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="correction-form" loading={busy} disabled={!changes.length || !reason.trim()}>
            Send to HOD
          </Button>
        </>
      }
    >
      <form id="correction-form" onSubmit={send} className="space-y-4 pt-1">
        <TextField
          label="Find a student"
          size="small"
          fullWidth
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Name or roll number"
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-80 overflow-y-auto">
          {shown.map((r) => {
            const to = wanted[r.studentId] ?? r.status;
            const changed = to !== r.status;
            return (
              <li key={r.studentId} className={`flex items-center gap-3 px-3 py-2 ${changed ? 'bg-amber-50' : ''}`}>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-slate-800 truncate">{r.studentName}</div>
                  <div className="text-2xs font-mono text-slate-500">{r.enrollmentNumber}</div>
                </div>
                <StatusBadge status={r.status} />
                <span aria-hidden className="text-slate-400">→</span>
                <SelectField<AttendanceStatus>
                  ariaLabel={`New status for ${r.studentName}`}
                  fullWidth={false}
                  minWidth={130}
                  value={to}
                  onChange={(v) => setWanted((w) => ({ ...w, [r.studentId]: v }))}
                  options={STATUS_OPTIONS}
                />
              </li>
            );
          })}
          {shown.length === 0 && <li className="px-3 py-4 text-sm text-slate-500">No student matches “{query}”.</li>}
        </ul>
        <TextField
          label="Reason"
          required
          fullWidth
          multiline
          minRows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Marked the wrong row; Aisha was present."
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: 500 } }}
          helperText="The HOD sees this, and it is kept in the audit log."
        />
        {error && <p className="text-sm text-rose-600" role="alert">{error}</p>}
      </form>
    </Modal>
  );
}
