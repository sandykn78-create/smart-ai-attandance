import crypto from 'crypto';
import { count } from 'drizzle-orm';
import { db } from './index.ts';
import {
  academicYears,
  attendanceCorrectionRequests,
  attendanceRecords,
  attendanceSessions,
  auditLogs,
  departments,
  faceEmbeddings,
  faceRegistrations,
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
} from './schema.ts';
import { hashPassword } from '../lib/auth.ts';
import { copyAssetToClassroomBucket } from '../lib/storage.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureDatabaseSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeedIfEmpty().catch((err) => {
    seedPromise = null;
    console.error('Seed check error:', err);
  });
  return seedPromise;
}

async function runSeedIfEmpty(): Promise<void> {
  const [{ value: existingUsers }] = await db.select({ value: count() }).from(users);
  if (Number(existingUsers) > 0) {
    // Ensure classroom demo image exists in storage even if container restarted
    copyAssetToClassroomBucket(
      'src/assets/images/classroom_lecture_sample_1796483723369.jpg',
      'demo_classroom_lecture.jpg'
    );
    return;
  }

  const demoPasswordHash = hashPassword('Demo@2026!');

  const storedClassroomPhoto = copyAssetToClassroomBucket(
    'src/assets/images/classroom_lecture_sample_1796483723369.jpg',
    'demo_classroom_lecture.jpg'
  ) || {
    relativePath: 'classroom_photos/demo_classroom_lecture.jpg',
    checksum: crypto.createHash('sha256').update('demo-classroom').digest('hex'),
    sizeBytes: 245760,
  };

  // 1. Academic Year
  const [ay] = await db
    .insert(academicYears)
    .values({
      name: '2026-2027',
      startDate: '2026-08-01',
      endDate: '2027-05-31',
      isCurrent: true,
      minAttendancePercent: 75,
    })
    .returning();

  // 2. Departments
  const [deptIse, deptCse] = await db
    .insert(departments)
    .values([
      {
        code: 'ISE',
        name: 'Information Science and Engineering',
        headOfDepartment: 'Dr. Kavitha Rao',
      },
      {
        code: 'CSE',
        name: 'Computer Science and Engineering',
        headOfDepartment: 'Dr. Vivek Deshmukh',
      },
    ])
    .returning();

  // 3. Semesters
  const [sem5, sem6] = await db
    .insert(semesters)
    .values([
      { number: 5, name: 'Semester 5', academicYearId: ay.id },
      { number: 6, name: 'Semester 6', academicYearId: ay.id },
    ])
    .returning();

  // 4. Sections
  const [secA, secB] = await db
    .insert(sections)
    .values([
      { name: 'A', departmentId: deptIse.id, semesterId: sem5.id, capacity: 60 },
      { name: 'B', departmentId: deptIse.id, semesterId: sem5.id, capacity: 60 },
    ])
    .returning();

  // 5. Subjects
  const [subjMl, subjDbms, subjCn] = await db
    .insert(subjects)
    .values([
      {
        code: '21IS51',
        name: 'Machine Learning & Pattern Recognition',
        credits: 4,
        departmentId: deptIse.id,
        semesterId: sem5.id,
        minAttendancePercent: 75,
      },
      {
        code: '21IS52',
        name: 'Database Management Systems',
        credits: 4,
        departmentId: deptIse.id,
        semesterId: sem5.id,
        minAttendancePercent: 75,
      },
      {
        code: '21IS53',
        name: 'Computer Networks & Security',
        credits: 3,
        departmentId: deptIse.id,
        semesterId: sem5.id,
        minAttendancePercent: 75,
      },
    ])
    .returning();

  // 6. Admin + Teacher Users
  const [adminUser] = await db
    .insert(users)
    .values({
      email: 'dean.admin@campus.edu',
      passwordHash: demoPasswordHash,
      fullName: 'Dr. Rajesh Kulkarni',
      role: 'ADMIN',
      status: 'ACTIVE',
    })
    .returning();

  const [teacherUser1, teacherUser2] = await db
    .insert(users)
    .values([
      {
        email: 'priya.sharma@campus.edu',
        passwordHash: demoPasswordHash,
        fullName: 'Prof. Priya Sharma',
        role: 'TEACHER',
        status: 'ACTIVE',
      },
      {
        email: 'arjun.mehta@campus.edu',
        passwordHash: demoPasswordHash,
        fullName: 'Prof. Arjun Mehta',
        role: 'TEACHER',
        status: 'ACTIVE',
      },
    ])
    .returning();

  const [teacher1, teacher2] = await db
    .insert(teachers)
    .values([
      {
        userId: teacherUser1.id,
        employeeCode: 'FAC-ISE-104',
        fullName: 'Prof. Priya Sharma',
        email: 'priya.sharma@campus.edu',
        phone: '+91 98450 22104',
        departmentId: deptIse.id,
        designation: 'Associate Professor',
        profilePhotoUrl: '/src/assets/images/avatar_teacher_prof_1796483723550.jpg',
        canCaptureAttendance: true,
        canEditStudents: true,
        canApproveCorrections: true,
      },
      {
        userId: teacherUser2.id,
        employeeCode: 'FAC-ISE-118',
        fullName: 'Prof. Arjun Mehta',
        email: 'arjun.mehta@campus.edu',
        phone: '+91 98450 22118',
        departmentId: deptIse.id,
        designation: 'Assistant Professor',
        profilePhotoUrl: '/src/assets/images/avatar_admin_dean_1796483722948.jpg',
        canCaptureAttendance: true,
        canEditStudents: true,
        canApproveCorrections: true,
      },
    ])
    .returning();

  // Teacher Subject Assignments
  await db.insert(teacherSubjectAssignments).values([
    {
      teacherId: teacher1.id,
      subjectId: subjMl.id,
      sectionId: secA.id,
      academicYearId: ay.id,
    },
    {
      teacherId: teacher1.id,
      subjectId: subjDbms.id,
      sectionId: secA.id,
      academicYearId: ay.id,
    },
    {
      teacherId: teacher2.id,
      subjectId: subjCn.id,
      sectionId: secA.id,
      academicYearId: ay.id,
    },
    {
      teacherId: teacher2.id,
      subjectId: subjCn.id,
      sectionId: secB.id,
      academicYearId: ay.id,
    },
  ]);

  // 7. Students
  const studentSeeds = [
    {
      usn: '1MS23IS001',
      fullName: 'Aarav Patel',
      email: 'aarav.patel@campus.edu',
      dob: '2005-04-12',
      gender: 'Male',
      phone: '+91 97401 10001',
      address: '42, Indiranagar 2nd Stage, Bengaluru 560038',
      sectionId: secA.id,
      fatherName: 'Suresh Patel',
      fatherPhone: '+91 98451 44001',
      motherName: 'Neha Patel',
      motherPhone: '+91 98451 44002',
      photo: '/src/assets/images/avatar_student_one_1796483725062.jpg',
      presentRate: 0.9,
    },
    {
      usn: '1MS23IS002',
      fullName: 'Diya Nair',
      email: 'diya.nair@campus.edu',
      dob: '2005-07-23',
      gender: 'Female',
      phone: '+91 97401 10002',
      address: '18, Koramangala 4th Block, Bengaluru 560034',
      sectionId: secA.id,
      fatherName: 'Rajeev Nair',
      fatherPhone: '+91 98451 44003',
      motherName: 'Lakshmi Nair',
      motherPhone: '+91 98451 44004',
      photo: null,
      presentRate: 0.6,
    },
    {
      usn: '1MS23IS003',
      fullName: 'Rohan Verma',
      email: 'rohan.verma@campus.edu',
      dob: '2005-02-15',
      gender: 'Male',
      phone: '+91 97401 10003',
      address: '7, Malleshwaram 8th Cross, Bengaluru 560003',
      sectionId: secA.id,
      fatherName: 'Amit Verma',
      fatherPhone: '+91 98451 44005',
      motherName: 'Pooja Verma',
      motherPhone: '+91 98451 44006',
      photo: null,
      presentRate: 0.7,
    },
    {
      usn: '1MS23IS004',
      fullName: 'Ananya Iyer',
      email: 'ananya.iyer@campus.edu',
      dob: '2005-11-02',
      gender: 'Female',
      phone: '+91 97401 10004',
      address: '91, Jayanagar 3rd Block, Bengaluru 560011',
      sectionId: secA.id,
      fatherName: 'Sundar Iyer',
      fatherPhone: '+91 98451 44007',
      motherName: 'Vidya Iyer',
      motherPhone: '+91 98451 44008',
      photo: null,
      presentRate: 0.95,
    },
    {
      usn: '1MS23IS005',
      fullName: 'Kabir Singh',
      email: 'kabir.singh@campus.edu',
      dob: '2005-01-29',
      gender: 'Male',
      phone: '+91 97401 10005',
      address: '29, Sadashivanagar, Bengaluru 560080',
      sectionId: secA.id,
      fatherName: 'Harpreet Singh',
      fatherPhone: '+91 98451 44009',
      motherName: 'Simran Kaur',
      motherPhone: '+91 98451 44010',
      photo: null,
      presentRate: 0.5,
    },
    {
      usn: '1MS23IS006',
      fullName: 'Meera Joshi',
      email: 'meera.joshi@campus.edu',
      dob: '2005-06-08',
      gender: 'Female',
      phone: '+91 97401 10006',
      address: '12, Basavanagudi, Bengaluru 560004',
      sectionId: secA.id,
      fatherName: 'Prakash Joshi',
      fatherPhone: '+91 98451 44011',
      motherName: 'Swati Joshi',
      motherPhone: '+91 98451 44012',
      photo: null,
      presentRate: 0.85,
    },
    {
      usn: '1MS23IS007',
      fullName: 'Vikram Rao',
      email: 'vikram.rao@campus.edu',
      dob: '2005-09-19',
      gender: 'Male',
      phone: '+91 97401 10007',
      address: '55, HSR Layout Sector 2, Bengaluru 560102',
      sectionId: secA.id,
      fatherName: 'Narayan Rao',
      fatherPhone: '+91 98451 44013',
      motherName: 'Shobha Rao',
      motherPhone: '+91 98451 44014',
      photo: null,
      presentRate: 0.78,
    },
    {
      usn: '1MS23IS008',
      fullName: 'Sana Khan',
      email: 'sana.khan@campus.edu',
      dob: '2005-03-27',
      gender: 'Female',
      phone: '+91 97401 10008',
      address: '14, Frazer Town, Bengaluru 560005',
      sectionId: secA.id,
      fatherName: 'Tariq Khan',
      fatherPhone: '+91 98451 44015',
      motherName: 'Farah Khan',
      motherPhone: '+91 98451 44016',
      photo: null,
      presentRate: 0.92,
    },
    {
      usn: '1MS23IS041',
      fullName: 'Siddharth Menon',
      email: 'siddharth.menon@campus.edu',
      dob: '2005-08-14',
      gender: 'Male',
      phone: '+91 97401 10041',
      address: '33, Whitefield Main Rd, Bengaluru 560066',
      sectionId: secB.id,
      fatherName: 'Mohan Menon',
      fatherPhone: '+91 98451 44041',
      motherName: 'Geetha Menon',
      motherPhone: '+91 98451 44042',
      photo: null,
      presentRate: 0.85,
    },
    {
      usn: '1MS23IS042',
      fullName: 'Nisha Kulkarni',
      email: 'nisha.kulkarni@campus.edu',
      dob: '2005-12-03',
      gender: 'Female',
      phone: '+91 97401 10042',
      address: '64, Rajajinagar 3rd Block, Bengaluru 560010',
      sectionId: secB.id,
      fatherName: 'Anand Kulkarni',
      fatherPhone: '+91 98451 44043',
      motherName: 'Sneha Kulkarni',
      motherPhone: '+91 98451 44044',
      photo: null,
      presentRate: 0.9,
    },
  ];

  const createdStudents: Array<{
    studentId: number;
    userId: number;
    sectionId: number;
    usn: string;
    fullName: string;
    presentRate: number;
  }> = [];

  for (const s of studentSeeds) {
    const [u] = await db
      .insert(users)
      .values({
        email: s.email,
        passwordHash: demoPasswordHash,
        fullName: s.fullName,
        role: 'STUDENT',
        status: 'ACTIVE',
      })
      .returning();

    const [st] = await db
      .insert(students)
      .values({
        userId: u.id,
        usn: s.usn,
        fullName: s.fullName,
        dob: s.dob,
        gender: s.gender,
        email: s.email,
        phone: s.phone,
        address: s.address,
        departmentId: deptIse.id,
        semesterId: sem5.id,
        sectionId: s.sectionId,
        academicYearId: ay.id,
        profilePhotoUrl: s.photo,
        biometricConsent: true,
        biometricConsentAt: new Date(),
        status: 'ACTIVE',
      })
      .returning();

    await db.insert(parentsGuardians).values({
      studentId: st.id,
      fatherName: s.fatherName,
      fatherPhone: s.fatherPhone,
      motherName: s.motherName,
      motherPhone: s.motherPhone,
      guardianName: s.fatherName,
      guardianEmail: `${s.usn.toLowerCase()}.parent@campus.edu`,
      emergencyContact: s.fatherPhone,
    });

    // Enroll Section A students in ML, DBMS, CN; Section B in CN
    const subjectList =
      s.sectionId === secA.id ? [subjMl, subjDbms, subjCn] : [subjCn];
    for (const subj of subjectList) {
      await db.insert(studentEnrollments).values({
        studentId: st.id,
        subjectId: subj.id,
        sectionId: s.sectionId,
        academicYearId: ay.id,
      });
    }

    const [reg] = await db
      .insert(faceRegistrations)
      .values({
        studentId: st.id,
        consentGranted: true,
        consentVersion: 'v1.0-academic',
        sampleCount: 3,
        status: 'ENROLLED',
        registeredByTeacherId: teacher1.id,
        lastVerifiedAt: new Date(),
      })
      .returning();

    // Deterministic synthetic placeholder vector strictly marked as demo template
    const digest = crypto.createHash('sha256').update(s.usn).digest('hex');
    await db.insert(faceEmbeddings).values({
      registrationId: reg.id,
      studentId: st.id,
      modelName: 'InsightFace-ArcFace-r100',
      embeddingVersion: 'buffalo_l-demo-seed',
      embeddingDigest: digest,
      vectorJson: JSON.stringify({ demo_seed: true, digest_prefix: digest.slice(0, 16) }),
      qualityScore: 0.94,
      isActive: true,
    });

    if (s.photo) {
      await db.insert(studentPhotos).values({
        studentId: st.id,
        photoType: 'PROFILE',
        storagePath: s.photo,
        checksum: digest,
        mimeType: 'image/jpeg',
        uploadedByUserId: teacherUser1.id,
        isActive: true,
      });
    }

    createdStudents.push({
      studentId: st.id,
      userId: u.id,
      sectionId: s.sectionId,
      usn: s.usn,
      fullName: s.fullName,
      presentRate: s.presentRate,
    });
  }

  // 8. Seed 10 Attendance Sessions over recent academic dates (Nov-Dec 2026)
  const sessionConfigs = [
    { code: 'SES-20261116-ML', subj: subjMl, teacher: teacher1, date: '2026-11-16', time: '09:00', type: 'LECTURE' },
    { code: 'SES-20261118-DB', subj: subjDbms, teacher: teacher1, date: '2026-11-18', time: '11:00', type: 'LECTURE' },
    { code: 'SES-20261120-CN', subj: subjCn, teacher: teacher2, date: '2026-11-20', time: '14:00', type: 'LECTURE' },
    { code: 'SES-20261123-ML', subj: subjMl, teacher: teacher1, date: '2026-11-23', time: '09:00', type: 'LECTURE' },
    { code: 'SES-20261125-DB', subj: subjDbms, teacher: teacher1, date: '2026-11-25', time: '11:00', type: 'LAB' },
    { code: 'SES-20261127-CN', subj: subjCn, teacher: teacher2, date: '2026-11-27', time: '10:00', type: 'LECTURE' },
    { code: 'SES-20261130-ML', subj: subjMl, teacher: teacher1, date: '2026-11-30', time: '09:00', type: 'LECTURE' },
    { code: 'SES-20261202-DB', subj: subjDbms, teacher: teacher1, date: '2026-12-02', time: '11:00', type: 'LECTURE' },
    { code: 'SES-20261203-CN', subj: subjCn, teacher: teacher2, date: '2026-12-03', time: '14:00', type: 'LECTURE' },
    { code: 'SES-20261204-ML', subj: subjMl, teacher: teacher1, date: '2026-12-04', time: '09:00', type: 'LECTURE' },
  ];

  const secAStudents = createdStudents.filter((s) => s.sectionId === secA.id);
  let sampleAbsentRecordForCorrection: {
    recordId: number;
    studentId: number;
    subjectId: number;
    teacherId: number;
    date: string;
  } | null = null;
  let sampleAbsentRecord2: {
    recordId: number;
    studentId: number;
    subjectId: number;
    teacherId: number;
    date: string;
  } | null = null;

  for (let sIdx = 0; sIdx < sessionConfigs.length; sIdx++) {
    const cfg = sessionConfigs[sIdx];
    const [sess] = await db
      .insert(attendanceSessions)
      .values({
        sessionCode: cfg.code,
        teacherId: cfg.teacher.id,
        subjectId: cfg.subj.id,
        sectionId: secA.id,
        departmentId: deptIse.id,
        semesterId: sem5.id,
        sessionDate: cfg.date,
        sessionTime: cfg.time,
        sessionType: cfg.type,
        photoStoragePath: storedClassroomPhoto.relativePath,
        photoChecksum: storedClassroomPhoto.checksum,
        photoMimeType: 'image/jpeg',
        photoSizeBytes: storedClassroomPhoto.sizeBytes,
        processingStatus: 'PUBLISHED',
        recognitionEngineMode: 'DEMO_INTEGRATION',
        livenessMode: 'STILL_GROUP_PHOTO_NO_ACTIVE_LIVENESS',
        confidenceThreshold: 0.68,
        publishedAt: new Date(`${cfg.date}T${cfg.time}:00Z`),
      })
      .returning();

    for (let stIdx = 0; stIdx < secAStudents.length; stIdx++) {
      const st = secAStudents[stIdx];
      // Deterministic pattern matching student's target attendance rate
      const thresholdStep = ((sIdx * 7 + stIdx * 3) % 10) / 10;
      let status: string = thresholdStep < st.presentRate ? 'PRESENT' : 'ABSENT';
      if (sIdx === 7 && stIdx === 0) {
        status = 'PENDING_CORRECTION';
      } else if (sIdx === 8 && stIdx === 1) {
        status = 'EXCUSED';
      }

      const [rec] = await db
        .insert(attendanceRecords)
        .values({
          sessionId: sess.id,
          studentId: st.studentId,
          subjectId: cfg.subj.id,
          sectionId: secA.id,
          teacherId: cfg.teacher.id,
          sessionDate: cfg.date,
          status,
          recognitionConfidence:
            status === 'PRESENT' ? Number((0.79 + (stIdx % 4) * 0.04).toFixed(2)) : 0.41,
          livenessStatus: 'NOT_APPLICABLE_STILL',
          livenessNote: 'Group classroom still photograph verified by teacher.',
          faceBoundingBox: JSON.stringify({
            x: 14 + (stIdx % 4) * 20,
            y: stIdx < 4 ? 45 : 36,
            w: 11,
            h: 17,
          }),
          verifiedByTeacher: true,
        })
        .returning();

      if (sIdx === 7 && stIdx === 0) {
        sampleAbsentRecordForCorrection = {
          recordId: rec.id,
          studentId: st.studentId,
          subjectId: cfg.subj.id,
          teacherId: cfg.teacher.id,
          date: cfg.date,
        };
      }
      if (sIdx === 9 && stIdx === 2) {
        sampleAbsentRecord2 = {
          recordId: rec.id,
          studentId: st.studentId,
          subjectId: cfg.subj.id,
          teacherId: cfg.teacher.id,
          date: cfg.date,
        };
      }
    }
  }

  // 9. Correction Requests
  if (sampleAbsentRecordForCorrection) {
    await db.insert(attendanceCorrectionRequests).values({
      attendanceRecordId: sampleAbsentRecordForCorrection.recordId,
      studentId: sampleAbsentRecordForCorrection.studentId,
      subjectId: sampleAbsentRecordForCorrection.subjectId,
      teacherId: sampleAbsentRecordForCorrection.teacherId,
      sessionDate: sampleAbsentRecordForCorrection.date,
      currentStatus: 'ABSENT',
      requestedStatus: 'PRESENT',
      reason:
        'I was seated in the third row near the window during the DBMS lecture; my laptop screen partially occluded my face during capture.',
      status: 'PENDING',
    });
  }
  if (sampleAbsentRecord2) {
    await db.insert(attendanceCorrectionRequests).values({
      attendanceRecordId: sampleAbsentRecord2.recordId,
      studentId: sampleAbsentRecord2.studentId,
      subjectId: sampleAbsentRecord2.subjectId,
      teacherId: sampleAbsentRecord2.teacherId,
      sessionDate: sampleAbsentRecord2.date,
      currentStatus: 'ABSENT',
      requestedStatus: 'EXCUSED',
      reason: 'Represented ISE department at inter-college hackathon (OD letter submitted).',
      status: 'UNDER_REVIEW',
    });
  }

  // 10. Notifications
  const aarav = createdStudents[0];
  const kabir = createdStudents[4];
  const diya = createdStudents[1];
  await db.insert(notifications).values([
    {
      userId: teacherUser1.id,
      title: 'Correction Request Pending Review',
      message:
        'Aarav Patel (1MS23IS001) submitted a correction request for 21IS52 Database Management Systems on 2026-12-02.',
      category: 'CORRECTION',
      relatedEntityType: 'attendance_correction_requests',
      relatedEntityId: 1,
      isRead: false,
    },
    {
      userId: teacherUser1.id,
      title: 'Low Attendance Alert in Section A',
      message:
        '2 students (Kabir Singh, Diya Nair) are currently below the 75% attendance threshold in Semester 5 Section A.',
      category: 'THRESHOLD_ALERT',
      relatedEntityType: 'sections',
      relatedEntityId: secA.id,
      isRead: false,
    },
    {
      userId: aarav.userId,
      title: 'Correction Request Submitted',
      message:
        'Your attendance correction request for 21IS52 (2026-12-02) has been routed to Prof. Priya Sharma.',
      category: 'CORRECTION',
      relatedEntityType: 'attendance_correction_requests',
      relatedEntityId: 1,
      isRead: false,
    },
    {
      userId: diya.userId,
      title: 'Attendance Threshold Warning',
      message:
        'Your current attendance has fallen below the configured 75% minimum requirement. Please consult your faculty advisor.',
      category: 'THRESHOLD_ALERT',
      relatedEntityType: 'students',
      relatedEntityId: diya.studentId,
      isRead: false,
    },
    {
      userId: kabir.userId,
      title: 'Attendance Threshold Warning',
      message:
        'Your current attendance is 50%, which is below the configured 75% minimum requirement.',
      category: 'THRESHOLD_ALERT',
      relatedEntityType: 'students',
      relatedEntityId: kabir.studentId,
      isRead: false,
    },
  ]);

  // 11. System Settings
  await db.insert(systemSettings).values([
    {
      settingKey: 'default_min_attendance_percent',
      settingValue: '75',
      description: 'Minimum attendance percentage required before shortage warnings trigger.',
      updatedByUserId: adminUser.id,
    },
    {
      settingKey: 'recognition_confidence_threshold',
      settingValue: '0.68',
      description: 'Cosine similarity confidence threshold for automatic face match proposals.',
      updatedByUserId: adminUser.id,
    },
    {
      settingKey: 'photo_retention_days',
      settingValue: '365',
      description: 'Number of days original classroom attendance photographs are retained.',
      updatedByUserId: adminUser.id,
    },
    {
      settingKey: 'biometric_retention_days',
      settingValue: '730',
      description: 'Retention window for enrolled facial embedding templates before re-consent.',
      updatedByUserId: adminUser.id,
    },
  ]);

  // 12. Initial Audit Logs
  await db.insert(auditLogs).values([
    {
      actorUserId: adminUser.id,
      actorRole: 'ADMIN',
      action: 'SYSTEM_ACADEMIC_INIT',
      entityType: 'academic_years',
      entityId: String(ay.id),
      previousValue: null,
      newValue: JSON.stringify({ academicYear: '2026-2027', minAttendancePercent: 75 }),
      reason: 'Initialized academic year and sample university dataset.',
    },
    {
      actorUserId: teacherUser1.id,
      actorRole: 'TEACHER',
      action: 'ATTENDANCE_SESSION_PUBLISHED',
      entityType: 'attendance_sessions',
      entityId: '10',
      previousValue: null,
      newValue: JSON.stringify({ subjectCode: '21IS51', section: 'A', date: '2026-12-04' }),
      reason: 'Teacher verified multi-face recognition results and published attendance.',
    },
  ]);
}
