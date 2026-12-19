'use client';

import React, { useMemo, useState } from 'react';
import TextField from '@mui/material/TextField';
import type { Meta } from '@/hooks/useMeta';
import { PERIOD_TIMES, TEACHING_DAYS, periodLabel } from '@/lib/rules';
import { Button, Card, EmptyState, Modal, type NoticeTone, PageHeader, SelectField } from '@/components/ui';
import { TimetableGrid, useTimetable } from '@/components/schedule/TimetableGrid';
import { CalendarClock, Plus } from 'lucide-react';

const ALL = '__all__';

/** Admin: enter the weekly timetable, slot by slot, and review it per division. */
export function TimetableAdminTab({ meta, notify }: { meta: Meta; notify: (n: { tone: NoticeTone; text: string }) => void }) {
  const { data, reload } = useTimetable();
  const divisions = useMemo(() => [...new Set(meta.sections.flatMap((s) => s.divisions ?? []))].sort(), [meta.sections]);
  const [division, setDivision] = useState<string>(ALL);
  const sectionLabel = (id: string) => {
    const s = meta.sections.find((x) => x.id === id);
    const c = meta.courses.find((x) => x.id === s?.courseId);
    return s ? `${c?.code ?? ''} · ${s.name}${s.divisions?.length ? ` · ${s.divisions.join(' + ')}` : ''}` : id;
  };
  const classes = useMemo(
    () => meta.sections.filter((s) => division === ALL || s.divisions?.includes(division)),
    [meta.sections, division]
  );

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ sectionId: '', day: '1', period: '1', periods: '1', room: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openForm = () => {
    const first = classes[0];
    setForm({ sectionId: first?.id ?? '', day: '1', period: '1', periods: String(first?.defaultPeriods ?? 1), room: '' });
    setError(null);
    setOpen(true);
  };

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/timetable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sectionId: form.sectionId, day: Number(form.day), period: Number(form.period), periods: Number(form.periods), room: form.room }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || 'Could not add the slot.');
        return;
      }
      setOpen(false);
      notify({ tone: 'success', text: `Added ${d.slot.courseCode} on ${TEACHING_DAYS[d.slot.day - 1]} ${periodLabel(d.slot)}.` });
      reload();
    } finally {
      setBusy(false);
    }
  };

  const visible = (data?.slots ?? []).filter((e) => division === ALL || e.divisions.includes(division));
  const periodOptions = PERIOD_TIMES.map(([start], i) => ({ value: String(i + 1), label: `Period ${i + 1} · ${start}` }));

  return (
    <>
      <PageHeader
        title="Timetable"
        description="The weekly timetable for every class. Teachers start lectures from it; students see their day. Clashes for the same teacher, division or room are refused."
        actions={
          <>
            <SelectField
              ariaLabel="Division"
              fullWidth={false}
              minWidth={160}
              value={division}
              onChange={setDivision}
              options={[{ value: ALL, label: 'All divisions' }, ...divisions.map((d) => ({ value: d, label: d }))]}
            />
            <Button variant="primary" icon={Plus} disabled={!classes.length} onClick={openForm}>Add slot</Button>
          </>
        }
      />

      <Card>
        {data === null ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : visible.length === 0 ? (
          <EmptyState icon={CalendarClock} title="No slots yet" description="Add a slot for each lecture and lab in the week." />
        ) : (
          <TimetableGrid
            entries={visible}
            todayDay={data.today.day}
            onRemove={async (e) => {
              const res = await fetch(`/api/admin/timetable/${e.id}`, { method: 'DELETE' });
              notify(res.ok ? { tone: 'success', text: `Removed ${e.courseCode} on ${TEACHING_DAYS[e.day - 1]} ${periodLabel(e)}.` } : { tone: 'error', text: 'Could not remove the slot.' });
              reload();
            }}
          />
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        icon={CalendarClock}
        title="Add timetable slot"
        description="The teacher, subject and divisions come from the class."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" type="submit" form="add-slot" loading={busy} disabled={!form.sectionId}>Add slot</Button>
          </>
        }
      >
        <form id="add-slot" className="grid sm:grid-cols-2 gap-4 pt-1" onSubmit={save}>
          <div className="sm:col-span-2">
            <SelectField
              id="slot-class"
              label="Class"
              value={form.sectionId}
              onChange={(v) => setForm({ ...form, sectionId: v, periods: String(meta.sections.find((s) => s.id === v)?.defaultPeriods ?? 1) })}
              options={classes.map((s) => ({ value: s.id, label: sectionLabel(s.id) }))}
              helperText={`Teacher: ${meta.sections.find((s) => s.id === form.sectionId)?.facultyName ?? '—'}`}
            />
          </div>
          <SelectField id="slot-day" label="Day" value={form.day} onChange={(v) => setForm({ ...form, day: v })} options={TEACHING_DAYS.map((d, i) => ({ value: String(i + 1), label: d }))} />
          <SelectField id="slot-period" label="Starts at" value={form.period} onChange={(v) => setForm({ ...form, period: v })} options={periodOptions} />
          <SelectField
            id="slot-periods"
            label="Length"
            value={form.periods}
            onChange={(v) => setForm({ ...form, periods: v })}
            options={[{ value: '1', label: '1 period' }, { value: '2', label: '2 periods' }, { value: '3', label: '3 periods' }]}
          />
          <TextField id="slot-room" label="Room (optional)" value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} placeholder="A-101" slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: 20 } }} />
          {error && <p className="sm:col-span-2 text-sm text-rose-600" role="alert">{error}</p>}
        </form>
      </Modal>
    </>
  );
}
