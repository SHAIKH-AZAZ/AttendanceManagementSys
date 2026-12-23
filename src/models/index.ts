import mongoose, { Schema, type Model } from 'mongoose';
import type {
  CalendarEvent,
  NoticeItem,
  ExamSlot,
  TimetableSlot,
  AppNotification,
  Assessment,
  Assignment,
  Submission,
  AttendanceAudit,
  AttendanceCorrection,
  Campus,
  Course,
  Department,
  DetentionList,
  FacultyLeave,
  Fee,
  FeePayment,
  LeaveApplication,
  LectureSession,
  Section,
  StudentResult,
  SystemAuditLog,
  Trimester,
  User,
} from '@/types';

/** Stored shape of an app type: `id` lives in `_id`. */
export type Doc<T extends { id: string }> = Omit<T, 'id'> & { _id: string };

/*
 * MongoDB schemas. Every document uses a readable string `_id` (e.g.
 * "sec-ds-a", "user-faculty-1") that the app exposes as `id`, so API shapes,
 * URLs and seed data stay identical to the types in src/types.
 * Indexes enforce the rules the API relies on (see comments).
 */

const opts = { versionKey: false as const };
const str = { type: String, required: true };

const CampusSchema = new Schema(
  { _id: str, code: str, name: str, address: { type: String, default: '' }, isActive: { type: Boolean, default: true } },
  opts
);

const DepartmentSchema = new Schema(
  { _id: str, campusId: str, code: str, name: str, hodUserId: String, isActive: { type: Boolean, default: true } },
  opts
);

const TrimesterSchema = new Schema(
  { _id: str, academicSession: str, name: str, status: str, startDate: str, endDate: str, resultsDeclaredAt: String, resultsDeclaredByName: String },
  opts
);
// Exactly one semester runs at a time; rollover swaps it in one transaction.
TrimesterSchema.index({ status: 1 }, { unique: true, partialFilterExpression: { status: 'ACTIVE' }, name: 'one_active_term' });

const CourseSchema = new Schema(
  { _id: str, campusId: str, departmentId: str, code: str, title: str, credits: { type: Number, default: 0 } },
  opts
);

const EnrolledStudentSchema = new Schema(
  { studentId: str, enrollmentNumber: str, fullName: str, email: { type: String, default: '' } },
  { _id: false }
);

const SectionSchema = new Schema(
  {
    _id: str,
    campusId: str,
    departmentId: str,
    trimesterId: str,
    courseId: str,
    name: str,
    facultyId: { ...str, index: true },
    kind: { type: String, enum: ['THEORY', 'LAB'], default: 'THEORY' },
    defaultPeriods: { type: Number, default: 1 },
    divisions: { type: [String], default: [] },
    batch: String,
    enrolledStudents: { type: [EnrolledStudentSchema], default: [] },
  },
  opts
);

const UserSchema = new Schema(
  {
    _id: str,
    ssoId: str,
    // Unique, stored lower-case by the service.
    email: { ...str, unique: true },
    fullName: str,
    role: { type: String, enum: ['STUDENT', 'FACULTY', 'HOD', 'ADMIN_STAFF'], required: true },
    campusId: str,
    departmentId: String,
    isActive: { type: Boolean, default: true },
    password: String, // scrypt "salt:hash", never plaintext
    mustChangePassword: Boolean, // set when someone else knows the password (import, admin create/reset)
    passwordChangedAt: String, // sessions issued before this are rejected
    createdAt: String,
    studentProfile: {
      type: new Schema({ enrollmentNumber: str, academicYear: str, enrolledSections: [String] }, { _id: false }),
      default: undefined,
    },
    facultyProfile: {
      type: new Schema(
        {
          employeeCode: str,
          designation: str,
          assignedCourses: [new Schema({ courseId: str, sectionId: str }, { _id: false })],
        },
        { _id: false }
      ),
      default: undefined,
    },
  },
  opts
);

const AttendanceRecordSchema = new Schema(
  {
    studentId: str,
    enrollmentNumber: str,
    studentName: str,
    status: { type: String, enum: ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'MEDICAL_LEAVE', 'ON_DUTY'], required: true },
    remarks: String,
    markedAt: str,
  },
  { _id: false }
);

const LectureSessionSchema = new Schema(
  {
    _id: str,
    campusId: str,
    departmentId: str,
    trimesterId: str,
    courseId: str,
    sectionId: str,
    facultyId: str,
    substituteId: String,
    substituteName: String,
    lectureDate: str, // YYYY-MM-DD
    sessionNumber: { type: Number, required: true },
    sessionTitle: str,
    periods: { type: Number, default: 1, min: 1, max: 3 },
    isLocked: { type: Boolean, default: false },
    submittedAt: String,
    submittedBy: String,
    records: { type: [AttendanceRecordSchema], default: [] },
    summary: {
      totalStudents: Number,
      presentCount: Number,
      absentCount: Number,
      lateCount: Number,
      excusedCount: Number,
      medicalLeaveCount: Number,
      onDutyCount: Number,
    },
  },
  opts
);
// Lecture numbers are unique within a class.
LectureSessionSchema.index({ sectionId: 1, sessionNumber: 1 }, { unique: true });
// At most one open (unlocked) draft per class, even under concurrent requests.
LectureSessionSchema.index({ sectionId: 1 }, { unique: true, partialFilterExpression: { isLocked: false }, name: 'one_draft_per_class' });
LectureSessionSchema.index({ facultyId: 1, lectureDate: -1 });
LectureSessionSchema.index({ 'records.studentId': 1, isLocked: 1 });
LectureSessionSchema.index({ substituteId: 1 }, { sparse: true });

const FacultyLeaveSchema = new Schema(
  {
    _id: str,
    facultyId: str,
    facultyName: str,
    campusId: str,
    departmentId: str,
    startDate: str, // YYYY-MM-DD
    endDate: str,
    reason: str,
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'], default: 'PENDING' },
    cover: { type: [new Schema({ sectionId: str, substituteId: String, substituteName: String }, { _id: false })], default: [] },
    reviewedBy: String,
    reviewedByName: String,
    reviewComments: String,
    reviewedAt: String,
    createdAt: str,
  },
  opts
);
FacultyLeaveSchema.index({ facultyId: 1, status: 1 });
FacultyLeaveSchema.index({ departmentId: 1, status: 1 });
FacultyLeaveSchema.index({ 'cover.substituteId': 1, status: 1 });

const LeaveApplicationSchema = new Schema(
  {
    _id: str,
    studentId: { ...str, index: true },
    studentName: str,
    enrollmentNumber: str,
    campusId: str,
    departmentId: str,
    leaveType: { type: String, enum: ['CASUAL', 'MEDICAL', 'ON_DUTY', 'BEREAVEMENT'], required: true },
    startDate: str,
    endDate: str,
    reason: str,
    documentUrl: String,
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'], default: 'PENDING' },
    reviewedBy: String,
    reviewComments: String,
    reviewedAt: String,
    createdAt: str,
  },
  opts
);
LeaveApplicationSchema.index({ departmentId: 1, status: 1 });

const AttendanceAuditSchema = new Schema(
  {
    _id: str,
    sessionId: str,
    studentId: str,
    studentName: str,
    previousStatus: str,
    newStatus: str,
    reason: str,
    changedBy: str,
    changedByName: str,
    approvedBy: String, // HOD who approved a correction
    createdAt: str,
  },
  opts
);

const AttendanceCorrectionSchema = new Schema(
  {
    _id: str,
    sessionId: str,
    sectionId: str,
    courseId: str,
    departmentId: str,
    lectureDate: str,
    sessionNumber: Number,
    facultyId: str,
    facultyName: str,
    changes: [new Schema({ studentId: str, studentName: str, from: str, to: str }, { _id: false })],
    reason: str,
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'], default: 'PENDING' },
    reviewedBy: String,
    reviewedByName: String,
    reviewComments: String,
    reviewedAt: String,
    createdAt: str,
  },
  opts
);
// At most one open request per lecture, so two approvals can't race on the same records.
AttendanceCorrectionSchema.index({ sessionId: 1 }, { unique: true, partialFilterExpression: { status: 'PENDING' }, name: 'one_pending_per_lecture' });
AttendanceCorrectionSchema.index({ departmentId: 1, status: 1 });
AttendanceCorrectionSchema.index({ facultyId: 1 });

// Append-only: the service never updates or deletes these.
const SystemAuditLogSchema = new Schema(
  {
    _id: str,
    userId: str,
    userName: str,
    action: str,
    entityName: str,
    entityId: str,
    details: str,
    ipAddress: String,
    timestamp: { ...str, index: true },
  },
  opts
);

const NotificationSchema = new Schema(
  { _id: str, userId: str, title: str, body: str, tab: String, createdAt: str, readAt: String },
  opts
);
NotificationSchema.index({ userId: 1, createdAt: -1 });

const MarkEntrySchema = new Schema(
  {
    studentId: str,
    enrollmentNumber: str,
    studentName: str,
    marks: { type: Number, default: null },
    absent: { type: Boolean, default: false },
    remark: String,
  },
  { _id: false }
);

const AssessmentSchema = new Schema(
  {
    _id: str,
    sectionId: { ...str, index: true },
    courseId: str,
    departmentId: str,
    title: str,
    component: str,
    date: str,
    maxMarks: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ['DRAFT', 'SUBMITTED', 'PUBLISHED'], default: 'DRAFT' },
    createdBy: str,
    createdAt: str,
    submittedAt: String,
    reviewedBy: String,
    reviewComment: String,
    publishedAt: String,
    entries: { type: [MarkEntrySchema], default: [] },
  },
  opts
);
AssessmentSchema.index({ departmentId: 1, status: 1 });
AssessmentSchema.index({ 'entries.studentId': 1, status: 1 });

const AssignmentSchema = new Schema(
  {
    _id: str,
    sectionId: { ...str, index: true },
    courseId: str,
    departmentId: str,
    title: str,
    instructions: { type: String, default: '' },
    dueAt: str,
    maxMarks: { type: Number, default: null },
    allowLate: { type: Boolean, default: true },
    attachments: { type: [String], default: [] },
    publishedBy: str,
    publishedAt: str,
  },
  opts
);
AssignmentSchema.index({ attachments: 1 });

const SubmissionSchema = new Schema(
  {
    _id: str,
    assignmentId: str,
    studentId: str,
    studentName: str,
    enrollmentNumber: str,
    text: String,
    files: { type: [String], default: [] },
    submittedAt: str,
    isLate: { type: Boolean, default: false },
    marks: { type: Number, default: null },
    feedback: String,
    gradedBy: String,
    gradedAt: String,
  },
  opts
);
// One submission per student per assignment (resubmitting replaces it).
SubmissionSchema.index({ assignmentId: 1, studentId: 1 }, { unique: true });
SubmissionSchema.index({ files: 1 });

const ExamSlotSchema = new Schema(
  {
    _id: str,
    courseId: str,
    divisions: { type: [String], default: [] },
    examType: str,
    date: str,
    start: str,
    end: str,
    room: { type: String, default: '' },
    note: String,
    createdBy: str,
    createdAt: str,
  },
  opts
);
ExamSlotSchema.index({ date: 1 });

const TimetableSlotSchema = new Schema(
  {
    _id: str,
    sectionId: str,
    day: { type: Number, required: true },
    period: { type: Number, required: true },
    periods: { type: Number, default: 1 },
    room: { type: String, default: '' },
    createdBy: str,
    createdAt: str,
  },
  opts
);
TimetableSlotSchema.index({ day: 1 });
TimetableSlotSchema.index({ sectionId: 1 });

const CalendarEventSchema = new Schema(
  {
    _id: str,
    title: str,
    kind: { type: String, enum: ['HOLIDAY', 'EVENT', 'DEADLINE'], required: true },
    date: str,
    endDate: String,
    audience: { type: String, enum: ['ALL', 'STUDENTS', 'STAFF'], default: 'ALL' },
    note: String,
    createdBy: str,
    createdAt: str,
  },
  opts
);
CalendarEventSchema.index({ date: 1 });

const NoticeSchema = new Schema(
  {
    _id: str,
    title: str,
    body: str,
    audience: { type: String, enum: ['ALL', 'STUDENTS', 'STAFF'], required: true },
    departmentId: { type: String, default: null },
    division: { type: String, default: null },
    showUntil: str,
    createdBy: str,
    createdByName: str,
    createdAt: str,
  },
  opts
);
NoticeSchema.index({ departmentId: 1, showUntil: 1 });

const FeeSchema = new Schema(
  {
    _id: str,
    title: str,
    amount: { type: Number, required: true, min: 100 },
    departmentId: String,
    academicYear: String,
    dueDate: str,
    note: String,
    createdBy: str,
    createdAt: str,
  },
  opts
);

const FeePaymentSchema = new Schema(
  {
    _id: str,
    feeId: str,
    studentId: { ...str, index: true },
    status: { type: String, enum: ['CREATED', 'PAID', 'FAILED', 'DUPLICATE'], required: true },
    gateway: { type: String, enum: ['razorpay', 'cashfree', 'payu', 'paytm', 'stripe', 'paypal'], required: true },
    gatewayOrderId: str,
    gatewayPaymentId: String,
    method: String,
    amount: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    chargedAmount: Number,
    chargedCurrency: String,
    exchangeRate: Number,
    receiptNumber: String,
    paidAt: String,
    createdAt: str,
    feeTitle: str,
    academicYear: String,
    collegeName: str,
    departmentName: String,
    studentName: str,
    enrollmentNumber: str,
    studentEmail: { type: String, default: '' },
  },
  // Own collection: one document per payment attempt.
  { ...opts, collection: 'fee_payment_attempts' }
);
FeePaymentSchema.index({ gateway: 1, gatewayOrderId: 1 }, { unique: true });
// A fee can be PAID only once per student; a second success becomes DUPLICATE.
FeePaymentSchema.index({ feeId: 1, studentId: 1 }, { unique: true, partialFilterExpression: { status: 'PAID' } });
FeePaymentSchema.index({ feeId: 1, studentId: 1, status: 1, createdAt: -1 });
FeePaymentSchema.index({ receiptNumber: 1 }, { unique: true, partialFilterExpression: { receiptNumber: { $type: 'string' } } });

const DetentionListSchema = new Schema(
  {
    _id: str,
    departmentId: str,
    courseId: str,
    trimesterId: str,
    courseCode: str,
    courseTitle: str,
    termName: { type: String, default: '' },
    threshold: { type: Number, required: true },
    enrolled: { type: Number, required: true },
    students: {
      type: [
        new Schema(
          {
            studentId: str,
            enrollmentNumber: str,
            fullName: str,
            attendedPeriods: { type: Number, required: true },
            totalPeriods: { type: Number, required: true },
            percentage: { type: Number, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    finalisedBy: str,
    finalisedByName: str,
    finalisedAt: str,
  },
  opts
);
// One finalised list per subject and term in a department.
DetentionListSchema.index({ departmentId: 1, courseId: 1, trimesterId: 1 }, { unique: true });

function model<T>(name: string, schema: Schema): Model<T> {
  // Reuse compiled models across Next.js hot reloads.
  return (mongoose.models[name] as Model<T>) || (mongoose.model(name, schema) as unknown as Model<T>);
}

export const CampusModel = model<Doc<Campus>>('Campus', CampusSchema);
export const DepartmentModel = model<Doc<Department>>('Department', DepartmentSchema);
export const TrimesterModel = model<Doc<Trimester>>('Trimester', TrimesterSchema);
export const DetentionListModel = model<Doc<DetentionList>>('DetentionList', DetentionListSchema);
export const CourseModel = model<Doc<Course>>('Course', CourseSchema);
export const SectionModel = model<Doc<Section>>('Section', SectionSchema);
export const UserModel = model<Doc<User>>('User', UserSchema);
export const LectureSessionModel = model<Doc<LectureSession>>('LectureSession', LectureSessionSchema);
export const LeaveApplicationModel = model<Doc<LeaveApplication>>('LeaveApplication', LeaveApplicationSchema);
export const AttendanceAuditModel = model<Doc<AttendanceAudit>>('AttendanceAudit', AttendanceAuditSchema);
export const AttendanceCorrectionModel = model<Doc<AttendanceCorrection>>('AttendanceCorrection', AttendanceCorrectionSchema);
export const SystemAuditLogModel = model<Doc<SystemAuditLog>>('SystemAuditLog', SystemAuditLogSchema);
export const NotificationModel = model<Doc<AppNotification>>('Notification', NotificationSchema);
export const AssessmentModel = model<Doc<Assessment>>('Assessment', AssessmentSchema);
export const AssignmentModel = model<Doc<Assignment>>('Assignment', AssignmentSchema);
export const SubmissionModel = model<Doc<Submission>>('Submission', SubmissionSchema);
export const ExamSlotModel = model<Doc<ExamSlot>>('ExamSlot', ExamSlotSchema);
export const CalendarEventModel = model<Doc<CalendarEvent>>('CalendarEvent', CalendarEventSchema);
export const TimetableSlotModel = model<Doc<TimetableSlot>>('TimetableSlot', TimetableSlotSchema);
export const NoticeModel = model<Doc<NoticeItem>>('Notice', NoticeSchema);
export const FeeModel = model<Doc<Fee>>('Fee', FeeSchema);
export const FeePaymentModel = model<Doc<FeePayment>>('FeePaymentAttempt', FeePaymentSchema);
export const FacultyLeaveModel = model<Doc<FacultyLeave>>('FacultyLeave', FacultyLeaveSchema);

const ResultSubjectSchema = new Schema(
  {
    courseId: str,
    code: str,
    title: str,
    credits: { type: Number, required: true },
    obtained: { type: Number, required: true },
    max: { type: Number, required: true },
    percentage: { type: Number, default: null },
    grade: { type: String, default: null },
    points: { type: Number, default: null },
    detained: { type: Boolean, default: false },
  },
  { _id: false }
);
const StudentResultSchema = new Schema(
  {
    _id: str,
    trimesterId: str,
    termName: str,
    academicSession: str,
    termStartDate: str,
    studentId: str,
    studentName: str,
    enrollmentNumber: str,
    departmentId: str,
    subjects: { type: [ResultSubjectSchema], default: [] },
    credits: { type: Number, required: true },
    sgpa: { type: Number, default: null },
    declaredAt: str,
    declaredByName: str,
  },
  opts
);
// One declared result per student per semester.
StudentResultSchema.index({ trimesterId: 1, studentId: 1 }, { unique: true });
StudentResultSchema.index({ studentId: 1 });
export const StudentResultModel = model<Doc<StudentResult>>('StudentResult', StudentResultSchema);
