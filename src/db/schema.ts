import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').unique(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    fullName: text('full_name').notNull(),
    role: text('role').notNull(), // 'ADMIN' | 'TEACHER' | 'STUDENT'
    status: text('status').notNull().default('ACTIVE'), // 'ACTIVE' | 'INACTIVE' | 'SUSPENDED'
    profilePhotoUrl: text('profile_photo_url'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    lastLoginAt: timestamp('last_login_at'),
  },
  (table) => [index('idx_users_role').on(table.role)]
);

// 19. academic_years
export const academicYears = pgTable('academic_years', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // e.g. '2026-2027'
  startDate: text('start_date').notNull(), // YYYY-MM-DD
  endDate: text('end_date').notNull(),
  isCurrent: boolean('is_current').notNull().default(false),
  minAttendancePercent: real('min_attendance_percent').notNull().default(75),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. departments
export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // e.g. 'ISE', 'CSE'
  name: text('name').notNull(),
  headOfDepartment: text('head_of_department'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. semesters
export const semesters = pgTable('semesters', {
  id: serial('id').primaryKey(),
  number: integer('number').notNull(), // 1..8
  name: text('name').notNull(), // e.g. 'Semester 5'
  academicYearId: integer('academic_year_id')
    .references(() => academicYears.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 7. sections
export const sections = pgTable(
  'sections',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(), // 'A', 'B', 'C'
    departmentId: integer('department_id')
      .references(() => departments.id)
      .notNull(),
    semesterId: integer('semester_id')
      .references(() => semesters.id)
      .notNull(),
    capacity: integer('capacity').notNull().default(60),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_section_dept_sem_name').on(
      table.departmentId,
      table.semesterId,
      table.name
    ),
  ]
);

// 3. teachers
export const teachers = pgTable('teachers', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull()
    .unique(),
  employeeCode: text('employee_code').notNull().unique(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  phone: text('phone').notNull(),
  departmentId: integer('department_id')
    .references(() => departments.id)
    .notNull(),
  designation: text('designation').notNull().default('Assistant Professor'),
  profilePhotoUrl: text('profile_photo_url'),
  canCaptureAttendance: boolean('can_capture_attendance').notNull().default(true),
  canEditStudents: boolean('can_edit_students').notNull().default(true),
  canApproveCorrections: boolean('can_approve_corrections').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 2. students
export const students = pgTable(
  'students',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id)
      .notNull()
      .unique(),
    usn: text('usn').notNull().unique(),
    fullName: text('full_name').notNull(),
    dob: text('dob').notNull(),
    gender: text('gender'),
    email: text('email').notNull().unique(),
    phone: text('phone').notNull(),
    address: text('address').notNull(),
    departmentId: integer('department_id')
      .references(() => departments.id)
      .notNull(),
    semesterId: integer('semester_id')
      .references(() => semesters.id)
      .notNull(),
    sectionId: integer('section_id')
      .references(() => sections.id)
      .notNull(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id)
      .notNull(),
    profilePhotoUrl: text('profile_photo_url'),
    biometricConsent: boolean('biometric_consent').notNull().default(false),
    biometricConsentAt: timestamp('biometric_consent_at'),
    status: text('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_students_dept_sem_sec').on(
      table.departmentId,
      table.semesterId,
      table.sectionId
    ),
  ]
);

// 4. parents_guardians
export const parentsGuardians = pgTable('parents_guardians', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id')
    .references(() => students.id)
    .notNull()
    .unique(),
  fatherName: text('father_name').notNull(),
  fatherPhone: text('father_phone').notNull(),
  motherName: text('mother_name').notNull(),
  motherPhone: text('mother_phone').notNull(),
  guardianName: text('guardian_name'),
  guardianEmail: text('guardian_email'),
  emergencyContact: text('emergency_contact').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 8. subjects
export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  credits: integer('credits').notNull().default(4),
  departmentId: integer('department_id')
    .references(() => departments.id)
    .notNull(),
  semesterId: integer('semester_id')
    .references(() => semesters.id)
    .notNull(),
  minAttendancePercent: real('min_attendance_percent').notNull().default(75),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9. teacher_subject_assignments
export const teacherSubjectAssignments = pgTable(
  'teacher_subject_assignments',
  {
    id: serial('id').primaryKey(),
    teacherId: integer('teacher_id')
      .references(() => teachers.id)
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id)
      .notNull(),
    sectionId: integer('section_id')
      .references(() => sections.id)
      .notNull(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id)
      .notNull(),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_teacher_subj_sec_year').on(
      table.teacherId,
      table.subjectId,
      table.sectionId,
      table.academicYearId
    ),
  ]
);

// 10. student_enrollments
export const studentEnrollments = pgTable(
  'student_enrollments',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => students.id)
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id)
      .notNull(),
    sectionId: integer('section_id')
      .references(() => sections.id)
      .notNull(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id)
      .notNull(),
    enrolledAt: timestamp('enrolled_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_student_subj_year').on(
      table.studentId,
      table.subjectId,
      table.academicYearId
    ),
  ]
);

// 11. student_photos (separates ordinary profile photos from biometric registration samples)
export const studentPhotos = pgTable('student_photos', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id')
    .references(() => students.id)
    .notNull(),
  photoType: text('photo_type').notNull(), // 'PROFILE' | 'BIOMETRIC_SAMPLE'
  storagePath: text('storage_path').notNull(),
  checksum: text('checksum').notNull(),
  mimeType: text('mime_type').notNull(),
  uploadedByUserId: integer('uploaded_by_user_id')
    .references(() => users.id)
    .notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 12. face_registrations
export const faceRegistrations = pgTable('face_registrations', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id')
    .references(() => students.id)
    .notNull()
    .unique(),
  consentGranted: boolean('consent_granted').notNull().default(false),
  consentVersion: text('consent_version').notNull().default('v1.0-academic'),
  sampleCount: integer('sample_count').notNull().default(0),
  status: text('status').notNull().default('PENDING'), // 'PENDING' | 'ENROLLED' | 'RE_REGISTRATION_REQUIRED'
  registeredByTeacherId: integer('registered_by_teacher_id').references(
    () => teachers.id
  ),
  lastVerifiedAt: timestamp('last_verified_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 13. face_embeddings (protected server-side only, never exposed via public APIs)
export const faceEmbeddings = pgTable('face_embeddings', {
  id: serial('id').primaryKey(),
  registrationId: integer('registration_id')
    .references(() => faceRegistrations.id)
    .notNull(),
  studentId: integer('student_id')
    .references(() => students.id)
    .notNull(),
  modelName: text('model_name').notNull().default('InsightFace-ArcFace-r100'),
  embeddingVersion: text('embedding_version').notNull().default('buffalo_l'),
  embeddingDigest: text('embedding_digest').notNull(),
  vectorJson: text('vector_json').notNull(), // Server-only encrypted/encoded template
  qualityScore: real('quality_score').notNull().default(0.92),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 14. attendance_sessions
export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: serial('id').primaryKey(),
    sessionCode: text('session_code').notNull().unique(),
    teacherId: integer('teacher_id')
      .references(() => teachers.id)
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id)
      .notNull(),
    sectionId: integer('section_id')
      .references(() => sections.id)
      .notNull(),
    departmentId: integer('department_id')
      .references(() => departments.id)
      .notNull(),
    semesterId: integer('semester_id')
      .references(() => semesters.id)
      .notNull(),
    sessionDate: text('session_date').notNull(), // YYYY-MM-DD
    sessionTime: text('session_time').notNull(), // HH:mm
    sessionType: text('session_type').notNull().default('LECTURE'), // 'LECTURE' | 'LAB' | 'TUTORIAL' | 'SPECIAL_EXTRA'
    photoStoragePath: text('photo_storage_path').notNull(),
    photoChecksum: text('photo_checksum').notNull(),
    photoMimeType: text('photo_mime_type').notNull(),
    photoSizeBytes: integer('photo_size_bytes').notNull(),
    processingStatus: text('processing_status').notNull().default('PROCESSED'), // 'PENDING' | 'PROCESSED' | 'PUBLISHED' | 'FAILED'
    recognitionEngineMode: text('recognition_engine_mode')
      .notNull()
      .default('DEMO_INTEGRATION'), // 'PYTHON_AI' | 'DEMO_INTEGRATION'
    livenessMode: text('liveness_mode')
      .notNull()
      .default('STILL_GROUP_PHOTO_NO_ACTIVE_LIVENESS'),
    confidenceThreshold: real('confidence_threshold').notNull().default(0.68),
    isDeleted: boolean('is_deleted').notNull().default(false),
    deletedAt: timestamp('deleted_at'),
    deletedByUserId: integer('deleted_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    publishedAt: timestamp('published_at'),
  },
  (table) => [
    index('idx_sessions_teacher_date').on(table.teacherId, table.sessionDate),
    index('idx_sessions_subj_sec_date').on(
      table.subjectId,
      table.sectionId,
      table.sessionDate
    ),
  ]
);

// 15. attendance_records
export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => attendanceSessions.id)
      .notNull(),
    studentId: integer('student_id')
      .references(() => students.id)
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id)
      .notNull(),
    sectionId: integer('section_id')
      .references(() => sections.id)
      .notNull(),
    teacherId: integer('teacher_id')
      .references(() => teachers.id)
      .notNull(),
    sessionDate: text('session_date').notNull(),
    status: text('status').notNull(), // 'PRESENT' | 'ABSENT' | 'NEEDS_VERIFICATION' | 'EXCUSED' | 'PENDING_CORRECTION'
    recognitionConfidence: real('recognition_confidence'),
    livenessStatus: text('liveness_status')
      .notNull()
      .default('NOT_APPLICABLE_STILL'), // 'NOT_APPLICABLE_STILL' | 'PASSED' | 'UNCERTAIN' | 'FAILED'
    livenessNote: text('liveness_note'),
    faceBoundingBox: text('face_bounding_box'), // JSON {x, y, w, h}
    isDuplicateCandidate: boolean('is_duplicate_candidate')
      .notNull()
      .default(false),
    verifiedByTeacher: boolean('verified_by_teacher').notNull().default(false),
    markedAt: timestamp('marked_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_record_student_subj_session').on(
      table.studentId,
      table.subjectId,
      table.sessionId
    ),
    index('idx_records_student_date').on(table.studentId, table.sessionDate),
  ]
);

// 16. attendance_correction_requests
export const attendanceCorrectionRequests = pgTable(
  'attendance_correction_requests',
  {
    id: serial('id').primaryKey(),
    attendanceRecordId: integer('attendance_record_id')
      .references(() => attendanceRecords.id)
      .notNull(),
    studentId: integer('student_id')
      .references(() => students.id)
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id)
      .notNull(),
    teacherId: integer('teacher_id')
      .references(() => teachers.id)
      .notNull(),
    sessionDate: text('session_date').notNull(),
    currentStatus: text('current_status').notNull(),
    requestedStatus: text('requested_status').notNull(),
    reason: text('reason').notNull(),
    supportingDocPath: text('supporting_doc_path'),
    supportingDocName: text('supporting_doc_name'),
    status: text('status').notNull().default('PENDING'), // 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED'
    teacherResponse: text('teacher_response'),
    reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_corrections_teacher_status').on(table.teacherId, table.status),
    index('idx_corrections_student').on(table.studentId),
  ]
);

// 17. notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id)
      .notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    category: text('category').notNull(), // 'ATTENDANCE' | 'CORRECTION' | 'THRESHOLD_ALERT' | 'SYSTEM'
    relatedEntityType: text('related_entity_type'),
    relatedEntityId: integer('related_entity_id'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_notifications_user_read').on(table.userId, table.isRead)]
);

// 18. audit_logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    previousValue: text('previous_value'),
    newValue: text('new_value'),
    reason: text('reason'),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_audit_entity').on(table.entityType, table.entityId)]
);

// System retention & recognition policy settings
export const systemSettings = pgTable('system_settings', {
  id: serial('id').primaryKey(),
  settingKey: text('setting_key').notNull().unique(),
  settingValue: text('setting_value').notNull(),
  description: text('description').notNull(),
  updatedByUserId: integer('updated_by_user_id').references(() => users.id),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 20. known_persons (learned unknown visitors, guests, unregistered students identified by teachers)
export const knownPersons = pgTable(
  'known_persons',
  {
    id: serial('id').primaryKey(),
    personCode: text('person_code').notNull().unique(),
    label: text('label').notNull(),
    category: text('category').notNull().default('VISITOR'), // 'VISITOR' | 'GUEST_LECTURER' | 'UNREGISTERED_STUDENT' | 'STAFF' | 'UNKNOWN_RECURRING'
    notes: text('notes'),
    referencePhotoPath: text('reference_photo_path').notNull(),
    referenceMimeType: text('reference_mime_type').notNull().default('image/jpeg'),
    sampleCount: integer('sample_count').notNull().default(1),
    linkedStudentId: integer('linked_student_id').references(() => students.id),
    createdByTeacherId: integer('created_by_teacher_id').references(() => teachers.id),
    isActive: boolean('is_active').notNull().default(true),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_known_persons_active').on(table.isActive)]
);

// 21. ai_recognition_feedback (adaptive learning history when teachers correct errors or label faces)
export const aiRecognitionFeedback = pgTable(
  'ai_recognition_feedback',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => attendanceSessions.id)
      .notNull(),
    detectionId: text('detection_id').notNull(),
    feedbackType: text('feedback_type').notNull(), // 'MISIDENTIFICATION_CORRECTED' | 'UNCERTAIN_CONFIRMED' | 'UNKNOWN_IDENTIFIED_STUDENT' | 'UNKNOWN_LEARNED_PERSON' | 'FALSE_POSITIVE_REJECTED' | 'CORRECTION_APPROVED'
    originalStudentId: integer('original_student_id').references(() => students.id),
    originalMatchCategory: text('original_match_category'),
    originalConfidence: real('original_confidence'),
    correctedStudentId: integer('corrected_student_id').references(() => students.id),
    learnedPersonId: integer('learned_person_id').references(() => knownPersons.id),
    faceCropPath: text('face_crop_path'),
    boundingBoxJson: text('bounding_box_json'),
    teacherId: integer('teacher_id')
      .references(() => teachers.id)
      .notNull(),
    notes: text('notes'),
    appliedToGallery: boolean('applied_to_gallery').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_ai_feedback_session').on(table.sessionId),
    index('idx_ai_feedback_corrected_student').on(table.correctedStudentId),
  ]
);

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  teacherProfile: one(teachers, {
    fields: [users.id],
    references: [teachers.userId],
  }),
  studentProfile: one(students, {
    fields: [users.id],
    references: [students.userId],
  }),
  notifications: many(notifications),
}));

export const studentsRelations = relations(students, ({ one, many }) => ({
  user: one(users, { fields: [students.userId], references: [users.id] }),
  department: one(departments, {
    fields: [students.departmentId],
    references: [departments.id],
  }),
  semester: one(semesters, {
    fields: [students.semesterId],
    references: [semesters.id],
  }),
  section: one(sections, {
    fields: [students.sectionId],
    references: [sections.id],
  }),
  parents: one(parentsGuardians, {
    fields: [students.id],
    references: [parentsGuardians.studentId],
  }),
  faceRegistration: one(faceRegistrations, {
    fields: [students.id],
    references: [faceRegistrations.studentId],
  }),
  attendanceRecords: many(attendanceRecords),
}));

export const teachersRelations = relations(teachers, ({ one, many }) => ({
  user: one(users, { fields: [teachers.userId], references: [users.id] }),
  department: one(departments, {
    fields: [teachers.departmentId],
    references: [departments.id],
  }),
  assignments: many(teacherSubjectAssignments),
  sessions: many(attendanceSessions),
}));

export const attendanceSessionsRelations = relations(
  attendanceSessions,
  ({ one, many }) => ({
    teacher: one(teachers, {
      fields: [attendanceSessions.teacherId],
      references: [teachers.id],
    }),
    subject: one(subjects, {
      fields: [attendanceSessions.subjectId],
      references: [subjects.id],
    }),
    section: one(sections, {
      fields: [attendanceSessions.sectionId],
      references: [sections.id],
    }),
    records: many(attendanceRecords),
  })
);

export const attendanceRecordsRelations = relations(
  attendanceRecords,
  ({ one }) => ({
    session: one(attendanceSessions, {
      fields: [attendanceRecords.sessionId],
      references: [attendanceSessions.id],
    }),
    student: one(students, {
      fields: [attendanceRecords.studentId],
      references: [students.id],
    }),
    subject: one(subjects, {
      fields: [attendanceRecords.subjectId],
      references: [subjects.id],
    }),
  })
);
