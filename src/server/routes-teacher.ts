import crypto from 'crypto';
import fs from 'fs';
import { Router, type Express } from 'express';
import multer from 'multer';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicYears,
  aiRecognitionFeedback,
  attendanceCorrectionRequests,
  attendanceRecords,
  attendanceSessions,
  auditLogs,
  departments,
  faceEmbeddings,
  faceRegistrations,
  knownPersons,
  parentsGuardians,
  sections,
  semesters,
  studentEnrollments,
  studentPhotos,
  students,
  subjects,
  teacherSubjectAssignments,
  teachers,
  users,
} from '../db/schema.ts';
import { hashPassword, requireAuth, requireRole, type AuthRequest } from '../lib/auth.ts';
import {
  ALLOWED_IMAGE_MIMES,
  MAX_UPLOAD_BYTES,
  computeSha256,
  resolveConfinedStoragePath,
  saveBufferToBucket,
  verifyImageMagicBytes,
} from '../lib/storage.ts';
import {
  AiServiceUpstreamError,
  extractAndValidateBiometricSample,
  runClassroomRecognitionPipeline,
  type KnownPersonCandidate,
  type StudentReferencePhoto,
} from '../lib/ai-bridge.ts';
import {
  createNotification,
  getConfidenceThreshold,
  getSystemThresholdPercent,
  getTeacherByUserId,
  isTeacherAssignedToClass,
  isTeacherAssignedToSection,
  writeAuditLog,
} from './helpers.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

export const teacherRouter = Router();

teacherRouter.use('/teacher', requireAuth, requireRole('TEACHER', 'ADMIN'));

async function resolveTeacherContext(req: AuthRequest) {
  if (req.authUser!.role === 'ADMIN') {
    const allTeachers = await db.select().from(teachers).limit(1);
    return allTeachers[0] ?? null;
  }
  return getTeacherByUserId(req.authUser!.id);
}

teacherRouter.get('/teacher/assignments', async (req: AuthRequest, res) => {
  try {
    const teacher = await resolveTeacherContext(req);
    if (!teacher) {
      return res.status(404).json({ error: 'Teacher profile not found.' });
    }

    const [currentYear] = await db
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(eq(academicYears.isCurrent, true))
      .limit(1);
    if (!currentYear) return res.json({ teacher, assignments: [] });

    const [assignments, subjRows, secRows, deptRows, semRows] = await Promise.all([
      req.authUser!.role === 'ADMIN'
        ? db.select().from(teacherSubjectAssignments).where(eq(teacherSubjectAssignments.academicYearId, currentYear.id))
        : db
            .select()
            .from(teacherSubjectAssignments)
            .where(
              and(
                eq(teacherSubjectAssignments.teacherId, teacher.id),
                eq(teacherSubjectAssignments.academicYearId, currentYear.id)
              )
            ),
      db.select().from(subjects),
      db.select().from(sections),
      db.select().from(departments),
      db.select().from(semesters),
    ]);

    const subjMap = new Map(subjRows.map((s) => [s.id, s]));
    const secMap = new Map(secRows.map((s) => [s.id, s]));
    const deptMap = new Map(deptRows.map((d) => [d.id, d]));
    const semMap = new Map(semRows.map((s) => [s.id, s]));

    const items = assignments.map((a) => {
      const subj = subjMap.get(a.subjectId);
      const sec = secMap.get(a.sectionId);
      const dept = sec ? deptMap.get(sec.departmentId) : undefined;
      const sem = sec ? semMap.get(sec.semesterId) : undefined;
      return {
        id: a.id,
        teacherId: a.teacherId,
        subjectId: a.subjectId,
        subjectCode: subj?.code ?? '',
        subjectName: subj?.name ?? '',
        sectionId: a.sectionId,
        sectionName: sec?.name ?? '',
        departmentId: dept?.id ?? 0,
        departmentCode: dept?.code ?? '',
        departmentName: dept?.name ?? '',
        semesterId: sem?.id ?? 0,
        semesterName: sem?.name ?? '',
      };
    });

    const teacherWithPhoto = {
      ...teacher,
      photoEndpoint: teacher.profilePhotoUrl
        ? teacher.profilePhotoUrl.startsWith('/src/')
          ? teacher.profilePhotoUrl
          : `/api/files/teacher-photo/${teacher.id}?v=${encodeURIComponent(
              String(teacher.updatedAt?.getTime?.() ?? Date.now())
            )}`
        : '/src/assets/images/avatar_teacher_prof_1796483723550.jpg',
    };

    return res.json({ teacher: teacherWithPhoto, assignments: items });
  } catch (error) {
    console.error('Teacher assignments failed:', error);
    return res.status(500).json({ error: 'Failed to load teacher assignments.' });
  }
});

teacherRouter.get('/teacher/dashboard', async (req: AuthRequest, res) => {
  try {
    const teacher = await resolveTeacherContext(req);
    if (!teacher) {
      return res.status(404).json({ error: 'Teacher profile not found.' });
    }

    const [
      assignments,
      subjRows,
      secRows,
      allStudents,
      sessions,
      records,
      corrections,
      threshold,
    ] = await Promise.all([
      db
        .select()
        .from(teacherSubjectAssignments)
        .where(eq(teacherSubjectAssignments.teacherId, teacher.id)),
      db.select().from(subjects),
      db.select().from(sections),
      db.select().from(students),
      db
        .select()
        .from(attendanceSessions)
        .where(
          and(
            eq(attendanceSessions.teacherId, teacher.id),
            eq(attendanceSessions.isDeleted, false)
          )
        )
        .orderBy(desc(attendanceSessions.sessionDate), desc(attendanceSessions.id)),
      db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.teacherId, teacher.id)),
      db
        .select()
        .from(attendanceCorrectionRequests)
        .where(eq(attendanceCorrectionRequests.teacherId, teacher.id)),
      getSystemThresholdPercent(),
    ]);

    const assignedSectionIds = Array.from(new Set(assignments.map((a) => a.sectionId)));
    const assignedSubjectIds = Array.from(new Set(assignments.map((a) => a.subjectId)));
    const enrolledStudents = allStudents.filter((s) =>
      assignedSectionIds.includes(s.sectionId)
    );

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayRecords = records.filter((r) => r.sessionDate === todayStr);
    const todayPresent = todayRecords.filter(
      (r) => r.status === 'PRESENT' || r.status === 'EXCUSED'
    ).length;

    const totalPresent = records.filter(
      (r) => r.status === 'PRESENT' || r.status === 'EXCUSED'
    ).length;
    const avgAttendance =
      records.length > 0
        ? Number(((totalPresent / records.length) * 100).toFixed(1))
        : 0;

    // Student absence ranking
    const studentStats = enrolledStudents.map((st) => {
      const stRecords = records.filter((r) => r.studentId === st.id);
      const total = stRecords.length;
      const present = stRecords.filter(
        (r) => r.status === 'PRESENT' || r.status === 'EXCUSED'
      ).length;
      const absent = stRecords.filter((r) => r.status === 'ABSENT').length;
      const pct = total > 0 ? Number(((present / total) * 100).toFixed(1)) : 100;
      return {
        studentId: st.id,
        usn: st.usn,
        fullName: st.fullName,
        totalClasses: total,
        presentCount: present,
        absentCount: absent,
        attendancePercent: pct,
      };
    });

    const highestAbsences = [...studentStats]
      .sort((a, b) => b.absentCount - a.absentCount)
      .slice(0, 5);
    const lowAttendance = studentStats
      .filter((s) => s.totalClasses > 0 && s.attendancePercent < threshold)
      .sort((a, b) => a.attendancePercent - b.attendancePercent);

    const subjMap = new Map(subjRows.map((s) => [s.id, s]));
    const secMap = new Map(secRows.map((s) => [s.id, s]));

    return res.json({
      teacher: {
        ...teacher,
        photoEndpoint: teacher.profilePhotoUrl
          ? teacher.profilePhotoUrl.startsWith('/src/')
            ? teacher.profilePhotoUrl
            : `/api/files/teacher-photo/${teacher.id}?v=${encodeURIComponent(
                String(teacher.updatedAt?.getTime?.() ?? Date.now())
              )}`
          : '/src/assets/images/avatar_teacher_prof_1796483723550.jpg',
      },
      stats: {
        assignedSubjectsCount: assignedSubjectIds.length,
        assignedClassesCount: assignedSectionIds.length,
        totalEnrolledStudents: enrolledStudents.length,
        todayAttendancePercent:
          todayRecords.length > 0
            ? Number(((todayPresent / todayRecords.length) * 100).toFixed(1))
            : null,
        averageClassAttendance: avgAttendance,
        pendingCorrectionsCount: corrections.filter(
          (c) => c.status === 'PENDING' || c.status === 'UNDER_REVIEW'
        ).length,
        lowAttendanceCount: lowAttendance.length,
        configuredThreshold: threshold,
      },
      highestAbsences,
      lowAttendanceStudents: lowAttendance,
      recentSessions: sessions.slice(0, 6).map((s) => ({
        ...s,
        subjectCode: subjMap.get(s.subjectId)?.code ?? '',
        subjectName: subjMap.get(s.subjectId)?.name ?? '',
        sectionName: secMap.get(s.sectionId)?.name ?? '',
        photoUrl: `/api/files/session-photo/${s.id}`,
      })),
    });
  } catch (error) {
    console.error('Teacher dashboard failed:', error);
    return res.status(500).json({ error: 'Failed to load teacher dashboard.' });
  }
});

// 5A & 5B & 5C: Classroom Photo Upload + Multi-Face Recognition + Liveness Disclosure
teacherRouter.post(
  '/teacher/attendance/analyze',
  upload.fields([
    { name: 'photo', maxCount: 1 },
    { name: 'challengePhoto', maxCount: 1 },
  ]),
  async (req: AuthRequest, res) => {
    try {
      const teacher = await resolveTeacherContext(req);
      if (!teacher || !teacher.canCaptureAttendance) {
        return res
          .status(403)
          .json({ error: 'You are not authorized to capture classroom attendance.' });
      }

      const {
        subjectId,
        sectionId,
        sessionDate,
        sessionStartTime,
        sessionEndTime,
        sessionType,
        livenessCheckMode,
        livenessPrompt,
        confidenceThreshold,
        manualFallback,
        rollCallSessionId,
        rollCallStudentId,
      } = req.body as Record<string, string | undefined>;

      const subjId = Number(subjectId);
      const secId = Number(sectionId);
      const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
      if (
        !Number.isInteger(subjId) ||
        !Number.isInteger(secId) ||
        !sessionDate ||
        !sessionStartTime ||
        !sessionEndTime ||
        !timePattern.test(sessionStartTime) ||
        !timePattern.test(sessionEndTime)
      ) {
        return res.status(400).json({
          error: 'Subject, section, date, start time, and end time are required.',
        });
      }
      const toMinutes = (value: string) => {
        const [hours, minutes] = value.split(':').map(Number);
        return hours * 60 + minutes;
      };
      if (toMinutes(sessionEndTime) <= toMinutes(sessionStartTime)) {
        return res.status(400).json({ error: 'Class end time must be later than its start time.' });
      }
      const sessionTime = `${sessionStartTime}–${sessionEndTime}`;

      if (req.authUser!.role !== 'ADMIN') {
        const allowed = await isTeacherAssignedToClass(teacher.id, subjId, secId);
        if (!allowed) {
          return res.status(403).json({
            error: 'You are only authorized to capture attendance for your assigned classes.',
          });
        }
      }

      const uploadedFiles = req.files as Record<string, Express.Multer.File[]> | undefined;
      const primaryFile = uploadedFiles?.photo?.[0];
      const challengeFile = uploadedFiles?.challengePhoto?.[0];

      if (!primaryFile) {
        return res.status(400).json({ error: 'Classroom photograph is required.' });
      }

      if (
        !ALLOWED_IMAGE_MIMES.has(primaryFile.mimetype.toLowerCase()) ||
        !verifyImageMagicBytes(primaryFile.buffer, primaryFile.mimetype)
      ) {
        return res.status(400).json({
          error: 'Unsupported or invalid image format. Allowed: JPEG, PNG, WebP.',
        });
      }

      let challengeChecksum: string | null = null;
      if (challengeFile) {
        if (
          !ALLOWED_IMAGE_MIMES.has(challengeFile.mimetype.toLowerCase()) ||
          !verifyImageMagicBytes(challengeFile.buffer, challengeFile.mimetype)
        ) {
          return res.status(400).json({
            error: 'Invalid liveness challenge frame format. Allowed: JPEG, PNG, WebP.',
          });
        }
        challengeChecksum = computeSha256(challengeFile.buffer);
      }

      const [sectionRow] = await db
        .select()
        .from(sections)
        .where(eq(sections.id, secId))
        .limit(1);
      if (!sectionRow) {
        return res.status(404).json({ error: 'Section not found.' });
      }

      const existingRollCallSessionId = rollCallSessionId
        ? Number(rollCallSessionId)
        : null;
      const rollCallTargetStudentId = rollCallStudentId ? Number(rollCallStudentId) : null;
      if (
        existingRollCallSessionId !== null &&
        (!Number.isInteger(rollCallTargetStudentId) || rollCallTargetStudentId === null)
      ) {
        return res.status(400).json({ error: 'Roll-call student ID is required.' });
      }
      if (existingRollCallSessionId !== null) {
        if (!Number.isInteger(existingRollCallSessionId)) {
          return res.status(400).json({ error: 'Invalid roll-call session ID.' });
        }
        const [existingRollCallSession] = await db
          .select()
          .from(attendanceSessions)
          .where(eq(attendanceSessions.id, existingRollCallSessionId))
          .limit(1);
        if (
          !existingRollCallSession ||
          existingRollCallSession.isDeleted ||
          existingRollCallSession.processingStatus === 'PUBLISHED' ||
          existingRollCallSession.sectionId !== secId ||
          existingRollCallSession.subjectId !== subjId ||
          (req.authUser!.role !== 'ADMIN' && existingRollCallSession.teacherId !== teacher.id)
        ) {
          return res.status(403).json({ error: 'Roll-call session is unavailable for this class.' });
        }
      }

      const primaryChecksum = computeSha256(primaryFile.buffer);

      const defaultThreshold = await getConfidenceThreshold();
      const requestedThreshold = Number(confidenceThreshold);
      const appliedThreshold =
        confidenceThreshold &&
        Number.isFinite(requestedThreshold) &&
        requestedThreshold >= 0.4 &&
        requestedThreshold <= 1
          ? requestedThreshold
          : defaultThreshold;

      // Load enrolled students in section + active biometric registrations, embeddings, and reference photos
      const [currentAcademicYear] = await db
        .select()
        .from(academicYears)
        .where(eq(academicYears.isCurrent, true))
        .limit(1);
      if (!currentAcademicYear) {
        return res.status(400).json({ error: 'No current academic year is configured.' });
      }
      const enrollmentRows = await db
        .select({ student: students })
        .from(studentEnrollments)
        .innerJoin(students, eq(studentEnrollments.studentId, students.id))
        .where(
          and(
            eq(studentEnrollments.subjectId, subjId),
            eq(studentEnrollments.sectionId, secId),
            eq(studentEnrollments.academicYearId, currentAcademicYear.id),
            eq(students.status, 'ACTIVE')
          )
        );
      const enrolled = enrollmentRows.map((row) => row.student);
      if (
        rollCallTargetStudentId !== null &&
        !enrolled.some((student) => student.id === rollCallTargetStudentId)
      ) {
        return res.status(400).json({ error: 'Roll-call student is not active in this class.' });
      }
      const enrolledIds = enrolled.map((s) => s.id);
      const recognitionCandidateIds =
        rollCallTargetStudentId !== null ? [rollCallTargetStudentId] : enrolledIds;

      const [regRows, embRows, photoRows, activeKnownRows, recentFeedbackRows] =
        await Promise.all([
          recognitionCandidateIds.length > 0
            ? db
                .select()
                .from(faceRegistrations)
                .where(inArray(faceRegistrations.studentId, recognitionCandidateIds))
            : Promise.resolve([]),
          recognitionCandidateIds.length > 0
            ? db
                .select()
                .from(faceEmbeddings)
                .where(
                  and(
                    inArray(faceEmbeddings.studentId, recognitionCandidateIds),
                    eq(faceEmbeddings.isActive, true)
                  )
                )
                .orderBy(desc(faceEmbeddings.id))
            : Promise.resolve([]),
          recognitionCandidateIds.length > 0
            ? db
                .select()
                .from(studentPhotos)
                .where(
                  and(
                    inArray(studentPhotos.studentId, recognitionCandidateIds),
                    eq(studentPhotos.isActive, true)
                  )
                )
                .orderBy(desc(studentPhotos.id))
            : Promise.resolve([]),
          db
            .select()
            .from(knownPersons)
            .where(eq(knownPersons.isActive, true))
            .orderBy(desc(knownPersons.lastSeenAt))
            .limit(15),
          db
            .select()
            .from(aiRecognitionFeedback)
            .orderBy(desc(aiRecognitionFeedback.createdAt))
            .limit(30),
        ]);

      const regMap = new Map(regRows.map((r) => [r.studentId, r]));

      // Track checksums and storage paths that originated from teacher adaptive corrections
      const adaptiveChecksums = new Set<string>();
      const adaptiveCropPaths = new Set<string>();
      for (const fb of recentFeedbackRows) {
        if (fb.faceCropPath) adaptiveCropPaths.add(fb.faceCropPath);
      }

      // Pick newest embedding vector per student if present + identify adaptive checksums
      const vectorMap = new Map<number, number[]>();
      for (const emb of embRows) {
        try {
          const parsed = JSON.parse(emb.vectorJson) as unknown;
          if (
            emb.modelName === 'Adaptive-Teacher-Verified-Crop' &&
            parsed &&
            typeof parsed === 'object' &&
            'checksum' in parsed &&
            typeof (parsed as { checksum?: unknown }).checksum === 'string'
          ) {
            adaptiveChecksums.add((parsed as { checksum: string }).checksum);
          }
          if (!vectorMap.has(emb.studentId)) {
            if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'number') {
              vectorMap.set(emb.studentId, parsed as number[]);
            } else if (
              parsed &&
              typeof parsed === 'object' &&
              'vector' in parsed &&
              Array.isArray((parsed as { vector?: unknown }).vector)
            ) {
              const vec = (parsed as { vector: number[] }).vector;
              if (vec.length > 0) vectorMap.set(emb.studentId, vec);
            }
          }
        } catch {
          // Ignore malformed embedding metadata
        }
      }

      // Collect up to 3 photos per student (prioritizing adaptive teacher-verified crops, then biometric samples, then profile)
      const photosByStudent = new Map<
        number,
        Array<{
          storagePath: string;
          mimeType: string;
          source: StudentReferencePhoto['source'];
        }>
      >();
      for (const ph of photoRows) {
        const list = photosByStudent.get(ph.studentId) ?? [];
        const isAdaptive =
          adaptiveChecksums.has(ph.checksum) ||
          adaptiveCropPaths.has(ph.storagePath);
        const source: StudentReferencePhoto['source'] = isAdaptive
          ? 'ADAPTIVE_CROP'
          : ph.photoType === 'BIOMETRIC_SAMPLE'
          ? 'BIOMETRIC_SAMPLE'
          : 'PROFILE';
        list.push({
          storagePath: ph.storagePath,
          mimeType: ph.mimeType || 'image/jpeg',
          source,
        });
        photosByStudent.set(ph.studentId, list);
      }

      const recognitionStudents =
        rollCallTargetStudentId !== null
          ? enrolled.filter((student) => student.id === rollCallTargetStudentId)
          : enrolled;
      const enrolledCandidates = recognitionStudents.map((st) => {
        const rawList = photosByStudent.get(st.id) ?? [];
        const adaptiveEntries = rawList.filter((p) => p.source === 'ADAPTIVE_CROP').slice(0, 2);
        const biometricEntries = rawList
          .filter((p) => p.source === 'BIOMETRIC_SAMPLE')
          .slice(0, 2);
        const profileEntries = rawList.filter((p) => p.source === 'PROFILE').slice(0, 1);

        const combinedEntries = [
          ...adaptiveEntries,
          ...biometricEntries,
          ...profileEntries,
        ].slice(0, 3);

        if (
          combinedEntries.length === 0 &&
          st.profilePhotoUrl &&
          !st.profilePhotoUrl.startsWith('/src/')
        ) {
          combinedEntries.push({
            storagePath: st.profilePhotoUrl,
            mimeType: 'image/jpeg',
            source: 'PROFILE',
          });
        }

        const loadedPhotos: StudentReferencePhoto[] = [];
        for (const entry of combinedEntries) {
          const confined = resolveConfinedStoragePath(entry.storagePath);
          if (!confined) continue;
          try {
            const buf = fs.readFileSync(confined);
            loadedPhotos.push({
              buffer: buf,
              mimeType: entry.mimeType || 'image/jpeg',
              source: entry.source,
            });
          } catch {
            // Skip unreadable photo
          }
        }

        const primaryPhoto = loadedPhotos[0] ?? null;
        return {
          studentId: st.id,
          usn: st.usn,
          fullName: st.fullName,
          hasBiometricTemplate: regMap.get(st.id)?.status === 'ENROLLED',
          embeddingVector: vectorMap.get(st.id) ?? null,
          referencePhotoBuffer: primaryPhoto?.buffer ?? null,
          referencePhotoMimeType: primaryPhoto?.mimeType ?? null,
          referencePhotos: loadedPhotos,
        };
      });

      const knownPersonCandidates: KnownPersonCandidate[] = [];
      for (const kp of rollCallTargetStudentId === null ? activeKnownRows : []) {
        const confined = resolveConfinedStoragePath(kp.referencePhotoPath);
        if (!confined) continue;
        try {
          const buf = fs.readFileSync(confined);
          knownPersonCandidates.push({
            knownPersonId: kp.id,
            personCode: kp.personCode,
            label: kp.label,
            category: kp.category,
            referencePhotoBuffer: buf,
            referencePhotoMimeType: kp.referenceMimeType || 'image/jpeg',
          });
        } catch {
          // Skip missing learned person file
        }
      }

      // Build concise adaptive correction hints for lookalike / missed-student disambiguation
      const enrolledIdSet = new Set(enrolledIds);
      const enrolledById = new Map(enrolled.map((s) => [s.id, s]));
      const adaptiveHints: string[] = [];
      const seenHintKeys = new Set<string>();

      for (const fb of recentFeedbackRows) {
        if (adaptiveHints.length >= 12) break;
        const involvesSectionStudent =
          (fb.correctedStudentId && enrolledIdSet.has(fb.correctedStudentId)) ||
          (fb.originalStudentId && enrolledIdSet.has(fb.originalStudentId));

        if (!involvesSectionStudent && fb.feedbackType !== 'FALSE_POSITIVE_REJECTED') {
          continue;
        }

        if (
          fb.feedbackType === 'MISIDENTIFICATION_CORRECTED' &&
          fb.correctedStudentId &&
          enrolledById.has(fb.correctedStudentId)
        ) {
          const corrSt = enrolledById.get(fb.correctedStudentId)!;
          const origSt = fb.originalStudentId
            ? enrolledById.get(fb.originalStudentId)
            : undefined;
          const key = `misid_${origSt?.id ?? 0}_${corrSt.id}`;
          if (!seenHintKeys.has(key)) {
            seenHintKeys.add(key);
            adaptiveHints.push(
              origSt
                ? `Past error: AI confused ${origSt.fullName} (USN ${origSt.usn}) with ${corrSt.fullName} (USN ${corrSt.usn}). Compare against ${corrSt.fullName}'s adaptive crop carefully.`
                : `Past correction: Prioritize ${corrSt.fullName} (USN ${corrSt.usn})'s teacher-verified adaptive crop.`
            );
          }
        } else if (
          fb.feedbackType === 'CORRECTION_APPROVED' &&
          fb.correctedStudentId &&
          enrolledById.has(fb.correctedStudentId)
        ) {
          const corrSt = enrolledById.get(fb.correctedStudentId)!;
          const key = `missed_${corrSt.id}`;
          if (!seenHintKeys.has(key)) {
            seenHintKeys.add(key);
            adaptiveHints.push(
              `Previously missed student: ${corrSt.fullName} (USN ${corrSt.usn}) was present in class but missed. Inspect side-angle/partially occluded faces for this student.`
            );
          }
        } else if (
          fb.feedbackType === 'UNKNOWN_IDENTIFIED_STUDENT' &&
          fb.correctedStudentId &&
          enrolledById.has(fb.correctedStudentId)
        ) {
          const corrSt = enrolledById.get(fb.correctedStudentId)!;
          const key = `unkid_${corrSt.id}`;
          if (!seenHintKeys.has(key)) {
            seenHintKeys.add(key);
            adaptiveHints.push(
              `Previously unrecognized student ${corrSt.fullName} (USN ${corrSt.usn}) now has a teacher-labeled classroom crop in the gallery.`
            );
          }
        } else if (fb.feedbackType === 'FALSE_POSITIVE_REJECTED') {
          const key = 'false_pos';
          if (!seenHintKeys.has(key)) {
            seenHintKeys.add(key);
            adaptiveHints.push(
              'Teacher rejected a past non-face false positive (poster/wall/screen reflection). Strictly verify eyes, nose, and mouth belong to a real person.'
            );
          }
        }
      }

      const isManualFallback = manualFallback === 'true';
      const analysis = isManualFallback
        ? {
            engineMode: 'ENGINE_UNAVAILABLE' as const,
            engineBanner:
              'Manual Roster Verification Mode: Automated face recognition was skipped because AI API quota is currently exhausted. Verify the uploaded classroom photo and mark each enrolled student below.',
            livenessDisclosure:
              'Automated biometric inference was bypassed for this session. Confirm each student status manually before publishing.',
            detectedFaceCount: 0,
            recognizedCount: 0,
            uncertainCount: 0,
            unknownCount: 0,
            knownPersonCount: 0,
            adaptiveMemoryStats: {
              learnedStudentSamples: 0,
              knownPersonsLoaded: knownPersonCandidates.length,
              correctionHintsApplied: adaptiveHints.length,
            },
            duplicateWarnings: [],
            proposals: [],
            absentCandidates: enrolledCandidates.map((s) => ({
              studentId: s.studentId,
              usn: s.usn,
              studentName: s.fullName,
              proposedStatus: 'NEEDS_VERIFICATION' as const,
            })),
          }
        : await runClassroomRecognitionPipeline({
            imageBuffer: primaryFile.buffer,
            mimeType: primaryFile.mimetype,
            imageChecksum: primaryChecksum,
            challengeImageBuffer: challengeFile?.buffer ?? null,
            challengeMimeType: challengeFile?.mimetype ?? null,
            challengeChecksum,
            livenessPrompt: livenessPrompt || null,
            confidenceThreshold: appliedThreshold,
            livenessCheckMode:
              livenessCheckMode === 'ACTIVE_CHALLENGE' ? 'ACTIVE_CHALLENGE' : 'STILL_PHOTO',
            enrolledStudents: enrolledCandidates,
            knownPersons: rollCallTargetStudentId !== null ? [] : knownPersonCandidates,
            adaptiveHints,
          });

      const matchedKnownIds = Array.from(
        new Set(
          analysis.proposals
            .filter(
              (p) => p.matchCategory === 'KNOWN_PERSON' && p.matchedKnownPersonId
            )
            .map((p) => p.matchedKnownPersonId!)
        )
      );
      if (matchedKnownIds.length > 0) {
        await db
          .update(knownPersons)
          .set({ lastSeenAt: new Date() })
          .where(inArray(knownPersons.id, matchedKnownIds));
      }

      let session: typeof attendanceSessions.$inferSelect;
      if (existingRollCallSessionId !== null) {
        const [existingSession] = await db
          .select()
          .from(attendanceSessions)
          .where(eq(attendanceSessions.id, existingRollCallSessionId))
          .limit(1);
        if (!existingSession) {
          return res.status(404).json({ error: 'Roll-call session not found.' });
        }
        session = existingSession;
      } else {
        const stored = saveBufferToBucket(
          'classroom_photos',
          `ses_${subjId}_${secId}`,
          primaryFile.mimetype,
          primaryFile.buffer
        );
        const sessionCode = `SES-${sessionDate.replace(/-/g, '')}-${crypto
          .randomBytes(3)
          .toString('hex')
          .toUpperCase()}`;
        const [createdSession] = await db
          .insert(attendanceSessions)
          .values({
            sessionCode,
            teacherId: teacher.id,
            subjectId: subjId,
            sectionId: secId,
            departmentId: sectionRow.departmentId,
            semesterId: sectionRow.semesterId,
            sessionDate,
            sessionTime,
            sessionType: sessionType || 'LECTURE',
            photoStoragePath: stored.relativePath,
            photoChecksum: stored.checksum,
            photoMimeType: primaryFile.mimetype,
            photoSizeBytes: stored.sizeBytes,
            processingStatus: 'PROCESSED',
            recognitionEngineMode: analysis.engineMode,
            livenessMode:
              livenessCheckMode === 'ACTIVE_CHALLENGE'
                ? 'INDIVIDUAL_ACTIVE_CHALLENGE'
                : 'STILL_GROUP_PHOTO_NO_ACTIVE_LIVENESS',
            confidenceThreshold: appliedThreshold,
          })
          .returning();
        session = createdSession;
        await writeAuditLog({
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'ATTENDANCE_PHOTO_ANALYZED',
          entityType: 'attendance_sessions',
          entityId: session.id,
          newValue: {
            sessionCode,
            engineMode: analysis.engineMode,
            detectedFaces: analysis.detectedFaceCount,
            knownPersonsMatched: matchedKnownIds.length,
            adaptiveMemoryStats: analysis.adaptiveMemoryStats,
            checksum: stored.checksum,
          },
          ipAddress: req.ip,
        });
      }

      return res.json({
        session: {
          ...session,
          photoUrl: `/api/files/session-photo/${session.id}`,
        },
        enrolledStudents: enrolled.map((s) => ({
          id: s.id,
          usn: s.usn,
          fullName: s.fullName,
        })),
        analysis,
      });
    } catch (error) {
      if (error instanceof AiServiceUpstreamError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error('Attendance analyze failed:', error);
      return res.status(500).json({ error: 'Failed to process classroom photograph.' });
    }
  }
);

// 5C-bis: Teacher Adaptive Learning (teach student corrections, label unknown persons, reject false positives)
teacherRouter.post(
  '/teacher/attendance/learn',
  upload.single('faceCrop'),
  async (req: AuthRequest, res) => {
    try {
      const teacher = await resolveTeacherContext(req);
      if (!teacher || !teacher.canCaptureAttendance) {
        return res
          .status(403)
          .json({ error: 'You are not authorized to train attendance recognition.' });
      }

      const {
        sessionId: rawSessionId,
        detectionId,
        actionType,
        studentId: rawStudentId,
        knownPersonId: rawKnownPersonId,
        label,
        category,
        notes,
        originalStudentId: rawOrigStudentId,
        originalMatchCategory,
        originalConfidence: rawOrigConfidence,
        boundingBoxJson,
      } = req.body as Record<string, string | undefined>;

      const sessionId = Number(rawSessionId);
      if (!Number.isInteger(sessionId) || !detectionId?.trim() || !actionType) {
        return res.status(400).json({
          error: 'Valid sessionId, detectionId, and actionType are required.',
        });
      }

      if (
        !['TEACH_STUDENT', 'TEACH_KNOWN_PERSON', 'MARK_FALSE_POSITIVE'].includes(
          actionType
        )
      ) {
        return res.status(400).json({ error: 'Unsupported learning actionType.' });
      }

      const [session] = await db
        .select()
        .from(attendanceSessions)
        .where(eq(attendanceSessions.id, sessionId))
        .limit(1);
      if (!session || session.isDeleted) {
        return res.status(404).json({ error: 'Attendance session not found.' });
      }
      if (req.authUser!.role !== 'ADMIN' && session.teacherId !== teacher.id) {
        return res.status(403).json({ error: 'You do not own this attendance session.' });
      }

      const cropFile = req.file;
      if (cropFile) {
        if (
          !ALLOWED_IMAGE_MIMES.has(cropFile.mimetype.toLowerCase()) ||
          !verifyImageMagicBytes(cropFile.buffer, cropFile.mimetype)
        ) {
          return res.status(400).json({
            error: 'Invalid face crop image format. Allowed: JPEG, PNG, WebP.',
          });
        }
      }

      const originalStudentId =
        rawOrigStudentId && Number.isInteger(Number(rawOrigStudentId))
          ? Number(rawOrigStudentId)
          : null;
      const originalConfidence =
        rawOrigConfidence !== undefined && Number.isFinite(Number(rawOrigConfidence))
          ? Number(rawOrigConfidence)
          : null;

      if (actionType === 'TEACH_STUDENT') {
        const studentId = Number(rawStudentId);
        if (!Number.isInteger(studentId)) {
          return res.status(400).json({ error: 'Valid studentId is required.' });
        }

        const [st] = await db
          .select()
          .from(students)
          .where(
            and(eq(students.id, studentId), eq(students.sectionId, session.sectionId))
          )
          .limit(1);
        if (!st) {
          return res.status(404).json({
            error: 'Student not found in this session section.',
          });
        }

        let storedCrop: { relativePath: string; checksum: string } | null = null;
        if (cropFile) {
          const saved = saveBufferToBucket(
            'biometric_samples',
            `adaptive_stu_${st.id}`,
            cropFile.mimetype,
            cropFile.buffer
          );
          storedCrop = { relativePath: saved.relativePath, checksum: saved.checksum };
        }

        const feedbackType =
          originalStudentId && originalStudentId !== st.id
            ? 'MISIDENTIFICATION_CORRECTED'
            : originalStudentId === st.id
            ? 'UNCERTAIN_CONFIRMED'
            : 'UNKNOWN_IDENTIFIED_STUDENT';

        const result = await db.transaction(async (tx) => {
          if (storedCrop && cropFile) {
            await tx.insert(studentPhotos).values({
              studentId: st.id,
              photoType: 'BIOMETRIC_SAMPLE',
              storagePath: storedCrop.relativePath,
              checksum: storedCrop.checksum,
              mimeType: cropFile.mimetype,
              uploadedByUserId: req.authUser!.id,
              isActive: true,
            });

            const [existingReg] = await tx
              .select()
              .from(faceRegistrations)
              .where(eq(faceRegistrations.studentId, st.id))
              .limit(1);

            let registrationId: number;
            if (existingReg) {
              registrationId = existingReg.id;
              await tx
                .update(faceRegistrations)
                .set({
                  status: 'ENROLLED',
                  consentGranted: true,
                  sampleCount: existingReg.sampleCount + 1,
                  lastVerifiedAt: new Date(),
                  updatedAt: new Date(),
                })
                .where(eq(faceRegistrations.id, existingReg.id));
            } else {
              const [insertedReg] = await tx
                .insert(faceRegistrations)
                .values({
                  studentId: st.id,
                  status: 'ENROLLED',
                  consentGranted: true,
                  sampleCount: 1,
                  registeredByTeacherId: teacher.id,
                  lastVerifiedAt: new Date(),
                })
                .returning();
              registrationId = insertedReg.id;
            }

            await tx.insert(faceEmbeddings).values({
              registrationId,
              studentId: st.id,
              modelName: 'Adaptive-Teacher-Verified-Crop',
              embeddingVersion: 'adaptive-v1',
              embeddingDigest: storedCrop.checksum.slice(0, 24),
              vectorJson: JSON.stringify({
                checksum: storedCrop.checksum,
                engine: 'TEACHER_CORRECTION',
                source: 'ADAPTIVE_CROP',
                sessionId: session.id,
                detectionId: detectionId.trim(),
              }),
              qualityScore: 0.95,
              isActive: true,
            });
          }

          const [fb] = await tx
            .insert(aiRecognitionFeedback)
            .values({
              sessionId: session.id,
              detectionId: detectionId.trim(),
              feedbackType,
              originalStudentId,
              originalMatchCategory: originalMatchCategory || null,
              originalConfidence,
              correctedStudentId: st.id,
              faceCropPath: storedCrop?.relativePath ?? null,
              boundingBoxJson: boundingBoxJson || null,
              teacherId: teacher.id,
              notes:
                notes?.trim() ||
                `Teacher verified face as ${st.fullName} (${st.usn})`,
              appliedToGallery: Boolean(storedCrop),
            })
            .returning();

          return fb;
        });

        await writeAuditLog({
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'AI_ADAPTIVE_LEARN_STUDENT',
          entityType: 'ai_recognition_feedback',
          entityId: result.id,
          newValue: {
            feedbackType,
            studentId: st.id,
            usn: st.usn,
            hasCrop: Boolean(storedCrop),
          },
          reason: result.notes ?? undefined,
          ipAddress: req.ip,
        });

        return res.json({
          ok: true,
          feedbackType,
          feedback: {
            ...result,
            cropUrl: result.faceCropPath
              ? `/api/files/feedback-crop/${result.id}`
              : null,
          },
          student: { id: st.id, usn: st.usn, fullName: st.fullName },
        });
      }

      if (actionType === 'TEACH_KNOWN_PERSON') {
        const allowedCategories = new Set([
          'VISITOR',
          'GUEST_LECTURER',
          'UNREGISTERED_STUDENT',
          'STAFF',
          'UNKNOWN_RECURRING',
        ]);
        const cleanCategory =
          category && allowedCategories.has(category) ? category : 'VISITOR';
        const existingPersonId =
          rawKnownPersonId && Number.isInteger(Number(rawKnownPersonId))
            ? Number(rawKnownPersonId)
            : null;

        let savedKpPath: string | null = null;
        if (cropFile) {
          const saved = saveBufferToBucket(
            'learned_faces',
            `kp_ses_${session.id}`,
            cropFile.mimetype,
            cropFile.buffer
          );
          savedKpPath = saved.relativePath;
        }

        if (existingPersonId) {
          const [existingKp] = await db
            .select()
            .from(knownPersons)
            .where(
              and(
                eq(knownPersons.id, existingPersonId),
                eq(knownPersons.isActive, true)
              )
            )
            .limit(1);
          if (!existingKp) {
            return res.status(404).json({ error: 'Learned person not found.' });
          }

          const { updatedKp, fb } = await db.transaction(async (tx) => {
            const [kp] = await tx
              .update(knownPersons)
              .set({
                label: label?.trim() || existingKp.label,
                category: category ? cleanCategory : existingKp.category,
                notes: notes !== undefined ? notes.trim() || null : existingKp.notes,
                referencePhotoPath: savedKpPath ?? existingKp.referencePhotoPath,
                referenceMimeType: cropFile
                  ? cropFile.mimetype
                  : existingKp.referenceMimeType,
                sampleCount: existingKp.sampleCount + 1,
                lastSeenAt: new Date(),
                updatedAt: new Date(),
              })
              .where(eq(knownPersons.id, existingKp.id))
              .returning();

            const [feedbackRow] = await tx
              .insert(aiRecognitionFeedback)
              .values({
                sessionId: session.id,
                detectionId: detectionId.trim(),
                feedbackType: 'UNKNOWN_LEARNED_PERSON',
                originalStudentId,
                originalMatchCategory: originalMatchCategory || null,
                originalConfidence,
                learnedPersonId: kp.id,
                faceCropPath: savedKpPath ?? kp.referencePhotoPath,
                boundingBoxJson: boundingBoxJson || null,
                teacherId: teacher.id,
                notes:
                  notes?.trim() ||
                  `Updated learned person sighting: ${kp.label} (${kp.personCode})`,
                appliedToGallery: true,
              })
              .returning();

            return { updatedKp: kp, fb: feedbackRow };
          });

          await writeAuditLog({
            actorUserId: req.authUser!.id,
            actorRole: req.authUser!.role,
            action: 'AI_ADAPTIVE_UPDATE_KNOWN_PERSON',
            entityType: 'known_persons',
            entityId: updatedKp.id,
            newValue: {
              label: updatedKp.label,
              category: updatedKp.category,
              sampleCount: updatedKp.sampleCount,
            },
            ipAddress: req.ip,
          });

          return res.json({
            ok: true,
            feedbackType: 'UNKNOWN_LEARNED_PERSON',
            knownPerson: {
              ...updatedKp,
              photoUrl: `/api/files/learned-face/${updatedKp.id}?v=${Date.now()}`,
            },
            feedback: fb,
          });
        }

        // Create a brand new learned unknown person
        const cleanLabel = label?.trim();
        if (!cleanLabel) {
          return res.status(400).json({
            error: 'A name or label (e.g., "Guest Lecturer - Dr. Rao") is required.',
          });
        }
        if (!savedKpPath || !cropFile) {
          return res.status(400).json({
            error: 'A cropped face image is required to learn a new unknown person.',
          });
        }

        const personCode = `KP-${crypto
          .randomBytes(3)
          .toString('hex')
          .toUpperCase()}`;

        const { createdKp, fb } = await db.transaction(async (tx) => {
          const [kp] = await tx
            .insert(knownPersons)
            .values({
              personCode,
              label: cleanLabel,
              category: cleanCategory,
              notes: notes?.trim() || null,
              referencePhotoPath: savedKpPath!,
              referenceMimeType: cropFile.mimetype,
              sampleCount: 1,
              createdByTeacherId: teacher.id,
              isActive: true,
              lastSeenAt: new Date(),
            })
            .returning();

          const [feedbackRow] = await tx
            .insert(aiRecognitionFeedback)
            .values({
              sessionId: session.id,
              detectionId: detectionId.trim(),
              feedbackType: 'UNKNOWN_LEARNED_PERSON',
              originalStudentId,
              originalMatchCategory: originalMatchCategory || null,
              originalConfidence,
              learnedPersonId: kp.id,
              faceCropPath: savedKpPath,
              boundingBoxJson: boundingBoxJson || null,
              teacherId: teacher.id,
              notes:
                notes?.trim() ||
                `Learned new ${cleanCategory.toLowerCase().replace(/_/g, ' ')}: ${cleanLabel}`,
              appliedToGallery: true,
            })
            .returning();

          return { createdKp: kp, fb: feedbackRow };
        });

        await writeAuditLog({
          actorUserId: req.authUser!.id,
          actorRole: req.authUser!.role,
          action: 'AI_ADAPTIVE_LEARN_KNOWN_PERSON',
          entityType: 'known_persons',
          entityId: createdKp.id,
          newValue: {
            personCode: createdKp.personCode,
            label: createdKp.label,
            category: createdKp.category,
          },
          ipAddress: req.ip,
        });

        return res.json({
          ok: true,
          feedbackType: 'UNKNOWN_LEARNED_PERSON',
          knownPerson: {
            ...createdKp,
            photoUrl: `/api/files/learned-face/${createdKp.id}?v=${Date.now()}`,
          },
          feedback: fb,
        });
      }

      // MARK_FALSE_POSITIVE
      let rejectedCropPath: string | null = null;
      if (cropFile) {
        const saved = saveBufferToBucket(
          'learned_faces',
          `fp_ses_${session.id}`,
          cropFile.mimetype,
          cropFile.buffer
        );
        rejectedCropPath = saved.relativePath;
      }

      const [fpRow] = await db
        .insert(aiRecognitionFeedback)
        .values({
          sessionId: session.id,
          detectionId: detectionId.trim(),
          feedbackType: 'FALSE_POSITIVE_REJECTED',
          originalStudentId,
          originalMatchCategory: originalMatchCategory || null,
          originalConfidence,
          faceCropPath: rejectedCropPath,
          boundingBoxJson: boundingBoxJson || null,
          teacherId: teacher.id,
          notes:
            notes?.trim() ||
            'Teacher marked detection as non-face false positive.',
          appliedToGallery: true,
        })
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'AI_ADAPTIVE_FALSE_POSITIVE',
        entityType: 'ai_recognition_feedback',
        entityId: fpRow.id,
        newValue: { detectionId: detectionId.trim(), sessionId: session.id },
        ipAddress: req.ip,
      });

      return res.json({ ok: true, feedbackType: 'FALSE_POSITIVE_REJECTED', feedback: fpRow });
    } catch (error) {
      console.error('Adaptive AI learning failed:', error);
      return res.status(500).json({ error: 'Failed to save AI learning feedback.' });
    }
  }
);

// 5D: Teacher Verification & Transactional Publishing
teacherRouter.post(
  '/teacher/attendance/publish/:sessionId',
  async (req: AuthRequest, res) => {
    try {
      const sessionId = Number(req.params.sessionId);
      if (!Number.isInteger(sessionId)) {
        return res.status(400).json({ error: 'Invalid session ID.' });
      }
      const teacher = await resolveTeacherContext(req);
      if (!teacher) {
        return res.status(404).json({ error: 'Teacher profile not found.' });
      }

      const [session] = await db
        .select()
        .from(attendanceSessions)
        .where(eq(attendanceSessions.id, sessionId))
        .limit(1);
      if (!session || session.isDeleted) {
        return res.status(404).json({ error: 'Attendance session not found.' });
      }
      if (session.processingStatus === 'PUBLISHED') {
        return res.status(409).json({ error: 'Attendance session has already been published.' });
      }

      if (req.authUser!.role !== 'ADMIN' && session.teacherId !== teacher.id) {
        return res.status(403).json({ error: 'You do not own this attendance session.' });
      }

      const { records, corrections } = req.body as {
        records?: Array<{
          studentId: number;
          status: 'PRESENT' | 'ABSENT' | 'NEEDS_VERIFICATION' | 'EXCUSED';
          recognitionConfidence?: number | null;
          livenessStatus?: string;
          livenessNote?: string;
          faceBoundingBox?: unknown;
          isDuplicateCandidate?: boolean;
        }>;
        corrections?: Array<{
          studentId: number;
          aiProposedStatus?: string;
          finalStatus: string;
          note?: string;
        }>;
      };

      if (!Array.isArray(records) || records.length === 0) {
        return res.status(400).json({ error: 'Attendance records list is required.' });
      }

      // Deduplicate studentIds in payload to prevent accidental duplicates
      const deduped = new Map<number, (typeof records)[number]>();
      for (const rec of records) {
        if (Number.isInteger(rec.studentId)) {
          deduped.set(rec.studentId, rec);
        }
      }

      const [currentAcademicYear] = await db
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(eq(academicYears.isCurrent, true))
        .limit(1);
      if (!currentAcademicYear) {
        return res.status(400).json({ error: 'No current academic year is configured.' });
      }
      const roster = await db
        .select({ id: students.id })
        .from(studentEnrollments)
        .innerJoin(students, eq(studentEnrollments.studentId, students.id))
        .where(
          and(
            eq(studentEnrollments.subjectId, session.subjectId),
            eq(studentEnrollments.sectionId, session.sectionId),
            eq(studentEnrollments.academicYearId, currentAcademicYear.id),
            eq(students.status, 'ACTIVE')
          )
        );
      const rosterIds = new Set(roster.map((student) => student.id));
      if (
        deduped.size !== rosterIds.size ||
        [...deduped.keys()].some((studentId) => !rosterIds.has(studentId)) ||
        [...deduped.values()].some(
          (record) => !['PRESENT', 'ABSENT', 'NEEDS_VERIFICATION', 'EXCUSED'].includes(record.status)
        )
      ) {
        return res.status(400).json({
          error: 'Attendance must contain exactly one valid status for every active student in this class.',
        });
      }

      await db.transaction(async (tx) => {
        for (const rec of deduped.values()) {
          const [existing] = await tx
            .select()
            .from(attendanceRecords)
            .where(
              and(
                eq(attendanceRecords.sessionId, session.id),
                eq(attendanceRecords.studentId, rec.studentId)
              )
            )
            .limit(1);

          if (existing) {
            await tx
              .update(attendanceRecords)
              .set({
                status: rec.status,
                recognitionConfidence: rec.recognitionConfidence ?? existing.recognitionConfidence,
                livenessStatus: rec.livenessStatus ?? existing.livenessStatus,
                livenessNote: rec.livenessNote ?? existing.livenessNote,
                verifiedByTeacher: true,
                updatedAt: new Date(),
              })
              .where(eq(attendanceRecords.id, existing.id));
          } else {
            await tx.insert(attendanceRecords).values({
              sessionId: session.id,
              studentId: rec.studentId,
              subjectId: session.subjectId,
              sectionId: session.sectionId,
              teacherId: session.teacherId,
              sessionDate: session.sessionDate,
              status: rec.status,
              recognitionConfidence: rec.recognitionConfidence ?? null,
              livenessStatus: rec.livenessStatus ?? 'NOT_APPLICABLE_STILL',
              livenessNote: rec.livenessNote ?? 'Teacher verified session attendance.',
              faceBoundingBox: rec.faceBoundingBox
                ? JSON.stringify(rec.faceBoundingBox)
                : null,
              isDuplicateCandidate: Boolean(rec.isDuplicateCandidate),
              verifiedByTeacher: true,
            });
          }
        }

        await tx
          .update(attendanceSessions)
          .set({
            processingStatus: 'PUBLISHED',
            publishedAt: new Date(),
          })
          .where(eq(attendanceSessions.id, session.id));

        if (Array.isArray(corrections) && corrections.length > 0) {
          const existingSessionFeedback = await tx
            .select()
            .from(aiRecognitionFeedback)
            .where(eq(aiRecognitionFeedback.sessionId, session.id));
          const alreadyLoggedStudents = new Set(
            existingSessionFeedback
              .map((f) => f.correctedStudentId ?? f.originalStudentId)
              .filter((id): id is number => Boolean(id))
          );

          for (const corr of corrections) {
            if (
              !Number.isInteger(corr.studentId) ||
              !corr.aiProposedStatus ||
              corr.aiProposedStatus === corr.finalStatus ||
              alreadyLoggedStudents.has(corr.studentId)
            ) {
              continue;
            }
            alreadyLoggedStudents.add(corr.studentId);
            const feedbackType =
              corr.aiProposedStatus === 'PRESENT' && corr.finalStatus === 'ABSENT'
                ? 'MISIDENTIFICATION_CORRECTED'
                : 'UNCERTAIN_CONFIRMED';
            await tx.insert(aiRecognitionFeedback).values({
              sessionId: session.id,
              detectionId: `roster_${corr.studentId}`,
              feedbackType,
              originalStudentId:
                corr.aiProposedStatus === 'PRESENT' ? corr.studentId : null,
              correctedStudentId:
                corr.finalStatus === 'PRESENT' ? corr.studentId : null,
              teacherId: teacher.id,
              notes:
                corr.note?.trim() ||
                `Roster status adjusted by teacher from ${corr.aiProposedStatus} to ${corr.finalStatus}`,
              appliedToGallery: false,
            });
          }
        }
      });

      // Notify enrolled students & check threshold alerts
      const threshold = await getSystemThresholdPercent();
      const [subj] = await db
        .select()
        .from(subjects)
        .where(eq(subjects.id, session.subjectId))
        .limit(1);

      const studentIds = Array.from(deduped.keys());
      const studentRows =
        studentIds.length > 0
          ? await db.select().from(students).where(inArray(students.id, studentIds))
          : [];
      const studentMap = new Map(studentRows.map((s) => [s.id, s]));

      for (const rec of deduped.values()) {
        const st = studentMap.get(rec.studentId);
        if (!st) continue;
        await createNotification({
          userId: st.userId,
          title: `Attendance Published · ${subj?.code ?? 'Subject'}`,
          message: `Your attendance for ${subj?.name ?? 'class'} on ${session.sessionDate} (${session.sessionTime}) was recorded as ${rec.status.replace(/_/g, ' ')}.`,
          category: 'ATTENDANCE',
          relatedEntityType: 'attendance_sessions',
          relatedEntityId: session.id,
        });

        // Compute overall attendance to send automatic threshold alert if below threshold
        const allStRecs = await db
          .select()
          .from(attendanceRecords)
          .where(eq(attendanceRecords.studentId, st.id));
        if (allStRecs.length >= 3) {
          const present = allStRecs.filter(
            (r) => r.status === 'PRESENT' || r.status === 'EXCUSED'
          ).length;
          const pct = (present / allStRecs.length) * 100;
          if (pct < threshold) {
            await createNotification({
              userId: st.userId,
              title: 'Attendance Shortage Warning',
              message: `Your overall attendance is ${pct.toFixed(1)}%, below the configured ${threshold}% threshold.`,
              category: 'THRESHOLD_ALERT',
              relatedEntityType: 'students',
              relatedEntityId: st.id,
            });
          }
        }
      }

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'ATTENDANCE_SESSION_PUBLISHED',
        entityType: 'attendance_sessions',
        entityId: session.id,
        newValue: { recordCount: deduped.size, sessionDate: session.sessionDate },
        reason: 'Teacher verified and published session attendance',
        ipAddress: req.ip,
      });

      return res.json({
        ok: true,
        sessionId: session.id,
        publishedCount: deduped.size,
      });
    } catch (error) {
      console.error('Publish attendance failed:', error);
      return res.status(500).json({ error: 'Failed to publish attendance session.' });
    }
  }
);

// Teacher Attendance Sessions & Records
teacherRouter.get('/teacher/sessions', async (req: AuthRequest, res) => {
  try {
    const teacher = await resolveTeacherContext(req);
    if (!teacher) return res.status(404).json({ error: 'Teacher not found.' });

    const [sessionRows, subjRows, secRows, recRows] = await Promise.all([
      req.authUser!.role === 'ADMIN'
        ? db
            .select()
            .from(attendanceSessions)
            .where(eq(attendanceSessions.isDeleted, false))
            .orderBy(desc(attendanceSessions.sessionDate), desc(attendanceSessions.id))
        : db
            .select()
            .from(attendanceSessions)
            .where(
              and(
                eq(attendanceSessions.teacherId, teacher.id),
                eq(attendanceSessions.isDeleted, false)
              )
            )
            .orderBy(desc(attendanceSessions.sessionDate), desc(attendanceSessions.id)),
      db.select().from(subjects),
      db.select().from(sections),
      db.select().from(attendanceRecords),
    ]);

    const subjMap = new Map(subjRows.map((s) => [s.id, s]));
    const secMap = new Map(secRows.map((s) => [s.id, s]));

    return res.json({
      sessions: sessionRows.map((s) => {
        const recs = recRows.filter((r) => r.sessionId === s.id);
        return {
          ...s,
          subjectCode: subjMap.get(s.subjectId)?.code ?? '',
          subjectName: subjMap.get(s.subjectId)?.name ?? '',
          sectionName: secMap.get(s.sectionId)?.name ?? '',
          photoUrl: `/api/files/session-photo/${s.id}`,
          totalStudents: recs.length,
          presentCount: recs.filter(
            (r) => r.status === 'PRESENT' || r.status === 'EXCUSED'
          ).length,
          absentCount: recs.filter((r) => r.status === 'ABSENT').length,
          needsVerificationCount: recs.filter(
            (r) => r.status === 'NEEDS_VERIFICATION'
          ).length,
        };
      }),
    });
  } catch (error) {
    console.error('Teacher sessions failed:', error);
    return res.status(500).json({ error: 'Failed to load attendance sessions.' });
  }
});

teacherRouter.get('/teacher/sessions/:sessionId', async (req: AuthRequest, res) => {
  try {
    const sessionId = Number(req.params.sessionId);
    const teacher = await resolveTeacherContext(req);
    if (!teacher || !Number.isInteger(sessionId)) {
      return res.status(400).json({ error: 'Invalid request.' });
    }

    const [session] = await db
      .select()
      .from(attendanceSessions)
      .where(eq(attendanceSessions.id, sessionId))
      .limit(1);
    if (!session || session.isDeleted) {
      return res.status(404).json({ error: 'Session not found.' });
    }

    if (req.authUser!.role !== 'ADMIN' && session.teacherId !== teacher.id) {
      return res.status(403).json({ error: 'Access denied to this session.' });
    }

    const [recs, studentRows, subjRows, secRows] = await Promise.all([
      db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.sessionId, session.id)),
      db.select().from(students),
      db.select().from(subjects),
      db.select().from(sections),
    ]);

    const stMap = new Map(studentRows.map((s) => [s.id, s]));
    const subj = subjRows.find((s) => s.id === session.subjectId);
    const sec = secRows.find((s) => s.id === session.sectionId);

    return res.json({
      session: {
        ...session,
        subjectCode: subj?.code ?? '',
        subjectName: subj?.name ?? '',
        sectionName: sec?.name ?? '',
        photoUrl: `/api/files/session-photo/${session.id}`,
      },
      records: recs.map((r) => ({
        ...r,
        usn: stMap.get(r.studentId)?.usn ?? '',
        studentName: stMap.get(r.studentId)?.fullName ?? '',
      })),
    });
  } catch (error) {
    console.error('Get teacher session detail failed:', error);
    return res.status(500).json({ error: 'Failed to load session records.' });
  }
});

// 5E: Absence Analytics
teacherRouter.get('/teacher/analytics', async (req: AuthRequest, res) => {
  try {
    const teacher = await resolveTeacherContext(req);
    if (!teacher) return res.status(404).json({ error: 'Teacher not found.' });

    const { subjectId, sectionId, startDate, endDate, minPercent, maxPercent, search } =
      req.query as Record<string, string | undefined>;

    const [assignments, subjRows, secRows, allStudents, allRecords, threshold] =
      await Promise.all([
        req.authUser!.role === 'ADMIN'
          ? db.select().from(teacherSubjectAssignments)
          : db
              .select()
              .from(teacherSubjectAssignments)
              .where(eq(teacherSubjectAssignments.teacherId, teacher.id)),
        db.select().from(subjects),
        db.select().from(sections),
        db.select().from(students),
        db.select().from(attendanceRecords),
        getSystemThresholdPercent(),
      ]);

    const allowedSectionIds = new Set(assignments.map((a) => a.sectionId));
    const allowedSubjectIds = new Set(assignments.map((a) => a.subjectId));

    let scopedRecords = allRecords.filter(
      (r) =>
        allowedSectionIds.has(r.sectionId) && allowedSubjectIds.has(r.subjectId)
    );

    if (subjectId && subjectId !== 'ALL') {
      scopedRecords = scopedRecords.filter((r) => r.subjectId === Number(subjectId));
    }
    if (sectionId && sectionId !== 'ALL') {
      scopedRecords = scopedRecords.filter((r) => r.sectionId === Number(sectionId));
    }
    if (startDate) {
      scopedRecords = scopedRecords.filter((r) => r.sessionDate >= startDate);
    }
    if (endDate) {
      scopedRecords = scopedRecords.filter((r) => r.sessionDate <= endDate);
    }

    const scopedStudents = allStudents.filter((st) => {
      if (!allowedSectionIds.has(st.sectionId)) return false;
      if (sectionId && sectionId !== 'ALL' && st.sectionId !== Number(sectionId)) {
        return false;
      }
      if (search?.trim()) {
        const q = search.trim().toLowerCase();
        return (
          st.fullName.toLowerCase().includes(q) || st.usn.toLowerCase().includes(q)
        );
      }
      return true;
    });

    const subjMap = new Map(subjRows.map((s) => [s.id, s]));
    const secMap = new Map(secRows.map((s) => [s.id, s]));

    let studentAnalytics = scopedStudents.map((st) => {
      const stRecs = scopedRecords.filter((r) => r.studentId === st.id);
      const total = stRecs.length;
      const present = stRecs.filter((r) => r.status === 'PRESENT').length;
      const excused = stRecs.filter((r) => r.status === 'EXCUSED').length;
      const absent = stRecs.filter((r) => r.status === 'ABSENT').length;
      const pending = stRecs.filter(
        (r) => r.status === 'PENDING_CORRECTION' || r.status === 'NEEDS_VERIFICATION'
      ).length;
      const pct =
        total > 0 ? Number((((present + excused) / total) * 100).toFixed(1)) : 100;

      return {
        studentId: st.id,
        usn: st.usn,
        fullName: st.fullName,
        sectionName: secMap.get(st.sectionId)?.name ?? '',
        totalClasses: total,
        presentCount: present,
        excusedCount: excused,
        absentCount: absent,
        pendingCount: pending,
        attendancePercent: pct,
        belowThreshold: total > 0 && pct < threshold,
        approachingShortage: total > 0 && pct >= threshold && pct < threshold + 5,
      };
    });

    const minP = minPercent ? Number(minPercent) : 0;
    const maxP = maxPercent ? Number(maxPercent) : 100;
    studentAnalytics = studentAnalytics.filter(
      (s) => s.attendancePercent >= minP && s.attendancePercent <= maxP
    );

    const absenceRanking = [...studentAnalytics].sort(
      (a, b) => b.absentCount - a.absentCount
    );
    const lowestPercentRanking = [...studentAnalytics].sort(
      (a, b) => a.attendancePercent - b.attendancePercent
    );

    // Subject-wise stats
    const subjectStats = Array.from(allowedSubjectIds).map((subId) => {
      const subRecs = scopedRecords.filter((r) => r.subjectId === subId);
      const present = subRecs.filter(
        (r) => r.status === 'PRESENT' || r.status === 'EXCUSED'
      ).length;
      const absent = subRecs.filter((r) => r.status === 'ABSENT').length;
      const subj = subjMap.get(subId);
      return {
        subjectId: subId,
        subjectCode: subj?.code ?? '',
        subjectName: subj?.name ?? '',
        totalRecords: subRecs.length,
        presentCount: present,
        absentCount: absent,
        attendancePercent:
          subRecs.length > 0 ? Number(((present / subRecs.length) * 100).toFixed(1)) : 0,
      };
    });

    // Trend by date
    const dateMap = new Map<string, { present: number; absent: number; total: number }>();
    for (const r of scopedRecords) {
      const curr = dateMap.get(r.sessionDate) || { present: 0, absent: 0, total: 0 };
      curr.total += 1;
      if (r.status === 'PRESENT' || r.status === 'EXCUSED') curr.present += 1;
      if (r.status === 'ABSENT') curr.absent += 1;
      dateMap.set(r.sessionDate, curr);
    }
    const trendData = Array.from(dateMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, val]) => ({
        date,
        attendancePercent:
          val.total > 0 ? Number(((val.present / val.total) * 100).toFixed(1)) : 0,
        present: val.present,
        absent: val.absent,
      }));

    const totalPresent = scopedRecords.filter((r) => r.status === 'PRESENT').length;
    const totalAbsent = scopedRecords.filter((r) => r.status === 'ABSENT').length;
    const totalExcused = scopedRecords.filter((r) => r.status === 'EXCUSED').length;
    const totalPending = scopedRecords.filter(
      (r) => r.status === 'PENDING_CORRECTION' || r.status === 'NEEDS_VERIFICATION'
    ).length;

    const distinctSessions = new Set(scopedRecords.map((r) => r.sessionId)).size;

    return res.json({
      configuredThreshold: threshold,
      summary: {
        totalClassesConducted: distinctSessions,
        averageClassAttendance:
          scopedRecords.length > 0
            ? Number((((totalPresent + totalExcused) / scopedRecords.length) * 100).toFixed(1))
            : 0,
        belowThresholdCount: studentAnalytics.filter((s) => s.belowThreshold).length,
        approachingShortageCount: studentAnalytics.filter((s) => s.approachingShortage).length,
      },
      absenceRanking,
      lowestPercentRanking,
      subjectStats,
      trendData,
      distribution: [
        { name: 'Present', value: totalPresent },
        { name: 'Absent', value: totalAbsent },
        { name: 'Excused', value: totalExcused },
        { name: 'Needs Review', value: totalPending },
      ].filter((d) => d.value > 0),
    });
  } catch (error) {
    console.error('Teacher analytics failed:', error);
    return res.status(500).json({ error: 'Failed to load analytics.' });
  }
});

// 5F: Teacher Student Management (Authorized sections only)
teacherRouter.get('/teacher/students', async (req: AuthRequest, res) => {
  try {
    const teacher = await resolveTeacherContext(req);
    if (!teacher) return res.status(404).json({ error: 'Teacher not found.' });

    const assignments =
      req.authUser!.role === 'ADMIN'
        ? await db.select().from(teacherSubjectAssignments)
        : await db
            .select()
            .from(teacherSubjectAssignments)
            .where(eq(teacherSubjectAssignments.teacherId, teacher.id));
    const allowedSecIds = Array.from(new Set(assignments.map((a) => a.sectionId)));

    const [studentRows, parentRows, deptRows, semRows, secRows, regRows, logs] =
      await Promise.all([
        allowedSecIds.length > 0
          ? db.select().from(students).where(inArray(students.sectionId, allowedSecIds))
          : Promise.resolve([]),
        db.select().from(parentsGuardians),
        db.select().from(departments),
        db.select().from(semesters),
        db.select().from(sections),
        db.select().from(faceRegistrations),
        db
          .select()
          .from(auditLogs)
          .where(eq(auditLogs.entityType, 'students'))
          .orderBy(desc(auditLogs.createdAt))
          .limit(80),
      ]);

    const parentMap = new Map(parentRows.map((p) => [p.studentId, p]));
    const deptMap = new Map(deptRows.map((d) => [d.id, d]));
    const semMap = new Map(semRows.map((s) => [s.id, s]));
    const secMap = new Map(secRows.map((s) => [s.id, s]));
    const regMap = new Map(regRows.map((r) => [r.studentId, r]));

    return res.json({
      students: studentRows.map((st) => ({
        ...st,
        departmentName: deptMap.get(st.departmentId)?.name ?? '',
        departmentCode: deptMap.get(st.departmentId)?.code ?? '',
        semesterName: semMap.get(st.semesterId)?.name ?? '',
        sectionName: secMap.get(st.sectionId)?.name ?? '',
        parents: parentMap.get(st.id) ?? null,
        faceRegistration: regMap.get(st.id) ?? null,
        photoEndpoint: st.profilePhotoUrl
          ? st.profilePhotoUrl.startsWith('/src/')
            ? st.profilePhotoUrl
            : `/api/files/student-photo/${st.id}`
          : null,
        changeHistory: logs.filter((l) => l.entityId === String(st.id)).slice(0, 10),
      })),
    });
  } catch (error) {
    console.error('Teacher list students failed:', error);
    return res.status(500).json({ error: 'Failed to load students.' });
  }
});

teacherRouter.post('/teacher/students', async (req: AuthRequest, res) => {
  try {
    const teacher = await resolveTeacherContext(req);
    if (!teacher) {
      return res.status(404).json({ error: 'Teacher not found.' });
    }

    const {
      usn,
      fullName,
      email,
      dob,
      gender,
      phone,
      address,
      sectionId,
      fatherName,
      fatherPhone,
      motherName,
      motherPhone,
      emergencyContact,
      password,
    } = req.body as Record<string, string | number | undefined>;

    const secId = Number(sectionId);
    if (!usn || !fullName || !email || !Number.isInteger(secId)) {
      return res.status(400).json({ error: 'USN, name, email, and section are required.' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({
        error: 'Initial student login password must be at least 8 characters long.',
      });
    }

    if (
      req.authUser!.role !== 'ADMIN' &&
      !(await isTeacherAssignedToSection(teacher.id, secId))
    ) {
      return res
        .status(403)
        .json({ error: 'You can only add students to your assigned sections.' });
    }

    const [secRow] = await db.select().from(sections).where(eq(sections.id, secId)).limit(1);
    if (!secRow) return res.status(404).json({ error: 'Section not found.' });

    const [ay] = await db
      .select()
      .from(academicYears)
      .orderBy(desc(academicYears.isCurrent), asc(academicYears.id))
      .limit(1);
    if (!ay) {
      return res
        .status(400)
        .json({ error: 'No academic year configured. Ask an Admin to create an academic year first.' });
    }
    const ayId = ay.id;
    const cleanEmail = String(email).trim().toLowerCase();

    const created = await db.transaction(async (tx) => {
      const [userRow] = await tx
        .insert(users)
        .values({
          email: cleanEmail,
          passwordHash: hashPassword(password),
          fullName: String(fullName).trim(),
          role: 'STUDENT',
          status: 'ACTIVE',
        })
        .returning();

      const [st] = await tx
        .insert(students)
        .values({
          userId: userRow.id,
          usn: String(usn).trim().toUpperCase(),
          fullName: String(fullName).trim(),
          dob: String(dob || '2005-01-01'),
          gender: gender ? String(gender) : null,
          email: cleanEmail,
          phone: String(phone || '+91 90000 00000'),
          address: String(address || 'Campus Hostel'),
          departmentId: secRow.departmentId,
          semesterId: secRow.semesterId,
          sectionId: secId,
          academicYearId: ayId,
        })
        .returning();

      await tx.insert(parentsGuardians).values({
        studentId: st.id,
        fatherName: String(fatherName || 'Parent'),
        fatherPhone: String(fatherPhone || '+91 90000 00001'),
        motherName: String(motherName || 'Parent'),
        motherPhone: String(motherPhone || '+91 90000 00002'),
        emergencyContact: String(emergencyContact || fatherPhone || '+91 90000 00001'),
      });

      await tx.insert(faceRegistrations).values({
        studentId: st.id,
        consentGranted: false,
        status: 'PENDING',
        registeredByTeacherId: teacher.id,
      });

      const matchingSubjects = await tx
        .select()
        .from(subjects)
        .where(
          and(
            eq(subjects.departmentId, secRow.departmentId),
            eq(subjects.semesterId, secRow.semesterId)
          )
        );
      for (const s of matchingSubjects) {
        await tx.insert(studentEnrollments).values({
          studentId: st.id,
          subjectId: s.id,
          sectionId: secId,
          academicYearId: ayId,
        });
      }

      return st;
    });

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: 'TEACHER_CREATE_STUDENT',
      entityType: 'students',
      entityId: created.id,
      newValue: { usn: created.usn, fullName: created.fullName },
      reason: 'Added by authorized subject teacher',
    });

    return res.status(201).json(created);
  } catch (error: unknown) {
    console.error('Teacher add student failed:', error);
    const pgCode = (error as { code?: string })?.code;
    if (pgCode === '23505') {
      return res.status(400).json({ error: 'A student with this USN or email already exists.' });
    }
    return res.status(400).json({ error: 'Could not add student. Check section and academic year configuration.' });
  }
});

teacherRouter.patch('/teacher/students/:studentId', async (req: AuthRequest, res) => {
  try {
    const studentId = Number(req.params.studentId);
    const teacher = await resolveTeacherContext(req);
    if (!teacher || !teacher.canEditStudents || !Number.isInteger(studentId)) {
      return res.status(403).json({ error: 'Not authorized to edit student records.' });
    }

    const [existing] = await db
      .select()
      .from(students)
      .where(eq(students.id, studentId))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Student not found.' });

    if (
      req.authUser!.role !== 'ADMIN' &&
      !(await isTeacherAssignedToSection(teacher.id, existing.sectionId))
    ) {
      return res
        .status(403)
        .json({ error: 'Student does not belong to your assigned classes.' });
    }

    const {
      fullName,
      dob,
      gender,
      phone,
      address,
      fatherName,
      fatherPhone,
      motherName,
      motherPhone,
      guardianName,
      guardianEmail,
      emergencyContact,
      reason,
    } = req.body as Record<string, string | undefined>;

    if (!reason?.trim()) {
      return res
        .status(400)
        .json({ error: 'A modification reason is required for the audit log.' });
    }

    const [existingParents] = await db
      .select()
      .from(parentsGuardians)
      .where(eq(parentsGuardians.studentId, studentId))
      .limit(1);

    const updatedStudent = await db.transaction(async (tx) => {
      const [st] = await tx
        .update(students)
        .set({
          fullName: fullName?.trim() || existing.fullName,
          dob: dob?.trim() || existing.dob,
          gender: gender !== undefined ? gender : existing.gender,
          phone: phone?.trim() || existing.phone,
          address: address?.trim() || existing.address,
          updatedAt: new Date(),
        })
        .where(eq(students.id, studentId))
        .returning();

      if (existingParents) {
        await tx
          .update(parentsGuardians)
          .set({
            fatherName: fatherName?.trim() || existingParents.fatherName,
            fatherPhone: fatherPhone?.trim() || existingParents.fatherPhone,
            motherName: motherName?.trim() || existingParents.motherName,
            motherPhone: motherPhone?.trim() || existingParents.motherPhone,
            guardianName:
              guardianName !== undefined ? guardianName : existingParents.guardianName,
            guardianEmail:
              guardianEmail !== undefined
                ? guardianEmail
                : existingParents.guardianEmail,
            emergencyContact:
              emergencyContact?.trim() || existingParents.emergencyContact,
            updatedAt: new Date(),
          })
          .where(eq(parentsGuardians.studentId, studentId));
      } else {
        await tx.insert(parentsGuardians).values({
          studentId,
          fatherName: fatherName?.trim() || 'Parent',
          fatherPhone: fatherPhone?.trim() || existing.phone,
          motherName: motherName?.trim() || 'Parent',
          motherPhone: motherPhone?.trim() || existing.phone,
          guardianName: guardianName?.trim() || null,
          guardianEmail: guardianEmail?.trim() || null,
          emergencyContact: emergencyContact?.trim() || fatherPhone?.trim() || existing.phone,
        });
      }

      return st;
    });

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: 'TEACHER_UPDATE_STUDENT_PROFILE',
      entityType: 'students',
      entityId: studentId,
      previousValue: { student: existing, parents: existingParents },
      newValue: {
        fullName: updatedStudent.fullName,
        phone: updatedStudent.phone,
        address: updatedStudent.address,
        fatherPhone,
        motherPhone,
        emergencyContact,
      },
      reason: reason.trim(),
      ipAddress: req.ip,
    });

    return res.json(updatedStudent);
  } catch (error) {
    console.error('Teacher update student failed:', error);
    return res.status(500).json({ error: 'Failed to update student profile.' });
  }
});

// Separate profile photo vs biometric sample upload (never deletes old embeddings when changing profile photo)
teacherRouter.post(
  '/teacher/students/:studentId/photo',
  upload.single('photo'),
  async (req: AuthRequest, res) => {
    try {
      const studentId = Number(req.params.studentId);
      const teacher = await resolveTeacherContext(req);
      if (!teacher || !teacher.canEditStudents || !Number.isInteger(studentId)) {
        return res.status(403).json({ error: 'Not authorized to manage student photos.' });
      }

      const [student] = await db
        .select()
        .from(students)
        .where(eq(students.id, studentId))
        .limit(1);
      if (!student) return res.status(404).json({ error: 'Student not found.' });

      if (
        req.authUser!.role !== 'ADMIN' &&
        !(await isTeacherAssignedToSection(teacher.id, student.sectionId))
      ) {
        return res.status(403).json({ error: 'Student not in your assigned classes.' });
      }

      if (!req.file) {
        return res.status(400).json({ error: 'Photograph file is required.' });
      }
      if (
        !ALLOWED_IMAGE_MIMES.has(req.file.mimetype.toLowerCase()) ||
        !verifyImageMagicBytes(req.file.buffer, req.file.mimetype)
      ) {
        return res.status(400).json({ error: 'Invalid image format.' });
      }

      const { photoType, consentGranted, reason } = req.body as {
        photoType?: 'PROFILE' | 'BIOMETRIC_SAMPLE';
        consentGranted?: string;
        reason?: string;
      };

      const targetType =
        photoType === 'BIOMETRIC_SAMPLE' ? 'BIOMETRIC_SAMPLE' : 'PROFILE';

      if (targetType === 'BIOMETRIC_SAMPLE' && consentGranted !== 'true' && !student.biometricConsent) {
        return res.status(400).json({
          error: 'Explicit student biometric consent is required before registering facial templates.',
        });
      }

      // Validate biometric sample contains exactly 1 clear human face before persisting
      let sampleValidation: Awaited<ReturnType<typeof extractAndValidateBiometricSample>> | null =
        null;
      if (targetType === 'BIOMETRIC_SAMPLE') {
        sampleValidation = await extractAndValidateBiometricSample({
          imageBuffer: req.file.buffer,
          mimeType: req.file.mimetype,
          studentName: student.fullName,
        });
        if (!sampleValidation.valid) {
          return res.status(400).json({
            error: `Biometric sample rejected: ${sampleValidation.reason}`,
          });
        }
      }

      const bucket =
        targetType === 'BIOMETRIC_SAMPLE' ? 'biometric_samples' : 'student_profiles';
      const stored = saveBufferToBucket(
        bucket,
        `stu_${student.usn}`,
        req.file.mimetype,
        req.file.buffer
      );

      await db.transaction(async (tx) => {
        await tx.insert(studentPhotos).values({
          studentId: student.id,
          photoType: targetType,
          storagePath: stored.relativePath,
          checksum: stored.checksum,
          mimeType: req.file!.mimetype,
          uploadedByUserId: req.authUser!.id,
          isActive: true,
        });

        if (targetType === 'PROFILE') {
          // IMPORTANT: Only updates profilePhotoUrl; existing face_embeddings remain untouched!
          await tx
            .update(students)
            .set({
              profilePhotoUrl: stored.relativePath,
              updatedAt: new Date(),
            })
            .where(eq(students.id, student.id));
        } else {
          await tx
            .update(students)
            .set({
              biometricConsent: true,
              biometricConsentAt: student.biometricConsentAt || new Date(),
              updatedAt: new Date(),
            })
            .where(eq(students.id, student.id));

          const [existingReg] = await tx
            .select()
            .from(faceRegistrations)
            .where(eq(faceRegistrations.studentId, student.id))
            .limit(1);

          let regId = existingReg?.id;
          if (existingReg) {
            await tx
              .update(faceRegistrations)
              .set({
                consentGranted: true,
                sampleCount: existingReg.sampleCount + 1,
                status: 'ENROLLED',
                registeredByTeacherId: teacher.id,
                lastVerifiedAt: new Date(),
                updatedAt: new Date(),
              })
              .where(eq(faceRegistrations.id, existingReg.id));
          } else {
            const [newReg] = await tx
              .insert(faceRegistrations)
              .values({
                studentId: student.id,
                consentGranted: true,
                sampleCount: 1,
                status: 'ENROLLED',
                registeredByTeacherId: teacher.id,
                lastVerifiedAt: new Date(),
              })
              .returning();
            regId = newReg.id;
          }

          if (regId && sampleValidation) {
            await tx.insert(faceEmbeddings).values({
              registrationId: regId,
              studentId: student.id,
              modelName: sampleValidation.modelName,
              embeddingVersion: sampleValidation.embeddingVersion,
              embeddingDigest: stored.checksum,
              vectorJson: JSON.stringify({
                checksum: stored.checksum,
                engine: sampleValidation.engine,
                faceCount: sampleValidation.faceCount,
                vector: sampleValidation.vector,
                note: sampleValidation.reason,
              }),
              qualityScore: sampleValidation.qualityScore,
              isActive: true,
            });
          }
        }
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action:
          targetType === 'PROFILE'
            ? 'UPDATE_STUDENT_PROFILE_PHOTO'
            : 'REGISTER_BIOMETRIC_SAMPLE',
        entityType: 'students',
        entityId: student.id,
        newValue: {
          photoType: targetType,
          checksum: stored.checksum,
          validationEngine: sampleValidation?.engine ?? null,
        },
        reason:
          reason?.trim() ||
          (targetType === 'PROFILE'
            ? 'Updated profile photograph (biometric templates preserved)'
            : 'Added biometric sample for face re-registration'),
      });

      return res.json({
        ok: true,
        photoType: targetType,
        photoEndpoint: `/api/files/student-photo/${student.id}`,
        validation: sampleValidation
          ? {
              engine: sampleValidation.engine,
              qualityScore: sampleValidation.qualityScore,
              reason: sampleValidation.reason,
            }
          : null,
      });
    } catch (error) {
      if (error instanceof AiServiceUpstreamError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error('Upload student photo failed:', error);
      return res.status(500).json({ error: 'Failed to upload student photograph.' });
    }
  }
);

// 7. Teacher Correction Request Management
teacherRouter.get('/teacher/corrections', async (req: AuthRequest, res) => {
  try {
    const teacher = await resolveTeacherContext(req);
    if (!teacher) return res.status(404).json({ error: 'Teacher not found.' });

    const [requests, studentRows, subjRows, recordRows] = await Promise.all([
      req.authUser!.role === 'ADMIN'
        ? db
            .select()
            .from(attendanceCorrectionRequests)
            .orderBy(desc(attendanceCorrectionRequests.createdAt))
        : db
            .select()
            .from(attendanceCorrectionRequests)
            .where(eq(attendanceCorrectionRequests.teacherId, teacher.id))
            .orderBy(desc(attendanceCorrectionRequests.createdAt)),
      db.select().from(students),
      db.select().from(subjects),
      db.select().from(attendanceRecords),
    ]);

    const stMap = new Map(studentRows.map((s) => [s.id, s]));
    const subjMap = new Map(subjRows.map((s) => [s.id, s]));
    const recMap = new Map(recordRows.map((r) => [r.id, r]));

    return res.json({
      corrections: requests.map((r) => {
        const st = stMap.get(r.studentId);
        const subj = subjMap.get(r.subjectId);
        const rec = recMap.get(r.attendanceRecordId);
        return {
          ...r,
          studentName: st?.fullName ?? '',
          studentUsn: st?.usn ?? '',
          subjectCode: subj?.code ?? '',
          subjectName: subj?.name ?? '',
          sessionId: rec?.sessionId ?? null,
          sessionPhotoUrl: rec?.sessionId
            ? `/api/files/session-photo/${rec.sessionId}`
            : null,
          supportingDocUrl: r.supportingDocPath
            ? `/api/files/correction-doc/${r.id}`
            : null,
        };
      }),
    });
  } catch (error) {
    console.error('Teacher corrections list failed:', error);
    return res.status(500).json({ error: 'Failed to load correction requests.' });
  }
});

teacherRouter.post(
  '/teacher/corrections/:requestId/decide',
  async (req: AuthRequest, res) => {
    try {
      const requestId = Number(req.params.requestId);
      const teacher = await resolveTeacherContext(req);
      if (!teacher || !teacher.canApproveCorrections || !Number.isInteger(requestId)) {
        return res
          .status(403)
          .json({ error: 'Not authorized to decide correction requests.' });
      }

      const { decision, response } = req.body as {
        decision?: 'APPROVED' | 'REJECTED' | 'UNDER_REVIEW';
        response?: string;
      };
      if (
        !decision ||
        !['APPROVED', 'REJECTED', 'UNDER_REVIEW'].includes(decision) ||
        !response?.trim()
      ) {
        return res.status(400).json({
          error: 'Decision (APPROVED, REJECTED, or UNDER_REVIEW) and response explanation are required.',
        });
      }

      const [corr] = await db
        .select()
        .from(attendanceCorrectionRequests)
        .where(eq(attendanceCorrectionRequests.id, requestId))
        .limit(1);
      if (!corr) return res.status(404).json({ error: 'Correction request not found.' });

      if (req.authUser!.role !== 'ADMIN' && corr.teacherId !== teacher.id) {
        return res
          .status(403)
          .json({ error: 'Only the assigned subject teacher or admin can decide this request.' });
      }

      if (corr.status === 'APPROVED' || corr.status === 'REJECTED') {
        return res.status(400).json({ error: 'This correction request has already been finalized.' });
      }

      const [student] = await db
        .select()
        .from(students)
        .where(eq(students.id, corr.studentId))
        .limit(1);
      const [subj] = await db
        .select()
        .from(subjects)
        .where(eq(subjects.id, corr.subjectId))
        .limit(1);

      const [attRecord] = await db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.id, corr.attendanceRecordId))
        .limit(1);

      await db.transaction(async (tx) => {
        await tx
          .update(attendanceCorrectionRequests)
          .set({
            status: decision,
            teacherResponse: response.trim(),
            reviewedByUserId: req.authUser!.id,
            reviewedAt: decision === 'UNDER_REVIEW' ? null : new Date(),
          })
          .where(eq(attendanceCorrectionRequests.id, corr.id));

        if (decision === 'APPROVED') {
          await tx
            .update(attendanceRecords)
            .set({
              status: corr.requestedStatus,
              verifiedByTeacher: true,
              updatedAt: new Date(),
            })
            .where(eq(attendanceRecords.id, corr.attendanceRecordId));

          if (
            attRecord &&
            corr.requestedStatus === 'PRESENT' &&
            corr.currentStatus !== 'PRESENT'
          ) {
            await tx.insert(aiRecognitionFeedback).values({
              sessionId: attRecord.sessionId,
              detectionId: `correction_${corr.id}`,
              feedbackType: 'CORRECTION_APPROVED',
              correctedStudentId: corr.studentId,
              teacherId: teacher.id,
              notes: `Approved appeal (${corr.currentStatus} -> PRESENT): ${response.trim()}`,
              appliedToGallery: false,
            });
          }
        } else if (decision === 'REJECTED') {
          await tx
            .update(attendanceRecords)
            .set({
              status: corr.currentStatus,
              updatedAt: new Date(),
            })
            .where(eq(attendanceRecords.id, corr.attendanceRecordId));
        }
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: `CORRECTION_REQUEST_${decision}`,
        entityType: 'attendance_records',
        entityId: corr.attendanceRecordId,
        previousValue: { status: corr.currentStatus },
        newValue: {
          status:
            decision === 'APPROVED'
              ? corr.requestedStatus
              : decision === 'REJECTED'
              ? corr.currentStatus
              : 'PENDING_CORRECTION',
        },
        reason: response.trim(),
        ipAddress: req.ip,
      });

      if (student) {
        await createNotification({
          userId: student.userId,
          title: `Correction Request ${decision.replace(/_/g, ' ')}`,
          message: `Your request for ${subj?.code ?? 'Subject'} on ${corr.sessionDate} was marked ${decision.replace(/_/g, ' ')}: "${response.trim()}"`,
          category: 'CORRECTION',
          relatedEntityType: 'attendance_correction_requests',
          relatedEntityId: corr.id,
        });
      }

      return res.json({ ok: true, status: decision });
    } catch (error) {
      console.error('Decide correction failed:', error);
      return res.status(500).json({ error: 'Failed to process correction decision.' });
    }
  }
);

teacherRouter.patch('/teacher/profile', async (req: AuthRequest, res) => {
  try {
    const teacher = await resolveTeacherContext(req);
    if (!teacher) {
      return res.status(404).json({ error: 'Teacher profile not found.' });
    }
    if (req.authUser!.role === 'TEACHER' && teacher.userId !== req.authUser!.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { fullName, phone, designation } = req.body as {
      fullName?: string;
      phone?: string;
      designation?: string;
    };

    const cleanName = fullName !== undefined ? String(fullName).trim() : teacher.fullName;
    const cleanPhone = phone !== undefined ? String(phone).trim() : teacher.phone;
    const cleanDesignation =
      designation !== undefined ? String(designation).trim() : teacher.designation;

    if (!cleanName) {
      return res.status(400).json({ error: 'Full name is required.' });
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(teachers)
        .set({
          fullName: cleanName,
          phone: cleanPhone || teacher.phone,
          designation: cleanDesignation || teacher.designation,
          updatedAt: new Date(),
        })
        .where(eq(teachers.id, teacher.id))
        .returning();

      await tx
        .update(users)
        .set({ fullName: cleanName })
        .where(eq(users.id, teacher.userId));

      return row;
    });

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: 'TEACHER_UPDATE_OWN_PROFILE',
      entityType: 'teachers',
      entityId: teacher.id,
      previousValue: {
        fullName: teacher.fullName,
        phone: teacher.phone,
        designation: teacher.designation,
      },
      newValue: {
        fullName: updated.fullName,
        phone: updated.phone,
        designation: updated.designation,
      },
      reason: 'Faculty self-service profile update',
      ipAddress: req.ip,
    });

    return res.json({
      teacher: {
        ...updated,
        photoEndpoint: updated.profilePhotoUrl
          ? updated.profilePhotoUrl.startsWith('/src/')
            ? updated.profilePhotoUrl
            : `/api/files/teacher-photo/${updated.id}?v=${Date.now()}`
          : '/src/assets/images/avatar_teacher_prof_1796483723550.jpg',
      },
    });
  } catch (error) {
    console.error('Teacher profile update failed:', error);
    return res.status(500).json({ error: 'Failed to update teacher profile.' });
  }
});

teacherRouter.post(
  '/teacher/profile/photo',
  upload.single('photo'),
  async (req: AuthRequest, res) => {
    try {
      const teacher = await resolveTeacherContext(req);
      if (!teacher) {
        return res.status(404).json({ error: 'Teacher profile not found.' });
      }
      if (req.authUser!.role === 'TEACHER' && teacher.userId !== req.authUser!.id) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      if (!req.file || !ALLOWED_IMAGE_MIMES.has(req.file.mimetype)) {
        return res.status(400).json({ error: 'Valid JPEG, PNG, or WEBP photo required.' });
      }
      if (!verifyImageMagicBytes(req.file.buffer, req.file.mimetype)) {
        return res.status(400).json({ error: 'Image content failed signature check.' });
      }

      const saved = saveBufferToBucket(
        'teacher_profiles',
        `teacher_${teacher.id}`,
        req.file.mimetype,
        req.file.buffer
      );

      const [updated] = await db
        .update(teachers)
        .set({ profilePhotoUrl: saved.relativePath, updatedAt: new Date() })
        .where(eq(teachers.id, teacher.id))
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'TEACHER_UPDATE_OWN_PHOTO',
        entityType: 'teachers',
        entityId: teacher.id,
        newValue: { storagePath: saved.relativePath },
        ipAddress: req.ip,
      });

      return res.json({
        teacher: updated,
        photoEndpoint: `/api/files/teacher-photo/${teacher.id}?v=${Date.now()}`,
      });
    } catch (error) {
      console.error('Teacher profile photo upload failed:', error);
      return res.status(500).json({ error: 'Failed to upload profile photo.' });
    }
  }
);

// 8. Adaptive AI Memory & Learned Unknown Persons Management
teacherRouter.get('/teacher/ai-memory', async (req: AuthRequest, res) => {
  try {
    const teacher = await resolveTeacherContext(req);
    if (!teacher) {
      return res.status(404).json({ error: 'Teacher profile not found.' });
    }

    const [kpRows, fbRows, adaptiveEmbRows, allStudentRows] = await Promise.all([
      db
        .select()
        .from(knownPersons)
        .where(eq(knownPersons.isActive, true))
        .orderBy(desc(knownPersons.lastSeenAt)),
      db
        .select()
        .from(aiRecognitionFeedback)
        .orderBy(desc(aiRecognitionFeedback.createdAt))
        .limit(40),
      db
        .select({ id: faceEmbeddings.id })
        .from(faceEmbeddings)
        .where(
          and(
            eq(faceEmbeddings.modelName, 'Adaptive-Teacher-Verified-Crop'),
            eq(faceEmbeddings.isActive, true)
          )
        ),
      db.select().from(students),
    ]);

    const stMap = new Map(allStudentRows.map((s) => [s.id, s]));
    const allKpMap = new Map(kpRows.map((k) => [k.id, k]));

    return res.json({
      knownPersons: kpRows.map((kp) => ({
        ...kp,
        photoUrl: `/api/files/learned-face/${kp.id}?v=${encodeURIComponent(
          String(kp.updatedAt?.getTime?.() ?? kp.id)
        )}`,
      })),
      feedbackHistory: fbRows.map((fb) => {
        const origSt = fb.originalStudentId ? stMap.get(fb.originalStudentId) : undefined;
        const corrSt = fb.correctedStudentId ? stMap.get(fb.correctedStudentId) : undefined;
        const kp = fb.learnedPersonId ? allKpMap.get(fb.learnedPersonId) : undefined;
        return {
          ...fb,
          originalStudentName: origSt?.fullName ?? null,
          originalStudentUsn: origSt?.usn ?? null,
          correctedStudentName: corrSt?.fullName ?? null,
          correctedStudentUsn: corrSt?.usn ?? null,
          learnedPersonLabel: kp?.label ?? null,
          learnedPersonCode: kp?.personCode ?? null,
          cropUrl: fb.faceCropPath ? `/api/files/feedback-crop/${fb.id}` : null,
        };
      }),
      stats: {
        learnedStudentSamples: adaptiveEmbRows.length,
        knownPersonsCount: kpRows.length,
        totalCorrectionsLearned: fbRows.length,
      },
    });
  } catch (error) {
    console.error('AI memory fetch failed:', error);
    return res.status(500).json({ error: 'Failed to load AI adaptive memory.' });
  }
});

teacherRouter.patch('/teacher/known-persons/:id', async (req: AuthRequest, res) => {
  try {
    const personId = Number(req.params.id);
    if (!Number.isInteger(personId)) {
      return res.status(400).json({ error: 'Invalid learned person ID.' });
    }
    const teacher = await resolveTeacherContext(req);
    if (!teacher) {
      return res.status(404).json({ error: 'Teacher profile not found.' });
    }

    const [kp] = await db
      .select()
      .from(knownPersons)
      .where(eq(knownPersons.id, personId))
      .limit(1);
    if (!kp || !kp.isActive) {
      return res.status(404).json({ error: 'Learned person not found.' });
    }

    const { label, category, notes, linkedStudentId } = req.body as {
      label?: string;
      category?: string;
      notes?: string;
      linkedStudentId?: number | null;
    };

    const allowedCategories = new Set([
      'VISITOR',
      'GUEST_LECTURER',
      'UNREGISTERED_STUDENT',
      'STAFF',
      'UNKNOWN_RECURRING',
    ]);

    if (linkedStudentId !== undefined && linkedStudentId !== null) {
      const targetStudentId = Number(linkedStudentId);
      if (!Number.isInteger(targetStudentId)) {
        return res.status(400).json({ error: 'Invalid linkedStudentId.' });
      }
      const [st] = await db
        .select()
        .from(students)
        .where(eq(students.id, targetStudentId))
        .limit(1);
      if (!st) {
        return res.status(404).json({ error: 'Target enrolled student not found.' });
      }

      // Copy learned person photo into the enrolled student's biometric samples
      const sourcePath = resolveConfinedStoragePath(kp.referencePhotoPath);
      if (!sourcePath) {
        return res.status(404).json({ error: 'Learned person face file missing.' });
      }
      const buf = fs.readFileSync(sourcePath);
      const saved = saveBufferToBucket(
        'biometric_samples',
        `promoted_stu_${st.id}`,
        kp.referenceMimeType || 'image/jpeg',
        buf
      );

      await db.transaction(async (tx) => {
        await tx.insert(studentPhotos).values({
          studentId: st.id,
          photoType: 'BIOMETRIC_SAMPLE',
          storagePath: saved.relativePath,
          checksum: saved.checksum,
          mimeType: kp.referenceMimeType || 'image/jpeg',
          uploadedByUserId: req.authUser!.id,
          isActive: true,
        });

        const [existingReg] = await tx
          .select()
          .from(faceRegistrations)
          .where(eq(faceRegistrations.studentId, st.id))
          .limit(1);
        let registrationId: number;
        if (existingReg) {
          registrationId = existingReg.id;
          await tx
            .update(faceRegistrations)
            .set({
              status: 'ENROLLED',
              consentGranted: true,
              sampleCount: existingReg.sampleCount + 1,
              lastVerifiedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(faceRegistrations.id, existingReg.id));
        } else {
          const [insertedReg] = await tx
            .insert(faceRegistrations)
            .values({
              studentId: st.id,
              status: 'ENROLLED',
              consentGranted: true,
              sampleCount: 1,
              registeredByTeacherId: teacher.id,
              lastVerifiedAt: new Date(),
            })
            .returning();
          registrationId = insertedReg.id;
        }

        await tx.insert(faceEmbeddings).values({
          registrationId,
          studentId: st.id,
          modelName: 'Adaptive-Teacher-Verified-Crop',
          embeddingVersion: 'adaptive-v1',
          embeddingDigest: saved.checksum.slice(0, 24),
          vectorJson: JSON.stringify({
            checksum: saved.checksum,
            engine: 'KNOWN_PERSON_PROMOTED',
            source: 'ADAPTIVE_CROP',
            fromKnownPersonId: kp.id,
          }),
          qualityScore: 0.95,
          isActive: true,
        });

        await tx
          .update(knownPersons)
          .set({
            linkedStudentId: st.id,
            isActive: false,
            updatedAt: new Date(),
          })
          .where(eq(knownPersons.id, kp.id));
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'KNOWN_PERSON_PROMOTED_TO_STUDENT',
        entityType: 'known_persons',
        entityId: kp.id,
        newValue: { linkedStudentId: st.id, studentUsn: st.usn },
        ipAddress: req.ip,
      });

      return res.json({ ok: true, promotedToStudent: st });
    }

    const cleanLabel = label !== undefined ? String(label).trim() : kp.label;
    if (!cleanLabel) {
      return res.status(400).json({ error: 'Label cannot be empty.' });
    }
    const cleanCategory =
      category && allowedCategories.has(category) ? category : kp.category;

    const [updated] = await db
      .update(knownPersons)
      .set({
        label: cleanLabel,
        category: cleanCategory,
        notes: notes !== undefined ? String(notes).trim() || null : kp.notes,
        updatedAt: new Date(),
      })
      .where(eq(knownPersons.id, kp.id))
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: 'KNOWN_PERSON_UPDATED',
      entityType: 'known_persons',
      entityId: kp.id,
      newValue: { label: updated.label, category: updated.category },
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      knownPerson: {
        ...updated,
        photoUrl: `/api/files/learned-face/${updated.id}?v=${Date.now()}`,
      },
    });
  } catch (error) {
    console.error('Update known person failed:', error);
    return res.status(500).json({ error: 'Failed to update learned person.' });
  }
});

teacherRouter.delete('/teacher/known-persons/:id', async (req: AuthRequest, res) => {
  try {
    const personId = Number(req.params.id);
    if (!Number.isInteger(personId)) {
      return res.status(400).json({ error: 'Invalid learned person ID.' });
    }
    const teacher = await resolveTeacherContext(req);
    if (!teacher) {
      return res.status(404).json({ error: 'Teacher profile not found.' });
    }

    const [kp] = await db
      .select()
      .from(knownPersons)
      .where(eq(knownPersons.id, personId))
      .limit(1);
    if (!kp || !kp.isActive) {
      return res.status(404).json({ error: 'Learned person not found.' });
    }

    await db
      .update(knownPersons)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(knownPersons.id, kp.id));

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: 'KNOWN_PERSON_FORGOTTEN',
      entityType: 'known_persons',
      entityId: kp.id,
      previousValue: { personCode: kp.personCode, label: kp.label },
      ipAddress: req.ip,
    });

    return res.json({ ok: true });
  } catch (error) {
    console.error('Delete known person failed:', error);
    return res.status(500).json({ error: 'Failed to remove learned person.' });
  }
});
