import { Router } from 'express';
import multer from 'multer';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  attendanceCorrectionRequests,
  attendanceRecords,
  attendanceSessions,
  auditLogs,
  departments,
  faceRegistrations,
  parentsGuardians,
  sections,
  semesters,
  studentEnrollments,
  studentPhotos,
  students,
  subjects,
  teachers,
} from '../db/schema.ts';
import { requireAuth, requireRole, type AuthRequest } from '../lib/auth.ts';
import {
  ALLOWED_DOC_MIMES,
  ALLOWED_IMAGE_MIMES,
  MAX_UPLOAD_BYTES,
  saveBufferToBucket,
  verifyImageMagicBytes,
} from '../lib/storage.ts';
import {
  createNotification,
  getSystemThresholdPercent,
  writeAuditLog,
} from './helpers.ts';

const uploadDoc = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

export const studentRouter = Router();

studentRouter.use('/student', requireAuth, requireRole('STUDENT'));

async function resolveOwnStudent(userId: number) {
  const [student] = await db
    .select()
    .from(students)
    .where(eq(students.userId, userId))
    .limit(1);
  return student ?? null;
}

// Block attempts to pass another student's ID in query/body/params
studentRouter.use('/student', (req: AuthRequest, res, next) => {
  const queryStudentId = req.query.studentId;
  if (queryStudentId !== undefined) {
    return res
      .status(403)
      .json({ error: 'Cross-student record lookup is prohibited.' });
  }
  return next();
});

studentRouter.get('/student/dashboard', async (req: AuthRequest, res) => {
  try {
    const student = await resolveOwnStudent(req.authUser!.id);
    if (!student) return res.status(404).json({ error: 'Student profile not found.' });

    const [
      [dept],
      [sem],
      [sec],
      enrollments,
      allSubjects,
      records,
      corrections,
      threshold,
    ] = await Promise.all([
      db.select().from(departments).where(eq(departments.id, student.departmentId)).limit(1),
      db.select().from(semesters).where(eq(semesters.id, student.semesterId)).limit(1),
      db.select().from(sections).where(eq(sections.id, student.sectionId)).limit(1),
      db
        .select()
        .from(studentEnrollments)
        .where(eq(studentEnrollments.studentId, student.id)),
      db.select().from(subjects),
      db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.studentId, student.id))
        .orderBy(desc(attendanceRecords.sessionDate)),
      db
        .select()
        .from(attendanceCorrectionRequests)
        .where(eq(attendanceCorrectionRequests.studentId, student.id)),
      getSystemThresholdPercent(),
    ]);

    const subjMap = new Map(allSubjects.map((s) => [s.id, s]));
    const totalClasses = records.length;
    const attendedClasses = records.filter(
      (r) => r.status === 'PRESENT' || r.status === 'EXCUSED'
    ).length;
    const missedClasses = records.filter((r) => r.status === 'ABSENT').length;
    const overallPercentage =
      totalClasses > 0
        ? Number(((attendedClasses / totalClasses) * 100).toFixed(1))
        : 100;

    const subjectCards = enrollments.map((en) => {
      const subj = subjMap.get(en.subjectId);
      const subRecs = records.filter((r) => r.subjectId === en.subjectId);
      const total = subRecs.length;
      const attended = subRecs.filter(
        (r) => r.status === 'PRESENT' || r.status === 'EXCUSED'
      ).length;
      const missed = subRecs.filter((r) => r.status === 'ABSENT').length;
      const pct = total > 0 ? Number(((attended / total) * 100).toFixed(1)) : 100;
      const reqThreshold = subj?.minAttendancePercent || threshold;
      return {
        subjectId: en.subjectId,
        subjectCode: subj?.code ?? '',
        subjectName: subj?.name ?? '',
        credits: subj?.credits ?? 4,
        totalClasses: total,
        attendedClasses: attended,
        missedClasses: missed,
        percentage: pct,
        requiredThreshold: reqThreshold,
        belowThreshold: total > 0 && pct < reqThreshold,
      };
    });

    return res.json({
      student: {
        id: student.id,
        usn: student.usn,
        fullName: student.fullName,
        email: student.email,
        departmentCode: dept?.code ?? '',
        departmentName: dept?.name ?? '',
        semesterName: sem?.name ?? '',
        sectionName: sec?.name ?? '',
        photoUrl: student.profilePhotoUrl
          ? student.profilePhotoUrl.startsWith('/src/')
            ? student.profilePhotoUrl
            : `/api/files/student-photo/${student.id}?v=${encodeURIComponent(String(student.updatedAt?.getTime?.() ?? Date.now()))}`
          : '/src/assets/images/avatar_student_one_1796483725062.jpg',
      },
      summary: {
        overallPercentage,
        totalClasses,
        attendedClasses,
        missedClasses,
        pendingCorrections: corrections.filter(
          (c) => c.status === 'PENDING' || c.status === 'UNDER_REVIEW'
        ).length,
        configuredThreshold: threshold,
      },
      subjectCards,
    });
  } catch (error) {
    console.error('Student dashboard failed:', error);
    return res.status(500).json({ error: 'Failed to load student dashboard.' });
  }
});

studentRouter.get('/student/profile', async (req: AuthRequest, res) => {
  try {
    const student = await resolveOwnStudent(req.authUser!.id);
    if (!student) return res.status(404).json({ error: 'Student profile not found.' });

    const [[dept], [sem], [sec], [parents], [faceReg], logs] = await Promise.all([
      db.select().from(departments).where(eq(departments.id, student.departmentId)).limit(1),
      db.select().from(semesters).where(eq(semesters.id, student.semesterId)).limit(1),
      db.select().from(sections).where(eq(sections.id, student.sectionId)).limit(1),
      db
        .select()
        .from(parentsGuardians)
        .where(eq(parentsGuardians.studentId, student.id))
        .limit(1),
      db
        .select()
        .from(faceRegistrations)
        .where(eq(faceRegistrations.studentId, student.id))
        .limit(1),
      db
        .select()
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.entityType, 'students'),
            eq(auditLogs.entityId, String(student.id))
          )
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(15),
    ]);

    return res.json({
      profile: {
        id: student.id,
        usn: student.usn,
        fullName: student.fullName,
        dob: student.dob,
        gender: student.gender,
        email: student.email,
        phone: student.phone,
        address: student.address,
        departmentCode: dept?.code ?? '',
        departmentName: dept?.name ?? '',
        semesterName: sem?.name ?? '',
        sectionName: sec?.name ?? '',
        biometricConsent: student.biometricConsent,
        biometricConsentAt: student.biometricConsentAt,
        faceRegistrationStatus: faceReg?.status ?? 'PENDING',
        photoUrl: student.profilePhotoUrl
          ? student.profilePhotoUrl.startsWith('/src/')
            ? student.profilePhotoUrl
            : `/api/files/student-photo/${student.id}?v=${encodeURIComponent(String(student.updatedAt?.getTime?.() ?? Date.now()))}`
          : '/src/assets/images/avatar_student_one_1796483725062.jpg',
      },
      parents: parents ?? null,
      editHistory: logs.map((l) => ({
        id: l.id,
        action: l.action,
        reason: l.reason,
        createdAt: l.createdAt,
      })),
    });
  } catch (error) {
    console.error('Student profile failed:', error);
    return res.status(500).json({ error: 'Failed to load student profile.' });
  }
});

// Explicitly block student edits to profile/biometrics
studentRouter.all('/student/profile', (req, res, next) => {
  if (req.method !== 'GET') {
    return res.status(403).json({
      error:
        'Students cannot modify personal, parent, or biometric information. Contact an authorized teacher or administrator.',
    });
  }
  return next();
});

studentRouter.post(
  '/student/profile/photo',
  uploadDoc.single('photo'),
  async (req: AuthRequest, res) => {
    try {
      const student = await resolveOwnStudent(req.authUser!.id);
      if (!student) return res.status(404).json({ error: 'Student profile not found.' });
      if (!req.file) return res.status(400).json({ error: 'Profile photograph file is required.' });
      if (
        !ALLOWED_IMAGE_MIMES.has(req.file.mimetype.toLowerCase()) ||
        !verifyImageMagicBytes(req.file.buffer, req.file.mimetype)
      ) {
        return res.status(400).json({
          error: 'Invalid image format. Please upload a JPEG, PNG, or WebP photograph.',
        });
      }

      const stored = saveBufferToBucket(
        'student_profiles',
        `stu_${student.usn}`,
        req.file.mimetype,
        req.file.buffer
      );

      const updatedStudent = await db.transaction(async (tx) => {
        await tx.insert(studentPhotos).values({
          studentId: student.id,
          photoType: 'PROFILE',
          storagePath: stored.relativePath,
          checksum: stored.checksum,
          mimeType: req.file!.mimetype,
          uploadedByUserId: req.authUser!.id,
          isActive: true,
        });

        const [updated] = await tx
          .update(students)
          .set({ profilePhotoUrl: stored.relativePath, updatedAt: new Date() })
          .where(eq(students.id, student.id))
          .returning();
        return updated;
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorRole: 'STUDENT',
        action: 'STUDENT_UPDATE_PROFILE_PHOTO',
        entityType: 'students',
        entityId: student.id,
        newValue: { photoType: 'PROFILE', checksum: stored.checksum },
        reason: 'Student updated display profile photograph (biometric templates preserved)',
        ipAddress: req.ip,
      });

      const version = updatedStudent?.updatedAt?.getTime?.() ?? Date.now();
      return res.json({
        ok: true,
        photoUrl: `/api/files/student-photo/${student.id}?v=${encodeURIComponent(String(version))}`,
      });
    } catch (error) {
      console.error('Student profile photo update failed:', error);
      return res.status(500).json({ error: 'Failed to update profile photograph.' });
    }
  }
);

studentRouter.get('/student/attendance', async (req: AuthRequest, res) => {
  try {
    const student = await resolveOwnStudent(req.authUser!.id);
    if (!student) return res.status(404).json({ error: 'Student profile not found.' });

    const { subjectId, month } = req.query as { subjectId?: string; month?: string };

    const [records, sessions, allSubjects, allTeachers, corrections] = await Promise.all([
      db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.studentId, student.id))
        .orderBy(desc(attendanceRecords.sessionDate), desc(attendanceRecords.id)),
      db.select().from(attendanceSessions).where(eq(attendanceSessions.isDeleted, false)),
      db.select().from(subjects),
      db.select().from(teachers),
      db
        .select()
        .from(attendanceCorrectionRequests)
        .where(eq(attendanceCorrectionRequests.studentId, student.id)),
    ]);

    const sessMap = new Map(sessions.map((s) => [s.id, s]));
    const subjMap = new Map(allSubjects.map((s) => [s.id, s]));
    const teacherMap = new Map(allTeachers.map((t) => [t.id, t]));
    const activeCorrRecordIds = new Set(
      corrections
        .filter((c) => c.status === 'PENDING' || c.status === 'UNDER_REVIEW')
        .map((c) => c.attendanceRecordId)
    );

    let enriched = records
      .filter((r) => sessMap.has(r.sessionId))
      .map((r) => {
        const sess = sessMap.get(r.sessionId)!;
        const subj = subjMap.get(r.subjectId);
        const teacher = teacherMap.get(r.teacherId);
        return {
          id: r.id,
          sessionId: r.sessionId,
          sessionCode: sess.sessionCode,
          sessionDate: r.sessionDate,
          sessionTime: sess.sessionTime,
          sessionType: sess.sessionType,
          subjectId: r.subjectId,
          subjectCode: subj?.code ?? '',
          subjectName: subj?.name ?? '',
          teacherName: teacher?.fullName ?? '',
          status: r.status,
          recognitionConfidence: r.recognitionConfidence,
          livenessStatus: r.livenessStatus,
          sessionPhotoUrl: `/api/files/session-photo/${sess.id}`,
          hasActiveCorrection: activeCorrRecordIds.has(r.id),
        };
      });

    if (subjectId && subjectId !== 'ALL') {
      enriched = enriched.filter((r) => r.subjectId === Number(subjectId));
    }
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      enriched = enriched.filter((r) => r.sessionDate.startsWith(month));
    }

    return res.json({ records: enriched });
  } catch (error) {
    console.error('Student attendance failed:', error);
    return res.status(500).json({ error: 'Failed to load attendance records.' });
  }
});

studentRouter.get('/student/corrections', async (req: AuthRequest, res) => {
  try {
    const student = await resolveOwnStudent(req.authUser!.id);
    if (!student) return res.status(404).json({ error: 'Student profile not found.' });

    const [requests, subjRows, teacherRows] = await Promise.all([
      db
        .select()
        .from(attendanceCorrectionRequests)
        .where(eq(attendanceCorrectionRequests.studentId, student.id))
        .orderBy(desc(attendanceCorrectionRequests.createdAt)),
      db.select().from(subjects),
      db.select().from(teachers),
    ]);

    const subjMap = new Map(subjRows.map((s) => [s.id, s]));
    const teacherMap = new Map(teacherRows.map((t) => [t.id, t]));

    return res.json({
      corrections: requests.map((r) => ({
        ...r,
        subjectCode: subjMap.get(r.subjectId)?.code ?? '',
        subjectName: subjMap.get(r.subjectId)?.name ?? '',
        teacherName: teacherMap.get(r.teacherId)?.fullName ?? '',
        supportingDocUrl: r.supportingDocPath
          ? `/api/files/correction-doc/${r.id}`
          : null,
      })),
    });
  } catch (error) {
    console.error('Student corrections list failed:', error);
    return res.status(500).json({ error: 'Failed to load correction requests.' });
  }
});

studentRouter.post(
  '/student/corrections',
  uploadDoc.single('document'),
  async (req: AuthRequest, res) => {
    try {
      const student = await resolveOwnStudent(req.authUser!.id);
      if (!student) return res.status(404).json({ error: 'Student profile not found.' });

      const { attendanceRecordId, requestedStatus, reason } = req.body as {
        attendanceRecordId?: string;
        requestedStatus?: string;
        reason?: string;
      };

      const recordId = Number(attendanceRecordId);
      if (
        !Number.isInteger(recordId) ||
        !requestedStatus ||
        !['PRESENT', 'EXCUSED'].includes(requestedStatus) ||
        !reason?.trim()
      ) {
        return res.status(400).json({
          error: 'Valid attendance record, requested status (PRESENT or EXCUSED), and reason are required.',
        });
      }

      const [record] = await db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.id, recordId))
        .limit(1);
      if (!record || record.studentId !== student.id) {
        return res.status(403).json({ error: 'Attendance record not owned by student.' });
      }

      if (record.status === requestedStatus) {
        return res.status(400).json({ error: 'Attendance already has the requested status.' });
      }

      // Prevent duplicate active correction requests for same attendance record
      const existingActive = await db
        .select()
        .from(attendanceCorrectionRequests)
        .where(
          and(
            eq(attendanceCorrectionRequests.attendanceRecordId, record.id),
            inArray(attendanceCorrectionRequests.status, ['PENDING', 'UNDER_REVIEW'])
          )
        )
        .limit(1);
      if (existingActive.length > 0) {
        return res.status(409).json({
          error: 'An active correction request already exists for this attendance record.',
        });
      }

      let storedDoc: { relativePath: string; name: string } | null = null;
      if (req.file) {
        if (
          !ALLOWED_DOC_MIMES.has(req.file.mimetype.toLowerCase()) ||
          !verifyImageMagicBytes(req.file.buffer, req.file.mimetype)
        ) {
          return res.status(400).json({
            error: 'Unsupported supporting document format. Allowed: PDF, JPEG, PNG, WebP.',
          });
        }
        const saved = saveBufferToBucket(
          'correction_docs',
          `corr_${student.usn}`,
          req.file.mimetype,
          req.file.buffer
        );
        storedDoc = { relativePath: saved.relativePath, name: req.file.originalname };
      }

      const created = await db.transaction(async (tx) => {
        const [reqRow] = await tx
          .insert(attendanceCorrectionRequests)
          .values({
            attendanceRecordId: record.id,
            studentId: student.id,
            subjectId: record.subjectId,
            teacherId: record.teacherId,
            sessionDate: record.sessionDate,
            currentStatus: record.status,
            requestedStatus,
            reason: reason.trim(),
            supportingDocPath: storedDoc?.relativePath ?? null,
            supportingDocName: storedDoc?.name ?? null,
            status: 'PENDING',
          })
          .returning();

        await tx
          .update(attendanceRecords)
          .set({ status: 'PENDING_CORRECTION', updatedAt: new Date() })
          .where(eq(attendanceRecords.id, record.id));

        return reqRow;
      });

      // Notify assigned teacher
      const [teacher] = await db
        .select()
        .from(teachers)
        .where(eq(teachers.id, record.teacherId))
        .limit(1);
      const [subj] = await db
        .select()
        .from(subjects)
        .where(eq(subjects.id, record.subjectId))
        .limit(1);

      if (teacher) {
        await createNotification({
          userId: teacher.userId,
          title: 'New Attendance Correction Request',
          message: `${student.fullName} (${student.usn}) requested ${requestedStatus} for ${subj?.code ?? 'Subject'} on ${record.sessionDate}.`,
          category: 'CORRECTION',
          relatedEntityType: 'attendance_correction_requests',
          relatedEntityId: created.id,
        });
      }

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorRole: 'STUDENT',
        action: 'SUBMIT_CORRECTION_REQUEST',
        entityType: 'attendance_correction_requests',
        entityId: created.id,
        newValue: {
          attendanceRecordId: record.id,
          requestedStatus,
          reason: reason.trim(),
        },
        ipAddress: req.ip,
      });

      return res.status(201).json(created);
    } catch (error) {
      console.error('Submit correction failed:', error);
      return res.status(500).json({ error: 'Failed to submit correction request.' });
    }
  }
);
