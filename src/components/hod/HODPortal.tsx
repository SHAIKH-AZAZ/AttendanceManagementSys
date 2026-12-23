'use client';

import Table from '@mui/material/Table';
import { CurrentOnly, useViewTerm } from '@/components/layout/ViewTerm';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { MarksReviewTab } from './MarksReviewTab';
import { CorrectionsReviewTab } from './CorrectionsReviewTab';
import { FacultyLeaveReviewTab } from './FacultyLeaveReviewTab';
import { SubmissionsTab } from './SubmissionsTab';
import { DetentionTab } from '@/components/reports/DetentionTab';
import { exportMarks } from '@/lib/marks-export';
import { NoticeBoard } from '@/components/notices/NoticeBoard';
import { NoticesTab } from '@/components/notices/NoticesTab';
import { ScheduleTab } from '@/components/schedule/ScheduleTab';
import { useMeta, type MetaSection } from '@/hooks/useMeta';
import type { PortalProps } from '@/lib/navigation';
import type { LeaveApplication, LectureSession, StudentComplianceStats } from '@/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LEAVE_TYPES,
  LeaveStatusBadge,
  Modal,
  Notice,
  useTabNotice,
  PageHeader,
  ProgressBar,
  SegmentedControl,
  StatCard,
  formatDate,
  SelectField,
} from '@/components/ui';
import { AlertTriangle, Award, BookOpen, Check, CheckCircle2, Download, FileClock, Inbox, Lock, Mail, Paperclip, X } from 'lucide-react';

type LeaveFilter = 'PENDING' | 'APPROVED' | 'REJECTED';

export const HODPortal: React.FC<PortalProps> = ({ activeTab, setActiveTab, onOpenUniversityReport }) => {
  const { user } = useAuth();
  const { meta, course, classLabel, groupLabel, reload } = useMeta();
  const [allocBusy, setAllocBusy] = useState<string | null>(null);

  const [leaves, setLeaves] = useState<LeaveApplication[]>([]);
  const [sessions, setSessions] = useState<LectureSession[]>([]);
  const [compliance, setCompliance] = useState<Record<string, StudentComplianceStats[]>>({});
  const { notice, setNotice } = useTabNotice(activeTab);
  const { viewing } = useViewTerm(); // a finished semester: no warnings, no reallocation

  const [leaveFilter, setLeaveFilter] = useState<LeaveFilter>('PENDING');
  const [review, setReview] = useState<{ leave: LeaveApplication; decision: 'APPROVED' | 'REJECTED' } | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const [classId, setClassId] = useState('');
  const [onlyBelow, setOnlyBelow] = useState(true);

  const deptSections = useMemo<MetaSection[]>(
    () => (meta?.sections ?? []).filter((s) => s.departmentId === user?.departmentId),
    [meta, user?.departmentId]
  );
  const department = meta?.departments.find((d) => d.id === user?.departmentId);

  useEffect(() => {
    if (!classId && deptSections[0]) setClassId(deptSections[0].id);
  }, [deptSections, classId]);

  const loadLeaves = useCallback(async () => {
    const res = await fetch('/api/leaves');
    if (res.ok) setLeaves((await res.json()).leaves ?? []);
  }, []);

  useEffect(() => {
    loadLeaves();
    fetch('/api/sessions')
      .then((r) => (r.ok ? r.json() : { sessions: [] }))
      .then((j) => setSessions(j.sessions ?? []));
  }, [loadLeaves]);

  useEffect(() => {
    if (!deptSections.length) return;
    Promise.all(
      deptSections.map(async (s) => {
        const res = await fetch(`/api/compliance/defaulters?courseId=${s.courseId}&sectionId=${s.id}`);
        return [s.id, res.ok ? (await res.json()).stats ?? [] : []] as const;
      })
    ).then((entries) => setCompliance(Object.fromEntries(entries)));
  }, [deptSections]);

  const classStats = (s: MetaSection) => {
    const list = sessions.filter((x) => x.sectionId === s.id);
    const lockedList = list.filter((x) => x.isLocked);
    // Weighted by periods, so a 2-period lab counts twice.
    const periods = lockedList.reduce((n, x) => n + (x.periods ?? 1), 0);
    const avg = periods
      ? Math.round(
          (lockedList.reduce(
            (sum, x) => sum + (x.summary.totalStudents ? x.summary.presentCount / x.summary.totalStudents : 0) * (x.periods ?? 1),
            0
          ) /
            periods) *
            100
        )
      : null;
    return {
      locked: lockedList.length,
      periods,
      drafts: list.length - lockedList.length,
      avg,
      below: (compliance[s.id] ?? []).filter((x) => x.isDefaulter).length,
    };
  };

  const openReview = (leave: LeaveApplication, decision: 'APPROVED' | 'REJECTED') => {
    setComment('');
    setReview({ leave, decision });
  };

  const submitReview = async () => {
    if (!review) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/leaves/${review.leave.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: review.decision, reviewComments: comment.trim() || undefined }),
      });
      const data = await res.json();
      setReview(null);
      if (res.ok) {
        setNotice({
          tone: 'success',
          text:
            review.decision === 'APPROVED'
              ? `Approved. ${review.leave.studentName}'s absences in that period are now excused (${data.updatedSessionCount ?? 0} ${data.updatedSessionCount === 1 ? 'lecture' : 'lectures'}).`
              : `Rejected. ${review.leave.studentName} will see your comment.`,
        });
        loadLeaves();
      } else setNotice({ tone: 'error', text: data.error || 'Could not save the decision.' });
    } finally {
      setBusy(false);
    }
  };

  const sendWarning = async (stu: StudentComplianceStats) => {
    const res = await fetch('/api/compliance/alert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sectionId: classId,
        studentId: stu.studentId,
      }),
    });
    const data = await res.json();
    setNotice(
      res.ok
        ? { tone: 'success', text: `Warning sent to ${stu.fullName} as an in-app notification.` }
        : { tone: 'error', text: data.error || 'Could not send the warning.' }
    );
  };

  if (!meta) return <Card><p className="text-sm text-slate-500">Loading department…</p></Card>;

  const pending = leaves.filter((l) => l.status === 'PENDING');
  const belowTotal = deptSections.reduce((n, s) => n + classStats(s).below, 0);
  const draftTotal = deptSections.reduce((n, s) => n + classStats(s).drafts, 0);

  return (
    <div>
      {notice && (
        <Notice tone={notice.tone} onDismiss={() => setNotice(null)} className="mb-5">
          {notice.text}
        </Notice>
      )}

      {/* ------------------------------------------------------------ Overview */}
      {activeTab === 'hod-overview' && (
        <>
          <PageHeader title={department?.name ?? 'Department'} description={`Head of department: ${user?.fullName}`} />
          <NoticeBoard />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Classes" value={deptSections.length} icon={BookOpen} />
            <StatCard
              label="Lectures locked"
              value={sessions.filter((s) => s.isLocked && deptSections.some((d) => d.id === s.sectionId)).length}
              icon={Lock}
            />
            <StatCard
              label="Leave to review"
              value={pending.length}
              icon={Inbox}
              tone={pending.length ? 'warn' : 'neutral'}
              hint={pending.length ? 'Waiting for your decision' : 'Nothing pending'}
              onClick={() => {
                setLeaveFilter('PENDING');
                setActiveTab('hod-leaves');
              }}
            />
            <StatCard
              label="Below 75%"
              value={belowTotal}
              icon={AlertTriangle}
              tone={belowTotal ? 'bad' : 'good'}
              hint="Across all classes"
              onClick={() => setActiveTab('hod-defaulters')}
            />
          </div>

          {(pending.length > 0 || draftTotal > 0) && (
            <Card className="mt-5">
              <h2 className="text-base font-semibold text-slate-800">Needs attention</h2>
              <ul className="mt-3 divide-y divide-slate-100">
                {pending.length > 0 && (
                  <li className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm text-slate-700">
                      <strong>{pending.length}</strong> leave {pending.length === 1 ? 'request is' : 'requests are'} waiting for a decision.
                    </span>
                    <Button size="sm" variant="primary" onClick={() => { setLeaveFilter('PENDING'); setActiveTab('hod-leaves'); }}>
                      Review
                    </Button>
                  </li>
                )}
                {draftTotal > 0 && (
                  <li className="py-3 text-sm text-slate-700">
                    <strong>{draftTotal}</strong> lecture {draftTotal === 1 ? 'draft has' : 'drafts have'} not been submitted by faculty yet, so
                    they don&apos;t count towards attendance.
                  </li>
                )}
              </ul>
            </Card>
          )}

          <h2 className="mt-8 mb-3 text-base font-semibold text-slate-800">Classes</h2>
          <Card padded={false}>
            {deptSections.length === 0 ? (
              <EmptyState icon={BookOpen} title="No classes in this department" />
            ) : (
              <TableContainer>
                <Table size="small" sx={{ minWidth: 720 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Class</TableCell>
                      <TableCell>Faculty</TableCell>
                      <TableCell>Lectures</TableCell>
                      <TableCell>Average present</TableCell>
                      <TableCell>Below 75%</TableCell>
                      <TableCell />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {deptSections.map((s) => {
                      const st = classStats(s);
                      return (
                        <TableRow key={s.id}>
                          <TableCell>
                            <div className="font-semibold text-slate-800">{course(s.courseId)?.title}</div>
                            <div className="text-xs text-slate-500">{course(s.courseId)?.code} · {groupLabel(s.id)} · {s.studentCount} students</div>
                          </TableCell>
                          <TableCell className="text-slate-600">{s.facultyName}</TableCell>
                          <TableCell className="text-slate-600 whitespace-nowrap">
                            {st.locked} locked · {st.periods} periods{st.drafts > 0 && <Badge tone="warn" className="ml-2">{st.drafts} draft</Badge>}
                          </TableCell>
                          <TableCell className="text-slate-600">{st.avg === null ? '—' : `${st.avg}%`}</TableCell>
                          <TableCell className={`font-semibold ${st.below ? 'text-rose-600' : 'text-slate-500'}`}>{st.below}</TableCell>
                          <TableCell align="right">
                            <Button size="sm" variant="ghost" icon={Award} disabled={!st.locked} onClick={() => onOpenUniversityReport(s.courseId, s.id)}>
                              Report
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Card>
        </>
      )}

      {/* ------------------------------------------------------ Leave approvals */}
      {activeTab === 'hod-leaves' && (
        <>
          <PageHeader
            title="Leave approvals"
            description="Approving a request excuses the student's absences in that period."
            actions={
              <SegmentedControl
                label="Leave status"
                value={leaveFilter}
                onChange={setLeaveFilter}
                options={(['PENDING', 'APPROVED', 'REJECTED'] as const).map((v) => ({
                  value: v,
                  label: v === 'PENDING' ? 'Pending' : v === 'APPROVED' ? 'Approved' : 'Rejected',
                  count: leaves.filter((l) => l.status === v).length,
                }))}
              />
            }
          />
          {(() => {
            const list = leaves.filter((l) => l.status === leaveFilter).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            if (!list.length)
              return (
                <Card>
                  <EmptyState
                    icon={leaveFilter === 'PENDING' ? CheckCircle2 : Inbox}
                    title={leaveFilter === 'PENDING' ? 'All caught up' : 'Nothing here'}
                    description={leaveFilter === 'PENDING' ? 'There are no leave requests waiting for you.' : undefined}
                  />
                </Card>
              );
            return (
              <div className="space-y-3">
                {list.map((l) => (
                  <Card key={l.id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-slate-800">{l.studentName}</h3>
                          <span className="font-mono text-xs text-slate-500">{l.enrollmentNumber}</span>
                          <LeaveStatusBadge status={l.status} />
                        </div>
                        <p className="text-sm text-slate-500 mt-0.5">
                          {LEAVE_TYPES[l.leaveType].label} · {formatDate(l.startDate)}
                          {l.endDate !== l.startDate && <> to {formatDate(l.endDate)}</>} · applied {formatDate(l.createdAt)}
                        </p>
                      </div>
                      {l.status === 'PENDING' && (
                        <div className="flex gap-2">
                          <Button variant="danger" size="sm" icon={X} onClick={() => openReview(l, 'REJECTED')}>
                            Reject
                          </Button>
                          <Button variant="primary" size="sm" icon={Check} onClick={() => openReview(l, 'APPROVED')}>
                            Approve
                          </Button>
                        </div>
                      )}
                    </div>
                    <p className="mt-3 text-sm text-slate-700">{l.reason}</p>
                    {l.documentUrl?.startsWith('/api/files/') && (
                      <a href={l.documentUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline">
                        <Paperclip className="w-4 h-4" /> View proof
                      </a>
                    )}
                    {l.status !== 'PENDING' && l.reviewComments && (
                      <p className="mt-3 text-sm text-slate-500">
                        <span className="font-semibold text-slate-700">Your comment: </span>
                        {l.reviewComments}
                      </p>
                    )}
                  </Card>
                ))}
              </div>
            );
          })()}
        </>
      )}

      {/* ----------------------------------------------------------- Defaulters */}
      {activeTab === 'hod-defaulters' && (
        <>
          <PageHeader
            title="Defaulters"
            description="Students under 75% in locked lectures. Send a warning before exams so they can recover."
            actions={
              <SelectField
                ariaLabel="Class"
                value={classId}
                onChange={setClassId}
                minWidth={220}
                options={deptSections.map((s) => ({ value: s.id, label: classLabel(s.id) }))}
              />
            }
          />
          {(() => {
            const stats = compliance[classId] ?? [];
            if (!stats.length)
              return (
                <Card>
                  <EmptyState icon={FileClock} title="No locked lectures yet" description="Percentages appear once faculty submit lectures for this class." />
                </Card>
              );
            const rows = onlyBelow ? stats.filter((s) => s.isDefaulter) : stats;
            return (
              <Card padded={false}>
                <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
                  <span className="text-sm text-slate-600">
                    <strong className="text-rose-600">{stats.filter((s) => s.isDefaulter).length}</strong> of {stats.length} students below 75%
                  </span>
                  <FormControlLabel
                    control={<Checkbox size="small" checked={onlyBelow} onChange={(e) => setOnlyBelow(e.target.checked)} />}
                    label="Only below 75%"
                    slotProps={{ typography: { variant: 'body2', color: 'text.secondary' } }}
                    sx={{ mr: 0 }}
                  />
                </div>
                {rows.length === 0 ? (
                  <EmptyState icon={CheckCircle2} title="Everyone is above 75%" />
                ) : (
                  <TableContainer>
                    <Table size="small" sx={{ minWidth: 720 }}>
                      <TableHead>
                        <TableRow>
                          <TableCell>Student</TableCell>
                          <TableCell className="w-56">Attendance</TableCell>
                          <TableCell>To reach 75%</TableCell>
                          <TableCell />
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {rows.map((s) => (
                          <TableRow key={s.studentId}>
                            <TableCell>
                              <div className="font-semibold text-slate-800">{s.fullName}</div>
                              <div className="font-mono text-xs text-slate-500">{s.enrollmentNumber}</div>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-3">
                                <span className={`w-12 font-bold ${s.isDefaulter ? 'text-rose-600' : 'text-emerald-700'}`}>{s.percentage}%</span>
                                <div className="flex-1"><ProgressBar value={s.percentage} /></div>
                              </div>
                              <div className="text-xs text-slate-500 mt-1">{s.attendedPeriods} of {s.totalPeriods} periods</div>
                            </TableCell>
                            <TableCell className="text-slate-600">{s.isDefaulter ? `${s.neededFor75} periods in a row` : 'On track'}</TableCell>
                            <TableCell align="right">
                              {s.isDefaulter && !viewing && (
                                <Button size="sm" icon={Mail} onClick={() => sendWarning(s)}>
                                  Send warning
                                </Button>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}
              </Card>
            );
          })()}
        </>
      )}

      {activeTab === 'hod-marks' && <MarksReviewTab classLabel={classLabel} notify={setNotice} />}
      {activeTab === 'hod-corrections' && <CorrectionsReviewTab classLabel={classLabel} notify={setNotice} />}
      {/* Cover is planned against the current semester's classes. */}
      {activeTab === 'hod-faculty-leave' && (
        <CurrentOnly what="Teacher leave">
          <FacultyLeaveReviewTab classLabel={classLabel} notify={setNotice} />
        </CurrentOnly>
      )}
      {activeTab === 'hod-notices' && (
        <CurrentOnly what="Notices">
          <NoticesTab meta={meta} departmentId={user?.departmentId} notify={setNotice} />
        </CurrentOnly>
      )}
      {activeTab === 'hod-schedule' && <ScheduleTab description="Your department's weekly timetable, exams, holidays and college events." />}

      {/* ----------------------------------------------------------- Allocation */}
      {activeTab === 'hod-allocation' && (
        <CurrentOnly what="Subject allocation">        <>
          <PageHeader
            title="Subject allocation"
            description="Who teaches each class in your department. Changing it moves future lectures to the new teacher; past lectures keep their original teacher."
          />
          <Card padded={false}>
            {deptSections.length === 0 ? (
              <EmptyState icon={BookOpen} title="No classes yet" description="The admin office adds subjects and classes under Academic structure." />
            ) : (
              <TableContainer>
                <Table size="small" sx={{ minWidth: 760 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Subject</TableCell>
                      <TableCell>Class</TableCell>
                      <TableCell>Type</TableCell>
                      <TableCell align="center">Students</TableCell>
                      <TableCell sx={{ width: 260 }}>Teacher</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {deptSections.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>
                          <div className="font-mono text-xs text-slate-500">{course(s.courseId)?.code}</div>
                          <div className="font-semibold text-slate-800">{course(s.courseId)?.title}</div>
                        </TableCell>
                        <TableCell className="text-slate-600">
                          {s.name}
                          {(s.divisions?.length || s.batch) && (
                            <div className="text-xs text-slate-500">{[s.divisions?.join(' + '), s.batch].filter(Boolean).join(' · ')}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-slate-600 whitespace-nowrap">
                          {s.kind === 'LAB' ? `Lab · ${s.defaultPeriods ?? 2} periods` : 'Theory'}
                        </TableCell>
                        <TableCell align="center" className="text-slate-600">{s.studentCount}</TableCell>
                        <TableCell>
                          <SelectField
                            ariaLabel={`Teacher for ${s.name}`}
                            value={s.facultyId}
                            fullWidth
                            onChange={async (facultyId) => {
                              setAllocBusy(s.id);
                              try {
                                const res = await fetch(`/api/sections/${s.id}/faculty`, {
                                  method: 'PUT',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ facultyId }),
                                });
                                const data = await res.json();
                                setNotice(
                                  res.ok
                                    ? { tone: 'success', text: `${s.name} is now taught by ${meta.faculty.find((f) => f.id === facultyId)?.fullName}.` }
                                    : { tone: 'error', text: data.error || 'Could not change the teacher.' }
                                );
                                reload();
                              } finally {
                                setAllocBusy(null);
                              }
                            }}
                            options={meta.faculty
                              .filter((f) => f.departmentId === user?.departmentId)
                              .map((f) => ({ value: f.id, label: f.role === 'HOD' ? `${f.fullName} (HOD)` : f.fullName }))}
                          />
                          {allocBusy === s.id && <div className="text-xs text-slate-500 mt-1">Saving…</div>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Card>
        </>
      </CurrentOnly>
      )}

      {/* -------------------------------------------------------------- Reports */}
      {activeTab === 'hod-submissions' && (
        <CurrentOnly what="The submissions list">
          <SubmissionsTab sections={deptSections} classLabel={classLabel} />
        </CurrentOnly>
      )}
      {activeTab === 'hod-detention' && <DetentionTab notify={setNotice} />}

      {activeTab === 'hod-reports' && (
        <>
          <PageHeader title="Reports" description="Examination-board eligibility reports, one per class. Only locked lectures are counted." />
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {deptSections.map((s) => {
              const st = classStats(s);
              return (
                <Card key={s.id} className="flex flex-col">
                  <Badge tone="accent" className="self-start">{course(s.courseId)?.code}</Badge>
                  <h3 className="mt-2 font-semibold text-slate-800">{course(s.courseId)?.title}</h3>
                  <p className="text-sm text-slate-500">{s.name} · {s.facultyName}</p>
                  <p className="mt-3 text-xs text-slate-500">{st.locked} locked lectures ({st.periods} periods) · {s.studentCount} students</p>
                  <Button className="mt-4" icon={Award} disabled={!st.locked} onClick={() => onOpenUniversityReport(s.courseId, s.id)}>
                    {st.locked ? 'Open report' : 'No lectures yet'}
                  </Button>
                  <Button
                    className="mt-2"
                    variant="ghost"
                    icon={Download}
                    onClick={async () => {
                      const problem = await exportMarks(s.id, classLabel(s.id));
                      if (problem) setNotice({ tone: 'info', text: problem });
                    }}
                  >
                    Marks CSV
                  </Button>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {/* Review decision */}
      <Modal
        open={review !== null}
        onClose={() => setReview(null)}
        icon={review?.decision === 'APPROVED' ? Check : X}
        title={review?.decision === 'APPROVED' ? 'Approve leave' : 'Reject leave'}
        description={
          review &&
          `${review.leave.studentName} · ${LEAVE_TYPES[review.leave.leaveType].label} · ${formatDate(review.leave.startDate)}${
            review.leave.endDate !== review.leave.startDate ? ` to ${formatDate(review.leave.endDate)}` : ''
          }`
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setReview(null)}>
              Cancel
            </Button>
            <Button
              variant={review?.decision === 'APPROVED' ? 'primary' : 'danger'}
              loading={busy}
              disabled={review?.decision === 'REJECTED' && !comment.trim()}
              onClick={submitReview}
            >
              {review?.decision === 'APPROVED' ? 'Approve' : 'Reject'}
            </Button>
          </>
        }
      >
        {review?.decision === 'APPROVED' && (
          <Notice tone="info" className="mb-4">
            Absences between {review && formatDate(review.leave.startDate)} and {review && formatDate(review.leave.endDate)} will be marked excused.
          </Notice>
        )}
        <TextField
          id="review-comment"
          label={review?.decision === 'REJECTED' ? 'Reason for rejecting' : 'Comment (optional)'}
          required={review?.decision === 'REJECTED'}
          helperText="The student sees this."
          multiline
          minRows={3}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          slotProps={{ htmlInput: { maxLength: 300 } }}
          sx={{ mt: review?.decision === 'APPROVED' ? 0 : 1 }}
        />
      </Modal>
    </div>
  );
};
