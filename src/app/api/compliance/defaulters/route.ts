import { NextResponse } from 'next/server';
import { dbService } from '@/lib/db-service';
import { requireUser } from '@/lib/auth';
import { readableSection } from '@/lib/services/class-access';

export async function GET(request: Request) {
  const auth = await requireUser('FACULTY', 'HOD', 'ADMIN_STAFF');
  if (auth instanceof NextResponse) return auth;
  try {
    const { searchParams } = new URL(request.url);
    const sectionId = searchParams.get('sectionId');
    if (!sectionId) return NextResponse.json({ error: 'sectionId is required.' }, { status: 400 });
    const section = await readableSection(auth, sectionId);
    if (!section) return NextResponse.json({ error: 'Class not found.' }, { status: 404 });

    const stats = await dbService.getComplianceStats(section.courseId, sectionId);
    const defaulters = stats.filter((s) => s.isDefaulter);

    return NextResponse.json({
      totalStudents: stats.length,
      defaulterCount: defaulters.length,
      complianceRate:
        stats.length > 0
          ? Number((((stats.length - defaulters.length) / stats.length) * 100).toFixed(1))
          : 100,
      stats,
      defaulters,
    });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 500 }
    );
  }
}
