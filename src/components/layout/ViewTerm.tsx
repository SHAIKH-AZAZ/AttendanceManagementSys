'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import type { Trimester } from '@/types';
import { Button, Card, EmptyState, Notice } from '@/components/ui';
import { History } from 'lucide-react';

/*
 * Which semester the portal shows. The choice lives in a session cookie the
 * server reads on every list and summary (and checks the user may see it); the
 * portal remounts on change so every tab refetches. Login and logout clear it.
 */
const COOKIE = 'amsys_view_term';

interface ViewTerm {
  terms: Trimester[];
  /** The finished semester being looked at, or null for the current one. */
  viewing: Trimester | null;
  choose: (termId: string | null) => void;
  /** Re-read the semester list (after a rollover). */
  refresh: () => void;
  /** Unsaved work somewhere in the portal: switching would remount and lose it. */
  dirty: boolean;
  setDirty: (key: string, on: boolean) => void;
}

const Ctx = createContext<ViewTerm>({ terms: [], viewing: null, choose: () => {}, refresh: () => {}, dirty: false, setDirty: () => {} });
export const useViewTerm = () => useContext(Ctx);

/** Report unsaved work (`key` names the editor) so the semester can't be switched under it. */
export function useBlockTermSwitch(key: string, on: boolean) {
  const { setDirty } = useViewTerm();
  useEffect(() => {
    setDirty(key, on);
    return () => setDirty(key, false);
  }, [key, on, setDirty]);
}

export function ViewTermProvider({ children }: { children: React.ReactNode }) {
  const [terms, setTerms] = useState<Trimester[]>([]);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [dirtyKeys, setDirtyKeys] = useState<ReadonlySet<string>>(new Set());
  const dirty = dirtyKeys.size > 0;

  const refresh = useCallback(() => {
    fetch('/api/terms')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setTerms(d.terms);
        setViewingId(d.viewing);
      });
  }, []);
  useEffect(refresh, [refresh]);

  // The cookie is shared by every browser tab: re-sync when this one comes back,
  // unless that would remount it over unsaved work.
  useEffect(() => {
    const onFocus = () => !dirty && refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [dirty, refresh]);

  const setDirty = useCallback((key: string, on: boolean) => {
    setDirtyKeys((prev) => {
      if (prev.has(key) === on) return prev;
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const choose = useCallback((termId: string | null) => {
    document.cookie = termId
      ? `${COOKIE}=${encodeURIComponent(termId)}; path=/; samesite=lax`
      : `${COOKIE}=; path=/; max-age=0; samesite=lax`;
    setViewingId(termId);
  }, []);

  const viewing = terms.find((t) => t.id === viewingId && t.status === 'COMPLETED') ?? null;
  return <Ctx.Provider value={{ terms, viewing, choose, refresh, dirty, setDirty }}>{children}</Ctx.Provider>;
}

/** Semester dropdown for the top bar; hidden until there is a past semester to pick. */
export function TermPicker() {
  const { terms, viewing, choose, dirty } = useViewTerm();
  const past = terms.filter((t) => t.status === 'COMPLETED');
  const current = terms.find((t) => t.status === 'ACTIVE');
  if (!past.length) return null;
  return (
    <TextField
      select
      size="small"
      disabled={dirty}
      title={dirty ? 'Save or submit your changes before switching semester' : undefined}
      value={viewing?.id ?? ''}
      onChange={(e) => choose(e.target.value || null)}
      sx={{ width: { xs: 150, sm: 210 }, mr: 1, '& .MuiSelect-select': { overflow: 'hidden', textOverflow: 'ellipsis' } }}
      slotProps={{
        htmlInput: { 'aria-label': 'Semester' },
        select: { displayEmpty: true, renderValue: () => (viewing ? viewing.name : current ? `${current.name} (current)` : 'Current semester') },
      }}
    >
      <MenuItem value="">{current ? `${current.name} (current)` : 'Current semester'}</MenuItem>
      {past.map((t) => (
        <MenuItem key={t.id} value={t.id}>
          {t.name} · {t.academicSession}
        </MenuItem>
      ))}
    </TextField>
  );
}

/**
 * Wraps the portal: keyed by the semester so every tab reloads on change, with a
 * banner while a finished semester is shown.
 */
export function ViewTermScope({ children }: { children: React.ReactNode }) {
  const { viewing, choose } = useViewTerm();
  return (
    <React.Fragment key={viewing?.id ?? 'current'}>
      {viewing && (
        <Notice tone="warn" className="mb-5 animate-enter">
          <span className="flex flex-wrap items-center gap-3">
            <span className="flex-1 min-w-[12rem]">
              You&apos;re viewing <strong>{viewing.name}</strong> ({viewing.academicSession}), a finished semester. Its records are read-only.
            </span>
            <Button size="sm" onClick={() => choose(null)}>Back to current semester</Button>
          </span>
        </Notice>
      )}
      {children}
    </React.Fragment>
  );
}

/**
 * A tab that only works on the current semester (it edits current classes):
 * while a past one is shown, a pointer back instead of the tab.
 */
export function CurrentOnly({ what, children }: { what: string; children: React.ReactNode }) {
  const { viewing, choose } = useViewTerm();
  if (!viewing) return <>{children}</>;
  return (
    <Card>
      <EmptyState
        icon={History}
        title={`${what} works on the current semester`}
        description={`${viewing.name} is finished and read-only.`}
        action={<Button variant="primary" onClick={() => choose(null)}>Back to current semester</Button>}
      />
    </Card>
  );
}
