'use client';

import React, { useEffect, useState } from 'react';
import type { NoticeItem } from '@/types';
import { Button, Card, formatDate } from '@/components/ui';
import { Megaphone } from 'lucide-react';

/** Overview card with the notices addressed to the signed-in user. Shows nothing when there are none. */
export function NoticeBoard() {
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch('/api/notices')
      .then((r) => (r.ok ? r.json() : { notices: [] }))
      .then((d) => alive && setNotices(d.notices))
      .catch(() => {}); // the overview works without notices
    return () => {
      alive = false;
    };
  }, []);

  if (!notices.length) return null;
  return (
    <Card className="mb-5">
      <h2 className="flex items-center gap-2 text-base font-semibold text-slate-800">
        <Megaphone className="w-4 h-4 text-brand-700" aria-hidden /> Notices
      </h2>
      <ul className="mt-2 divide-y divide-slate-100">
        {(all ? notices : notices.slice(0, 3)).map((n) => (
          <li key={n.id} className="py-3">
            <h3 className="font-semibold text-slate-800 break-words">{n.title}</h3>
            <p className="mt-1 text-sm text-slate-700 whitespace-pre-line break-words">{n.body}</p>
            <p className="mt-1 text-xs text-slate-500">{n.createdByName} · {formatDate(n.createdAt.slice(0, 10))}</p>
          </li>
        ))}
      </ul>
      {notices.length > 3 && !all && <Button size="sm" variant="ghost" onClick={() => setAll(true)}>Show all {notices.length}</Button>}
    </Card>
  );
}
