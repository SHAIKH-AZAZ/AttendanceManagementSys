'use client';

import React from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  CircleX,
  FileClock,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { EmptyState } from '@/components/ui';
import { TOKENS } from '@/theme';
import { StreakBadge, lectureStreak } from './StreakBadge';

export interface OverviewCourse {
  courseId: string;
  code: string;
  title: string;
  total: number;
  attended: number;
  percentage: number;
  isDefaulter: boolean;
}

export interface OverviewHistoryItem {
  status: string;
  courseCode?: string;
  lectureDate?: string;
  sessionNumber?: number;
  periods?: number;
}

interface Props {
  totalPeriods: number;
  attended: number;
  presentCount: number;
  absentCount: number;
  lateCount?: number;
  excusedCount?: number;
  percentage: number;
  isCompliant: boolean;
  courses: OverviewCourse[];
  history: OverviewHistoryItem[];
  pendingLeaves: number;
  onViewMissed: () => void;
  onViewLeaves: () => void;
  onViewHistory?: () => void;
  onOpenCourse?: (courseId: string) => void;
  onApply: () => void;
}

/** Periods in a row needed to get back to 75%: (a + x) / (t + x) >= 0.75. */
export const neededFor75 = (attended: number, total: number) =>
  Math.max(0, Math.ceil((0.75 * total - attended) / 0.25));

/** Periods that can still be missed while staying at 75%: a / (t + x) >= 0.75. */
const canMiss = (attended: number, total: number) =>
  Math.max(0, Math.floor(attended / 0.75 - total));

const R = 64;
const C = 2 * Math.PI * R;
const MAX_PULSE_BARS = 14;

/** Precision radial gauge with a calm outer 75% threshold notch. */
function AttendanceRing({ value, ok }: { value: number; ok: boolean }) {
  const v = Math.max(0, Math.min(100, value));
  const tick = (75 / 100) * 2 * Math.PI;
  const cx = 80;
  const cy = 80;
  const x = (r: number) => cx + r * Math.sin(tick);
  const y = (r: number) => cy - r * Math.cos(tick);

  return (
    <div className="relative size-40 shrink-0 sm:size-44">
      <svg viewBox="0 0 160 160" className="size-full -rotate-90" aria-hidden="true">
        <circle cx={cx} cy={cy} r={R} fill="none" stroke="#E9EEF5" strokeWidth="10" />
        <circle
          cx={cx}
          cy={cy}
          r={R}
          fill="none"
          stroke={ok ? TOKENS.good : TOKENS.bad}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${(v / 100) * C} ${C}`}
        />
      </svg>
      {/* Crisp 75% marker with a subtle backing line so it cuts cleanly across the track */}
      <svg viewBox="0 0 160 160" className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
        <line
          x1={x(56)}
          y1={y(56)}
          x2={x(72)}
          y2={y(72)}
          stroke="#FFFFFF"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <line
          x1={x(56)}
          y1={y(56)}
          x2={x(72)}
          y2={y(72)}
          stroke={TOKENS.ink}
          strokeWidth="2.25"
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className={`text-3xl font-bold tracking-tight tabular-nums sm:text-[2.125rem] ${
            ok ? 'text-emerald-700' : 'text-rose-600'
          }`}
        >
          {v}%
        </span>
        <span className="mt-0.5 text-2xs font-medium text-slate-500">75% required</span>
      </div>
    </div>
  );
}

/** Linear course progress bar using compositor-only scaleX transform. */
function CourseProgress({ value, ok }: { value: number; ok: boolean }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="relative h-2 w-full rounded-full bg-slate-100">
      <progress value={v} max={100} aria-label={`${v}% attendance, 75% required`} className="sr-only">
        {v}%
      </progress>
      <div className="h-full w-full overflow-hidden rounded-full" aria-hidden="true">
        <div
          className={`h-full w-full origin-left rounded-full transition-transform duration-200 ease-out ${
            ok ? 'bg-emerald-600' : 'bg-rose-600'
          }`}
          style={{ transform: `scaleX(${v / 100})` }}
        />
      </div>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-1 left-3/4 h-4 w-0.5 -translate-x-1/2 rounded-full bg-slate-500/80 ring-2 ring-white"
      />
    </div>
  );
}

function statusVisual(status: string): { bar: string; label: string } {
  if (status === 'PRESENT') return { bar: 'bg-emerald-500', label: 'Present' };
  if (status === 'ABSENT') return { bar: 'bg-rose-500', label: 'Absent' };
  if (status === 'LATE') return { bar: 'bg-amber-500', label: 'Late' };
  if (status === 'MEDICAL_LEAVE') return { bar: 'bg-violet-500', label: 'Medical leave' };
  if (status === 'ON_DUTY') return { bar: 'bg-sky-500', label: 'On duty' };
  return { bar: 'bg-brand-500', label: 'Excused' };
}

function shortDate(date?: string) {
  if (!date) return '';
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

const SURFACE =
  'rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(42,53,71,0.04)]';

export function StudentOverview(p: Props) {
  const need = neededFor75(p.attended, p.totalPeriods);
  const streak = lectureStreak(p.history);
  const spare = canMiss(p.attended, p.totalPeriods);
  const courses = [...p.courses].sort((a, b) => a.percentage - b.percentage);

  // Oldest -> newest for a natural left-to-right timeline.
  const recent = p.history.slice(0, MAX_PULSE_BARS).reverse();
  const lateCount = p.lateCount ?? 0;
  const excusedCount = p.excusedCount ?? 0;
  const extraAttended = lateCount + excusedCount;

  const courseGridClass =
    courses.length === 1
      ? 'grid-cols-1'
      : courses.length === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3';

  return (
    <div className="space-y-5">
      {/* Row 1: Standing hero + Recent pulse bento */}
      {p.totalPeriods === 0 ? (
        <section className={`${SURFACE} p-6 sm:p-8`}>
          <EmptyState
            icon={BookOpen}
            title="No attendance yet"
            description="Your percentage, streak, and course breakdown appear here as soon as faculty submit your first lecture."
            action={
              <button
                type="button"
                onClick={p.onApply}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors duration-150 hover:bg-slate-50"
              >
                Apply for leave
              </button>
            }
          />
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Primary Standing Card */}
          <section
            aria-label="Attendance standing"
            className={`${SURFACE} flex flex-col justify-center p-6 sm:p-7 lg:col-span-8`}
          >
            <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center sm:gap-9">
              <AttendanceRing value={p.percentage} ok={p.isCompliant} />

              <div className="min-w-0 flex-1 text-center sm:text-left">
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                    p.isCompliant
                      ? 'border-emerald-200/80 bg-emerald-50 text-emerald-800'
                      : 'border-rose-200/80 bg-rose-50 text-rose-700'
                  }`}
                >
                  {p.isCompliant ? (
                    <ShieldCheck className="size-3.5" aria-hidden="true" />
                  ) : (
                    <TriangleAlert className="size-3.5" aria-hidden="true" />
                  )}
                  {p.isCompliant ? 'On track' : 'Below 75%'}
                </div>

                <h2 className="mt-3 text-xl font-bold tracking-tight text-slate-900 text-balance sm:text-[1.625rem] sm:leading-tight">
                  {p.isCompliant ? (
                    spare > 0 ? (
                      <>
                        You can miss {spare} more {spare === 1 ? 'period' : 'periods'}
                      </>
                    ) : (
                      <>Don&apos;t miss the next period</>
                    )
                  ) : (
                    <>
                      Attend the next {need} {need === 1 ? 'period' : 'periods'} in a row
                    </>
                  )}
                </h2>

                <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-500 text-pretty">
                  {p.isCompliant
                    ? `${p.attended} of ${p.totalPeriods} periods count as attended. ${
                        spare > 0
                          ? 'Dropping lower takes you under the 75% eligibility line.'
                          : 'One more absence takes you below 75%.'
                      }`
                    : `${p.attended} of ${p.totalPeriods} periods count as attended. If you missed class for a valid reason, submit leave with proof.`}
                </p>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
                  {p.absentCount > 0 ? (
                    <button
                      type="button"
                      onClick={p.onViewMissed}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 shadow-[0_1px_2px_rgba(42,53,71,0.04)] transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50"
                    >
                      See missed lectures
                      <ArrowRight className="size-4 text-slate-500" aria-hidden="true" />
                    </button>
                  ) : null}

                  {p.onViewHistory && (
                    <button
                      type="button"
                      onClick={p.onViewHistory}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900"
                    >
                      Full lecture history
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Companion Pulse Card: Streak + Recent lectures timeline */}
          <section
            aria-label="Attendance streak and recent lectures"
            className={`${SURFACE} flex flex-col justify-between p-6 lg:col-span-4`}
          >
            <StreakBadge {...streak} />

            <div className="mt-6 border-t border-slate-100 pt-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">Recent lectures</span>
                <span className="text-2xs text-slate-500 tabular-nums">
                  {recent.length === 1 ? 'Latest 1' : `Latest ${recent.length}`}
                </span>
              </div>

              {recent.length === 0 ? (
                <p className="mt-3 text-xs text-slate-400">No lecture records yet.</p>
              ) : (
                <>
                  <ul
                    className="mt-3 flex list-none items-end gap-1.5 p-0"
                    aria-label="Recent lecture attendance from oldest to newest"
                  >
                    {recent.map((item, idx) => {
                      const vis = statusVisual(item.status);
                      const isMissed = item.status === 'ABSENT';
                      const tooltip = [
                        item.courseCode,
                        item.sessionNumber ? `L${item.sessionNumber}` : null,
                        shortDate(item.lectureDate),
                        vis.label,
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <li
                          key={`${item.courseCode ?? 'lec'}-${item.sessionNumber ?? idx}-${idx}`}
                          title={tooltip}
                          aria-label={tooltip}
                          className={`max-w-7 flex-1 rounded-md transition-opacity duration-150 hover:opacity-80 ${
                            vis.bar
                          } ${isMissed ? 'h-6' : 'h-9'}`}
                        />
                      );
                    })}
                  </ul>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-2xs text-slate-500">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1">
                        <span className="size-2 rounded-full bg-emerald-500" aria-hidden="true" />
                        Present
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="size-2 rounded-full bg-rose-500" aria-hidden="true" />
                        Absent
                      </span>
                      {extraAttended > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <span className="size-2 rounded-full bg-amber-500" aria-hidden="true" />
                          Late / excused
                        </span>
                      )}
                    </div>
                    {p.onViewHistory && (
                      <button
                        type="button"
                        onClick={p.onViewHistory}
                        className="cursor-pointer font-semibold text-brand-700 hover:underline"
                      >
                        View all
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Row 2: Unified Key Metrics Strip */}
      <section aria-label="Attendance summary" className={`${SURFACE} overflow-hidden`}>
        <div className="grid grid-cols-2 lg:grid-cols-4">
          <div className="border-b border-r border-slate-100 p-5 sm:p-6 lg:border-b-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Periods held</span>
              <CalendarDays className="size-4 text-slate-400" aria-hidden="true" />
            </div>
            <p className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
              {p.totalPeriods}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {courses.length === 1
                ? 'Across 1 course'
                : courses.length > 1
                  ? `Across ${courses.length} courses`
                  : 'No classes yet'}
            </p>
          </div>

          <div className="border-b border-slate-100 p-5 sm:p-6 lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Periods present</span>
              <CircleCheck className="size-4 text-emerald-600" aria-hidden="true" />
            </div>
            <p className="mt-2.5 text-3xl font-bold tracking-tight text-emerald-700 tabular-nums">
              {p.presentCount}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {extraAttended > 0
                ? `+${extraAttended} late or excused`
                : p.totalPeriods > 0
                  ? `${p.percentage}% of held`
                  : 'Nothing recorded'}
            </p>
          </div>

          <button
            type="button"
            onClick={p.onViewMissed}
            className="group cursor-pointer border-r border-slate-100 p-5 text-left transition-colors duration-150 hover:bg-slate-50/80 sm:p-6"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Periods absent</span>
              <CircleX
                className={`size-4 ${p.absentCount ? 'text-rose-600' : 'text-slate-400'}`}
                aria-hidden="true"
              />
            </div>
            <p
              className={`mt-2.5 text-3xl font-bold tracking-tight tabular-nums ${
                p.absentCount ? 'text-rose-600' : 'text-slate-900'
              }`}
            >
              {p.absentCount}
            </p>
            <p className="mt-1 inline-flex items-center gap-0.5 text-xs font-medium text-slate-500 transition-colors duration-150 group-hover:text-slate-800">
              {p.absentCount ? 'View missed lectures' : 'No absences'}
              {p.absentCount > 0 && (
                <ChevronRight className="size-3.5" aria-hidden="true" />
              )}
            </p>
          </button>

          <button
            type="button"
            onClick={p.onViewLeaves}
            className="group cursor-pointer p-5 text-left transition-colors duration-150 hover:bg-slate-50/80 sm:p-6"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Leave requests</span>
              <FileClock
                className={`size-4 ${p.pendingLeaves ? 'text-amber-600' : 'text-slate-400'}`}
                aria-hidden="true"
              />
            </div>
            <p
              className={`mt-2.5 text-3xl font-bold tracking-tight tabular-nums ${
                p.pendingLeaves ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {p.pendingLeaves}
            </p>
            <p className="mt-1 inline-flex items-center gap-0.5 text-xs font-medium text-slate-500 transition-colors duration-150 group-hover:text-slate-800">
              {p.pendingLeaves ? 'Waiting for HOD' : 'None pending'}
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </p>
          </button>
        </div>
      </section>

      {/* Row 3: Adaptive Courses Section */}
      <section aria-labelledby="by-course-heading">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 id="by-course-heading" className="text-base font-semibold tracking-tight text-slate-900">
            By course
          </h2>
          <span className="text-xs text-slate-500">
            {courses.length > 1
              ? `${courses.length} courses · lowest first`
              : courses.length === 1
                ? '1 enrolled course'
                : null}
          </span>
        </div>

        {courses.length === 0 ? (
          <div className={`${SURFACE} p-6`}>
            <EmptyState
              icon={BookOpen}
              title="No courses with attendance yet"
              description="Once lectures are marked for your subjects, each course will appear here."
            />
          </div>
        ) : courses.length === 1 ? (
          /* Single-course horizontal layout avoids an awkward empty right void */
          (() => {
            const c = courses[0];
            const left = c.isDefaulter ? neededFor75(c.attended, c.total) : canMiss(c.attended, c.total);
            return (
              <button
                type="button"
                onClick={() => p.onOpenCourse?.(c.courseId)}
                className={`${SURFACE} group flex w-full cursor-pointer flex-col gap-5 p-5 text-left transition-colors duration-150 hover:border-slate-300 sm:flex-row sm:items-center sm:gap-8 sm:p-6`}
              >
                <div className="min-w-0 sm:w-[36%]">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md border border-brand-200 bg-brand-50 px-2 py-0.5 font-mono text-2xs font-semibold text-brand-700">
                      {c.code}
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        c.isDefaulter ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {c.isDefaulter
                        ? `Needs ${left} in a row`
                        : left > 0
                          ? `Can miss ${left} more`
                          : 'No room to miss'}
                    </span>
                  </div>
                  <h3 className="mt-2 truncate text-base font-semibold text-slate-900 sm:text-lg">
                    {c.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    {c.attended} of {c.total} periods attended
                  </p>
                </div>

                <div className="min-w-0 flex-1">
                  <CourseProgress value={c.percentage} ok={!c.isDefaulter} />
                  <div className="mt-2 flex items-center justify-between text-2xs text-slate-400 tabular-nums">
                    <span>0%</span>
                    <span className="font-medium text-slate-500">75% target</span>
                    <span>100%</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 sm:justify-end">
                  <span
                    className={`text-3xl font-bold tracking-tight tabular-nums ${
                      c.isDefaulter ? 'text-rose-600' : 'text-emerald-700'
                    }`}
                  >
                    {c.percentage}%
                  </span>
                  <span
                    className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-400 transition-colors duration-150 group-hover:border-slate-300 group-hover:bg-slate-50 group-hover:text-slate-700"
                    aria-hidden="true"
                  >
                    <ArrowUpRight className="size-4" />
                  </span>
                </div>
              </button>
            );
          })()
        ) : (
          <div className={`grid gap-4 ${courseGridClass}`}>
            {courses.map((c) => {
              const left = c.isDefaulter ? neededFor75(c.attended, c.total) : canMiss(c.attended, c.total);
              return (
                <button
                  key={c.courseId}
                  type="button"
                  onClick={() => p.onOpenCourse?.(c.courseId)}
                  className={`${SURFACE} group flex cursor-pointer flex-col p-5 text-left transition-colors duration-150 hover:border-slate-300`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="inline-block rounded-md border border-brand-200 bg-brand-50 px-2 py-0.5 font-mono text-2xs font-semibold text-brand-700">
                        {c.code}
                      </span>
                      <h3 className="mt-2 line-clamp-2 font-semibold leading-snug text-slate-900">
                        {c.title}
                      </h3>
                    </div>
                    <span
                      className={`shrink-0 text-2xl font-bold tracking-tight tabular-nums ${
                        c.isDefaulter ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {c.percentage}%
                    </span>
                  </div>

                  <div className="mt-5">
                    <CourseProgress value={c.percentage} ok={!c.isDefaulter} />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                    <span className="text-slate-500 tabular-nums">
                      {c.attended} of {c.total} periods
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 font-semibold ${
                        c.isDefaulter ? 'text-rose-600' : 'text-slate-600'
                      }`}
                    >
                      {c.isDefaulter
                        ? `Needs ${left} in a row`
                        : left > 0
                          ? `Can miss ${left} more`
                          : 'No room to miss'}
                      <ChevronRight
                        className="size-3.5 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
