import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  academicYears,
  notifications,
  systemSettings,
  teacherSubjectAssignments,
  teachers,
} from '../db/schema.ts';
import type { UserRole } from '../lib/auth.ts';

export async function writeAuditLog(params: {
  actorUserId: number | null;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  entityType: string;
  entityId: string | number;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string;
  ipAddress?: string;
}): Promise<void> {
  await db.insert(auditLogs).values({
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: params.action,
    entityType: params.entityType,
    entityId: String(params.entityId),
    previousValue:
      params.previousValue !== undefined
        ? JSON.stringify(params.previousValue)
        : null,
    newValue:
      params.newValue !== undefined ? JSON.stringify(params.newValue) : null,
    reason: params.reason ?? null,
    ipAddress: params.ipAddress ?? null,
  });
}

export async function createNotification(params: {
  userId: number;
  title: string;
  message: string;
  category: 'ATTENDANCE' | 'CORRECTION' | 'THRESHOLD_ALERT' | 'SYSTEM';
  relatedEntityType?: string;
  relatedEntityId?: number;
}): Promise<void> {
  await db.insert(notifications).values({
    userId: params.userId,
    title: params.title,
    message: params.message,
    category: params.category,
    relatedEntityType: params.relatedEntityType ?? null,
    relatedEntityId: params.relatedEntityId ?? null,
    isRead: false,
  });
}

export async function getSystemThresholdPercent(): Promise<number> {
  const [row] = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, 'default_min_attendance_percent'))
    .limit(1);
  const parsed = row ? Number(row.settingValue) : 75;
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 100 ? parsed : 75;
}

export async function getConfidenceThreshold(): Promise<number> {
  const [row] = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.settingKey, 'recognition_confidence_threshold'))
    .limit(1);
  const parsed = row ? Number(row.settingValue) : 0.68;
  return Number.isFinite(parsed) && parsed >= 0.3 && parsed <= 0.99 ? parsed : 0.68;
}

export async function getTeacherByUserId(userId: number) {
  const [teacher] = await db
    .select()
    .from(teachers)
    .where(eq(teachers.userId, userId))
    .limit(1);
  return teacher ?? null;
}

export async function isTeacherAssignedToClass(
  teacherId: number,
  subjectId: number,
  sectionId: number
): Promise<boolean> {
  const [currentYear] = await db
    .select({ id: academicYears.id })
    .from(academicYears)
    .where(eq(academicYears.isCurrent, true))
    .limit(1);
  if (!currentYear) return false;
  const [assignment] = await db
    .select()
    .from(teacherSubjectAssignments)
    .where(
      and(
        eq(teacherSubjectAssignments.teacherId, teacherId),
        eq(teacherSubjectAssignments.subjectId, subjectId),
        eq(teacherSubjectAssignments.sectionId, sectionId),
        eq(teacherSubjectAssignments.academicYearId, currentYear.id)
      )
    )
    .limit(1);
  return Boolean(assignment);
}

export async function isTeacherAssignedToSection(
  teacherId: number,
  sectionId: number
): Promise<boolean> {
  const [currentYear] = await db
    .select({ id: academicYears.id })
    .from(academicYears)
    .where(eq(academicYears.isCurrent, true))
    .limit(1);
  if (!currentYear) return false;
  const [assignment] = await db
    .select()
    .from(teacherSubjectAssignments)
    .where(
      and(
        eq(teacherSubjectAssignments.teacherId, teacherId),
        eq(teacherSubjectAssignments.sectionId, sectionId),
        eq(teacherSubjectAssignments.academicYearId, currentYear.id)
      )
    )
    .limit(1);
  return Boolean(assignment);
}
