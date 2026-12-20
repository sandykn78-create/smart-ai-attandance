import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Building2,
  Calendar,
  ClipboardCheck,
  Eye,
  LayoutDashboard,
  Pencil,
  Plus,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  AppShell,
  AuthImage,
  ConfirmDialog,
  StatusText,
  type NavItem,
} from '../components/CommonUI';

interface AdminStats {
  totalStudents: number;
  totalTeachers: number;
  totalSubjects: number;
  totalClasses: number;
  attendanceSessions: number;
  averageAttendance: number;
  pendingCorrectionRequests: number;
  configuredThreshold: number;
}

interface AcademicData {
  academicYears: Array<{
    id: number;
    name: string;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
    minAttendancePercent: number;
  }>;
  departments: Array<{
    id: number;
    code: string;
    name: string;
    headOfDepartment: string | null;
  }>;
  semesters: Array<{
    id: number;
    number: number;
    name: string;
    academicYearId: number;
  }>;
  sections: Array<{
    id: number;
    name: string;
    departmentId: number;
    semesterId: number;
    capacity: number;
  }>;
  subjects: Array<{
    id: number;
    code: string;
    name: string;
    credits: number;
    departmentId: number;
    semesterId: number;
    minAttendancePercent: number;
  }>;
}

interface AdminStudent {
  id: number;
  userId: number;
  usn: string;
  fullName: string;
  email: string;
  phone: string;
  address: string;
  dob: string;
  departmentId: number;
  semesterId: number;
  sectionId: number;
  departmentCode: string;
  semesterName: string;
  sectionName: string;
  accountStatus: string;
  faceRegistrationStatus: string;
  photoEndpoint: string | null;
}

interface AdminTeacher {
  id: number;
  userId: number;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string;
  departmentId: number;
  departmentCode: string;
  designation: string;
  canCaptureAttendance: boolean;
  canEditStudents: boolean;
  canApproveCorrections: boolean;
  accountStatus: string;
  photoEndpoint?: string | null;
  assignments: Array<{
    id: number;
    subjectCode: string;
    subjectName: string;
    sectionName: string;
    departmentCode?: string;
    semesterName?: string;
  }>;
}

interface AdminSession {
  id: number;
  sessionCode: string;
  subjectCode: string;
  subjectName: string;
  sectionName: string;
  teacherName: string;
  sessionDate: string;
  sessionTime: string;
  processingStatus: string;
  recognitionEngineMode: string;
  totalRecords: number;
  presentCount: number;
  isDeleted: boolean;
  photoUrl: string | null;
}

interface AuditLogRow {
  id: number;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  createdAt: string;
}

interface SettingRow {
  id: number;
  settingKey: string;
  settingValue: string;
  description: string;
}

interface AdminProfile {
  id: number;
  email: string;
  fullName: string;
  role: string;
  status: string;
  createdAt: string;
  lastLoginAt: string | null;
  photoEndpoint: string | null;
}

export function AdminPortal() {
  const { apiFetch, user, refreshProfile } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [recentAudits, setRecentAudits] = useState<AuditLogRow[]>([]);
  const [academics, setAcademics] = useState<AcademicData | null>(null);
  const [students, setStudents] = useState<AdminStudent[]>([]);
  const [teachers, setTeachers] = useState<AdminTeacher[]>([]);
  const [sessions, setSessions] = useState<AdminSession[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [settings, setSettings] = useState<SettingRow[]>([]);
  const [admins, setAdmins] = useState<AdminProfile[]>([]);

  // Search & pagination
  const [studentSearch, setStudentSearch] = useState('');
  const [studentDeptFilter, setStudentDeptFilter] = useState('ALL');
  const [studentPage, setStudentPage] = useState(1);
  const [sectionDeptFilter, setSectionDeptFilter] = useState('ALL');
  const [sectionSemFilter, setSectionSemFilter] = useState('ALL');
  const [subjectDeptFilter, setSubjectDeptFilter] = useState('ALL');
  const [subjectSemFilter, setSubjectSemFilter] = useState('ALL');
  const [assignDeptFilter, setAssignDeptFilter] = useState('ALL');
  const [assignSemFilter, setAssignSemFilter] = useState('ALL');

  // Modals / forms
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [editingStudent, setEditingStudent] = useState<
    (AdminStudent & { newPassword?: string }) | null
  >(null);
  const [showAddTeacher, setShowAddTeacher] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<
    (AdminTeacher & { newPassword?: string }) | null
  >(null);
  const [teacherPhotoFile, setTeacherPhotoFile] = useState<File | null>(null);
  const [savingTeacherEdit, setSavingTeacherEdit] = useState(false);
  const [showAddAdmin, setShowAddAdmin] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<
    (AdminProfile & { newPassword?: string }) | null
  >(null);
  const [adminPhotoFile, setAdminPhotoFile] = useState<File | null>(null);
  const [savingAdminEdit, setSavingAdminEdit] = useState(false);
  const [assignModalTeacher, setAssignModalTeacher] = useState<AdminTeacher | null>(null);
  const [inspectSession, setInspectSession] = useState<AdminSession | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Forms state
  const [newStudent, setNewStudent] = useState({
    usn: '',
    fullName: '',
    email: '',
    phone: '',
    dob: '2005-05-15',
    address: '',
    departmentId: '',
    semesterId: '',
    sectionId: '',
    fatherName: '',
    fatherPhone: '',
    password: '',
  });
  const [newTeacher, setNewTeacher] = useState({
    employeeCode: '',
    fullName: '',
    email: '',
    phone: '',
    departmentId: '',
    designation: 'Assistant Professor',
    password: '',
  });
  const [newAdmin, setNewAdmin] = useState({
    fullName: '',
    email: '',
    password: '',
  });
  const [assignForm, setAssignForm] = useState({ subjectId: '', sectionId: '' });
  const [yearForm, setYearForm] = useState({
    name: '',
    startDate: '',
    endDate: '',
    minAttendancePercent: '75',
    isCurrent: true,
  });
  const [semForm, setSemForm] = useState({
    number: '1',
    name: '',
    academicYearId: '',
  });
  const [deptForm, setDeptForm] = useState({ code: '', name: '', headOfDepartment: '' });
  const [subjForm, setSubjForm] = useState({
    code: '',
    name: '',
    credits: '4',
    departmentId: '',
    semesterId: '',
    minAttendancePercent: '75',
  });
  const [secForm, setSecForm] = useState({
    name: '',
    departmentId: '',
    semesterId: '',
    capacity: '60',
  });
  const [settingDrafts, setSettingDrafts] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, acadRes, stuRes, teachRes, admRes, sesRes, audRes, setRes] =
        await Promise.all([
          apiFetch<{ stats: AdminStats; recentAudits: AuditLogRow[] }>(
            '/api/admin/dashboard'
          ),
          apiFetch<AcademicData>('/api/admin/academics'),
          apiFetch<{ students: AdminStudent[] }>('/api/admin/students'),
          apiFetch<{ teachers: AdminTeacher[] }>('/api/admin/teachers'),
          apiFetch<{ admins: AdminProfile[] }>('/api/admin/admins'),
          apiFetch<{ sessions: AdminSession[] }>('/api/admin/sessions'),
          apiFetch<{ auditLogs: AuditLogRow[] }>('/api/admin/audit-logs'),
          apiFetch<{ settings: SettingRow[] }>('/api/admin/settings'),
        ]);
      setStats(dashRes.stats);
      setRecentAudits(dashRes.recentAudits);
      setAcademics(acadRes);
      setStudents(stuRes.students);
      setTeachers(teachRes.teachers);
      setAdmins(admRes.admins);
      setSessions(sesRes.sessions);
      setAuditLogs(audRes.auditLogs);
      setSettings(setRes.settings);
      const draftMap: Record<string, string> = {};
      setRes.settings.forEach((s) => {
        draftMap[s.settingKey] = s.settingValue;
      });
      setSettingDrafts(draftMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin data.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'students', label: 'Student Management', icon: Users },
    { id: 'teachers', label: 'Teacher Management', icon: UserCheck },
    { id: 'admins', label: 'Admin Profiles', icon: ShieldCheck },
    { id: 'academics', label: 'Academic Structure', icon: BookOpen },
    { id: 'system', label: 'System & Audit', icon: Settings },
  ];

  const deptById = useMemo(() => {
    const map = new Map<number, AcademicData['departments'][number]>();
    academics?.departments.forEach((d) => map.set(d.id, d));
    return map;
  }, [academics]);

  const semById = useMemo(() => {
    const map = new Map<number, AcademicData['semesters'][number]>();
    academics?.semesters.forEach((s) => map.set(s.id, s));
    return map;
  }, [academics]);

  const formatSectionLabel = useCallback(
    (sec: AcademicData['sections'][number], includeDeptAndSem = true) => {
      if (!includeDeptAndSem) return `Section ${sec.name}`;
      const deptCode = deptById.get(sec.departmentId)?.code ?? `Dept ${sec.departmentId}`;
      const semName = semById.get(sec.semesterId)?.name ?? `Sem ${sec.semesterId}`;
      return `${deptCode} · ${semName} · Section ${sec.name}`;
    },
    [deptById, semById]
  );

  const newStudentSections = useMemo(() => {
    if (!academics) return [];
    return academics.sections.filter((sec) => {
      if (newStudent.departmentId && String(sec.departmentId) !== newStudent.departmentId) {
        return false;
      }
      if (newStudent.semesterId && String(sec.semesterId) !== newStudent.semesterId) {
        return false;
      }
      return true;
    });
  }, [academics, newStudent.departmentId, newStudent.semesterId]);

  const editStudentSections = useMemo(() => {
    if (!academics || !editingStudent) return [];
    const matching = academics.sections.filter(
      (sec) =>
        sec.departmentId === editingStudent.departmentId &&
        sec.semesterId === editingStudent.semesterId
    );
    return matching.length > 0 ? matching : academics.sections;
  }, [academics, editingStudent]);

  const assignTeacherSubjects = useMemo(() => {
    if (!academics) return [];
    return academics.subjects.filter((s) => {
      if (assignDeptFilter !== 'ALL' && String(s.departmentId) !== assignDeptFilter) {
        return false;
      }
      if (assignSemFilter !== 'ALL' && String(s.semesterId) !== assignSemFilter) {
        return false;
      }
      return true;
    });
  }, [academics, assignDeptFilter, assignSemFilter]);

  const assignTeacherSections = useMemo(() => {
    if (!academics) return [];
    if (assignForm.subjectId) {
      const selectedSubject = academics.subjects.find(
        (s) => String(s.id) === assignForm.subjectId
      );
      if (selectedSubject) {
        const matching = academics.sections.filter(
          (sec) =>
            sec.departmentId === selectedSubject.departmentId &&
            sec.semesterId === selectedSubject.semesterId
        );
        if (matching.length > 0) return matching;
      }
    }
    return academics.sections.filter((sec) => {
      if (assignDeptFilter !== 'ALL' && String(sec.departmentId) !== assignDeptFilter) {
        return false;
      }
      if (assignSemFilter !== 'ALL' && String(sec.semesterId) !== assignSemFilter) {
        return false;
      }
      return true;
    });
  }, [academics, assignForm.subjectId, assignDeptFilter, assignSemFilter]);

  const filteredSubjectsTable = useMemo(() => {
    if (!academics) return [];
    return academics.subjects.filter((sub) => {
      if (subjectDeptFilter !== 'ALL' && String(sub.departmentId) !== subjectDeptFilter) {
        return false;
      }
      if (subjectSemFilter !== 'ALL' && String(sub.semesterId) !== subjectSemFilter) {
        return false;
      }
      return true;
    });
  }, [academics, subjectDeptFilter, subjectSemFilter]);

  const filteredSectionsTable = useMemo(() => {
    if (!academics) return [];
    return academics.sections.filter((sec) => {
      if (sectionDeptFilter !== 'ALL' && String(sec.departmentId) !== sectionDeptFilter) {
        return false;
      }
      if (sectionSemFilter !== 'ALL' && String(sec.semesterId) !== sectionSemFilter) {
        return false;
      }
      return true;
    });
  }, [academics, sectionDeptFilter, sectionSemFilter]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return students.filter((s) => {
      if (studentDeptFilter !== 'ALL' && String(s.departmentId) !== studentDeptFilter) {
        return false;
      }
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.usn.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q)
      );
    });
  }, [students, studentSearch, studentDeptFilter]);

  const pageSize = 8;
  const pagedStudents = filteredStudents.slice(
    (studentPage - 1) * pageSize,
    studentPage * pageSize
  );
  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / pageSize));

  async function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await apiFetch('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify({
          ...newStudent,
          departmentId: Number(newStudent.departmentId || academics?.departments[0]?.id),
          semesterId: Number(newStudent.semesterId || academics?.semesters[0]?.id),
          sectionId: Number(
            newStudent.sectionId ||
              newStudentSections[0]?.id ||
              academics?.sections[0]?.id
          ),
        }),
      });
      setShowAddStudent(false);
      setNewStudent({
        usn: '',
        fullName: '',
        email: '',
        phone: '',
        dob: '2005-05-15',
        address: '',
        departmentId: '',
        semesterId: '',
        sectionId: '',
        fatherName: '',
        fatherPhone: '',
        password: '',
      });
      setFeedback('Student registered and enrolled successfully. They can sign in with their email and password.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create student.');
    }
  }

  async function handleSaveStudentEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStudent) return;
    try {
      await apiFetch(`/api/admin/students/${editingStudent.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editingStudent.fullName,
          phone: editingStudent.phone,
          address: editingStudent.address,
          departmentId: editingStudent.departmentId,
          semesterId: editingStudent.semesterId,
          sectionId: editingStudent.sectionId,
          ...(editingStudent.newPassword
            ? { newPassword: editingStudent.newPassword }
            : {}),
          reason: 'Updated by system administrator',
        }),
      });
      setEditingStudent(null);
      setFeedback('Student record updated.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update student.');
    }
  }

  async function handleCreateTeacher(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/teachers', {
        method: 'POST',
        body: JSON.stringify({
          ...newTeacher,
          departmentId: Number(newTeacher.departmentId || academics?.departments[0]?.id),
        }),
      });
      setShowAddTeacher(false);
      setNewTeacher({
        employeeCode: '',
        fullName: '',
        email: '',
        phone: '',
        departmentId: '',
        designation: 'Assistant Professor',
        password: '',
      });
      setFeedback('Teacher account created successfully. They can sign in with their email and password.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register teacher.');
    }
  }

  async function handleTogglePermission(
    teacher: AdminTeacher,
    field: 'canCaptureAttendance' | 'canEditStudents' | 'canApproveCorrections'
  ) {
    try {
      await apiFetch(`/api/admin/teachers/${teacher.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: !teacher[field] }),
      });
      setFeedback(`Updated permissions for ${teacher.fullName}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Permission update failed.');
    }
  }

  async function handleSaveTeacherEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTeacher) return;
    setSavingTeacherEdit(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/teachers/${editingTeacher.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editingTeacher.fullName,
          employeeCode: editingTeacher.employeeCode,
          email: editingTeacher.email,
          phone: editingTeacher.phone,
          designation: editingTeacher.designation,
          departmentId: editingTeacher.departmentId,
          accountStatus: editingTeacher.accountStatus,
          canCaptureAttendance: editingTeacher.canCaptureAttendance,
          canEditStudents: editingTeacher.canEditStudents,
          canApproveCorrections: editingTeacher.canApproveCorrections,
          ...(editingTeacher.newPassword
            ? { newPassword: editingTeacher.newPassword }
            : {}),
          reason: 'Administrator updated faculty profile',
        }),
      });
      if (teacherPhotoFile) {
        const form = new FormData();
        form.append('photo', teacherPhotoFile);
        await apiFetch(`/api/admin/teachers/${editingTeacher.id}/photo`, {
          method: 'POST',
          body: form,
        });
      }
      const updatedName = editingTeacher.fullName;
      setEditingTeacher(null);
      setTeacherPhotoFile(null);
      setFeedback(`Updated faculty profile for ${updatedName}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update teacher profile.');
    } finally {
      setSavingTeacherEdit(false);
    }
  }

  async function handleCreateAdmin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await apiFetch('/api/admin/admins', {
        method: 'POST',
        body: JSON.stringify(newAdmin),
      });
      setShowAddAdmin(false);
      setNewAdmin({ fullName: '', email: '', password: '' });
      setFeedback('Administrator account created successfully.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create administrator.');
    }
  }

  async function handleSaveAdminEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAdmin) return;
    setSavingAdminEdit(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/admins/${editingAdmin.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editingAdmin.fullName,
          email: editingAdmin.email,
          status: editingAdmin.status,
          ...(editingAdmin.newPassword ? { newPassword: editingAdmin.newPassword } : {}),
          reason: 'Updated via Admin Profiles panel',
        }),
      });
      if (adminPhotoFile) {
        const form = new FormData();
        form.append('photo', adminPhotoFile);
        await apiFetch(`/api/admin/admins/${editingAdmin.id}/photo`, {
          method: 'POST',
          body: form,
        });
      }
      const updatedName = editingAdmin.fullName;
      setEditingAdmin(null);
      setAdminPhotoFile(null);
      setFeedback(`Updated administrator profile for ${updatedName}.`);
      await Promise.all([refreshProfile(), loadAll()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update administrator profile.');
    } finally {
      setSavingAdminEdit(false);
    }
  }

  async function handleAssignTeacher(e: React.FormEvent) {
    e.preventDefault();
    if (!assignModalTeacher) return;
    try {
      await apiFetch('/api/admin/teachers/assign', {
        method: 'POST',
        body: JSON.stringify({
          teacherId: assignModalTeacher.id,
          subjectId: Number(assignForm.subjectId),
          sectionId: Number(assignForm.sectionId),
        }),
      });
      setAssignModalTeacher(null);
      setFeedback('Subject and section assigned.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign subject.');
    }
  }

  async function handleSaveSettings() {
    try {
      const updates = Object.entries(settingDrafts).map(([settingKey, settingValue]) => ({
        settingKey,
        settingValue,
      }));
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ updates }),
      });
      setFeedback('System thresholds and retention policies saved.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    }
  }

  return (
    <AppShell
      portalTitle="Administrator Portal"
      navItems={navItems}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
    >
      {error && (
        <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      {feedback && (
        <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center justify-between">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {loading && !stats ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-xl border border-slate-200 bg-white animate-pulse"
            />
          ))}
        </div>
      ) : (
        <>
          {/* DASHBOARD TAB */}
          {activeTab === 'dashboard' && stats && (
            <div className="space-y-8">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  University Attendance Overview
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Centralized governance across departments, faculty, students, and biometric sessions.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Total Students</div>
                  <div className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
                    {stats.totalStudents}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">Enrolled academic roster</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Total Teachers</div>
                  <div className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
                    {stats.totalTeachers}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {stats.totalSubjects} subjects · {stats.totalClasses} classes
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Average Attendance</div>
                  <div className="mt-2 font-display text-3xl font-bold text-blue-600 tabular-nums">
                    {stats.averageAttendance}%
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Across {stats.attendanceSessions} sessions (Req: {stats.configuredThreshold}%)
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Pending Corrections
                  </div>
                  <div className="mt-2 font-display text-3xl font-bold text-purple-700 tabular-nums">
                    {stats.pendingCorrectionRequests}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">Awaiting faculty decision</div>
                </div>
              </div>

              {/* Recent Audit Activity */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-blue-600" />
                    <h2 className="text-base font-semibold text-slate-900">
                      Recent System Activity & Audit Trail
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('system')}
                    className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    View all logs
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Timestamp</th>
                        <th className="py-3 px-4">Actor</th>
                        <th className="py-3 px-4">Action</th>
                        <th className="py-3 px-4">Entity</th>
                        <th className="py-3 px-4">Reason / Context</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {recentAudits.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 px-4 text-center text-sm text-slate-500">
                            No system activity recorded yet. Start by configuring Academic Structure and adding faculty or students.
                          </td>
                        </tr>
                      ) : (
                        recentAudits.map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 text-xs text-slate-500 font-mono-data whitespace-nowrap">
                              {new Date(log.createdAt).toLocaleString()}
                            </td>
                            <td className="py-3 px-4 text-slate-900 font-medium">
                              {log.actorName}{' '}
                              <span className="text-xs text-slate-500">· {log.actorRole}</span>
                            </td>
                            <td className="py-3 px-4 font-mono-data text-xs text-blue-700">
                              {log.action}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-600">
                              {log.entityType} #{log.entityId}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate">
                              {log.reason || '-'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* STUDENT MANAGEMENT TAB */}
          {activeTab === 'students' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    Student Directory & Accounts
                  </h1>
                  <p className="text-sm text-slate-600">
                    Register students, assign departments/sections, and control account status.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddStudent((v) => !v)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Student</span>
                </button>
              </div>

              {showAddStudent && (
                <form
                  onSubmit={handleCreateStudent}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <h3 className="text-base font-semibold text-slate-900">
                    Register New Student
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <input
                      required
                      placeholder="USN (e.g. 1MS23IS099)"
                      value={newStudent.usn}
                      onChange={(e) => setNewStudent({ ...newStudent, usn: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      placeholder="Full Name"
                      value={newStudent.fullName}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, fullName: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="email"
                      placeholder="University Email"
                      value={newStudent.email}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, email: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      placeholder="Phone Number"
                      value={newStudent.phone}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, phone: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="date"
                      value={newStudent.dob}
                      onChange={(e) => setNewStudent({ ...newStudent, dob: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      placeholder="Residential Address"
                      value={newStudent.address}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, address: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <select
                      required
                      value={newStudent.departmentId}
                      onChange={(e) =>
                        setNewStudent({
                          ...newStudent,
                          departmentId: e.target.value,
                          sectionId: '',
                        })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Select Department</option>
                      {academics?.departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                    </select>
                    <select
                      required
                      value={newStudent.semesterId}
                      onChange={(e) =>
                        setNewStudent({
                          ...newStudent,
                          semesterId: e.target.value,
                          sectionId: '',
                        })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Select Semester</option>
                      {academics?.semesters.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    <select
                      required
                      value={newStudent.sectionId}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, sectionId: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Select Section</option>
                      {newStudentSections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {formatSectionLabel(
                            s,
                            !(newStudent.departmentId && newStudent.semesterId)
                          )}
                        </option>
                      ))}
                    </select>
                    <input
                      placeholder="Father's Name"
                      value={newStudent.fatherName}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, fatherName: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      placeholder="Father's Phone"
                      value={newStudent.fatherPhone}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, fatherPhone: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="password"
                      minLength={8}
                      placeholder="Student Login Password (min 8 chars)"
                      value={newStudent.password}
                      onChange={(e) =>
                        setNewStudent({ ...newStudent, password: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddStudent(false)}
                      className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                    >
                      Create Student
                    </button>
                  </div>
                </form>
              )}

              {editingStudent && (
                <form
                  onSubmit={handleSaveStudentEdit}
                  className="rounded-xl border border-blue-200 bg-white p-6 space-y-4"
                >
                  <h3 className="text-base font-semibold text-slate-900">
                    Edit Student · {editingStudent.usn}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <input
                      required
                      value={editingStudent.fullName}
                      onChange={(e) =>
                        setEditingStudent({ ...editingStudent, fullName: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      value={editingStudent.phone}
                      onChange={(e) =>
                        setEditingStudent({ ...editingStudent, phone: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <select
                      value={editingStudent.semesterId}
                      onChange={(e) => {
                        const nextSemId = Number(e.target.value);
                        const firstSec = academics?.sections.find(
                          (sec) =>
                            sec.departmentId === editingStudent.departmentId &&
                            sec.semesterId === nextSemId
                        );
                        setEditingStudent({
                          ...editingStudent,
                          semesterId: nextSemId,
                          sectionId: firstSec ? firstSec.id : editingStudent.sectionId,
                        });
                      }}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {academics?.semesters.map((sem) => (
                        <option key={sem.id} value={sem.id}>
                          {sem.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={editingStudent.sectionId}
                      onChange={(e) =>
                        setEditingStudent({
                          ...editingStudent,
                          sectionId: Number(e.target.value),
                        })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {editStudentSections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {formatSectionLabel(s, true)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="border-t border-slate-200 pt-4">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Student Portal Login Password (Optional, min 8 characters)
                    </label>
                    <input
                      type="password"
                      minLength={8}
                      placeholder="Enter new password or leave blank to keep existing password"
                      value={editingStudent.newPassword ?? ''}
                      onChange={(e) =>
                        setEditingStudent({
                          ...editingStudent,
                          newPassword: e.target.value,
                        })
                      }
                      className="w-full sm:max-w-md px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingStudent(null)}
                      className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg cursor-pointer"
                    >
                      Save Changes
                    </button>
                  </div>
                </form>
              )}

              {/* Filters & Table */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-3 justify-between">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      placeholder="Search by USN, name, or email..."
                      value={studentSearch}
                      onChange={(e) => {
                        setStudentSearch(e.target.value);
                        setStudentPage(1);
                      }}
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <select
                    value={studentDeptFilter}
                    onChange={(e) => {
                      setStudentDeptFilter(e.target.value);
                      setStudentPage(1);
                    }}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="ALL">All Departments</option>
                    {academics?.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Student</th>
                        <th className="py-3 px-4">USN</th>
                        <th className="py-3 px-4">Academic Group</th>
                        <th className="py-3 px-4">Biometric Status</th>
                        <th className="py-3 px-4">Account</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {pagedStudents.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 px-4 text-center text-sm text-slate-500">
                            No students registered yet. Add Academic Structure first, then click "Add Student".
                          </td>
                        </tr>
                      ) : (
                        pagedStudents.map((st) => (
                          <tr key={st.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4">
                              <div className="font-medium text-slate-900">{st.fullName}</div>
                              <div className="text-xs text-slate-500">{st.email}</div>
                            </td>
                            <td className="py-3 px-4 font-mono-data text-xs text-slate-800">
                              {st.usn}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-700">
                              {st.departmentCode} · {st.semesterName} · Sec {st.sectionName}
                            </td>
                            <td className="py-3 px-4">
                              <StatusText status={st.faceRegistrationStatus} />
                            </td>
                            <td className="py-3 px-4">
                              <StatusText status={st.accountStatus} />
                            </td>
                            <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setEditingStudent(st)}
                                className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextStatus =
                                    st.accountStatus === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
                                  setConfirmAction({
                                    title: `${
                                      nextStatus === 'ACTIVE' ? 'Activate' : 'Deactivate'
                                    } Student Account`,
                                    message: `Set ${st.fullName} (${st.usn}) account status to ${nextStatus}?`,
                                    danger: nextStatus !== 'ACTIVE',
                                    onConfirm: async () => {
                                      await apiFetch(`/api/admin/users/${st.userId}/status`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({ status: nextStatus }),
                                      });
                                      setFeedback(`Updated status for ${st.fullName}.`);
                                      await loadAll();
                                    },
                                  });
                                }}
                                className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                              >
                                {st.accountStatus === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Showing {pagedStudents.length} of {filteredStudents.length} students
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={studentPage <= 1}
                      onClick={() => setStudentPage((p) => p - 1)}
                      className="px-2.5 py-1 border border-slate-300 rounded-md disabled:opacity-40 cursor-pointer"
                    >
                      Previous
                    </button>
                    <span className="tabular-nums">
                      Page {studentPage} of {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={studentPage >= totalPages}
                      onClick={() => setStudentPage((p) => p + 1)}
                      className="px-2.5 py-1 border border-slate-300 rounded-md disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TEACHER MANAGEMENT TAB */}
          {activeTab === 'teachers' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    Faculty & Subject Assignments
                  </h1>
                  <p className="text-sm text-slate-600">
                    Register teachers, assign classes/subjects, and govern granular permissions.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddTeacher((v) => !v)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Teacher</span>
                </button>
              </div>

              {showAddTeacher && (
                <form
                  onSubmit={handleCreateTeacher}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <h3 className="text-base font-semibold text-slate-900">
                    Register Faculty Member
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <input
                      required
                      placeholder="Employee Code (e.g. FAC-ISE-130)"
                      value={newTeacher.employeeCode}
                      onChange={(e) =>
                        setNewTeacher({ ...newTeacher, employeeCode: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      placeholder="Full Name"
                      value={newTeacher.fullName}
                      onChange={(e) =>
                        setNewTeacher({ ...newTeacher, fullName: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="email"
                      placeholder="Email"
                      value={newTeacher.email}
                      onChange={(e) =>
                        setNewTeacher({ ...newTeacher, email: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      placeholder="Phone"
                      value={newTeacher.phone}
                      onChange={(e) =>
                        setNewTeacher({ ...newTeacher, phone: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      placeholder="Designation"
                      value={newTeacher.designation}
                      onChange={(e) =>
                        setNewTeacher({ ...newTeacher, designation: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <select
                      required
                      value={newTeacher.departmentId}
                      onChange={(e) =>
                        setNewTeacher({ ...newTeacher, departmentId: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Select Department</option>
                      {academics?.departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      type="password"
                      minLength={8}
                      placeholder="Teacher Login Password (min 8 chars)"
                      value={newTeacher.password}
                      onChange={(e) =>
                        setNewTeacher({ ...newTeacher, password: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg sm:col-span-2"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddTeacher(false)}
                      className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg cursor-pointer"
                    >
                      Save Teacher
                    </button>
                  </div>
                </form>
              )}

              {editingTeacher && (
                <form
                  onSubmit={handleSaveTeacherEdit}
                  className="rounded-xl border border-blue-200 bg-white p-6 space-y-5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Edit Teacher Profile · {editingTeacher.employeeCode}
                      </h3>
                      <p className="text-xs text-slate-500">
                        Update faculty profile details, department, status, permissions, and photograph.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTeacher(null);
                        setTeacherPhotoFile(null);
                      }}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg cursor-pointer self-start"
                    >
                      Close Editor
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Full Name
                      </label>
                      <input
                        required
                        value={editingTeacher.fullName}
                        onChange={(e) =>
                          setEditingTeacher({ ...editingTeacher, fullName: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Employee Code
                      </label>
                      <input
                        required
                        value={editingTeacher.employeeCode}
                        onChange={(e) =>
                          setEditingTeacher({
                            ...editingTeacher,
                            employeeCode: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        University Email
                      </label>
                      <input
                        required
                        type="email"
                        value={editingTeacher.email}
                        onChange={(e) =>
                          setEditingTeacher({ ...editingTeacher, email: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Phone Number
                      </label>
                      <input
                        required
                        value={editingTeacher.phone}
                        onChange={(e) =>
                          setEditingTeacher({ ...editingTeacher, phone: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Designation
                      </label>
                      <input
                        required
                        value={editingTeacher.designation}
                        onChange={(e) =>
                          setEditingTeacher({
                            ...editingTeacher,
                            designation: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Department
                      </label>
                      <select
                        required
                        value={editingTeacher.departmentId}
                        onChange={(e) =>
                          setEditingTeacher({
                            ...editingTeacher,
                            departmentId: Number(e.target.value),
                          })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {academics?.departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.code} — {d.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Account Status
                      </label>
                      <select
                        value={editingTeacher.accountStatus}
                        onChange={(e) =>
                          setEditingTeacher({
                            ...editingTeacher,
                            accountStatus: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="INACTIVE">INACTIVE</option>
                        <option value="SUSPENDED">SUSPENDED</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        New Login Password (Optional, min 8 characters)
                      </label>
                      <input
                        type="password"
                        minLength={8}
                        placeholder="Leave blank to keep existing password"
                        value={editingTeacher.newPassword ?? ''}
                        onChange={(e) =>
                          setEditingTeacher({
                            ...editingTeacher,
                            newPassword: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Profile Photograph (JPEG / PNG / WEBP)
                      </label>
                      <div className="flex items-center gap-3">
                        <AuthImage
                          src={editingTeacher.photoEndpoint ?? null}
                          alt={editingTeacher.fullName}
                          className="w-10 h-10 rounded-lg object-cover border border-slate-200 bg-slate-50 shrink-0"
                          fallbackLabel="None"
                        />
                        <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                          <Upload className="w-3.5 h-3.5 text-blue-600" />
                          <span>
                            {teacherPhotoFile ? teacherPhotoFile.name : 'Choose new photo'}
                          </span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) =>
                              setTeacherPhotoFile(e.target.files?.[0] ?? null)
                            }
                          />
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-slate-200 pt-4 flex flex-wrap gap-4">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingTeacher.canCaptureAttendance}
                        onChange={(e) =>
                          setEditingTeacher({
                            ...editingTeacher,
                            canCaptureAttendance: e.target.checked,
                          })
                        }
                      />
                      <span>Capture Attendance</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingTeacher.canEditStudents}
                        onChange={(e) =>
                          setEditingTeacher({
                            ...editingTeacher,
                            canEditStudents: e.target.checked,
                          })
                        }
                      />
                      <span>Edit Student Profiles</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingTeacher.canApproveCorrections}
                        onChange={(e) =>
                          setEditingTeacher({
                            ...editingTeacher,
                            canApproveCorrections: e.target.checked,
                          })
                        }
                      />
                      <span>Approve Corrections</span>
                    </label>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTeacher(null);
                        setTeacherPhotoFile(null);
                      }}
                      className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingTeacherEdit}
                      className="px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-50"
                    >
                      {savingTeacherEdit ? 'Saving...' : 'Save Teacher Profile'}
                    </button>
                  </div>
                </form>
              )}

              {assignModalTeacher && (
                <form
                  onSubmit={handleAssignTeacher}
                  className="rounded-xl border border-purple-200 bg-white p-6 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Assign Subject &amp; Section · {assignModalTeacher.fullName}
                      </h3>
                      <p className="text-xs text-slate-500">
                        Filter by Engineering department and semester, then choose the subject and class section.
                      </p>
                    </div>
                    {(!academics?.subjects.length || !academics?.sections.length) && (
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            const res = await apiFetch<{
                              addedSubjectsCount: number;
                              addedSectionsCount: number;
                            }>('/api/admin/academics/subjects/seed-engineering', {
                              method: 'POST',
                            });
                            setFeedback(
                              `Loaded ${res.addedSubjectsCount} Engineering subjects and ${res.addedSectionsCount} sections.`
                            );
                            await loadAll();
                          } catch (err) {
                            setError(
                              err instanceof Error
                                ? err.message
                                : 'Failed to load Engineering subjects and sections.'
                            );
                          }
                        }}
                        className="px-3 py-1.5 text-xs font-semibold border border-purple-200 text-purple-700 bg-purple-50 rounded-lg hover:bg-purple-100 cursor-pointer self-start"
                      >
                        Load Engineering Subjects &amp; Sections
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <select
                      value={assignDeptFilter}
                      onChange={(e) => {
                        setAssignDeptFilter(e.target.value);
                        setAssignForm({ subjectId: '', sectionId: '' });
                      }}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="ALL">
                        All Engineering Departments ({academics?.departments.length ?? 0})
                      </option>
                      {academics?.departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={assignSemFilter}
                      onChange={(e) => {
                        setAssignSemFilter(e.target.value);
                        setAssignForm({ subjectId: '', sectionId: '' });
                      }}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="ALL">
                        All Semesters ({academics?.semesters.length ?? 0})
                      </option>
                      {academics?.semesters.map((sem) => (
                        <option key={sem.id} value={sem.id}>
                          {sem.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <select
                      required
                      value={assignForm.subjectId}
                      onChange={(e) =>
                        setAssignForm({
                          subjectId: e.target.value,
                          sectionId: '',
                        })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">
                        Choose Subject ({assignTeacherSubjects.length} available)
                      </option>
                      {assignTeacherSubjects.map((s) => {
                        const deptCode = deptById.get(s.departmentId)?.code ?? '';
                        const semName = semById.get(s.semesterId)?.name ?? '';
                        return (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.name} ({deptCode} · {semName})
                          </option>
                        );
                      })}
                    </select>
                    <select
                      required
                      value={assignForm.sectionId}
                      onChange={(e) =>
                        setAssignForm({ ...assignForm, sectionId: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">
                        Choose Section ({assignTeacherSections.length} available)
                      </option>
                      {assignTeacherSections.map((sec) => (
                        <option key={sec.id} value={sec.id}>
                          {formatSectionLabel(sec, true)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setAssignModalTeacher(null)}
                      className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-sm font-semibold bg-purple-600 text-white rounded-lg cursor-pointer"
                    >
                      Assign Class
                    </button>
                  </div>
                </form>
              )}

              {teachers.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                  No faculty members registered yet. Create at least one department in Academic Structure, then click "Add Teacher".
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {teachers.map((t) => (
                    <div
                      key={t.id}
                      className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3 min-w-0">
                          {t.photoEndpoint ? (
                            <AuthImage
                              src={t.photoEndpoint}
                              alt={t.fullName}
                              className="w-11 h-11 rounded-lg object-cover border border-slate-200 bg-slate-50 shrink-0"
                              fallbackLabel={t.fullName.slice(0, 2).toUpperCase()}
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 font-semibold text-xs flex items-center justify-center shrink-0">
                              {t.fullName
                                .split(' ')
                                .map((p) => p[0])
                                .slice(0, 2)
                                .join('')
                                .toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <div className="font-semibold text-base text-slate-900 truncate">
                                {t.fullName}
                              </div>
                              <StatusText status={t.accountStatus} />
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {t.employeeCode} · {t.designation} · {t.departmentCode}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5 truncate">
                              {t.email} · {t.phone}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTeacher(t);
                              setTeacherPhotoFile(null);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-blue-200 text-blue-700 rounded-lg hover:bg-blue-50 cursor-pointer whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit Profile</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAssignModalTeacher(t);
                              setAssignDeptFilter(t.departmentId ? String(t.departmentId) : 'ALL');
                              setAssignSemFilter('ALL');
                              setAssignForm({ subjectId: '', sectionId: '' });
                            }}
                            className="px-2.5 py-1.5 text-xs font-semibold border border-purple-200 text-purple-700 rounded-lg hover:bg-purple-50 cursor-pointer whitespace-nowrap"
                          >
                            Assign Subject
                          </button>
                        </div>
                      </div>

                      <div className="border-t border-slate-100 pt-3">
                        <div className="text-xs font-semibold text-slate-700 mb-2">
                          Assigned Classes
                        </div>
                        {t.assignments.length === 0 ? (
                          <div className="text-xs text-slate-500">No subjects assigned yet.</div>
                        ) : (
                          <div className="space-y-1">
                            {t.assignments.map((a) => (
                              <div key={a.id} className="text-xs text-slate-700">
                                <span className="font-mono-data font-medium">
                                  {a.subjectCode}
                                </span>{' '}
                                · {a.subjectName} (
                                {[a.departmentCode, a.semesterName, `Section ${a.sectionName}`]
                                  .filter(Boolean)
                                  .join(' · ')}
                                )
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="border-t border-slate-100 pt-3 flex flex-wrap gap-3">
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={t.canCaptureAttendance}
                            onChange={() =>
                              handleTogglePermission(t, 'canCaptureAttendance')
                            }
                          />
                          <span>Capture Attendance</span>
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={t.canEditStudents}
                            onChange={() => handleTogglePermission(t, 'canEditStudents')}
                          />
                          <span>Edit Student Profiles</span>
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={t.canApproveCorrections}
                            onChange={() =>
                              handleTogglePermission(t, 'canApproveCorrections')
                            }
                          />
                          <span>Approve Corrections</span>
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ADMIN PROFILES TAB */}
          {activeTab === 'admins' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    Administrator Profiles & Access
                  </h1>
                  <p className="text-sm text-slate-600">
                    Manage university administrator accounts, update profile details and photos, or rotate credentials.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddAdmin((v) => !v)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Administrator</span>
                </button>
              </div>

              {showAddAdmin && (
                <form
                  onSubmit={handleCreateAdmin}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <h3 className="text-base font-semibold text-slate-900">
                    Register New Administrator
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <input
                      required
                      placeholder="Full Name"
                      value={newAdmin.fullName}
                      onChange={(e) =>
                        setNewAdmin({ ...newAdmin, fullName: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="email"
                      placeholder="University Email"
                      value={newAdmin.email}
                      onChange={(e) =>
                        setNewAdmin({ ...newAdmin, email: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="password"
                      minLength={8}
                      placeholder="Initial Password (min 8 chars)"
                      value={newAdmin.password}
                      onChange={(e) =>
                        setNewAdmin({ ...newAdmin, password: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddAdmin(false)}
                      className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                    >
                      Create Administrator
                    </button>
                  </div>
                </form>
              )}

              {editingAdmin && (
                <form
                  onSubmit={handleSaveAdminEdit}
                  className="rounded-xl border border-blue-200 bg-white p-6 space-y-5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Edit Administrator Profile · {editingAdmin.fullName}
                      </h3>
                      <p className="text-xs text-slate-500">
                        Update administrator name, login email, account status, photograph, or password.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAdmin(null);
                        setAdminPhotoFile(null);
                      }}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg cursor-pointer self-start"
                    >
                      Close Editor
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Full Name
                      </label>
                      <input
                        required
                        value={editingAdmin.fullName}
                        onChange={(e) =>
                          setEditingAdmin({ ...editingAdmin, fullName: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        University Email
                      </label>
                      <input
                        required
                        type="email"
                        value={editingAdmin.email}
                        onChange={(e) =>
                          setEditingAdmin({ ...editingAdmin, email: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Account Status
                        {editingAdmin.id === user?.id ? ' (Current Session)' : ''}
                      </label>
                      <select
                        disabled={editingAdmin.id === user?.id}
                        value={editingAdmin.status}
                        onChange={(e) =>
                          setEditingAdmin({ ...editingAdmin, status: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100 disabled:text-slate-500"
                      >
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="INACTIVE">INACTIVE</option>
                        <option value="SUSPENDED">SUSPENDED</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        New Password (Optional, min 8 characters)
                      </label>
                      <input
                        type="password"
                        minLength={8}
                        placeholder="Leave blank to keep existing password"
                        value={editingAdmin.newPassword ?? ''}
                        onChange={(e) =>
                          setEditingAdmin({
                            ...editingAdmin,
                            newPassword: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Profile Photograph (JPEG / PNG / WEBP)
                      </label>
                      <div className="flex items-center gap-3">
                        <AuthImage
                          src={editingAdmin.photoEndpoint}
                          alt={editingAdmin.fullName}
                          className="w-11 h-11 rounded-lg object-cover border border-slate-200 bg-slate-50 shrink-0"
                          fallbackLabel={editingAdmin.fullName.slice(0, 2).toUpperCase()}
                        />
                        <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                          <Upload className="w-3.5 h-3.5 text-blue-600" />
                          <span>
                            {adminPhotoFile ? adminPhotoFile.name : 'Choose profile photo'}
                          </span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) =>
                              setAdminPhotoFile(e.target.files?.[0] ?? null)
                            }
                          />
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAdmin(null);
                        setAdminPhotoFile(null);
                      }}
                      className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingAdminEdit}
                      className="px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-50"
                    >
                      {savingAdminEdit ? 'Saving...' : 'Save Admin Profile'}
                    </button>
                  </div>
                </form>
              )}

              {admins.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                  No administrator profiles found.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {admins.map((adm) => (
                    <div
                      key={adm.id}
                      className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3 min-w-0">
                          {adm.photoEndpoint ? (
                            <AuthImage
                              src={adm.photoEndpoint}
                              alt={adm.fullName}
                              className="w-11 h-11 rounded-lg object-cover border border-slate-200 bg-slate-50 shrink-0"
                              fallbackLabel={adm.fullName.slice(0, 2).toUpperCase()}
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-lg border border-slate-200 bg-slate-100 text-slate-700 font-semibold text-xs flex items-center justify-center shrink-0">
                              {adm.fullName
                                .split(' ')
                                .map((p) => p[0])
                                .slice(0, 2)
                                .join('')
                                .toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <div className="font-semibold text-base text-slate-900 truncate">
                                {adm.fullName}
                              </div>
                              {adm.id === user?.id && (
                                <span className="text-[11px] font-semibold text-blue-700">
                                  · Current Session
                                </span>
                              )}
                              <StatusText status={adm.status} />
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5 truncate">
                              {adm.email}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                              Created {new Date(adm.createdAt).toLocaleDateString()} ·{' '}
                              {adm.lastLoginAt
                                ? `Last login ${new Date(adm.lastLoginAt).toLocaleString()}`
                                : 'Never signed in'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAdmin({ ...adm, newPassword: '' });
                              setAdminPhotoFile(null);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-blue-200 text-blue-700 rounded-lg hover:bg-blue-50 cursor-pointer whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit Profile</span>
                          </button>
                          {adm.id !== user?.id && (
                            <button
                              type="button"
                              onClick={() => {
                                const nextStatus =
                                  adm.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
                                setConfirmAction({
                                  title: `${
                                    nextStatus === 'ACTIVE' ? 'Activate' : 'Deactivate'
                                  } Administrator Account`,
                                  message: `Set ${adm.fullName} (${adm.email}) account status to ${nextStatus}?`,
                                  danger: nextStatus !== 'ACTIVE',
                                  onConfirm: async () => {
                                    await apiFetch(`/api/admin/admins/${adm.id}`, {
                                      method: 'PATCH',
                                      body: JSON.stringify({
                                        status: nextStatus,
                                        reason: 'Administrator status toggle',
                                      }),
                                    });
                                    setFeedback(
                                      `Updated administrator status for ${adm.fullName}.`
                                    );
                                    await loadAll();
                                  },
                                });
                              }}
                              className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                            >
                              {adm.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ACADEMIC STRUCTURE TAB */}
          {activeTab === 'academics' && academics && (
            <div className="space-y-8">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Academic Structure & Subjects
                </h1>
                <p className="text-sm text-slate-600">
                  Manage departments, semesters, sections, subjects, and academic years.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Create Academic Year */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch('/api/admin/academics/academic-years', {
                        method: 'POST',
                        body: JSON.stringify({
                          name: yearForm.name,
                          startDate: yearForm.startDate,
                          endDate: yearForm.endDate,
                          minAttendancePercent: Number(yearForm.minAttendancePercent),
                          isCurrent: yearForm.isCurrent,
                        }),
                      });
                      setYearForm({
                        name: '',
                        startDate: '',
                        endDate: '',
                        minAttendancePercent: '75',
                        isCurrent: true,
                      });
                      setFeedback('Academic year created.');
                      await loadAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Error');
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Calendar className="w-4 h-4 text-blue-600" />
                    <span>Add Academic Year ({academics.academicYears.length})</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      placeholder="Name (e.g. 2026-27)"
                      value={yearForm.name}
                      onChange={(e) => setYearForm({ ...yearForm, name: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="number"
                      placeholder="Min Attendance %"
                      value={yearForm.minAttendancePercent}
                      onChange={(e) =>
                        setYearForm({ ...yearForm, minAttendancePercent: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      type="date"
                      value={yearForm.startDate}
                      onChange={(e) =>
                        setYearForm({ ...yearForm, startDate: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="date"
                      value={yearForm.endDate}
                      onChange={(e) =>
                        setYearForm({ ...yearForm, endDate: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                  >
                    Create Academic Year
                  </button>
                </form>

                {/* Create Semester */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch('/api/admin/academics/semesters', {
                        method: 'POST',
                        body: JSON.stringify({
                          number: Number(semForm.number),
                          name: semForm.name,
                          academicYearId: Number(
                            semForm.academicYearId || academics.academicYears[0]?.id
                          ),
                        }),
                      });
                      setSemForm({ number: '1', name: '', academicYearId: '' });
                      setFeedback('Semester created.');
                      await loadAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Error');
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <BookOpen className="w-4 h-4 text-purple-600" />
                    <span>Add Semester ({academics.semesters.length})</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      type="number"
                      min={1}
                      max={12}
                      placeholder="Sem # (e.g. 5)"
                      value={semForm.number}
                      onChange={(e) => setSemForm({ ...semForm, number: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      placeholder="Name (e.g. Semester 5)"
                      value={semForm.name}
                      onChange={(e) => setSemForm({ ...semForm, name: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <select
                    required
                    value={semForm.academicYearId}
                    onChange={(e) =>
                      setSemForm({ ...semForm, academicYearId: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Select Academic Year</option>
                    {academics.academicYears.map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name} ({y.startDate} to {y.endDate})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="w-full py-2 text-sm font-semibold bg-purple-600 text-white rounded-lg hover:bg-purple-700 cursor-pointer"
                  >
                    Create Semester
                  </button>
                </form>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Create Department */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch('/api/admin/academics/departments', {
                        method: 'POST',
                        body: JSON.stringify(deptForm),
                      });
                      setDeptForm({ code: '', name: '', headOfDepartment: '' });
                      setFeedback('Department created.');
                      await loadAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Error');
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <span>Add Department</span>
                  </div>
                  <input
                    required
                    placeholder="Code (e.g. ECE)"
                    value={deptForm.code}
                    onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    required
                    placeholder="Department Name"
                    value={deptForm.name}
                    onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <input
                    placeholder="Head of Department"
                    value={deptForm.headOfDepartment}
                    onChange={(e) =>
                      setDeptForm({ ...deptForm, headOfDepartment: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                  >
                    Create Department
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setError(null);
                      try {
                        const res = await apiFetch<{ addedCount: number }>(
                          '/api/admin/academics/departments/seed-engineering',
                          { method: 'POST' }
                        );
                        setFeedback(
                          res.addedCount > 0
                            ? `Added ${res.addedCount} standard Engineering departments.`
                            : 'All standard Engineering departments are already registered.'
                        );
                        await loadAll();
                      } catch (err) {
                        setError(
                          err instanceof Error
                            ? err.message
                            : 'Failed to add Engineering departments.'
                        );
                      }
                    }}
                    className="w-full py-2 text-xs font-semibold border border-blue-200 text-blue-700 bg-blue-50/50 rounded-lg hover:bg-blue-50 cursor-pointer"
                  >
                    Load Standard Engineering Departments
                  </button>
                </form>

                {/* Create Section */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch('/api/admin/academics/sections', {
                        method: 'POST',
                        body: JSON.stringify({
                          name: secForm.name,
                          departmentId: Number(secForm.departmentId),
                          semesterId: Number(secForm.semesterId),
                          capacity: Number(secForm.capacity),
                        }),
                      });
                      setSecForm({ name: '', departmentId: '', semesterId: '', capacity: '60' });
                      setFeedback('Section created.');
                      await loadAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Error');
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Users className="w-4 h-4 text-purple-600" />
                    <span>Add Class Section</span>
                  </div>
                  <input
                    required
                    placeholder="Section Name (e.g. C)"
                    value={secForm.name}
                    onChange={(e) => setSecForm({ ...secForm, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <select
                    required
                    value={secForm.departmentId}
                    onChange={(e) =>
                      setSecForm({ ...secForm, departmentId: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Select Department</option>
                    {academics.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                  <select
                    required
                    value={secForm.semesterId}
                    onChange={(e) =>
                      setSecForm({ ...secForm, semesterId: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Select Semester</option>
                    {academics.semesters.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="w-full py-2 text-sm font-semibold bg-purple-600 text-white rounded-lg hover:bg-purple-700 cursor-pointer"
                  >
                    Create Section
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setError(null);
                      try {
                        const res = await apiFetch<{
                          addedSemestersCount: number;
                          addedSectionsCount: number;
                          totalSemesters: number;
                          totalSections: number;
                        }>('/api/admin/academics/semesters-sections/seed-engineering', {
                          method: 'POST',
                        });
                        setFeedback(
                          res.addedSemestersCount > 0 || res.addedSectionsCount > 0
                            ? `Added ${res.addedSemestersCount} Engineering semesters and ${res.addedSectionsCount} sections.`
                            : `All ${res.totalSemesters} Engineering semesters (1–8) and ${res.totalSections} sections (A–C) are already configured.`
                        );
                        await loadAll();
                      } catch (err) {
                        setError(
                          err instanceof Error
                            ? err.message
                            : 'Failed to load Engineering semesters and sections.'
                        );
                      }
                    }}
                    className="w-full py-2 text-xs font-semibold border border-purple-200 text-purple-700 bg-purple-50/50 rounded-lg hover:bg-purple-50 cursor-pointer"
                  >
                    Load Engineering Semesters (1–8) &amp; Sections (A–C)
                  </button>
                </form>

                {/* Create Subject */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch('/api/admin/academics/subjects', {
                        method: 'POST',
                        body: JSON.stringify({
                          code: subjForm.code,
                          name: subjForm.name,
                          credits: Number(subjForm.credits),
                          departmentId: Number(subjForm.departmentId),
                          semesterId: Number(subjForm.semesterId),
                          minAttendancePercent: Number(subjForm.minAttendancePercent),
                        }),
                      });
                      setSubjForm({
                        code: '',
                        name: '',
                        credits: '4',
                        departmentId: '',
                        semesterId: '',
                        minAttendancePercent: '75',
                      });
                      setFeedback('Subject added.');
                      await loadAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Error');
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <BookOpen className="w-4 h-4 text-blue-600" />
                    <span>Add Subject</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      placeholder="Code (e.g. 21IS54)"
                      value={subjForm.code}
                      onChange={(e) => setSubjForm({ ...subjForm, code: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="number"
                      placeholder="Min %"
                      value={subjForm.minAttendancePercent}
                      onChange={(e) =>
                        setSubjForm({
                          ...subjForm,
                          minAttendancePercent: e.target.value,
                        })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <input
                    required
                    placeholder="Subject Name"
                    value={subjForm.name}
                    onChange={(e) => setSubjForm({ ...subjForm, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      required
                      value={subjForm.departmentId}
                      onChange={(e) =>
                        setSubjForm({ ...subjForm, departmentId: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Dept</option>
                      {academics.departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code}
                        </option>
                      ))}
                    </select>
                    <select
                      required
                      value={subjForm.semesterId}
                      onChange={(e) =>
                        setSubjForm({ ...subjForm, semesterId: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Semester</option>
                      {academics.semesters.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                  >
                    Create Subject
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setError(null);
                      try {
                        const res = await apiFetch<{
                          addedSubjectsCount: number;
                          addedSectionsCount: number;
                          totalSubjects: number;
                        }>('/api/admin/academics/subjects/seed-engineering', {
                          method: 'POST',
                        });
                        setFeedback(
                          res.addedSubjectsCount > 0 || res.addedSectionsCount > 0
                            ? `Added ${res.addedSubjectsCount} Engineering subjects and ${res.addedSectionsCount} sections.`
                            : `All ${res.totalSubjects} standard Engineering subjects are already registered.`
                        );
                        await loadAll();
                      } catch (err) {
                        setError(
                          err instanceof Error
                            ? err.message
                            : 'Failed to load Engineering subjects.'
                        );
                      }
                    }}
                    className="w-full py-2 text-xs font-semibold border border-blue-200 text-blue-700 bg-blue-50/50 rounded-lg hover:bg-blue-50 cursor-pointer"
                  >
                    Load Standard Engineering Subjects
                  </button>
                </form>
              </div>

              {/* Configured Engineering Departments Table */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 font-semibold text-sm text-slate-900">
                  Registered Engineering Departments ({academics.departments.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Code</th>
                        <th className="py-3 px-4">Department Name</th>
                        <th className="py-3 px-4">Head of Department</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {academics.departments.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-8 px-4 text-center text-sm text-slate-500">
                            No departments registered yet. Add one above or click "Load Standard Engineering Departments".
                          </td>
                        </tr>
                      ) : (
                        academics.departments.map((dept) => (
                          <tr key={dept.id}>
                            <td className="py-3 px-4 font-mono-data text-xs font-semibold text-blue-700">
                              {dept.code}
                            </td>
                            <td className="py-3 px-4 font-medium text-slate-900">
                              {dept.name}
                            </td>
                            <td className="py-3 px-4 text-slate-600">
                              {dept.headOfDepartment || '-'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Configured Engineering Semesters & Sections */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">
                      Engineering Semesters ({academics.semesters.length}) &amp; Class Sections ({academics.sections.length})
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Semesters 1–8 and Sections A–C per Engineering department. Filter below to inspect classes.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={sectionDeptFilter}
                      onChange={(e) => setSectionDeptFilter(e.target.value)}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="ALL">All Departments ({academics.departments.length})</option>
                      {academics.departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={sectionSemFilter}
                      onChange={(e) => setSectionSemFilter(e.target.value)}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="ALL">All Semesters ({academics.semesters.length})</option>
                      {academics.semesters.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {academics.semesters.length > 0 && (
                  <div className="px-6 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-wrap gap-2">
                    {academics.semesters.map((sem) => (
                      <button
                        key={sem.id}
                        type="button"
                        onClick={() =>
                          setSectionSemFilter(
                            sectionSemFilter === String(sem.id) ? 'ALL' : String(sem.id)
                          )
                        }
                        className={`px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer ${
                          sectionSemFilter === String(sem.id)
                            ? 'bg-purple-600 text-white border-purple-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {sem.name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-50 z-10">
                      <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Department</th>
                        <th className="py-3 px-4">Semester</th>
                        <th className="py-3 px-4">Section</th>
                        <th className="py-3 px-4">Seat Capacity</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredSectionsTable.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-8 px-4 text-center text-sm text-slate-500">
                            No sections found for the selected filter. Click "Load Engineering Semesters (1–8) &amp; Sections (A–C)" above to populate all Engineering classes.
                          </td>
                        </tr>
                      ) : (
                        filteredSectionsTable.slice(0, 60).map((sec) => {
                          const dept = deptById.get(sec.departmentId);
                          const sem = semById.get(sec.semesterId);
                          return (
                            <tr key={sec.id}>
                              <td className="py-2.5 px-4 font-medium text-slate-900">
                                <span className="font-mono-data text-xs font-semibold text-blue-700 mr-2">
                                  {dept?.code ?? `D${sec.departmentId}`}
                                </span>
                                <span className="text-slate-600 text-xs">{dept?.name}</span>
                              </td>
                              <td className="py-2.5 px-4 text-slate-700">
                                {sem?.name ?? `Semester ${sec.semesterId}`}
                              </td>
                              <td className="py-2.5 px-4 font-semibold text-purple-700">
                                Section {sec.name}
                              </td>
                              <td className="py-2.5 px-4 tabular-nums text-slate-600">
                                {sec.capacity} seats
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {filteredSectionsTable.length > 60 && (
                  <div className="px-6 py-2.5 border-t border-slate-100 bg-slate-50 text-xs text-slate-500">
                    Showing first 60 of {filteredSectionsTable.length} matching sections. Use the Department or Semester filter above to narrow results.
                  </div>
                )}
              </div>

              {/* Configured Subjects Table */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">
                      Registered Academic Subjects ({academics.subjects.length})
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Engineering curriculum subjects across departments and semesters 1–8.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={subjectDeptFilter}
                      onChange={(e) => setSubjectDeptFilter(e.target.value)}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="ALL">All Departments ({academics.departments.length})</option>
                      {academics.departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.code} — {d.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={subjectSemFilter}
                      onChange={(e) => setSubjectSemFilter(e.target.value)}
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="ALL">All Semesters ({academics.semesters.length})</option>
                      {academics.semesters.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-50 z-10">
                      <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Code</th>
                        <th className="py-3 px-4">Subject Name</th>
                        <th className="py-3 px-4">Department</th>
                        <th className="py-3 px-4">Semester</th>
                        <th className="py-3 px-4">Credits</th>
                        <th className="py-3 px-4">Attendance Threshold</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredSubjectsTable.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 px-4 text-center text-sm text-slate-500">
                            No subjects found for the selected filter. Click "Load Standard Engineering Subjects" above to populate all Engineering subjects.
                          </td>
                        </tr>
                      ) : (
                        filteredSubjectsTable.slice(0, 60).map((sub) => {
                          const dept = deptById.get(sub.departmentId);
                          const sem = semById.get(sub.semesterId);
                          return (
                            <tr key={sub.id}>
                              <td className="py-3 px-4 font-mono-data text-xs font-semibold text-blue-700">
                                {sub.code}
                              </td>
                              <td className="py-3 px-4 font-medium text-slate-900">
                                {sub.name}
                              </td>
                              <td className="py-3 px-4 text-xs font-semibold text-slate-700">
                                {dept?.code ?? `D${sub.departmentId}`}
                              </td>
                              <td className="py-3 px-4 text-slate-600">
                                {sem?.name ?? `Sem ${sub.semesterId}`}
                              </td>
                              <td className="py-3 px-4 tabular-nums text-slate-600">
                                {sub.credits}
                              </td>
                              <td className="py-3 px-4 tabular-nums text-slate-700">
                                {sub.minAttendancePercent}%
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {filteredSubjectsTable.length > 60 && (
                  <div className="px-6 py-2.5 border-t border-slate-100 bg-slate-50 text-xs text-slate-500">
                    Showing first 60 of {filteredSubjectsTable.length} matching subjects. Use the Department or Semester filter above to narrow results.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SYSTEM & AUDIT TAB */}
          {activeTab === 'system' && (
            <div className="space-y-8">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  System Governance, Storage & Audit Logs
                </h1>
                <p className="text-sm text-slate-600">
                  Configure attendance thresholds, retention windows, review attendance sessions, and inspect audit records.
                </p>
              </div>

              {/* Retention & Threshold Policy Settings */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-purple-600" />
                    <h2 className="text-base font-semibold text-slate-900">
                      Thresholds, Recognition & Data Retention Policies
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveSettings}
                    className="px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                  >
                    Save Policy Settings
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {settings.map((st) => (
                    <div
                      key={st.id}
                      className="p-4 rounded-lg border border-slate-200 bg-slate-50/50 space-y-2"
                    >
                      <div className="text-xs font-semibold text-slate-900">
                        {st.settingKey.replace(/_/g, ' ')}
                      </div>
                      <p className="text-xs text-slate-600">{st.description}</p>
                      <input
                        type="text"
                        value={settingDrafts[st.settingKey] ?? ''}
                        onChange={(e) =>
                          setSettingDrafts({
                            ...settingDrafts,
                            [st.settingKey]: e.target.value,
                          })
                        }
                        className="w-full px-3 py-1.5 text-sm font-mono-data border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* All Attendance Sessions */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-blue-600" />
                  <h2 className="text-base font-semibold text-slate-900">
                    All Attendance Sessions ({sessions.length})
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Session</th>
                        <th className="py-3 px-4">Subject & Section</th>
                        <th className="py-3 px-4">Teacher</th>
                        <th className="py-3 px-4">Present / Total</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {sessions.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 px-4 text-center text-sm text-slate-500">
                            No attendance sessions recorded yet.
                          </td>
                        </tr>
                      ) : (
                        sessions.map((ses) => (
                          <tr key={ses.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4">
                              <div className="font-mono-data text-xs font-semibold text-slate-900">
                                {ses.sessionCode}
                              </div>
                              <div className="text-xs text-slate-500 tabular-nums">
                                {ses.sessionDate} · {ses.sessionTime}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-700">
                              {ses.subjectCode} — {ses.subjectName} · Sec {ses.sectionName}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-700">
                              {ses.teacherName}
                            </td>
                            <td className="py-3 px-4 font-mono-data text-xs text-slate-900">
                              {ses.presentCount} / {ses.totalRecords}
                            </td>
                            <td className="py-3 px-4">
                              <StatusText
                                status={ses.isDeleted ? 'DELETED' : ses.processingStatus}
                              />
                            </td>
                            <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                              {!ses.isDeleted && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setInspectSession(ses)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>Photo</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmAction({
                                        title: 'Soft-Delete Attendance Session',
                                        message: `Soft-delete session ${ses.sessionCode}? Deletion is logged in the audit trail.`,
                                        danger: true,
                                        onConfirm: async () => {
                                          await apiFetch(`/api/admin/sessions/${ses.id}`, {
                                            method: 'DELETE',
                                            body: JSON.stringify({
                                              reason: 'Administrator retention cleanup',
                                            }),
                                          });
                                          setFeedback(
                                            `Session ${ses.sessionCode} soft-deleted.`
                                          );
                                          await loadAll();
                                        },
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-rose-200 text-rose-700 rounded-md hover:bg-rose-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Remove</span>
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Full Audit Log */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 font-semibold text-sm text-slate-900">
                  System Audit Trail ({auditLogs.length} entries)
                </div>
                <div className="overflow-x-auto max-h-96">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 sticky top-0">
                        <th className="py-3 px-4">Timestamp</th>
                        <th className="py-3 px-4">Actor</th>
                        <th className="py-3 px-4">Action</th>
                        <th className="py-3 px-4">Target</th>
                        <th className="py-3 px-4">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {auditLogs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 px-4 text-center text-sm text-slate-500">
                            No audit records logged yet.
                          </td>
                        </tr>
                      ) : (
                        auditLogs.map((a) => (
                          <tr key={a.id}>
                            <td className="py-2.5 px-4 font-mono-data text-slate-500 whitespace-nowrap">
                              {new Date(a.createdAt).toLocaleString()}
                            </td>
                            <td className="py-2.5 px-4 text-slate-900 font-medium">
                              {a.actorName} · {a.actorRole}
                            </td>
                            <td className="py-2.5 px-4 font-mono-data text-blue-700">
                              {a.action}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">
                              {a.entityType} #{a.entityId}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">{a.reason || '-'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Clear Operational Data */}
              <div className="rounded-xl border border-rose-200 bg-white p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Clear All Website & Campus Data
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    Permanently deletes all departments, academic years, faculty, students, attendance sessions, notifications, and stored uploads while preserving your current administrator login.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmAction({
                      title: 'Clear All Campus Data',
                      message:
                        'This will permanently remove all academic records, teachers, students, attendance sessions, and stored photos. Continue?',
                      danger: true,
                      onConfirm: async () => {
                        await apiFetch('/api/admin/system/clear-data', {
                          method: 'POST',
                        });
                        setFeedback('All campus data and stored files have been cleared.');
                        await loadAll();
                      },
                    })
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-rose-600 text-white rounded-lg hover:bg-rose-700 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Clear All Data</span>
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Session Photo Inspection Modal */}
      {inspectSession && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {inspectSession.sessionCode} · {inspectSession.subjectCode}
                </h3>
                <div className="text-xs text-slate-500">
                  {inspectSession.sessionDate} · {inspectSession.sessionTime} ·{' '}
                  {inspectSession.teacherName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectSession(null)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="p-6 bg-slate-50">
              <AuthImage
                src={inspectSession.photoUrl}
                alt="Classroom evidence"
                className="w-full max-h-[65vh] object-contain rounded-lg border border-slate-200 bg-white"
                fallbackLabel="Session photo unavailable"
              />
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title || ''}
        message={confirmAction?.message || ''}
        danger={confirmAction?.danger}
        busy={confirmBusy}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          if (!confirmAction) return;
          setConfirmBusy(true);
          try {
            await confirmAction.onConfirm();
            setConfirmAction(null);
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </AppShell>
  );
}
