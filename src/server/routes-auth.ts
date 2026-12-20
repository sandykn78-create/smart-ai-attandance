import crypto from 'crypto';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiRecognitionFeedback,
  attendanceCorrectionRequests,
  attendanceRecords,
  attendanceSessions,
  knownPersons,
  notifications,
  students,
  teachers,
  users,
} from '../db/schema.ts';
import {
  hashPassword,
  rateLimit,
  requireAuth,
  requireRole,
  signAppToken,
  verifyPassword,
  type AuthRequest,
  type UserRole,
} from '../lib/auth.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { resolveConfinedStoragePath } from '../lib/storage.ts';
import { checkPythonAiHealth } from '../lib/ai-bridge.ts';
import {
  createNotification,
  getTeacherByUserId,
  isTeacherAssignedToClass,
  isTeacherAssignedToSection,
  writeAuditLog,
} from './helpers.ts';
import path from 'path';

export const authRouter = Router();

authRouter.get('/auth/bootstrap-status', async (_req, res) => {
  try {
    const existing = await db.select({ id: users.id }).from(users).limit(1);
    return res.json({ needsInitialAdmin: existing.length === 0 });
  } catch (error) {
    console.error('Bootstrap status failed:', error);
    return res.status(500).json({ error: 'Unable to check system initialization status.' });
  }
});

authRouter.post('/auth/setup-admin', rateLimit(10, 60_000), async (req, res) => {
  try {
    const { fullName, email, password } = req.body as {
      fullName?: string;
      email?: string;
      password?: string;
    };
    if (!fullName?.trim() || !email?.trim() || !password || password.length < 8) {
      return res.status(400).json({
        error: 'Full name, valid university email, and password (minimum 8 characters) are required.',
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const created = await db.transaction(async (tx) => {
      const existing = await tx.select({ id: users.id }).from(users).limit(1);
      if (existing.length > 0) {
        return null;
      }
      const [adminUser] = await tx
        .insert(users)
        .values({
          email: cleanEmail,
          passwordHash: hashPassword(password),
          fullName: fullName.trim(),
          role: 'ADMIN',
          status: 'ACTIVE',
          lastLoginAt: new Date(),
        })
        .returning();
      return adminUser;
    });

    if (!created) {
      return res.status(409).json({
        error: 'An administrator account already exists. Please sign in normally.',
      });
    }

    await writeAuditLog({
      actorUserId: created.id,
      actorRole: 'ADMIN',
      action: 'INITIAL_ADMIN_CREATED',
      entityType: 'users',
      entityId: created.id,
      reason: 'Initial administrator bootstrap setup',
      ipAddress: req.ip,
    });

    const token = signAppToken({
      id: created.id,
      uid: created.uid,
      email: created.email,
      fullName: created.fullName,
      role: 'ADMIN',
      status: created.status,
    });

    return res.status(201).json({
      token,
      user: {
        id: created.id,
        email: created.email,
        fullName: created.fullName,
        role: created.role,
        status: created.status,
      },
    });
  } catch (error) {
    console.error('Initial admin setup failed:', error);
    return res.status(500).json({ error: 'Failed to create administrator account.' });
  }
});

authRouter.post('/auth/login', rateLimit(25, 60_000), async (req, res) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);

    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (user.status !== 'ACTIVE') {
      return res.status(403).json({
        error: `Account is ${user.status.toLowerCase()}. Contact system administrator.`,
      });
    }

    await db
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, user.id));

    await writeAuditLog({
      actorUserId: user.id,
      actorRole: user.role as UserRole,
      action: 'USER_LOGIN',
      entityType: 'users',
      entityId: user.id,
      reason: 'Email and password login',
      ipAddress: req.ip,
    });

    const token = signAppToken({
      id: user.id,
      uid: user.uid,
      email: user.email,
      fullName: user.fullName,
      role: user.role as UserRole,
      status: user.status,
    });

    return res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    console.error('Login failed:', error);
    return res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

authRouter.post('/auth/firebase-login', rateLimit(25, 60_000), async (req, res) => {
  try {
    const { idToken } = req.body as { idToken?: string };
    if (!idToken || typeof idToken !== 'string') {
      return res.status(400).json({ error: 'Firebase ID token is required.' });
    }

    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = (decoded.email || '').toLowerCase();
    if (!email || decoded.email_verified === false) {
      return res.status(400).json({ error: 'Google account has no verified email.' });
    }

    const authOutcome = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (!existing) {
        // Only allow automatic Admin provisioning during initial workspace bootstrap (0 existing users)
        const anyExistingUser = await tx.select({ id: users.id }).from(users).limit(1);
        if (anyExistingUser.length > 0) {
          return { user: null, uninvited: true };
        }
        const displayName = decoded.name || email.split('@')[0];
        const [created] = await tx
          .insert(users)
          .values({
            uid: decoded.uid,
            email,
            passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')),
            fullName: displayName,
            role: 'ADMIN',
            status: 'ACTIVE',
            lastLoginAt: new Date(),
          })
          .returning();
        return { user: created, uninvited: false };
      }

      const [updated] = await tx
        .update(users)
        .set({ uid: decoded.uid, lastLoginAt: new Date() })
        .where(eq(users.id, existing.id))
        .returning();
      return { user: updated, uninvited: false };
    });

    if (authOutcome.uninvited || !authOutcome.user) {
      return res.status(403).json({
        error:
          'No university account is registered for this Google email. Ask an administrator to create your account first.',
      });
    }

    const user = authOutcome.user;

    if (user.status !== 'ACTIVE') {
      return res.status(403).json({
        error: `Account is ${user.status.toLowerCase()}. Contact administrator.`,
      });
    }

    await writeAuditLog({
      actorUserId: user.id,
      actorRole: user.role as UserRole,
      action: 'USER_GOOGLE_LOGIN',
      entityType: 'users',
      entityId: user.id,
      reason: 'Google Sign-In via Firebase Auth',
      ipAddress: req.ip,
    });

    const token = signAppToken({
      id: user.id,
      uid: user.uid,
      email: user.email,
      fullName: user.fullName,
      role: user.role as UserRole,
      status: user.status,
    });

    return res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    console.error('Firebase login failed:', error);
    return res.status(401).json({ error: 'Google authentication could not be verified.' });
  }
});

authRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const authUser = req.authUser!;
    let profilePhotoUrl: string | null = '/src/assets/images/avatar_admin_dean_1796483722948.jpg';
    let roleMetadata: Record<string, unknown> = {};

    if (authUser.role === 'ADMIN') {
      const [adminRow] = await db
        .select({ profilePhotoUrl: users.profilePhotoUrl })
        .from(users)
        .where(eq(users.id, authUser.id))
        .limit(1);
      if (adminRow?.profilePhotoUrl) {
        profilePhotoUrl = adminRow.profilePhotoUrl.startsWith('/src/')
          ? adminRow.profilePhotoUrl
          : `/api/files/admin-photo/${authUser.id}?v=${Date.now()}`;
      }
    } else if (authUser.role === 'TEACHER') {
      const [teacher] = await db
        .select()
        .from(teachers)
        .where(eq(teachers.userId, authUser.id))
        .limit(1);
      if (teacher) {
        profilePhotoUrl = teacher.profilePhotoUrl
          ? teacher.profilePhotoUrl.startsWith('/src/')
            ? teacher.profilePhotoUrl
            : `/api/files/teacher-photo/${teacher.id}?v=${encodeURIComponent(
                String(teacher.updatedAt?.getTime?.() ?? Date.now())
              )}`
          : '/src/assets/images/avatar_teacher_prof_1796483723550.jpg';
        roleMetadata = {
          teacherId: teacher.id,
          employeeCode: teacher.employeeCode,
          designation: teacher.designation,
          phone: teacher.phone,
          canCaptureAttendance: teacher.canCaptureAttendance,
          canEditStudents: teacher.canEditStudents,
          canApproveCorrections: teacher.canApproveCorrections,
        };
      }
    } else if (authUser.role === 'STUDENT') {
      const [student] = await db
        .select()
        .from(students)
        .where(eq(students.userId, authUser.id))
        .limit(1);
      if (student) {
        profilePhotoUrl =
          student.profilePhotoUrl
            ? student.profilePhotoUrl.startsWith('/src/')
              ? student.profilePhotoUrl
              : `/api/files/student-photo/${student.id}?v=${encodeURIComponent(String(student.updatedAt?.getTime?.() ?? Date.now()))}`
            : '/src/assets/images/avatar_student_one_1796483725062.jpg';
        roleMetadata = {
          studentId: student.id,
          usn: student.usn,
        };
      }
    }

    const userNotifs = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, authUser.id), eq(notifications.isRead, false)));

    const aiHealth = await checkPythonAiHealth();

    return res.json({
      user: {
        ...authUser,
        profilePhotoUrl,
        ...roleMetadata,
      },
      unreadNotifications: userNotifs.length,
      aiService: aiHealth,
    });
  } catch (error) {
    console.error('Fetch /auth/me failed:', error);
    return res.status(500).json({ error: 'Failed to load profile' });
  }
});

authRouter.post('/auth/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const authUser = req.authUser!;
    const { currentPassword, newPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };
    if (!currentPassword || !newPassword || newPassword.length < 8) {
      return res
        .status(400)
        .json({ error: 'New password must be at least 8 characters long.' });
    }

    const [dbUser] = await db
      .select()
      .from(users)
      .where(eq(users.id, authUser.id))
      .limit(1);

    if (!dbUser || !verifyPassword(currentPassword, dbUser.passwordHash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    await db
      .update(users)
      .set({ passwordHash: hashPassword(newPassword) })
      .where(eq(users.id, authUser.id));

    await writeAuditLog({
      actorUserId: authUser.id,
      actorRole: authUser.role,
      action: 'PASSWORD_CHANGED',
      entityType: 'users',
      entityId: authUser.id,
      reason: 'Self-service password update',
      ipAddress: req.ip,
    });

    return res.json({ message: 'Password updated successfully.' });
  } catch (error) {
    console.error('Change password failed:', error);
    return res.status(500).json({ error: 'Unable to update password.' });
  }
});

authRouter.post('/auth/password-reset-request', rateLimit(10, 60_000), async (req, res) => {
  try {
    const { email } = req.body as { email?: string };
    if (!email || typeof email !== 'string') {
      return res.status(400).json({ error: 'Valid email address required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    const [target] = await db
      .select()
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);

    if (target) {
      const [adminUser] = await db
        .select()
        .from(users)
        .where(eq(users.role, 'ADMIN'))
        .limit(1);
      if (adminUser) {
        await createNotification({
          userId: adminUser.id,
          title: 'Password Reset Request',
          message: `Account ${cleanEmail} (${target.role}) requested a password reset.`,
          category: 'SYSTEM',
          relatedEntityType: 'users',
          relatedEntityId: target.id,
        });
      }
      await writeAuditLog({
        actorUserId: target.id,
        actorRole: target.role as UserRole,
        action: 'PASSWORD_RESET_REQUESTED',
        entityType: 'users',
        entityId: target.id,
        reason: 'User submitted password reset request',
        ipAddress: req.ip,
      });
    }

    return res.json({
      message:
        'If an account exists for that email, a reset request has been routed to the university administrator.',
    });
  } catch (error) {
    console.error('Password reset request failed:', error);
    return res.status(500).json({ error: 'Failed to submit reset request.' });
  }
});

// Notifications endpoints
authRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.authUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    return res.json({
      notifications: rows,
      unreadCount: rows.filter((r) => !r.isRead).length,
    });
  } catch (error) {
    console.error('Failed to load notifications:', error);
    return res.status(500).json({ error: 'Failed to load notifications' });
  }
});

authRouter.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      return res.status(400).json({ error: 'Invalid notification ID' });
    }
    const [existing] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.authUser!.id)))
      .limit(1);
    if (!existing) {
      return res.status(404).json({ error: 'Notification not found' });
    }
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.id, id));
    return res.json({ ok: true });
  } catch (error) {
    console.error('Mark notification read failed:', error);
    return res.status(500).json({ error: 'Failed to update notification' });
  }
});

authRouter.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.authUser!.id));
    return res.json({ ok: true });
  } catch (error) {
    console.error('Mark all notifications read failed:', error);
    return res.status(500).json({ error: 'Failed to mark notifications as read' });
  }
});

// Authenticated & Role-Verified File Serving
authRouter.get(
  '/files/session-photo/:sessionId',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const sessionId = Number(req.params.sessionId);
      if (!Number.isInteger(sessionId)) {
        return res.status(400).json({ error: 'Invalid session ID' });
      }
      const [session] = await db
        .select()
        .from(attendanceSessions)
        .where(eq(attendanceSessions.id, sessionId))
        .limit(1);

      if (!session || session.isDeleted) {
        return res.status(404).json({ error: 'Session photograph not found' });
      }

      const authUser = req.authUser!;
      let authorized = authUser.role === 'ADMIN';

      if (authUser.role === 'TEACHER') {
        const teacher = await getTeacherByUserId(authUser.id);
        if (teacher) {
          authorized =
            session.teacherId === teacher.id ||
            (await isTeacherAssignedToClass(
              teacher.id,
              session.subjectId,
              session.sectionId
            ));
        }
      } else if (authUser.role === 'STUDENT') {
        const [student] = await db
          .select()
          .from(students)
          .where(eq(students.userId, authUser.id))
          .limit(1);
        if (student) {
          const [rec] = await db
            .select()
            .from(attendanceRecords)
            .where(
              and(
                eq(attendanceRecords.sessionId, session.id),
                eq(attendanceRecords.studentId, student.id)
              )
            )
            .limit(1);
          authorized = Boolean(rec);
        }
      }

      if (!authorized) {
        return res
          .status(403)
          .json({ error: 'Not authorized to view this classroom photograph.' });
      }

      const filePath = resolveConfinedStoragePath(session.photoStoragePath);
      if (!filePath) {
        return res.status(404).json({ error: 'Stored photograph file unavailable.' });
      }

      res.setHeader('Content-Type', session.photoMimeType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.sendFile(filePath);
    } catch (error) {
      console.error('Session photo access failed:', error);
      return res.status(500).json({ error: 'Failed to retrieve classroom photograph.' });
    }
  }
);

authRouter.get(
  '/files/student-photo/:studentId',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const studentId = Number(req.params.studentId);
      if (!Number.isInteger(studentId)) {
        return res.status(400).json({ error: 'Invalid student ID' });
      }
      const [student] = await db
        .select()
        .from(students)
        .where(eq(students.id, studentId))
        .limit(1);
      if (!student) {
        return res.status(404).json({ error: 'Student not found' });
      }

      const authUser = req.authUser!;
      let authorized = authUser.role === 'ADMIN';
      if (authUser.role === 'STUDENT') {
        authorized = student.userId === authUser.id;
      } else if (authUser.role === 'TEACHER') {
        const teacher = await getTeacherByUserId(authUser.id);
        if (teacher) {
          authorized = await isTeacherAssignedToSection(teacher.id, student.sectionId);
        }
      }

      if (!authorized) {
        return res.status(403).json({ error: 'Access denied to student photograph.' });
      }

      if (!student.profilePhotoUrl) {
        return res.status(404).json({ error: 'No profile photograph registered.' });
      }

      if (student.profilePhotoUrl.startsWith('/src/assets/')) {
        const safeAsset = path.resolve(
          process.cwd(),
          student.profilePhotoUrl.replace(/^\/+/, '')
        );
        const assetsBase = path.resolve(process.cwd(), 'src/assets');
        if (!safeAsset.startsWith(assetsBase + path.sep)) {
          return res.status(403).json({ error: 'Invalid asset path.' });
        }
        return res.sendFile(safeAsset);
      }

      const filePath = resolveConfinedStoragePath(student.profilePhotoUrl);
      if (!filePath) {
        return res.status(404).json({ error: 'Profile photograph file missing.' });
      }
      return res.sendFile(filePath);
    } catch (error) {
      console.error('Student photo access failed:', error);
      return res.status(500).json({ error: 'Failed to load student photograph.' });
    }
  }
);

authRouter.get(
  '/files/teacher-photo/:teacherId',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const teacherId = Number(req.params.teacherId);
      if (!Number.isInteger(teacherId)) {
        return res.status(400).json({ error: 'Invalid teacher ID' });
      }
      const [teacher] = await db
        .select()
        .from(teachers)
        .where(eq(teachers.id, teacherId))
        .limit(1);
      if (!teacher) {
        return res.status(404).json({ error: 'Teacher not found' });
      }

      const authUser = req.authUser!;
      let authorized =
        authUser.role === 'ADMIN' ||
        authUser.role === 'TEACHER';

      if (!authorized && authUser.role === 'STUDENT') {
        const [student] = await db
          .select()
          .from(students)
          .where(eq(students.userId, authUser.id))
          .limit(1);
        if (student) {
          authorized = await isTeacherAssignedToSection(teacher.id, student.sectionId);
        }
      }

      if (!authorized) {
        return res.status(403).json({ error: 'Access denied to teacher photograph.' });
      }

      if (!teacher.profilePhotoUrl) {
        return res.status(404).json({ error: 'No profile photograph registered.' });
      }

      if (teacher.profilePhotoUrl.startsWith('/src/assets/')) {
        const safeAsset = path.resolve(
          process.cwd(),
          teacher.profilePhotoUrl.replace(/^\/+/, '')
        );
        const assetsBase = path.resolve(process.cwd(), 'src/assets');
        if (!safeAsset.startsWith(assetsBase + path.sep)) {
          return res.status(403).json({ error: 'Invalid asset path.' });
        }
        return res.sendFile(safeAsset);
      }

      const filePath = resolveConfinedStoragePath(teacher.profilePhotoUrl);
      if (!filePath) {
        return res.status(404).json({ error: 'Profile photograph file missing.' });
      }
      res.setHeader('Cache-Control', 'private, max-age=60');
      return res.sendFile(filePath);
    } catch (error) {
      console.error('Teacher photo access failed:', error);
      return res.status(500).json({ error: 'Failed to load teacher photograph.' });
    }
  }
);

authRouter.get(
  '/files/admin-photo/:userId',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const targetUserId = Number(req.params.userId);
      if (!Number.isInteger(targetUserId)) {
        return res.status(400).json({ error: 'Invalid administrator ID' });
      }
      if (req.authUser!.role !== 'ADMIN') {
        return res.status(403).json({ error: 'Access denied to administrator photograph.' });
      }
      const [adminUser] = await db
        .select({
          id: users.id,
          role: users.role,
          profilePhotoUrl: users.profilePhotoUrl,
        })
        .from(users)
        .where(eq(users.id, targetUserId))
        .limit(1);

      if (!adminUser || adminUser.role !== 'ADMIN') {
        return res.status(404).json({ error: 'Administrator not found' });
      }
      if (!adminUser.profilePhotoUrl) {
        return res.status(404).json({ error: 'No profile photograph registered.' });
      }

      if (adminUser.profilePhotoUrl.startsWith('/src/assets/')) {
        const safeAsset = path.resolve(
          process.cwd(),
          adminUser.profilePhotoUrl.replace(/^\/+/, '')
        );
        const assetsBase = path.resolve(process.cwd(), 'src/assets');
        if (!safeAsset.startsWith(assetsBase + path.sep)) {
          return res.status(403).json({ error: 'Invalid asset path.' });
        }
        return res.sendFile(safeAsset);
      }

      const filePath = resolveConfinedStoragePath(adminUser.profilePhotoUrl);
      if (!filePath) {
        return res.status(404).json({ error: 'Profile photograph file missing.' });
      }
      res.setHeader('Cache-Control', 'private, max-age=60');
      return res.sendFile(filePath);
    } catch (error) {
      console.error('Admin photo access failed:', error);
      return res.status(500).json({ error: 'Failed to load administrator photograph.' });
    }
  }
);

authRouter.get(
  '/files/correction-doc/:requestId',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const requestId = Number(req.params.requestId);
      if (!Number.isInteger(requestId)) {
        return res.status(400).json({ error: 'Invalid request ID' });
      }
      const [corr] = await db
        .select()
        .from(attendanceCorrectionRequests)
        .where(eq(attendanceCorrectionRequests.id, requestId))
        .limit(1);
      if (!corr || !corr.supportingDocPath) {
        return res.status(404).json({ error: 'Supporting document not found' });
      }

      const authUser = req.authUser!;
      let authorized = authUser.role === 'ADMIN';
      if (authUser.role === 'TEACHER') {
        const teacher = await getTeacherByUserId(authUser.id);
        authorized = Boolean(teacher && corr.teacherId === teacher.id);
      } else if (authUser.role === 'STUDENT') {
        const [student] = await db
          .select()
          .from(students)
          .where(eq(students.userId, authUser.id))
          .limit(1);
        authorized = Boolean(student && corr.studentId === student.id);
      }

      if (!authorized) {
        return res.status(403).json({ error: 'Access denied to supporting document.' });
      }

      const filePath = resolveConfinedStoragePath(corr.supportingDocPath);
      if (!filePath) {
        return res.status(404).json({ error: 'Document file missing.' });
      }
      return res.sendFile(filePath);
    } catch (error) {
      console.error('Correction document access failed:', error);
      return res.status(500).json({ error: 'Failed to load supporting document.' });
    }
  }
);

authRouter.get(
  '/files/learned-face/:personId',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const personId = Number(req.params.personId);
      if (!Number.isInteger(personId)) {
        return res.status(400).json({ error: 'Invalid learned person ID.' });
      }
      const [kp] = await db
        .select()
        .from(knownPersons)
        .where(eq(knownPersons.id, personId))
        .limit(1);
      if (!kp || !kp.referencePhotoPath) {
        return res.status(404).json({ error: 'Learned person photograph not found.' });
      }
      const filePath = resolveConfinedStoragePath(kp.referencePhotoPath);
      if (!filePath) {
        return res.status(404).json({ error: 'Learned person photograph file missing.' });
      }
      res.setHeader('Cache-Control', 'private, max-age=60');
      return res.sendFile(filePath);
    } catch (error) {
      console.error('Learned face access failed:', error);
      return res.status(500).json({ error: 'Failed to load learned person photograph.' });
    }
  }
);

authRouter.get(
  '/files/feedback-crop/:feedbackId',
  requireAuth,
  requireRole('TEACHER', 'ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const feedbackId = Number(req.params.feedbackId);
      if (!Number.isInteger(feedbackId)) {
        return res.status(400).json({ error: 'Invalid feedback ID.' });
      }
      const [fb] = await db
        .select()
        .from(aiRecognitionFeedback)
        .where(eq(aiRecognitionFeedback.id, feedbackId))
        .limit(1);
      if (!fb || !fb.faceCropPath) {
        return res.status(404).json({ error: 'Feedback face crop not found.' });
      }
      const filePath = resolveConfinedStoragePath(fb.faceCropPath);
      if (!filePath) {
        return res.status(404).json({ error: 'Feedback face crop file missing.' });
      }
      res.setHeader('Cache-Control', 'private, max-age=60');
      return res.sendFile(filePath);
    } catch (error) {
      console.error('Feedback crop access failed:', error);
      return res.status(500).json({ error: 'Failed to load feedback face crop.' });
    }
  }
);

authRouter.get('/health', async (_req, res) => {
  const aiService = await checkPythonAiHealth();
  return res.json({ status: 'ok', aiService });
});
