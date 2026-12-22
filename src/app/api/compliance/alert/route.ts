import { NextResponse } from 'next/server';
import { dbService } from '@/lib/db-service';
import { requireUser } from '@/lib/auth';
import { SectionModel } from '@/models';
import { notify } from '@/lib/services/notifications';
import { connectToDatabase } from '@/lib/mongodb';

/**
 * Warn a student who is below the attendance requirement in one class, as an
 * in-app notification: { sectionId, studentId }. The figures come from the
 * database, never from the request.
 */
export async function POST(request: Request) {
  const auth = await requireUser('FACULTY', 'HOD');
  if (auth instanceof NextResponse) return auth;
  try {
    const { sectionId, studentId } = await request.json();
    if (typeof sectionId !== 'string' || typeof studentId !== 'string') {
      return NextResponse.json({ error: 'sectionId and studentId are required.' }, { status: 400 });
    }
    await connectToDatabase();
    const section = await SectionModel.findById(sectionId, { enrolledStudents: 0 }).lean();
    const allowed = section && (auth.role === 'HOD' ? section.departmentId === auth.departmentId : section.facultyId === auth.id);
    if (!allowed) return NextResponse.json({ error: 'Class not found.' }, { status: 404 });

    const student = (await dbService.getComplianceStats(section.courseId, sectionId)).find((s) => s.studentId === studentId);
    if (!student) return NextResponse.json({ error: 'Student not found in this class.' }, { status: 404 });
    if (!student.isDefaulter) return NextResponse.json({ error: `${student.fullName} meets the attendance requirement.` }, { status: 400 });
    // Imported students may not have a login yet, so there is nobody to notify.
    if (!(await dbService.getUserById(studentId))) {
      return NextResponse.json({ error: `${student.fullName} has no login yet, so the warning can't be delivered.` }, { status: 409 });
    }

    await notify([studentId], {
      title: `Low attendance in ${student.courseCode}`,
      body: `Your attendance in ${student.courseTitle} (${section.name}) is ${student.percentage}%, below the required 75%. Attend the next ${student.neededFor75} periods in a row to recover.`,
      tab: 'student-overview',
    });
    await dbService.addSystemAudit({
      userId: auth.id,
      userName: auth.fullName,
      action: 'ATTENDANCE_WARNING_SENT',
      entityName: 'StudentCompliance',
      entityId: studentId,
      details: `In-app warning to ${student.fullName} (${student.enrollmentNumber}): ${student.percentage}% in ${student.courseCode}, ${section.name}`,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
