'use client';

import React, { useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import MuiButton from '@mui/material/Button';
import Alert from '@mui/material/Alert';
import Card from '@mui/material/Card';
import Box from '@mui/material/Box';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import { CollegeSeal } from '@/components/ui';
import { COLLEGE } from '@/lib/college';
import {
  ArrowRight,
  BookOpen,
  Eye,
  EyeOff,
  GraduationCap,
  Lock,
  Mail,
  ShieldCheck,
  UserCog,
} from 'lucide-react';

const DEMO_ACCOUNTS = [
  { role: 'Faculty', name: 'Prof. Rajesh Sharma', email: 'rajesh.sharma@univ.edu', password: 'faculty123', icon: BookOpen },
  { role: 'Student', name: 'Devendra Joshi', email: 'devendra.joshi@univ.edu', password: 'student123', icon: GraduationCap },
  { role: 'HOD', name: 'Dr. Sunita Rao', email: 'sunita.rao@univ.edu', password: 'hod123', icon: ShieldCheck },
  { role: 'Admin staff', name: 'Arun Kulkarni', email: 'arun.kulkarni@univ.edu', password: 'admin123', icon: UserCog },
];

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setError((err as Error).message || 'Invalid credentials');
      setIsSubmitting(false);
    }
  };

  // Dev convenience: fills the form; login still goes through the real password check.
  const fillDemo = (demoEmail: string, demoPassword: string) => {
    setError(null);
    setEmail(demoEmail);
    setPassword(demoPassword);
  };

  return (
    <Box
      component="main"
      sx={{
        minHeight: '100dvh',
        maxWidth: 1180,
        mx: 'auto',
        px: { xs: 2.5, sm: 4 },
        py: { xs: 3, md: 6 },
        display: 'grid',
        columnGap: { md: 8, lg: 11 },
        rowGap: 3,
        alignContent: { xs: 'start', md: 'center' },
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 7fr) minmax(0, 5fr)' },
      }}
    >
      {/* College letterhead */}
      <Box component="header" sx={{ alignSelf: 'end', minWidth: 0 }}>
        <div className="flex items-center gap-3 border-b border-slate-200 pb-4">
          <CollegeSeal size={52} />
          <p className="min-w-0 text-sm leading-snug text-slate-600">
            Affiliated to
            <br />
            {COLLEGE.affiliation}
          </p>
        </div>
        <h1 className="mt-5 text-[clamp(2.125rem,1.2rem+3.9vw,4.25rem)] font-semibold leading-[0.98] tracking-[-0.028em] md:mt-8">
          {COLLEGE.name}, <em className="font-normal text-brand-600">{COLLEGE.place}</em>
        </h1>
      </Box>

      {/* Sign-in: second on phones, right-hand column from md up */}
      <Card sx={{ p: { xs: 2.5, sm: 4 }, gridColumn: { md: 2 }, gridRow: { md: '1 / span 2' }, alignSelf: 'center', minWidth: 0 }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <p className="text-sm text-slate-500">AttendEASE365</p>
          <h2 className="mt-1 text-3xl font-medium tracking-[-0.02em]">Sign in</h2>

          {error && (
            <Alert severity="error" sx={{ mt: 3 }}>
              {error}
            </Alert>
          )}

          <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit}>
            <TextField
              id="email"
              name="email"
              type="email"
              label="Email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@univ.edu"
              size="medium"
              slotProps={{
                inputLabel: { shrink: true },
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <Mail size={16} />
                    </InputAdornment>
                  ),
                },
              }}
            />
            <TextField
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              label="Password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              size="medium"
              slotProps={{
                inputLabel: { shrink: true },
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <Lock size={16} />
                    </InputAdornment>
                  ),
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        edge="end"
                        size="small"
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </IconButton>
                    </InputAdornment>
                  ),
                },
              }}
            />
            <MuiButton
              type="submit"
              variant="contained"
              size="large"
              fullWidth
              loading={isSubmitting}
              endIcon={<ArrowRight size={16} />}
              sx={{ minHeight: 44 }}
            >
              Sign in
            </MuiButton>
          </form>

          {/* Prod shows this only with NEXT_PUBLIC_DEMO_MODE=true; pair it with SEED_DEMO_DATA=true so the accounts exist. */}
          {(process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_DEMO_MODE === 'true') && (
            <div className="mt-8 pt-6 border-t border-slate-200">
              <h3 className="text-sm font-semibold text-slate-800">Demo accounts</h3>
              <p className="text-2xs text-slate-500 mt-0.5">
                Try any role. Click one to fill the form, then sign in.
                {process.env.NEXT_PUBLIC_DEMO_MODE === 'true' && " Read-only: changes aren't saved."}
              </p>
              <List disablePadding className="mt-3 border border-slate-200 bg-surface overflow-hidden">
                {DEMO_ACCOUNTS.map(({ role, name, email: e, password: p, icon: Icon }, idx) => (
                  <ListItemButton
                    key={e}
                    divider={idx < DEMO_ACCOUNTS.length - 1}
                    selected={email === e}
                    onClick={() => fillDemo(e, p)}
                    sx={{ gap: 1.5, py: 1.25, my: 0, borderRadius: 0 }}
                  >
                    <span className="w-8 h-8 shrink-0 rounded-lg bg-brand-100 text-brand-600 flex items-center justify-center">
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-800">{role}</span>
                      <span className="block text-2xs text-slate-500 truncate">
                        {name} · {e}
                      </span>
                    </span>
                    <ArrowRight className="w-4 h-4 text-slate-400" />
                  </ListItemButton>
                ))}
              </List>
            </div>
          )}
        </Box>
      </Card>

      {/* What the portal is, and where the college is */}
      <Box sx={{ alignSelf: 'start', minWidth: 0 }}>
        <p className="max-w-[34rem] text-lg leading-relaxed text-slate-600">
          The attendance and academic record of the college. Faculty lock each lecture, students see where they stand,
          and heads of department approve leave.
        </p>
        <dl className="mt-6 grid gap-x-8 gap-y-4 border-y border-slate-200 py-4 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-slate-500 [font-variant-caps:small-caps] tracking-wide">Campus</dt>
            <dd className="text-sm text-slate-800">{COLLEGE.address}</dd>
          </div>
          <div>
            <dt className="text-sm text-slate-500 [font-variant-caps:small-caps] tracking-wide">Attendance required</dt>
            <dd className="text-sm text-slate-800">75% in every subject</dd>
          </div>
        </dl>
      </Box>
    </Box>
  );
};
