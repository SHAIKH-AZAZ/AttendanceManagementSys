'use client';

import React, { useCallback, useEffect, useState } from 'react';
import IconButton from '@mui/material/IconButton';
import type { TimetableEntry } from '@/types';
import { TEACHING_DAYS, periodLabel, slotTime } from '@/lib/rules';
import { Badge, Card, CardHeader } from '@/components/ui';
import { MapPin, Trash2 } from 'lucide-react';

export interface TimetableData {
  slots: TimetableEntry[];
  today: { date: string; day: number; holiday: string | null };
}

/** The signed-in user's weekly timetable from /api/timetable. `reload` after admin changes. */
export function useTimetable() {
  const [data, setData] = useState<TimetableData | null>(null);
  const reload = useCallback(async () => {
    const res = await fetch('/api/timetable');
    setData(res.ok ? await res.json() : { slots: [], today: { date: '', day: 0, holiday: null } });
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, reload };
}

/** Divisions and batch in short form: "5CEA", "5CEA + 5CEB", "5CEA · A1". */
export const groupOf = (e: TimetableEntry) => `${e.divisions.join(' + ')}${e.batch ? ` · ${e.batch}` : ''}`;

/** One slot: periods, subject, group, room, and teacher when it varies. */
export function SlotSummary({ entry, showTeacher }: { entry: TimetableEntry; showTeacher?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-bold text-slate-800">{slotTime(entry)}</span>
        <span className="text-2xs text-slate-500">{periodLabel(entry)}</span>
        <span className="font-mono text-2xs text-slate-500">{entry.courseCode}</span>
        {entry.kind === 'LAB' && <Badge tone="violet">Lab</Badge>}
      </div>
      <div className="mt-0.5 text-sm font-semibold text-slate-800 truncate" title={entry.courseTitle}>{entry.courseTitle}</div>
      <div className="text-xs text-slate-500 flex flex-wrap gap-x-2">
        <span>{groupOf(entry)}</span>
        {entry.room && (
          <span className="inline-flex items-center gap-0.5">
            <MapPin className="w-3 h-3" aria-hidden /> {entry.room}
          </span>
        )}
        {showTeacher && <span>{entry.facultyName}</span>}
      </div>
    </div>
  );
}

/**
 * Week view: one column per teaching day, slots listed by period. Parallel slots
 * (lab batches, or many divisions for an HOD) simply stack, so nothing overlaps.
 */
export function TimetableGrid({
  entries,
  todayDay,
  onRemove,
}: {
  entries: TimetableEntry[];
  todayDay?: number;
  onRemove?: (entry: TimetableEntry) => void;
}) {
  const showTeacher = new Set(entries.map((e) => e.facultyId)).size > 1;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      {TEACHING_DAYS.map((name, i) => {
        const day = i + 1;
        const list = entries.filter((e) => e.day === day).sort((a, b) => a.period - b.period || a.courseCode.localeCompare(b.courseCode));
        const isToday = day === todayDay;
        return (
          <section
            key={name}
            aria-label={name}
            className={`rounded-lg border p-3 ${isToday ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200 bg-slate-50/60'}`}
          >
            <h3 className="text-sm font-semibold text-slate-700 mb-2 flex items-center gap-2">
              {name}
              {isToday && <Badge tone="accent">Today</Badge>}
            </h3>
            {list.length === 0 ? (
              <p className="text-xs text-slate-400">No classes</p>
            ) : (
              <ul className="space-y-2">
                {list.map((e) => (
                  <li key={e.id} className="rounded-md bg-surface border border-slate-200 p-2 flex items-start gap-1">
                    <div className="flex-1 min-w-0">
                      <SlotSummary entry={e} showTeacher={showTeacher} />
                    </div>
                    {onRemove && (
                      <IconButton size="small" aria-label={`Remove ${e.courseCode} ${name} ${periodLabel(e)}`} onClick={() => onRemove(e)}>
                        <Trash2 size={14} />
                      </IconButton>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Read-only list of today's classes (student overview). Hidden until a timetable exists. */
export function TodayClasses({ onOpenTimetable }: { onOpenTimetable?: () => void }) {
  const { data } = useTimetable();
  if (!data?.slots.length) return null;
  const { day, holiday } = data.today;
  const slots = data.slots.filter((e) => e.day === day).sort((a, b) => a.period - b.period);
  return (
    <Card className="mb-6">
      <CardHeader
        className={slots.length && !holiday ? 'mb-3' : undefined}
        title="Today's classes"
        description={holiday ? `Holiday: ${holiday}. No classes today.` : slots.length ? undefined : 'No classes in your timetable today.'}
        actions={onOpenTimetable && (
          <button type="button" className="text-sm font-semibold text-brand-700 hover:underline" onClick={onOpenTimetable}>
            Weekly timetable
          </button>
        )}
      />
      {!holiday && slots.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {slots.map((e) => (
            <li key={e.id} className="rounded-md border border-slate-200 p-2.5">
              <SlotSummary entry={e} showTeacher />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
