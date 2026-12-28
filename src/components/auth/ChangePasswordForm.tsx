'use client';

import React, { useState } from 'react';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';
import MuiCard from '@mui/material/Card';
import Box from '@mui/material/Box';
import { KeyRound, LogOut } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Button, Modal, CollegeMasthead } from '@/components/ui';

/** Current + new + confirm. On success the session user is refreshed (which clears a forced change). */
function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const { user, refreshUser } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const nextError = next && next.length < 8 ? 'Use at least 8 characters.' : null;
  const confirmError = confirm && confirm !== next ? 'Passwords don’t match.' : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not change your password.');
        return;
      }
      await refreshUser();
      onDone?.();
    } catch {
      setError('Could not reach the server. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      {error && <Alert severity="error">{error}</Alert>}
      {/* Lets password managers attach the new password to the right account. */}
      <input type="email" name="username" autoComplete="username" value={user?.email ?? ''} hidden readOnly />
      <TextField
        label="Current password"
        type="password"
        autoComplete="current-password"
        required
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
      />
      <TextField
        label="New password"
        type="password"
        autoComplete="new-password"
        required
        value={next}
        onChange={(e) => setNext(e.target.value)}
        error={!!nextError}
        helperText={nextError || 'At least 8 characters.'}
      />
      <TextField
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        required
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        error={!!confirmError}
        helperText={confirmError || ' '}
      />
      <Button
        variant="primary"
        type="submit"
        icon={KeyRound}
        loading={busy}
        disabled={!current || !next || !!nextError || next !== confirm}
      >
        Change password
      </Button>
    </form>
  );
}

/** Shown instead of the app while the account still has a temporary password. */
export function ForcePasswordChange({ onLogout }: { onLogout: () => void }) {
  const { user } = useAuth();
  return (
    <Box component="main" sx={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', p: { xs: 2, sm: 4 } }}>
      <MuiCard sx={{ width: '100%', maxWidth: 440, p: { xs: 2.5, sm: 4 } }}>
        <div className="mb-6 border-b border-slate-200 pb-4">
          <CollegeMasthead compact />
        </div>
        <h1 className="text-3xl font-medium tracking-[-0.02em]">Set a new password</h1>
        <p className="mt-1.5 mb-6 text-sm leading-relaxed text-slate-500">
          {user?.email} was given a temporary password. Choose your own before continuing.
        </p>
        <ChangePasswordForm />
        <div className="mt-4 flex justify-center">
          <Button variant="ghost" icon={LogOut} onClick={onLogout}>
            Sign out
          </Button>
        </div>
      </MuiCard>
    </Box>
  );
}

/** Voluntary change from the account menu. */
export function ChangePasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [done, setDone] = useState(false);
  const close = () => {
    setDone(false);
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      icon={KeyRound}
      title="Change password"
      description="Your other signed-in devices will be signed out."
      footer={done && <Button variant="primary" onClick={close}>Done</Button>}
    >
      {done ? (
        <Alert severity="success">Password changed.</Alert>
      ) : (
        // Mounted only while open, so typed passwords don't linger after closing.
        open && <ChangePasswordForm onDone={() => setDone(true)} />
      )}
    </Modal>
  );
}
