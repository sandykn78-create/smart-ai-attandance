import { Router } from 'express';
import multer from 'multer';
import { and, asc, desc, eq, ne } from 'drizzle-orm';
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
  notifications,
  parentsGuardians,
  sections,
  semesters,
  studentEnrollments,
  studentPhotos,
  students,
  subjects,
  systemSettings,
  teacherSubjectAssignments,
  teachers,
  users,
} from '../db/schema.ts';
import { hashPassword, requireAuth, requireRole, type AuthRequest } from '../lib/auth.ts';
import {
  ALLOWED_IMAGE_MIMES,
  MAX_UPLOAD_BYTES,
  clearStorageFiles,
  saveBufferToBucket,
  verifyImageMagicBytes,
} from '../lib/storage.ts';
import {
  STANDARD_ENGINEERING_DEPARTMENTS,
  getStandardEngineeringSubjects,
} from '../lib/engineering-curriculum.ts';
import { getSystemThresholdPercent, writeAuditLog } from './helpers.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

const DEFAULT_SYSTEM_SETTINGS = [
  {
    settingKey: 'default_min_attendance_percent',
    settingValue: '75',
    description:
      'Default university minimum attendance threshold (%) required for examination eligibility',
  },
  {
    settingKey: 'recognition_confidence_threshold',
    settingValue: '0.68',
    description:
      'Minimum cosine similarity score (0.40-0.95) for automated face recognition matches',
  },
  {
    settingKey: 'photo_retention_days',
    settingValue: '365',
    description:
      'Retention duration (days) for classroom attendance verification photographs',
  },
  {
    settingKey: 'biometric_retention_days',
    settingValue: '1095',
    description:
      'Retention duration (days) for registered student facial embedding metadata',
  },
];

export const adminRouter = Router();

adminRouter.use('/admin', requireAuth, requireRole('ADMIN'));

adminRouter.get('/admin/dashboard', async (_req, res) => {
  try {
    const [
      allStudents,
      allTeachers,
      allSubjects,
      allSections,
      allSessions,
      allRecords,
      pendingCorrections,
      recentAudits,
      threshold,
    ] = await Promise.all([
      db.select().from(students),
      db.select().from(teachers),
      db.select().from(subjects),
      db.select().from(sections),
      db.select().from(attendanceSessions).where(eq(attendanceSessions.isDeleted, false)),
      db.select().from(attendanceRecords),
      db
        .select()
        .from(attendanceCorrectionRequests)
        .where(eq(attendanceCorrectionRequests.status, 'PENDING')),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(15),
      getSystemThresholdPercent(),
    ]);

    const presentOrExcused = allRecords.filter(
      (r) => r.status === 'PRESENT' || r.status === 'EXCUSED'
    ).length;
    const averageAttendance =
      allRecords.length > 0
        ? Number(((presentOrExcused / allRecords.length) * 100).toFixed(1))
        : 0;

    return res.json({
      stats: {
        totalStudents: allStudents.length,
        totalTeachers: allTeachers.length,
        totalSubjects: allSubjects.length,
        totalClasses: allSections.length,
        attendanceSessions: allSessions.length,
        averageAttendance,
        pendingCorrectionRequests: pendingCorrections.length,
        configuredThreshold: threshold,
      },
      recentAudits,
    });
  } catch (error) {
    console.error('Admin dashboard failed:', error);
    return res.status(500).json({ error: 'Failed to load admin dashboard.' });
  }
});

// Academic Structure
adminRouter.get('/admin/academics', async (_req, res) => {
  try {
    const [years, depts, sems, secs, subjs, assignments] = await Promise.all([
      db.select().from(academicYears).orderBy(desc(academicYears.isCurrent), desc(academicYears.id)),
      db.select().from(departments).orderBy(asc(departments.id)),
      db.select().from(semesters).orderBy(asc(semesters.number), asc(semesters.id)),
      db.select().from(sections).orderBy(asc(sections.departmentId), asc(sections.semesterId), asc(sections.name)),
      db.select().from(subjects).orderBy(asc(subjects.code)),
      db.select().from(teacherSubjectAssignments),
    ]);
    return res.json({
      academicYears: years,
      departments: depts,
      semesters: sems,
      sections: secs,
      subjects: subjs,
      assignments,
    });
  } catch (error) {
    console.error('Admin academics failed:', error);
    return res.status(500).json({ error: 'Failed to load academic records.' });
  }
});

adminRouter.post('/admin/academics/departments', async (req: AuthRequest, res) => {
  try {
    const { code, name, headOfDepartment } = req.body as {
      code?: string;
      name?: string;
      headOfDepartment?: string;
    };
    if (!code?.trim() || !name?.trim()) {
      return res.status(400).json({ error: 'Department code and name are required.' });
    }
    const [created] = await db
      .insert(departments)
      .values({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        headOfDepartment: headOfDepartment?.trim() || null,
      })
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'CREATE_DEPARTMENT',
      entityType: 'departments',
      entityId: created.id,
      newValue: created,
    });
    return res.status(201).json(created);
  } catch (error) {
    console.error('Create department failed:', error);
    return res.status(400).json({ error: 'Could not create department (check unique code).' });
  }
});

adminRouter.post(
  '/admin/academics/departments/seed-engineering',
  async (req: AuthRequest, res) => {
    try {
      const existing = await db.select({ code: departments.code }).from(departments);
      const existingCodes = new Set(existing.map((d) => d.code.toUpperCase()));
      const toInsert = STANDARD_ENGINEERING_DEPARTMENTS.filter(
        (d) => !existingCodes.has(d.code)
      );

      if (toInsert.length > 0) {
        await db.insert(departments).values(toInsert).onConflictDoNothing();
        await writeAuditLog({
          actorUserId: req.authUser!.id,
          actorRole: 'ADMIN',
          action: 'SEED_ENGINEERING_DEPARTMENTS',
          entityType: 'departments',
          entityId: 'bulk',
          newValue: { addedCodes: toInsert.map((d) => d.code) },
          ipAddress: req.ip,
        });
      }

      const allDepartments = await db.select().from(departments);
      return res.json({
        addedCount: toInsert.length,
        departments: allDepartments,
      });
    } catch (error) {
      console.error('Seed engineering departments failed:', error);
      return res.status(500).json({ error: 'Failed to add engineering departments.' });
    }
  }
);

adminRouter.post('/admin/academics/semesters', async (req: AuthRequest, res) => {
  try {
    const { number, name, academicYearId } = req.body as {
      number?: number;
      name?: string;
      academicYearId?: number;
    };
    if (!number || !name?.trim() || !academicYearId) {
      return res.status(400).json({ error: 'Semester number, name, and academic year are required.' });
    }
    const [created] = await db
      .insert(semesters)
      .values({
        number: Number(number),
        name: name.trim(),
        academicYearId: Number(academicYearId),
      })
      .returning();
    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'CREATE_SEMESTER',
      entityType: 'semesters',
      entityId: created.id,
      newValue: created,
    });
    return res.status(201).json(created);
  } catch (error) {
    console.error('Create semester failed:', error);
    return res.status(400).json({ error: 'Could not create semester.' });
  }
});

adminRouter.post('/admin/academics/sections', async (req: AuthRequest, res) => {
  try {
    const { name, departmentId, semesterId, capacity } = req.body as {
      name?: string;
      departmentId?: number;
      semesterId?: number;
      capacity?: number;
    };
    if (!name?.trim() || !departmentId || !semesterId) {
      return res.status(400).json({ error: 'Section name, department, and semester are required.' });
    }
    const [created] = await db
      .insert(sections)
      .values({
        name: name.trim().toUpperCase(),
        departmentId: Number(departmentId),
        semesterId: Number(semesterId),
        capacity: Number(capacity) || 60,
      })
      .returning();
    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'CREATE_SECTION',
      entityType: 'sections',
      entityId: created.id,
      newValue: created,
    });
    return res.status(201).json(created);
  } catch (error) {
    console.error('Create section failed:', error);
    return res.status(400).json({ error: 'Could not create section (may already exist).' });
  }
});

adminRouter.post(
  '/admin/academics/semesters-sections/seed-engineering',
  async (req: AuthRequest, res) => {
    try {
      const result = await db.transaction(async (tx) => {
        // 1. Ensure a current academic year exists
        let [targetYear] = await tx
          .select()
          .from(academicYears)
          .orderBy(desc(academicYears.isCurrent), asc(academicYears.id))
          .limit(1);

        if (!targetYear) {
          const [createdYear] = await tx
            .insert(academicYears)
            .values({
              name: '2026-2027',
              startDate: '2026-08-01',
              endDate: '2027-05-31',
              isCurrent: true,
              minAttendancePercent: 75,
            })
            .returning();
          targetYear = createdYear;
        }

        // 2. Ensure Engineering departments exist if none exist yet
        let deptRows = await tx.select().from(departments);
        let addedDepartmentsCount = 0;
        if (deptRows.length === 0) {
          const insertedDepts = await tx
            .insert(departments)
            .values(STANDARD_ENGINEERING_DEPARTMENTS)
            .onConflictDoNothing()
            .returning();
          addedDepartmentsCount = insertedDepts.length;
          deptRows = await tx.select().from(departments);
        }

        // 3. Ensure Semesters 1..8 exist for target academic year
        const existingSemesters = await tx
          .select()
          .from(semesters)
          .where(eq(semesters.academicYearId, targetYear.id));
        const existingSemNumbers = new Set(existingSemesters.map((s) => s.number));
        const semestersToInsert = Array.from({ length: 8 }, (_, idx) => idx + 1)
          .filter((num) => !existingSemNumbers.has(num))
          .map((num) => ({
            number: num,
            name: `Semester ${num}`,
            academicYearId: targetYear.id,
          }));

        let addedSemestersCount = 0;
        if (semestersToInsert.length > 0) {
          const insertedSems = await tx
            .insert(semesters)
            .values(semestersToInsert)
            .returning();
          addedSemestersCount = insertedSems.length;
        }
        const allSemesters = await tx
          .select()
          .from(semesters)
          .orderBy(asc(semesters.number), asc(semesters.id));

        // 4. Ensure Sections A, B, C exist for every Department x Semester
        const standardSectionNames = ['A', 'B', 'C'];
        const existingSections = await tx.select().from(sections);
        const existingSectionKeys = new Set(
          existingSections.map((s) => `${s.departmentId}:${s.semesterId}:${s.name.toUpperCase()}`)
        );

        const sectionsToInsert: Array<{
          name: string;
          departmentId: number;
          semesterId: number;
          capacity: number;
        }> = [];
        for (const dept of deptRows) {
          for (const sem of allSemesters) {
            for (const secName of standardSectionNames) {
              const key = `${dept.id}:${sem.id}:${secName}`;
              if (!existingSectionKeys.has(key)) {
                sectionsToInsert.push({
                  name: secName,
                  departmentId: dept.id,
                  semesterId: sem.id,
                  capacity: 60,
                });
              }
            }
          }
        }

        let addedSectionsCount = 0;
        if (sectionsToInsert.length > 0) {
          const insertedSecs = await tx
            .insert(sections)
            .values(sectionsToInsert)
            .onConflictDoNothing()
            .returning();
          addedSectionsCount = insertedSecs.length;
        }

        return {
          academicYearId: targetYear.id,
          addedDepartmentsCount,
          addedSemestersCount,
          addedSectionsCount,
          totalSemesters: allSemesters.length,
          totalSections: existingSections.length + addedSectionsCount,
        };
      });

      if (
        result.addedDepartmentsCount > 0 ||
        result.addedSemestersCount > 0 ||
        result.addedSectionsCount > 0
      ) {
        await writeAuditLog({
          actorUserId: req.authUser!.id,
          actorRole: 'ADMIN',
          action: 'SEED_ENGINEERING_SEMESTERS_SECTIONS',
          entityType: 'sections',
          entityId: 'bulk',
          newValue: result,
          ipAddress: req.ip,
        });
      }

      return res.json(result);
    } catch (error) {
      console.error('Seed engineering semesters and sections failed:', error);
      return res
        .status(500)
        .json({ error: 'Failed to load engineering semesters and sections.' });
    }
  }
);

adminRouter.post('/admin/academics/subjects', async (req: AuthRequest, res) => {
  try {
    const { code, name, credits, departmentId, semesterId, minAttendancePercent } =
      req.body as {
        code?: string;
        name?: string;
        credits?: number;
        departmentId?: number;
        semesterId?: number;
        minAttendancePercent?: number;
      };
    if (!code?.trim() || !name?.trim() || !departmentId || !semesterId) {
      return res.status(400).json({ error: 'Subject code, name, department, and semester are required.' });
    }
    const [created] = await db
      .insert(subjects)
      .values({
        code: code.trim().toUpperCase(),
        name: name.trim(),
        credits: Number(credits) || 4,
        departmentId: Number(departmentId),
        semesterId: Number(semesterId),
        minAttendancePercent: Number(minAttendancePercent) || 75,
      })
      .returning();
    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'CREATE_SUBJECT',
      entityType: 'subjects',
      entityId: created.id,
      newValue: created,
    });
    return res.status(201).json(created);
  } catch (error) {
    console.error('Create subject failed:', error);
    return res.status(400).json({ error: 'Could not create subject (check unique code).' });
  }
});

adminRouter.post(
  '/admin/academics/subjects/seed-engineering',
  async (req: AuthRequest, res) => {
    try {
      const result = await db.transaction(async (tx) => {
        // 1. Ensure current academic year exists
        let [targetYear] = await tx
          .select()
          .from(academicYears)
          .orderBy(desc(academicYears.isCurrent), asc(academicYears.id))
          .limit(1);

        if (!targetYear) {
          const [createdYear] = await tx
            .insert(academicYears)
            .values({
              name: '2026-2027',
              startDate: '2026-08-01',
              endDate: '2027-05-31',
              isCurrent: true,
              minAttendancePercent: 75,
            })
            .returning();
          targetYear = createdYear;
        }

        // 2. Ensure Engineering departments exist
        await tx
          .insert(departments)
          .values(STANDARD_ENGINEERING_DEPARTMENTS)
          .onConflictDoNothing();
        const deptRows = await tx.select().from(departments);
        const deptIdByCode = new Map(
          deptRows.map((d) => [d.code.toUpperCase(), d.id])
        );

        // 3. Ensure Semesters 1..8 exist
        const existingSemesters = await tx
          .select()
          .from(semesters)
          .where(eq(semesters.academicYearId, targetYear.id));
        const existingSemNums = new Set(existingSemesters.map((s) => s.number));
        const missingSems = Array.from({ length: 8 }, (_, idx) => idx + 1)
          .filter((n) => !existingSemNums.has(n))
          .map((n) => ({
            number: n,
            name: `Semester ${n}`,
            academicYearId: targetYear.id,
          }));
        if (missingSems.length > 0) {
          await tx.insert(semesters).values(missingSems);
        }
        const allSemesters = await tx.select().from(semesters);
        const semIdByNumber = new Map<number, number>();
        for (const sem of allSemesters) {
          if (sem.academicYearId === targetYear.id || !semIdByNumber.has(sem.number)) {
            semIdByNumber.set(sem.number, sem.id);
          }
        }

        // 4. Ensure Sections A, B, C exist per Dept x Sem
        const existingSections = await tx.select().from(sections);
        const existingSecKeys = new Set(
          existingSections.map((s) => `${s.departmentId}:${s.semesterId}:${s.name.toUpperCase()}`)
        );
        const sectionsToInsert: Array<{
          name: string;
          departmentId: number;
          semesterId: number;
          capacity: number;
        }> = [];
        for (const dept of deptRows) {
          for (const sem of allSemesters) {
            for (const secName of ['A', 'B', 'C']) {
              const key = `${dept.id}:${sem.id}:${secName}`;
              if (!existingSecKeys.has(key)) {
                sectionsToInsert.push({
                  name: secName,
                  departmentId: dept.id,
                  semesterId: sem.id,
                  capacity: 60,
                });
              }
            }
          }
        }
        let addedSectionsCount = 0;
        if (sectionsToInsert.length > 0) {
          const insertedSecs = await tx
            .insert(sections)
            .values(sectionsToInsert)
            .onConflictDoNothing()
            .returning();
          addedSectionsCount = insertedSecs.length;
        }

        // 5. Ensure standard Engineering subjects exist
        const catalog = getStandardEngineeringSubjects();
        const existingSubjects = await tx
          .select({ code: subjects.code })
          .from(subjects);
        const existingSubjCodes = new Set(
          existingSubjects.map((s) => s.code.toUpperCase())
        );

        const subjectsToInsert = catalog
          .filter((item) => !existingSubjCodes.has(item.code.toUpperCase()))
          .map((item) => {
            const deptId = deptIdByCode.get(item.departmentCode);
            const semId = semIdByNumber.get(item.semesterNumber);
            if (!deptId || !semId) return null;
            return {
              code: item.code,
              name: item.name,
              credits: item.credits,
              departmentId: deptId,
              semesterId: semId,
              minAttendancePercent: item.minAttendancePercent,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        let addedSubjectsCount = 0;
        if (subjectsToInsert.length > 0) {
          const insertedSubjs = await tx
            .insert(subjects)
            .values(subjectsToInsert)
            .onConflictDoNothing()
            .returning();
          addedSubjectsCount = insertedSubjs.length;
        }

        return {
          addedSubjectsCount,
          addedSectionsCount,
          totalSubjects: existingSubjects.length + addedSubjectsCount,
          totalSections: existingSections.length + addedSectionsCount,
        };
      });

      if (result.addedSubjectsCount > 0 || result.addedSectionsCount > 0) {
        await writeAuditLog({
          actorUserId: req.authUser!.id,
          actorRole: 'ADMIN',
          action: 'SEED_ENGINEERING_SUBJECTS',
          entityType: 'subjects',
          entityId: 'bulk',
          newValue: result,
          ipAddress: req.ip,
        });
      }

      return res.json(result);
    } catch (error) {
      console.error('Seed engineering subjects failed:', error);
      return res.status(500).json({ error: 'Failed to add engineering subjects.' });
    }
  }
);

adminRouter.post('/admin/academics/academic-years', async (req: AuthRequest, res) => {
  try {
    const { name, startDate, endDate, minAttendancePercent, isCurrent } = req.body as {
      name?: string;
      startDate?: string;
      endDate?: string;
      minAttendancePercent?: number;
      isCurrent?: boolean;
    };
    if (!name?.trim() || !startDate || !endDate) {
      return res.status(400).json({ error: 'Academic year name and dates are required.' });
    }
    if (isCurrent) {
      await db.update(academicYears).set({ isCurrent: false });
    }
    const [created] = await db
      .insert(academicYears)
      .values({
        name: name.trim(),
        startDate,
        endDate,
        minAttendancePercent: Number(minAttendancePercent) || 75,
        isCurrent: Boolean(isCurrent),
      })
      .returning();
    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'CREATE_ACADEMIC_YEAR',
      entityType: 'academic_years',
      entityId: created.id,
      newValue: created,
    });
    return res.status(201).json(created);
  } catch (error) {
    console.error('Create academic year failed:', error);
    return res.status(400).json({ error: 'Could not create academic year.' });
  }
});

// Teachers Management
adminRouter.get('/admin/teachers', async (_req, res) => {
  try {
    const [teacherRows, userRows, assignments, deptRows, subjRows, secRows, semRows] =
      await Promise.all([
        db.select().from(teachers),
        db.select().from(users),
        db.select().from(teacherSubjectAssignments),
        db.select().from(departments),
        db.select().from(subjects),
        db.select().from(sections),
        db.select().from(semesters),
      ]);

    const userMap = new Map(userRows.map((u) => [u.id, u]));
    const deptMap = new Map(deptRows.map((d) => [d.id, d]));
    const subjMap = new Map(subjRows.map((s) => [s.id, s]));
    const secMap = new Map(secRows.map((s) => [s.id, s]));
    const semMap = new Map(semRows.map((s) => [s.id, s]));

    const enriched = teacherRows.map((t) => ({
      ...t,
      accountStatus: userMap.get(t.userId)?.status ?? 'ACTIVE',
      lastLoginAt: userMap.get(t.userId)?.lastLoginAt ?? null,
      departmentName: deptMap.get(t.departmentId)?.name ?? '',
      departmentCode: deptMap.get(t.departmentId)?.code ?? '',
      photoEndpoint: t.profilePhotoUrl
        ? t.profilePhotoUrl.startsWith('/src/')
          ? t.profilePhotoUrl
          : `/api/files/teacher-photo/${t.id}?v=${encodeURIComponent(
              String(t.updatedAt?.getTime?.() ?? Date.now())
            )}`
        : null,
      assignments: assignments
        .filter((a) => a.teacherId === t.id)
        .map((a) => {
          const sec = secMap.get(a.sectionId);
          const subj = subjMap.get(a.subjectId);
          return {
            id: a.id,
            subjectId: a.subjectId,
            subjectCode: subj?.code ?? '',
            subjectName: subj?.name ?? '',
            sectionId: a.sectionId,
            sectionName: sec?.name ?? '',
            departmentCode: sec ? deptMap.get(sec.departmentId)?.code ?? '' : '',
            semesterName: sec ? semMap.get(sec.semesterId)?.name ?? '' : '',
          };
        }),
    }));

    return res.json({ teachers: enriched });
  } catch (error) {
    console.error('List teachers failed:', error);
    return res.status(500).json({ error: 'Failed to load teachers.' });
  }
});

adminRouter.post('/admin/teachers', async (req: AuthRequest, res) => {
  try {
    const {
      employeeCode,
      fullName,
      email,
      phone,
      departmentId,
      designation,
      password,
    } = req.body as {
      employeeCode?: string;
      fullName?: string;
      email?: string;
      phone?: string;
      departmentId?: number;
      designation?: string;
      password?: string;
    };

    if (!employeeCode?.trim() || !fullName?.trim() || !email?.trim() || !departmentId) {
      return res.status(400).json({ error: 'Employee code, name, email, and department are required.' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({
        error: 'Initial teacher login password must be at least 8 characters long.',
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const initialPass = password;

    const created = await db.transaction(async (tx) => {
      const [userRow] = await tx
        .insert(users)
        .values({
          email: cleanEmail,
          passwordHash: hashPassword(initialPass),
          fullName: fullName.trim(),
          role: 'TEACHER',
          status: 'ACTIVE',
        })
        .returning();

      const [teacherRow] = await tx
        .insert(teachers)
        .values({
          userId: userRow.id,
          employeeCode: employeeCode.trim().toUpperCase(),
          fullName: fullName.trim(),
          email: cleanEmail,
          phone: phone?.trim() || '+91 98000 00000',
          departmentId: Number(departmentId),
          designation: designation?.trim() || 'Assistant Professor',
        })
        .returning();

      return teacherRow;
    });

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'CREATE_TEACHER',
      entityType: 'teachers',
      entityId: created.id,
      newValue: { employeeCode: created.employeeCode, email: created.email },
    });

    return res.status(201).json(created);
  } catch (error) {
    console.error('Create teacher failed:', error);
    return res.status(400).json({ error: 'Could not register teacher (duplicate email or employee code).' });
  }
});

adminRouter.patch('/admin/teachers/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: 'Invalid teacher ID' });
    }
    const [existing] = await db
      .select()
      .from(teachers)
      .where(eq(teachers.id, id))
      .limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Teacher not found.' });
    }

    const {
      fullName,
      employeeCode,
      email,
      phone,
      designation,
      departmentId,
      accountStatus,
      canCaptureAttendance,
      canEditStudents,
      canApproveCorrections,
      newPassword,
      password,
      reason,
    } = req.body as Partial<typeof existing> & {
      accountStatus?: string;
      newPassword?: string;
      password?: string;
      reason?: string;
    };

    const effectivePassword =
      newPassword !== undefined && newPassword !== ''
        ? newPassword
        : password !== undefined && password !== ''
          ? password
          : undefined;
    if (effectivePassword !== undefined) {
      if (typeof effectivePassword !== 'string' || effectivePassword.length < 8) {
        return res
          .status(400)
          .json({ error: 'Teacher login password must be at least 8 characters long.' });
      }
    }

    const cleanName = fullName !== undefined ? String(fullName).trim() : existing.fullName;
    const cleanCode =
      employeeCode !== undefined
        ? String(employeeCode).trim().toUpperCase()
        : existing.employeeCode;
    const cleanEmail =
      email !== undefined ? String(email).trim().toLowerCase() : existing.email;
    const cleanPhone = phone !== undefined ? String(phone).trim() : existing.phone;
    const cleanDesignation =
      designation !== undefined ? String(designation).trim() : existing.designation;
    const cleanDeptId = departmentId ? Number(departmentId) : existing.departmentId;

    if (!cleanName || !cleanCode || !cleanEmail) {
      return res
        .status(400)
        .json({ error: 'Full name, employee code, and email cannot be empty.' });
    }
    if (
      accountStatus &&
      !['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(String(accountStatus))
    ) {
      return res.status(400).json({ error: 'Invalid account status.' });
    }

    const updated = await db.transaction(async (tx) => {
      if (cleanEmail !== existing.email) {
        const [dupUser] = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.email, cleanEmail), ne(users.id, existing.userId)))
          .limit(1);
        if (dupUser) {
          throw new Error('DUPLICATE_EMAIL');
        }
      }

      if (cleanCode !== existing.employeeCode) {
        const [dupCode] = await tx
          .select({ id: teachers.id })
          .from(teachers)
          .where(and(eq(teachers.employeeCode, cleanCode), ne(teachers.id, id)))
          .limit(1);
        if (dupCode) {
          throw new Error('DUPLICATE_EMPLOYEE_CODE');
        }
      }

      const [teacherRow] = await tx
        .update(teachers)
        .set({
          fullName: cleanName,
          employeeCode: cleanCode,
          email: cleanEmail,
          phone: cleanPhone || existing.phone,
          designation: cleanDesignation || existing.designation,
          departmentId: cleanDeptId,
          canCaptureAttendance:
            typeof canCaptureAttendance === 'boolean'
              ? canCaptureAttendance
              : existing.canCaptureAttendance,
          canEditStudents:
            typeof canEditStudents === 'boolean'
              ? canEditStudents
              : existing.canEditStudents,
          canApproveCorrections:
            typeof canApproveCorrections === 'boolean'
              ? canApproveCorrections
              : existing.canApproveCorrections,
          updatedAt: new Date(),
        })
        .where(eq(teachers.id, id))
        .returning();

      await tx
        .update(users)
        .set({
          fullName: cleanName,
          email: cleanEmail,
          ...(accountStatus ? { status: String(accountStatus) } : {}),
          ...(effectivePassword ? { passwordHash: hashPassword(effectivePassword) } : {}),
        })
        .where(eq(users.id, existing.userId));

      return teacherRow;
    });

    const isProfileEdit =
      fullName !== undefined ||
      employeeCode !== undefined ||
      email !== undefined ||
      phone !== undefined ||
      designation !== undefined ||
      departmentId !== undefined ||
      accountStatus !== undefined ||
      Boolean(effectivePassword);

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: isProfileEdit ? 'ADMIN_UPDATE_TEACHER_PROFILE' : 'UPDATE_TEACHER_PERMISSIONS',
      entityType: 'teachers',
      entityId: id,
      previousValue: existing,
      newValue: {
        ...updated,
        passwordUpdated: Boolean(effectivePassword),
      },
      reason: reason ? String(reason) : 'Administrative teacher update',
      ipAddress: req.ip,
    });

    return res.json(updated);
  } catch (error) {
    if (error instanceof Error && error.message === 'DUPLICATE_EMAIL') {
      return res.status(409).json({ error: 'Another account already uses this email.' });
    }
    if (error instanceof Error && error.message === 'DUPLICATE_EMPLOYEE_CODE') {
      return res.status(409).json({ error: 'Another teacher already uses this employee code.' });
    }
    console.error('Update teacher failed:', error);
    return res.status(500).json({ error: 'Failed to update teacher profile.' });
  }
});

adminRouter.post(
  '/admin/teachers/:id/photo',
  upload.single('photo'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        return res.status(400).json({ error: 'Invalid teacher ID' });
      }
      if (!req.file || !ALLOWED_IMAGE_MIMES.has(req.file.mimetype)) {
        return res.status(400).json({ error: 'Valid JPEG, PNG, or WEBP photo required.' });
      }
      if (!verifyImageMagicBytes(req.file.buffer, req.file.mimetype)) {
        return res.status(400).json({ error: 'Image content failed signature check.' });
      }

      const [teacher] = await db
        .select()
        .from(teachers)
        .where(eq(teachers.id, id))
        .limit(1);
      if (!teacher) {
        return res.status(404).json({ error: 'Teacher not found.' });
      }

      const saved = saveBufferToBucket(
        'teacher_profiles',
        `teacher_${id}`,
        req.file.mimetype,
        req.file.buffer
      );

      const [updated] = await db
        .update(teachers)
        .set({ profilePhotoUrl: saved.relativePath, updatedAt: new Date() })
        .where(eq(teachers.id, id))
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorRole: 'ADMIN',
        action: 'ADMIN_UPLOAD_TEACHER_PHOTO',
        entityType: 'teachers',
        entityId: id,
        newValue: { storagePath: saved.relativePath },
        ipAddress: req.ip,
      });

      return res.json({
        teacher: updated,
        photoEndpoint: `/api/files/teacher-photo/${id}?v=${Date.now()}`,
      });
    } catch (error) {
      console.error('Admin teacher photo upload failed:', error);
      return res.status(500).json({ error: 'Failed to upload teacher profile photo.' });
    }
  }
);

adminRouter.post('/admin/teachers/assign', async (req: AuthRequest, res) => {
  try {
    const { teacherId, subjectId, sectionId, academicYearId } = req.body as {
      teacherId?: number;
      subjectId?: number;
      sectionId?: number;
      academicYearId?: number;
    };
    if (!teacherId || !subjectId || !sectionId) {
      return res.status(400).json({ error: 'Teacher, subject, and section are required.' });
    }
    let yearId = academicYearId ? Number(academicYearId) : 0;
    if (!yearId) {
      const [currentYear] = await db
        .select()
        .from(academicYears)
        .where(eq(academicYears.isCurrent, true))
        .limit(1);
      yearId = currentYear?.id || 1;
    }

    const [created] = await db
      .insert(teacherSubjectAssignments)
      .values({
        teacherId: Number(teacherId),
        subjectId: Number(subjectId),
        sectionId: Number(sectionId),
        academicYearId: yearId,
      })
      .returning();

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'ASSIGN_TEACHER_SUBJECT',
      entityType: 'teacher_subject_assignments',
      entityId: created.id,
      newValue: created,
    });
    return res.status(201).json(created);
  } catch (error) {
    console.error('Assign teacher failed:', error);
    return res.status(400).json({ error: 'Assignment already exists or invalid reference.' });
  }
});

// Students Management
adminRouter.get('/admin/students', async (_req, res) => {
  try {
    const [studentRows, userRows, parentRows, deptRows, semRows, secRows, regRows] =
      await Promise.all([
        db.select().from(students),
        db.select().from(users),
        db.select().from(parentsGuardians),
        db.select().from(departments),
        db.select().from(semesters),
        db.select().from(sections),
        db.select().from(faceRegistrations),
      ]);

    const userMap = new Map(userRows.map((u) => [u.id, u]));
    const parentMap = new Map(parentRows.map((p) => [p.studentId, p]));
    const deptMap = new Map(deptRows.map((d) => [d.id, d]));
    const semMap = new Map(semRows.map((s) => [s.id, s]));
    const secMap = new Map(secRows.map((s) => [s.id, s]));
    const regMap = new Map(regRows.map((r) => [r.studentId, r]));

    const enriched = studentRows.map((st) => ({
      ...st,
      accountStatus: userMap.get(st.userId)?.status ?? st.status,
      departmentCode: deptMap.get(st.departmentId)?.code ?? '',
      departmentName: deptMap.get(st.departmentId)?.name ?? '',
      semesterName: semMap.get(st.semesterId)?.name ?? '',
      sectionName: secMap.get(st.sectionId)?.name ?? '',
      parents: parentMap.get(st.id) ?? null,
      faceRegistrationStatus: regMap.get(st.id)?.status ?? 'PENDING',
      photoEndpoint: st.profilePhotoUrl
        ? st.profilePhotoUrl.startsWith('/src/')
          ? st.profilePhotoUrl
          : `/api/files/student-photo/${st.id}`
        : null,
    }));

    return res.json({ students: enriched });
  } catch (error) {
    console.error('Admin list students failed:', error);
    return res.status(500).json({ error: 'Failed to load students.' });
  }
});

adminRouter.post('/admin/students', async (req: AuthRequest, res) => {
  try {
    const {
      usn,
      fullName,
      email,
      dob,
      gender,
      phone,
      address,
      departmentId,
      semesterId,
      sectionId,
      fatherName,
      fatherPhone,
      motherName,
      motherPhone,
      emergencyContact,
      password,
    } = req.body as Record<string, string | number | undefined>;

    if (!usn || !fullName || !email || !departmentId || !semesterId || !sectionId) {
      return res
        .status(400)
        .json({ error: 'USN, full name, email, department, semester, and section are required.' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({
        error: 'Initial student login password must be at least 8 characters long.',
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const initialPass = password;
    const [currentYear] = await db
      .select()
      .from(academicYears)
      .where(eq(academicYears.isCurrent, true))
      .limit(1);
    const ayId = currentYear?.id || 1;

    const created = await db.transaction(async (tx) => {
      const [userRow] = await tx
        .insert(users)
        .values({
          email: cleanEmail,
          passwordHash: hashPassword(initialPass),
          fullName: String(fullName).trim(),
          role: 'STUDENT',
          status: 'ACTIVE',
        })
        .returning();

      const [studentRow] = await tx
        .insert(students)
        .values({
          userId: userRow.id,
          usn: String(usn).trim().toUpperCase(),
          fullName: String(fullName).trim(),
          dob: String(dob || '2005-01-01'),
          gender: gender ? String(gender) : null,
          email: cleanEmail,
          phone: String(phone || '+91 90000 00000'),
          address: String(address || 'Bengaluru Campus'),
          departmentId: Number(departmentId),
          semesterId: Number(semesterId),
          sectionId: Number(sectionId),
          academicYearId: ayId,
          status: 'ACTIVE',
        })
        .returning();

      await tx.insert(parentsGuardians).values({
        studentId: studentRow.id,
        fatherName: String(fatherName || 'Parent / Guardian'),
        fatherPhone: String(fatherPhone || '+91 90000 00001'),
        motherName: String(motherName || 'Parent / Guardian'),
        motherPhone: String(motherPhone || '+91 90000 00002'),
        emergencyContact: String(emergencyContact || fatherPhone || '+91 90000 00001'),
      });

      await tx.insert(faceRegistrations).values({
        studentId: studentRow.id,
        consentGranted: false,
        status: 'PENDING',
      });

      // Enroll student in subjects for that department & semester
      const matchingSubjects = await tx
        .select()
        .from(subjects)
        .where(
          and(
            eq(subjects.departmentId, Number(departmentId)),
            eq(subjects.semesterId, Number(semesterId))
          )
        );
      for (const sub of matchingSubjects) {
        await tx.insert(studentEnrollments).values({
          studentId: studentRow.id,
          subjectId: sub.id,
          sectionId: Number(sectionId),
          academicYearId: ayId,
        });
      }

      return studentRow;
    });

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'CREATE_STUDENT',
      entityType: 'students',
      entityId: created.id,
      newValue: { usn: created.usn, fullName: created.fullName },
    });

    return res.status(201).json(created);
  } catch (error) {
    console.error('Admin create student failed:', error);
    return res.status(400).json({ error: 'Could not create student (duplicate USN or email).' });
  }
});

adminRouter.patch('/admin/students/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: 'Invalid student ID' });
    }
    const [existing] = await db
      .select()
      .from(students)
      .where(eq(students.id, id))
      .limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Student not found' });
    }

    const {
      fullName,
      phone,
      address,
      departmentId,
      semesterId,
      sectionId,
      status,
      newPassword,
      password,
      reason,
    } = req.body as Record<string, string | number | undefined>;

    const effectivePassword =
      newPassword !== undefined && newPassword !== ''
        ? newPassword
        : password !== undefined && password !== ''
          ? password
          : undefined;
    if (effectivePassword !== undefined) {
      if (typeof effectivePassword !== 'string' || effectivePassword.length < 8) {
        return res
          .status(400)
          .json({ error: 'Student login password must be at least 8 characters long.' });
      }
    }

    const updated = await db.transaction(async (tx) => {
      const [studentRow] = await tx
        .update(students)
        .set({
          fullName: fullName ? String(fullName).trim() : existing.fullName,
          phone: phone ? String(phone).trim() : existing.phone,
          address: address ? String(address).trim() : existing.address,
          departmentId: departmentId ? Number(departmentId) : existing.departmentId,
          semesterId: semesterId ? Number(semesterId) : existing.semesterId,
          sectionId: sectionId ? Number(sectionId) : existing.sectionId,
          status: status ? String(status) : existing.status,
          updatedAt: new Date(),
        })
        .where(eq(students.id, id))
        .returning();

      if (fullName || status || effectivePassword) {
        await tx
          .update(users)
          .set({
            ...(fullName ? { fullName: String(fullName).trim() } : {}),
            ...(status ? { status: String(status) } : {}),
            ...(effectivePassword
              ? { passwordHash: hashPassword(effectivePassword) }
              : {}),
          })
          .where(eq(users.id, existing.userId));
      }

      return studentRow;
    });

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'ADMIN_UPDATE_STUDENT',
      entityType: 'students',
      entityId: id,
      previousValue: existing,
      newValue: {
        ...updated,
        passwordUpdated: Boolean(effectivePassword),
      },
      reason: reason ? String(reason) : 'Administrative update',
      ipAddress: req.ip,
    });

    return res.json(updated);
  } catch (error) {
    console.error('Admin update student failed:', error);
    return res.status(500).json({ error: 'Failed to update student.' });
  }
});

adminRouter.patch('/admin/users/:userId/status', async (req: AuthRequest, res) => {
  try {
    const userId = Number(req.params.userId);
    const { status } = req.body as { status?: string };
    if (!Number.isInteger(userId) || !status || !['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(status)) {
      return res.status(400).json({ error: 'Valid user ID and status required.' });
    }
    const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (existing.id === req.authUser!.id && status !== 'ACTIVE') {
      return res.status(400).json({ error: 'You cannot deactivate your own active admin account.' });
    }

    const [updated] = await db
      .update(users)
      .set({ status })
      .where(eq(users.id, userId))
      .returning();

    if (existing.role === 'STUDENT') {
      await db.update(students).set({ status }).where(eq(students.userId, userId));
    }

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'CHANGE_ACCOUNT_STATUS',
      entityType: 'users',
      entityId: userId,
      previousValue: { status: existing.status },
      newValue: { status },
      reason: 'Administrator status toggle',
    });

    return res.json({ id: updated.id, status: updated.status });
  } catch (error) {
    console.error('Update user status failed:', error);
    return res.status(500).json({ error: 'Failed to change account status.' });
  }
});

// System Management: Sessions, Audit Logs, Settings
adminRouter.get('/admin/sessions', async (_req, res) => {
  try {
    const [sessionRows, subjRows, secRows, teacherRows, recordRows] =
      await Promise.all([
        db
          .select()
          .from(attendanceSessions)
          .orderBy(desc(attendanceSessions.sessionDate), desc(attendanceSessions.id)),
        db.select().from(subjects),
        db.select().from(sections),
        db.select().from(teachers),
        db.select().from(attendanceRecords),
      ]);

    const subjMap = new Map(subjRows.map((s) => [s.id, s]));
    const secMap = new Map(secRows.map((s) => [s.id, s]));
    const teacherMap = new Map(teacherRows.map((t) => [t.id, t]));

    const enriched = sessionRows.map((s) => {
      const recs = recordRows.filter((r) => r.sessionId === s.id);
      const presentCount = recs.filter(
        (r) => r.status === 'PRESENT' || r.status === 'EXCUSED'
      ).length;
      return {
        ...s,
        subjectCode: subjMap.get(s.subjectId)?.code ?? '',
        subjectName: subjMap.get(s.subjectId)?.name ?? '',
        sectionName: secMap.get(s.sectionId)?.name ?? '',
        teacherName: teacherMap.get(s.teacherId)?.fullName ?? '',
        totalRecords: recs.length,
        presentCount,
        photoUrl: !s.isDeleted ? `/api/files/session-photo/${s.id}` : null,
      };
    });

    return res.json({ sessions: enriched });
  } catch (error) {
    console.error('Admin sessions failed:', error);
    return res.status(500).json({ error: 'Failed to load sessions.' });
  }
});

adminRouter.delete('/admin/sessions/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { reason } = (req.body || {}) as { reason?: string };
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }
    const [existing] = await db
      .select()
      .from(attendanceSessions)
      .where(eq(attendanceSessions.id, id))
      .limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Session not found.' });
    }

    await db
      .update(attendanceSessions)
      .set({
        isDeleted: true,
        deletedAt: new Date(),
        deletedByUserId: req.authUser!.id,
      })
      .where(eq(attendanceSessions.id, id));

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'SOFT_DELETE_ATTENDANCE_SESSION',
      entityType: 'attendance_sessions',
      entityId: id,
      previousValue: { sessionCode: existing.sessionCode, isDeleted: false },
      newValue: { isDeleted: true },
      reason: reason || 'Retention / administrative removal',
    });

    return res.json({ ok: true });
  } catch (error) {
    console.error('Soft delete session failed:', error);
    return res.status(500).json({ error: 'Failed to remove session.' });
  }
});

adminRouter.get('/admin/audit-logs', async (_req, res) => {
  try {
    const [logs, userRows] = await Promise.all([
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100),
      db.select().from(users),
    ]);
    const userMap = new Map(userRows.map((u) => [u.id, u]));
    return res.json({
      auditLogs: logs.map((l) => ({
        ...l,
        actorName: l.actorUserId ? userMap.get(l.actorUserId)?.fullName ?? 'User' : 'System',
        actorEmail: l.actorUserId ? userMap.get(l.actorUserId)?.email ?? '' : '',
      })),
    });
  } catch (error) {
    console.error('Audit logs failed:', error);
    return res.status(500).json({ error: 'Failed to load audit logs.' });
  }
});

adminRouter.get('/admin/settings', async (_req, res) => {
  try {
    const rows = await db.select().from(systemSettings);
    const byKey = new Map(rows.map((r) => [r.settingKey, r]));
    const merged = DEFAULT_SYSTEM_SETTINGS.map((def, index) => {
      const existing = byKey.get(def.settingKey);
      return (
        existing ?? {
          id: -(index + 1),
          settingKey: def.settingKey,
          settingValue: def.settingValue,
          description: def.description,
        }
      );
    });
    for (const row of rows) {
      if (!DEFAULT_SYSTEM_SETTINGS.some((d) => d.settingKey === row.settingKey)) {
        merged.push(row);
      }
    }
    return res.json({ settings: merged });
  } catch (error) {
    console.error('Get settings failed:', error);
    return res.status(500).json({ error: 'Failed to load system settings.' });
  }
});

adminRouter.patch('/admin/settings', async (req: AuthRequest, res) => {
  try {
    const { updates } = req.body as {
      updates?: Array<{ settingKey: string; settingValue: string }>;
    };
    if (!Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({ error: 'Updates array is required.' });
    }

    for (const item of updates) {
      if (!item.settingKey || item.settingValue === undefined) continue;
      const [existing] = await db
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.settingKey, item.settingKey))
        .limit(1);
      if (existing) {
        await db
          .update(systemSettings)
          .set({
            settingValue: String(item.settingValue),
            updatedByUserId: req.authUser!.id,
            updatedAt: new Date(),
          })
          .where(eq(systemSettings.id, existing.id));

        await writeAuditLog({
          actorUserId: req.authUser!.id,
          actorRole: 'ADMIN',
          action: 'UPDATE_SYSTEM_SETTING',
          entityType: 'system_settings',
          entityId: existing.settingKey,
          previousValue: existing.settingValue,
          newValue: String(item.settingValue),
        });
      } else {
        const def = DEFAULT_SYSTEM_SETTINGS.find((d) => d.settingKey === item.settingKey);
        await db.insert(systemSettings).values({
          settingKey: item.settingKey,
          settingValue: String(item.settingValue),
          description: def?.description || 'System configuration policy',
          updatedByUserId: req.authUser!.id,
        });

        await writeAuditLog({
          actorUserId: req.authUser!.id,
          actorRole: 'ADMIN',
          action: 'UPDATE_SYSTEM_SETTING',
          entityType: 'system_settings',
          entityId: item.settingKey,
          previousValue: def?.settingValue ?? null,
          newValue: String(item.settingValue),
        });
      }
    }

    const updatedRows = await db.select().from(systemSettings);
    return res.json({ settings: updatedRows });
  } catch (error) {
    console.error('Update settings failed:', error);
    return res.status(500).json({ error: 'Failed to save system settings.' });
  }
});

adminRouter.post('/admin/system/clear-data', async (req: AuthRequest, res) => {
  try {
    const currentAdminId = req.authUser!.id;
    await db.transaction(async (tx) => {
      await tx.delete(auditLogs);
      await tx.delete(notifications);
      await tx.delete(aiRecognitionFeedback);
      await tx.delete(knownPersons);
      await tx.delete(attendanceCorrectionRequests);
      await tx.delete(attendanceRecords);
      await tx.delete(attendanceSessions);
      await tx.delete(faceEmbeddings);
      await tx.delete(faceRegistrations);
      await tx.delete(studentPhotos);
      await tx.delete(studentEnrollments);
      await tx.delete(teacherSubjectAssignments);
      await tx.delete(parentsGuardians);
      await tx.delete(students);
      await tx.delete(teachers);
      await tx.delete(subjects);
      await tx.delete(sections);
      await tx.delete(semesters);
      await tx.delete(departments);
      await tx.delete(academicYears);
      await tx.delete(systemSettings);
      await tx.delete(users).where(ne(users.id, currentAdminId));
    });

    clearStorageFiles();

    await writeAuditLog({
      actorUserId: currentAdminId,
      actorRole: 'ADMIN',
      action: 'SYSTEM_DATA_CLEARED',
      entityType: 'system',
      entityId: 'all',
      reason: 'Administrator cleared all campus data and stored uploads',
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      message: 'All academic, student, faculty, attendance, and storage data cleared.',
    });
  } catch (error) {
    console.error('Clear system data failed:', error);
    return res.status(500).json({ error: 'Failed to clear system data.' });
  }
});

// Administrator Profiles Management
adminRouter.get('/admin/admins', async (_req, res) => {
  try {
    const adminRows = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        status: users.status,
        profilePhotoUrl: users.profilePhotoUrl,
        createdAt: users.createdAt,
        lastLoginAt: users.lastLoginAt,
      })
      .from(users)
      .where(eq(users.role, 'ADMIN'));

    const admins = adminRows
      .sort((a, b) => a.id - b.id)
      .map((a) => ({
        id: a.id,
        email: a.email,
        fullName: a.fullName,
        role: a.role,
        status: a.status,
        createdAt: a.createdAt,
        lastLoginAt: a.lastLoginAt,
        photoEndpoint: a.profilePhotoUrl
          ? a.profilePhotoUrl.startsWith('/src/')
            ? a.profilePhotoUrl
            : `/api/files/admin-photo/${a.id}?v=${Date.now()}`
          : null,
      }));

    return res.json({ admins });
  } catch (error) {
    console.error('List admins failed:', error);
    return res.status(500).json({ error: 'Failed to load administrator profiles.' });
  }
});

adminRouter.post('/admin/admins', async (req: AuthRequest, res) => {
  try {
    const { fullName, email, password } = req.body as {
      fullName?: string;
      email?: string;
      password?: string;
    };

    const cleanName = fullName?.trim() || '';
    const cleanEmail = email?.trim().toLowerCase() || '';

    if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Valid full name and email address are required.' });
    }
    if (!password || typeof password !== 'string' || password.length < 8) {
      return res
        .status(400)
        .json({ error: 'Password must be at least 8 characters long.' });
    }

    const [dup] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);
    if (dup) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const [created] = await db
      .insert(users)
      .values({
        email: cleanEmail,
        passwordHash: hashPassword(password),
        fullName: cleanName,
        role: 'ADMIN',
        status: 'ACTIVE',
      })
      .returning({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        status: users.status,
        createdAt: users.createdAt,
        lastLoginAt: users.lastLoginAt,
      });

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'ADMIN_CREATE_ADMIN',
      entityType: 'users',
      entityId: created.id,
      newValue: { email: created.email, fullName: created.fullName, role: created.role },
      ipAddress: req.ip,
    });

    return res.status(201).json({
      ...created,
      photoEndpoint: null,
    });
  } catch (error) {
    console.error('Create admin failed:', error);
    return res.status(500).json({ error: 'Failed to create administrator account.' });
  }
});

adminRouter.patch('/admin/admins/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: 'Invalid administrator ID' });
    }

    const [existing] = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        status: users.status,
        profilePhotoUrl: users.profilePhotoUrl,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    if (!existing || existing.role !== 'ADMIN') {
      return res.status(404).json({ error: 'Administrator profile not found.' });
    }

    const { fullName, email, status, newPassword, reason } = req.body as {
      fullName?: string;
      email?: string;
      status?: string;
      newPassword?: string;
      reason?: string;
    };

    const cleanName = fullName !== undefined ? String(fullName).trim() : existing.fullName;
    const cleanEmail =
      email !== undefined ? String(email).trim().toLowerCase() : existing.email;
    const cleanStatus = status !== undefined ? String(status) : existing.status;

    if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Valid full name and email address are required.' });
    }
    if (!['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(cleanStatus)) {
      return res.status(400).json({ error: 'Invalid account status.' });
    }
    if (id === req.authUser!.id && cleanStatus !== 'ACTIVE') {
      return res
        .status(400)
        .json({ error: 'You cannot deactivate or suspend your own active admin account.' });
    }
    if (newPassword !== undefined && newPassword !== '') {
      if (typeof newPassword !== 'string' || newPassword.length < 8) {
        return res
          .status(400)
          .json({ error: 'New password must be at least 8 characters long.' });
      }
    }

    const updated = await db.transaction(async (tx) => {
      if (cleanEmail !== existing.email) {
        const [dup] = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.email, cleanEmail), ne(users.id, id)))
          .limit(1);
        if (dup) {
          throw new Error('DUPLICATE_EMAIL');
        }
      }

      if (existing.status === 'ACTIVE' && cleanStatus !== 'ACTIVE') {
        const otherActive = await tx
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              eq(users.role, 'ADMIN'),
              eq(users.status, 'ACTIVE'),
              ne(users.id, id)
            )
          );
        if (otherActive.length === 0) {
          throw new Error('LAST_ACTIVE_ADMIN');
        }
      }

      const [row] = await tx
        .update(users)
        .set({
          fullName: cleanName,
          email: cleanEmail,
          status: cleanStatus,
          ...(newPassword && newPassword.length >= 8
            ? { passwordHash: hashPassword(newPassword) }
            : {}),
        })
        .where(eq(users.id, id))
        .returning({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          status: users.status,
          profilePhotoUrl: users.profilePhotoUrl,
          createdAt: users.createdAt,
          lastLoginAt: users.lastLoginAt,
        });

      return row;
    });

    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorRole: 'ADMIN',
      action: 'ADMIN_UPDATE_ADMIN_PROFILE',
      entityType: 'users',
      entityId: id,
      previousValue: {
        fullName: existing.fullName,
        email: existing.email,
        status: existing.status,
      },
      newValue: {
        fullName: updated.fullName,
        email: updated.email,
        status: updated.status,
        passwordUpdated: Boolean(newPassword && newPassword.length >= 8),
      },
      reason: reason ? String(reason) : 'Administrator profile updated',
      ipAddress: req.ip,
    });

    return res.json({
      id: updated.id,
      email: updated.email,
      fullName: updated.fullName,
      role: updated.role,
      status: updated.status,
      createdAt: updated.createdAt,
      lastLoginAt: updated.lastLoginAt,
      photoEndpoint: updated.profilePhotoUrl
        ? updated.profilePhotoUrl.startsWith('/src/')
          ? updated.profilePhotoUrl
          : `/api/files/admin-photo/${updated.id}?v=${Date.now()}`
        : null,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'DUPLICATE_EMAIL') {
      return res.status(409).json({ error: 'Another account already uses this email.' });
    }
    if (error instanceof Error && error.message === 'LAST_ACTIVE_ADMIN') {
      return res
        .status(400)
        .json({ error: 'At least one active administrator account must remain.' });
    }
    console.error('Update admin profile failed:', error);
    return res.status(500).json({ error: 'Failed to update administrator profile.' });
  }
});

adminRouter.post(
  '/admin/admins/:id/photo',
  upload.single('photo'),
  async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        return res.status(400).json({ error: 'Invalid administrator ID' });
      }
      if (!req.file || !ALLOWED_IMAGE_MIMES.has(req.file.mimetype)) {
        return res.status(400).json({ error: 'Valid JPEG, PNG, or WEBP photo required.' });
      }
      if (!verifyImageMagicBytes(req.file.buffer, req.file.mimetype)) {
        return res.status(400).json({ error: 'Image content failed signature check.' });
      }

      const [adminUser] = await db
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      if (!adminUser || adminUser.role !== 'ADMIN') {
        return res.status(404).json({ error: 'Administrator profile not found.' });
      }

      const saved = saveBufferToBucket(
        'admin_profiles',
        `admin_${id}`,
        req.file.mimetype,
        req.file.buffer
      );

      await db
        .update(users)
        .set({ profilePhotoUrl: saved.relativePath })
        .where(eq(users.id, id));

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorRole: 'ADMIN',
        action: 'ADMIN_UPLOAD_ADMIN_PHOTO',
        entityType: 'users',
        entityId: id,
        newValue: { storagePath: saved.relativePath },
        ipAddress: req.ip,
      });

      return res.json({
        photoEndpoint: `/api/files/admin-photo/${id}?v=${Date.now()}`,
      });
    } catch (error) {
      console.error('Admin photo upload failed:', error);
      return res.status(500).json({ error: 'Failed to upload administrator photo.' });
    }
  }
);
