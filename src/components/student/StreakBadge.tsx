import { Flame } from 'lucide-react';

/** Consecutive attended lectures, newest first. Only ABSENT breaks a streak (late/excused/leave count as attended). */
export function lectureStreak(history: { status: string }[]) {
  const attended = (h: { status: string }) => h.status !== 'ABSENT';
  const idx = history.findIndex((h) => !attended(h));
  const current = idx === -1 ? history.length : idx;
  let best = 0;
  let run = 0;
  for (const h of history) best = Math.max(best, (run = attended(h) ? run + 1 : 0));
  return { current, best };
}

export function StreakBadge({ current, best }: { current: number; best: number }) {
  const hot = current >= 3;
  const active = current > 0;

  return (
    <div
      className="flex items-start justify-between gap-3"
      aria-label={`${current} lecture attendance streak, best ${best}`}
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <span
          className={`grid size-11 shrink-0 place-items-center rounded-xl border ${
            hot
              ? 'border-amber-200 bg-amber-50 text-amber-600'
              : active
                ? 'border-emerald-200 bg-emerald-50 text-emerald-600'
                : 'border-slate-200 bg-slate-50 text-slate-400'
          }`}
          aria-hidden="true"
        >
          <Flame className="size-5" fill={hot ? 'currentColor' : 'none'} />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">Current streak</p>
          <div className="mt-0.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold leading-none tracking-tight text-slate-900 tabular-nums">
              {current}
            </span>
            <span className="text-sm font-medium text-slate-500">
              {current === 1 ? 'lecture' : 'lectures'} in a row
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500 text-pretty">
            {current === 0
              ? 'Attend your next lecture to start a streak.'
              : current >= best
                ? 'Personal best — keep it going.'
                : `Personal best is ${best} in a row.`}
          </p>
        </div>
      </div>

      {best > 0 && (
        <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-2xs font-semibold text-slate-600 tabular-nums">
          Best {best}
        </span>
      )}
    </div>
  );
}
