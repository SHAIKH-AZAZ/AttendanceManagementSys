'use client';

import React, { useCallback, useEffect, useState } from 'react';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import type { Meta } from '@/hooks/useMeta';
import type { ListedNotice, NoticeItem } from '@/types';
import { daysBefore, todayIST } from '@/lib/rules';
import { Badge, Button, Card, DateInput, EmptyState, Modal, Notice, type NoticeTone, PageHeader, SelectField, formatDate } from '@/components/ui';
import { Megaphone, Plus, Trash2 } from 'lucide-react';

const COLLEGE = 'COLLEGE';
const EVERY = 'EVERY';
const AUDIENCES: { value: NoticeItem['audience']; label: string }[] = [
  { value: 'ALL', label: 'Students and staff' },
  { value: 'STUDENTS', label: 'Students' },
  { value: 'STAFF', label: 'Teachers and HOD' },
];

/** HOD and admin: post notices and remove them. `departmentId` fixes the department (HOD). */
export function NoticesTab({ meta, departmentId, notify }: { meta: Meta; departmentId?: string; notify: (n: { tone: NoticeTone; text: string }) => void }) {
  const [list, setList] = useState<ListedNotice[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState<ListedNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blank = () => ({ title: '', body: '', audience: 'ALL' as NoticeItem['audience'], department: departmentId ?? COLLEGE, division: EVERY, showUntil: daysBefore(todayIST(), -14) });
  const [form, setForm] = useState(blank);

  const load = useCallback(async () => {
    const res = await fetch('/api/notices?manage=1');
    if (res.ok) setList((await res.json()).notices);
    setFailed(!res.ok);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const divisions = [...new Set(meta.sections.filter((s) => s.departmentId === form.department).flatMap((s) => s.divisions ?? []))].sort();
  const departmentName = (id: string) => meta.departments.find((d) => d.id === id)?.name ?? id;
  const sentTo = (n: NoticeItem) =>
    [n.departmentId ? departmentName(n.departmentId) : 'Whole college', n.division, AUDIENCES.find((a) => a.value === n.audience)?.label].filter(Boolean).join(' · ');

  const post = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/notices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title,
          body: form.body,
          audience: form.audience,
          showUntil: form.showUntil,
          departmentId: form.department === COLLEGE ? undefined : form.department,
          division: form.audience === 'STUDENTS' && form.division !== EVERY ? form.division : undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) return setError(d.error || 'Could not post the notice.');
      setOpen(false);
      notify({ tone: 'success', text: 'Notice posted. The people it is for have been notified.' });
      load();
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/notices/${removing.id}`, { method: 'DELETE' });
      notify(res.ok ? { tone: 'success', text: 'Notice removed.' } : { tone: 'error', text: 'Could not remove the notice.' });
      setRemoving(null);
      load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Notices"
        description="Short announcements shown on people's overview until the last day you choose."
        actions={<Button variant="primary" icon={Plus} onClick={() => { setForm(blank()); setError(null); setOpen(true); }}>Post notice</Button>}
      />
      {failed ? (
        <Notice tone="error">Could not load the notices.</Notice>
      ) : !list ? (
        <Card><p className="text-sm text-slate-500">Loading notices…</p></Card>
      ) : (
        <Card padded={false}>
          {list.length === 0 ? (
            <EmptyState icon={Megaphone} title="No notices yet" description="Post one to tell students or staff something." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {list.map((n) => (
                <li key={n.id} className="px-5 py-4 flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold text-slate-800 break-words min-w-0">{n.title}</h2>
                      {n.showUntil < todayIST() && <Badge>Finished</Badge>}
                    </div>
                    <p className="mt-1 text-sm text-slate-700 whitespace-pre-line break-words">{n.body}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {sentTo(n)} · {n.createdByName}, {formatDate(n.createdAt.slice(0, 10))} · shown until {formatDate(n.showUntil)}
                    </p>
                  </div>
                  {n.canRemove && (
                    <IconButton aria-label={`Remove ${n.title}`} onClick={() => setRemoving(n)}>
                      <Trash2 size={16} />
                    </IconButton>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        icon={Megaphone}
        title="Post notice"
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" form="post-notice" loading={busy}>Post</Button>
          </>
        }
      >
        <form id="post-notice" className="grid sm:grid-cols-2 gap-4 pt-1" onSubmit={(e) => { e.preventDefault(); post(); }}>
          <TextField className="sm:col-span-2" id="notice-title" label="Title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} slotProps={{ htmlInput: { maxLength: 100 } }} />
          <TextField className="sm:col-span-2" id="notice-body" label="Notice" required multiline minRows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} slotProps={{ htmlInput: { maxLength: 1000 } }} />
          {!departmentId && (
            <SelectField
              label="Department"
              value={form.department}
              onChange={(department) => setForm({ ...form, department, division: EVERY })}
              options={[{ value: COLLEGE, label: 'Whole college' }, ...meta.departments.map((d) => ({ value: d.id, label: d.name }))]}
            />
          )}
          <SelectField label="Who sees it" value={form.audience} onChange={(audience) => setForm({ ...form, audience, division: EVERY })} options={AUDIENCES} />
          {form.audience === 'STUDENTS' && divisions.length > 0 && (
            <SelectField
              label="Division"
              value={form.division}
              onChange={(division) => setForm({ ...form, division })}
              options={[{ value: EVERY, label: 'All divisions' }, ...divisions.map((d) => ({ value: d, label: d }))]}
            />
          )}
          <DateInput label="Show until" required value={form.showUntil} min={todayIST()} onChange={(showUntil) => setForm({ ...form, showUntil })} />
          {error && <p role="alert" className="sm:col-span-2 text-sm text-rose-600">{error}</p>}
        </form>
      </Modal>

      <Modal
        open={removing !== null}
        onClose={() => setRemoving(null)}
        icon={Trash2}
        title="Remove notice"
        description={removing?.title}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={remove}>Remove</Button>
          </>
        }
      >
        <p className="text-sm text-slate-700">It disappears from everyone&apos;s overview. Notifications already sent stay in their list.</p>
      </Modal>
    </>
  );
}
