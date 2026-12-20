import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  Calendar as CalendarIcon,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  Eye,
  FileText,
  LayoutDashboard,
  Lock,
  Send,
  User,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AppShell, AuthImage, StatusText, type NavItem } from '../components/CommonUI';
import { downloadCsvReport, downloadPdfReport } from '../utils/exportReports';

interface StudentDashboardData {
  student: {
    id: number;
    usn: string;
    fullName: string;
    email: string;
    departmentCode: string;
    departmentName: string;
    semesterName: string;
    sectionName: string;
    photoUrl: string;
  };
  summary: {
    overallPercentage: number;
    totalClasses: number;
    attendedClasses: number;
    missedClasses: number;
    pendingCorrections: number;
    configuredThreshold: number;
  };
  subjectCards: Array<{
    subjectId: number;
    subjectCode: string;
    subjectName: string;
    credits: number;
    totalClasses: number;
    attendedClasses: number;
    missedClasses: number;
    percentage: number;
    requiredThreshold: number;
    belowThreshold: boolean;
  }>;
}

interface StudentProfileData {
  profile: {
    id: number;
    usn: string;
    fullName: string;
    dob: string;
    gender: string | null;
    email: string;
    phone: string;
    address: string;
    departmentCode: string;
    departmentName: string;
    semesterName: string;
    sectionName: string;
    biometricConsent: boolean;
    biometricConsentAt: string | null;
    faceRegistrationStatus: string;
    photoUrl: string;
  };
  parents: {
    fatherName: string;
    fatherPhone: string;
    motherName: string;
    motherPhone: string;
    guardianName: string | null;
    guardianEmail: string | null;
    emergencyContact: string;
  } | null;
  editHistory: Array<{
    id: number;
    action: string;
    reason: string | null;
    createdAt: string;
  }>;
}

interface StudentAttendanceRecord {
  id: number;
  sessionId: number;
  sessionCode: string;
  sessionDate: string;
  sessionTime: string;
  sessionType: string;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  status: string;
  recognitionConfidence: number | null;
  livenessStatus: string;
  sessionPhotoUrl: string;
  hasActiveCorrection: boolean;
}

interface StudentCorrection {
  id: number;
  attendanceRecordId: number;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  sessionDate: string;
  currentStatus: string;
  requestedStatus: string;
  reason: string;
  status: string;
  teacherResponse: string | null;
  reviewedAt: string | null;
  supportingDocUrl: string | null;
  supportingDocName: string | null;
  createdAt: string;
}

export function StudentPortal() {
  const {
    apiFetch,
    notifications,
    unreadCount,
    refreshProfile,
    markNotificationRead,
    markAllNotificationsRead,
  } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<StudentDashboardData | null>(null);
  const [profileData, setProfileData] = useState<StudentProfileData | null>(null);
  const [records, setRecords] = useState<StudentAttendanceRecord[]>([]);
  const [corrections, setCorrections] = useState<StudentCorrection[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Calendar & filters
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [selectedDate, setSelectedDate] = useState<string | null>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [inspectPhotoUrl, setInspectPhotoUrl] = useState<string | null>(null);

  // Correction Form
  const [corrRecordId, setCorrRecordId] = useState<string>('');
  const [corrRequestedStatus, setCorrRequestedStatus] = useState<'PRESENT' | 'EXCUSED'>(
    'PRESENT'
  );
  const [corrReason, setCorrReason] = useState('');
  const [corrDoc, setCorrDoc] = useState<File | null>(null);
  const [submittingCorr, setSubmittingCorr] = useState(false);

  function compressProfilePhoto(file: File, maxDimension = 1024, quality = 0.88): Promise<File> {
    if (file.size <= 900 * 1024 && file.type === 'image/jpeg') return Promise.resolve(file);
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const scale = maxDimension / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(file); return; }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => {
          if (!blob || blob.size >= file.size) { resolve(file); return; }
          const cleanName = file.name.replace(/\.[^.]+$/, '') || 'profile';
          resolve(new File([blob], `${cleanName}.jpg`, { type: 'image/jpeg' }));
        }, 'image/jpeg', quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  async function handleProfilePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    setFeedback(null);
    try {
      const optimized = await compressProfilePhoto(file, 1024, 0.88);
      const fd = new FormData();
      fd.append('photo', optimized);
      await apiFetch<{ ok: boolean; photoUrl: string }>('/api/student/profile/photo', { method: 'POST', body: fd });
      await Promise.all([loadAll(), refreshProfile()]);
      setFeedback('Profile photograph updated cleanly (biometric templates preserved).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile photograph.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, profRes, attRes, corrRes] = await Promise.all([
        apiFetch<StudentDashboardData>('/api/student/dashboard'),
        apiFetch<StudentProfileData>('/api/student/profile'),
        apiFetch<{ records: StudentAttendanceRecord[] }>('/api/student/attendance'),
        apiFetch<{ corrections: StudentCorrection[] }>('/api/student/corrections'),
      ]);
      setDashboard(dashRes);
      setProfileData(profRes);
      setRecords(attRes.records);
      setCorrections(corrRes.corrections);

      // Default selected calendar date to latest attendance session date
      if (attRes.records.length > 0) {
        const latestDate = attRes.records[0].sessionDate;
        setSelectedDate((prev) => prev || latestDate);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load student portal.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (subjectFilter !== 'ALL' && String(r.subjectId) !== subjectFilter) return false;
      return true;
    });
  }, [records, subjectFilter]);

  const eligibleCorrectionRecords = useMemo(() => {
    return records.filter(
      (r) =>
        !r.hasActiveCorrection &&
        (r.status === 'ABSENT' || r.status === 'NEEDS_VERIFICATION')
    );
  }, [records]);

  // Monthly calendar matrix calculation
  const calendarCells = useMemo(() => {
    const [yrStr, moStr] = calendarMonth.split('-');
    const year = Number(yrStr);
    const monthIndex = Number(moStr) - 1;
    const firstDay = new Date(year, monthIndex, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

    const cells: Array<{ dateStr: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push({ dateStr: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dd = String(d).padStart(2, '0');
      cells.push({ dateStr: `${calendarMonth}-${dd}`, dayNum: d });
    }
    return cells;
  }, [calendarMonth]);

  function shiftMonth(delta: number) {
    const [yrStr, moStr] = calendarMonth.split('-');
    const d = new Date(Number(yrStr), Number(moStr) - 1 + delta, 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    setCalendarMonth(`${y}-${m}`);
  }

  function startCorrectionForRecord(rec: StudentAttendanceRecord) {
    setCorrRecordId(String(rec.id));
    setCorrRequestedStatus('PRESENT');
    setCorrReason('');
    setActiveTab('corrections');
  }

  async function handleSubmitCorrection(e: React.FormEvent) {
    e.preventDefault();
    if (!corrRecordId || !corrReason.trim()) {
      setError('Please select a class session and provide an explanation.');
      return;
    }
    setSubmittingCorr(true);
    setError(null);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('attendanceRecordId', corrRecordId);
      fd.append('requestedStatus', corrRequestedStatus);
      fd.append('reason', corrReason.trim());
      if (corrDoc) {
        fd.append('document', corrDoc);
      }
      await apiFetch('/api/student/corrections', {
        method: 'POST',
        body: fd,
      });
      setCorrRecordId('');
      setCorrReason('');
      setCorrDoc(null);
      setFeedback('Correction request submitted and routed to your subject teacher.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit correction request.');
    } finally {
      setSubmittingCorr(false);
    }
  }

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'profile', label: 'My Profile', icon: User },
    { id: 'attendance', label: 'My Attendance', icon: ClipboardList },
    { id: 'calendar', label: 'Attendance Calendar', icon: CalendarIcon },
    { id: 'subjects', label: 'Subject-wise Attendance', icon: BookOpen },
    {
      id: 'corrections',
      label: 'Correction Requests',
      icon: Send,
      badgeCount: dashboard?.summary.pendingCorrections,
    },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: Bell,
      badgeCount: unreadCount,
    },
    { id: 'reports', label: 'Download Reports', icon: FileText },
  ];

  const selectedDateRecords = useMemo(() => {
    if (!selectedDate) return [];
    return filteredRecords.filter((r) => r.sessionDate === selectedDate);
  }, [filteredRecords, selectedDate]);

  return (
    <AppShell
      portalTitle="Student Portal"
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

      {loading && !dashboard ? (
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
          {/* 1. STUDENT DASHBOARD */}
          {activeTab === 'dashboard' && dashboard && (
            <div className="space-y-8">
              {/* Student Identity Banner */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                <div className="flex items-center gap-4">
                  <AuthImage
                    src={dashboard.student.photoUrl}
                    alt={dashboard.student.fullName}
                    className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                    fallbackLabel={dashboard.student.usn.slice(-3)}
                  />
                  <div>
                    <h1 className="font-display text-2xl font-bold text-slate-900">
                      {dashboard.student.fullName}
                    </h1>
                    <div className="text-xs text-slate-600 mt-1">
                      <span className="font-mono-data font-semibold text-blue-700">
                        {dashboard.student.usn}
                      </span>{' '}
                      · {dashboard.student.departmentName} · {dashboard.student.semesterName}{' '}
                      · Section {dashboard.student.sectionName}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('calendar')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 cursor-pointer whitespace-nowrap"
                >
                  <CalendarIcon className="w-4 h-4" />
                  <span>Open Attendance Calendar</span>
                </button>
              </div>

              {dashboard.summary.overallPercentage <
                dashboard.summary.configuredThreshold && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 flex items-start gap-3 text-sm text-rose-900">
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">
                      Attendance Shortage Alert ({dashboard.summary.overallPercentage}% vs{' '}
                      {dashboard.summary.configuredThreshold}% requirement)
                    </div>
                    <div className="text-xs text-rose-800 mt-0.5">
                      Your overall attendance is currently below the university threshold. Review
                      your session calendar or submit documented correction requests if any
                      session was misrecorded.
                    </div>
                  </div>
                </div>
              )}

              {/* Summary KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Overall Attendance
                  </div>
                  <div
                    className={`mt-2 font-display text-3xl font-bold tabular-nums ${
                      dashboard.summary.overallPercentage <
                      dashboard.summary.configuredThreshold
                        ? 'text-rose-600'
                        : 'text-blue-600'
                    }`}
                  >
                    {dashboard.summary.overallPercentage}%
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Requirement: {dashboard.summary.configuredThreshold}%
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Total Classes</div>
                  <div className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
                    {dashboard.summary.totalClasses}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">Conducted sessions</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Attended / Missed
                  </div>
                  <div className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
                    {dashboard.summary.attendedClasses}{' '}
                    <span className="text-lg font-normal text-slate-400">
                      / {dashboard.summary.missedClasses}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Present & excused vs absent
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Pending Corrections
                  </div>
                  <div className="mt-2 font-display text-3xl font-bold text-purple-700 tabular-nums">
                    {dashboard.summary.pendingCorrections}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">Active appeals</div>
                </div>
              </div>

              {/* Subject Attendance Cards */}
              <div>
                <h2 className="text-base font-semibold text-slate-900 mb-3">
                  Subject Attendance Breakdown
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {dashboard.subjectCards.map((sub) => (
                    <div
                      key={sub.subjectId}
                      className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-mono-data text-xs font-semibold text-blue-700">
                            {sub.subjectCode}
                          </div>
                          <div className="text-sm font-semibold text-slate-900 mt-0.5">
                            {sub.subjectName}
                          </div>
                        </div>
                        <span
                          className={`font-display text-xl font-bold tabular-nums ${
                            sub.belowThreshold ? 'text-rose-600' : 'text-emerald-700'
                          }`}
                        >
                          {sub.percentage}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          style={{ width: `${Math.min(100, sub.percentage)}%` }}
                          className={`h-full ${
                            sub.belowThreshold ? 'bg-rose-600' : 'bg-blue-600'
                          }`}
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                        <span>
                          Attended {sub.attendedClasses} of {sub.totalClasses}
                        </span>
                        <span>Missed: {sub.missedClasses}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 2. MY PROFILE (READ-ONLY) */}
          {activeTab === 'profile' && profileData && (
            <div className="space-y-6 max-w-4xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    My Academic & Parent Profile
                  </h1>
                  <p className="text-sm text-slate-600">
                    View your official university profile and biometric registration status.
                  </p>
                </div>
                <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 border border-slate-200 bg-white px-3 py-2 rounded-lg">
                  <Lock className="w-3.5 h-3.5 text-slate-500" />
                  <span>Academic Info Managed by Faculty · Photo Editable</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
                  <div className="flex items-center gap-4">
                    <AuthImage
                      src={profileData.profile.photoUrl}
                      alt={profileData.profile.fullName}
                      className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
                      fallbackLabel={profileData.profile.usn.slice(-3)}
                    />
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">
                        {profileData.profile.fullName}
                      </h2>
                      <div className="text-xs font-mono-data text-blue-700 mt-0.5">
                        {profileData.profile.usn}
                      </div>
                      <div className="text-xs text-slate-600 mt-1">
                        {profileData.profile.departmentName} ·{' '}
                        {profileData.profile.semesterName} · Section{' '}
                        {profileData.profile.sectionName}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col items-start sm:items-end gap-1.5">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleProfilePhotoChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-60 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{uploadingPhoto ? 'Uploading Photo...' : 'Edit Profile Photo'}</span>
                    </button>
                    <span className="text-[11px] text-slate-500">
                      JPEG, PNG, or WebP · Biometric templates stay unchanged
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                  <div>
                    <div className="text-xs text-slate-500">Date of Birth</div>
                    <div className="font-medium text-slate-900 tabular-nums">
                      {profileData.profile.dob}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Gender</div>
                    <div className="font-medium text-slate-900">
                      {profileData.profile.gender || 'Not specified'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">University Email</div>
                    <div className="font-medium text-slate-900">
                      {profileData.profile.email}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Personal Phone</div>
                    <div className="font-medium text-slate-900 tabular-nums">
                      {profileData.profile.phone}
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <div className="text-xs text-slate-500">Residential Address</div>
                    <div className="font-medium text-slate-900">
                      {profileData.profile.address}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Biometric Consent</div>
                    <div className="font-medium text-slate-900">
                      {profileData.profile.biometricConsent ? 'Granted' : 'Pending'} ·{' '}
                      {profileData.profile.faceRegistrationStatus}
                    </div>
                  </div>
                </div>

                {profileData.parents && (
                  <div className="border-t border-slate-200 pt-5">
                    <h3 className="text-sm font-semibold text-slate-900 mb-3">
                      Parent & Guardian Contact Details
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                      <div>
                        <div className="text-xs text-slate-500">Father&apos;s Name</div>
                        <div className="font-medium text-slate-900">
                          {profileData.parents.fatherName}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Father&apos;s Phone</div>
                        <div className="font-medium text-slate-900 tabular-nums">
                          {profileData.parents.fatherPhone}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Emergency Contact</div>
                        <div className="font-medium text-slate-900 tabular-nums">
                          {profileData.parents.emergencyContact}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Mother&apos;s Name</div>
                        <div className="font-medium text-slate-900">
                          {profileData.parents.motherName}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Mother&apos;s Phone</div>
                        <div className="font-medium text-slate-900 tabular-nums">
                          {profileData.parents.motherPhone}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">Guardian Email</div>
                        <div className="font-medium text-slate-900">
                          {profileData.parents.guardianEmail || '-'}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 3. MY ATTENDANCE */}
          {activeTab === 'attendance' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    My Attendance Records
                  </h1>
                  <p className="text-sm text-slate-600">
                    Inspect session-level attendance, view classroom photographs, or submit correction appeals.
                  </p>
                </div>
                <select
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="ALL">All Enrolled Subjects</option>
                  {dashboard?.subjectCards.map((s) => (
                    <option key={s.subjectId} value={s.subjectId}>
                      {s.subjectCode} — {s.subjectName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Date & Time</th>
                        <th className="py-3 px-4">Subject</th>
                        <th className="py-3 px-4">Teacher</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Evidence & Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredRecords.map((rec) => (
                        <tr key={rec.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 tabular-nums">
                            <div className="font-medium text-slate-900">{rec.sessionDate}</div>
                            <div className="text-xs text-slate-500">
                              {rec.sessionTime} · {rec.sessionType}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <div className="font-mono-data font-semibold text-blue-700">
                              {rec.subjectCode}
                            </div>
                            <div className="text-slate-700">{rec.subjectName}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700">
                            {rec.teacherName}
                          </td>
                          <td className="py-3 px-4">
                            <StatusText status={rec.status} />
                          </td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setInspectPhotoUrl(rec.sessionPhotoUrl)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Class Photo</span>
                            </button>
                            {(rec.status === 'ABSENT' ||
                              rec.status === 'NEEDS_VERIFICATION') &&
                              !rec.hasActiveCorrection && (
                                <button
                                  type="button"
                                  onClick={() => startCorrectionForRecord(rec)}
                                  className="px-2.5 py-1 text-xs font-semibold bg-purple-600 text-white rounded-md hover:bg-purple-700 cursor-pointer"
                                >
                                  Request Correction
                                </button>
                              )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 4. INTERACTIVE MONTHLY ATTENDANCE CALENDAR */}
          {activeTab === 'calendar' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    Interactive Attendance Calendar
                  </h1>
                  <p className="text-sm text-slate-600">
                    Click any date to inspect subjects conducted, session details, and the original teacher-uploaded classroom photograph.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={subjectFilter}
                    onChange={(e) => setSubjectFilter(e.target.value)}
                    className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="ALL">All Subjects</option>
                    {dashboard?.subjectCards.map((s) => (
                      <option key={s.subjectId} value={s.subjectId}>
                        {s.subjectCode}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    aria-label="Previous month"
                    className="p-2 border border-slate-300 rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="font-mono-data text-sm font-semibold px-2 tabular-nums">
                    {calendarMonth}
                  </span>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    aria-label="Next month"
                    className="p-2 border border-slate-300 rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Legend (color + explicit icon + text) */}
              <div className="flex flex-wrap items-center gap-5 text-xs text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Present</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <XCircle className="w-3.5 h-3.5 text-rose-600" />
                  <span>Absent</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                  <span>Pending Correction</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
                  <span>Excused</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-500">
                  <span>No Class (Gray)</span>
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Calendar Grid */}
                <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="grid grid-cols-7 gap-2 text-center text-xs font-semibold text-slate-500 mb-2">
                    {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                      <div key={d} className="py-1">
                        {d}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-2">
                    {calendarCells.map((cell, idx) => {
                      if (!cell.dateStr) {
                        return <div key={`empty-${idx}`} className="h-16 rounded-lg" />;
                      }
                      const dayRecs = filteredRecords.filter(
                        (r) => r.sessionDate === cell.dateStr
                      );
                      const isSelected = selectedDate === cell.dateStr;

                      let tone = 'bg-slate-50 border-slate-200 text-slate-500';
                      let iconEl: React.ReactNode = null;
                      if (dayRecs.length > 0) {
                        const statuses = new Set(dayRecs.map((r) => r.status));
                        if (statuses.has('PENDING_CORRECTION')) {
                          tone = 'bg-amber-50 border-amber-300 text-amber-900';
                          iconEl = <Clock className="w-3.5 h-3.5 text-amber-600" />;
                        } else if (statuses.has('ABSENT')) {
                          tone = 'bg-rose-50 border-rose-300 text-rose-900';
                          iconEl = <XCircle className="w-3.5 h-3.5 text-rose-600" />;
                        } else if (statuses.has('EXCUSED')) {
                          tone = 'bg-blue-50 border-blue-300 text-blue-900';
                          iconEl = <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />;
                        } else {
                          tone = 'bg-emerald-50 border-emerald-300 text-emerald-900';
                          iconEl = <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />;
                        }
                      }

                      return (
                        <button
                          key={cell.dateStr}
                          type="button"
                          onClick={() => setSelectedDate(cell.dateStr)}
                          className={`h-16 rounded-lg border p-2 flex flex-col justify-between text-left transition-all cursor-pointer ${tone} ${
                            isSelected ? 'ring-2 ring-blue-600' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className="font-mono-data text-xs font-semibold">
                              {cell.dayNum}
                            </span>
                            {iconEl}
                          </div>
                          {dayRecs.length > 0 && (
                            <div className="text-[10px] font-medium truncate">
                              {dayRecs.length} {dayRecs.length === 1 ? 'class' : 'classes'}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Date Detail Drawer */}
                <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                  <div className="border-b border-slate-200 pb-3">
                    <h2 className="text-base font-semibold text-slate-900">
                      Session Details · {selectedDate || 'Select a date'}
                    </h2>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {selectedDateRecords.length} conducted session(s) on this date
                    </div>
                  </div>

                  {selectedDateRecords.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500">
                      No classes recorded for this date.
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {selectedDateRecords.map((rec) => (
                        <div
                          key={rec.id}
                          className="rounded-lg border border-slate-200 p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-mono-data text-xs font-semibold text-blue-700">
                                {rec.subjectCode} · {rec.sessionTime}
                              </div>
                              <div className="text-sm font-semibold text-slate-900">
                                {rec.subjectName}
                              </div>
                              <div className="text-xs text-slate-600 mt-0.5">
                                Instructor: {rec.teacherName} · {rec.sessionCode}
                              </div>
                            </div>
                            <StatusText status={rec.status} />
                          </div>

                          <div>
                            <div className="text-[11px] font-medium text-slate-500 mb-1.5">
                              Original Classroom Photograph
                            </div>
                            <AuthImage
                              src={rec.sessionPhotoUrl}
                              alt={`Classroom photograph for ${rec.subjectCode}`}
                              className="w-full h-40 object-cover rounded-lg border border-slate-200"
                              fallbackLabel="Classroom photo"
                            />
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setInspectPhotoUrl(rec.sessionPhotoUrl)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Enlarge Photo</span>
                            </button>
                            {(rec.status === 'ABSENT' ||
                              rec.status === 'NEEDS_VERIFICATION') &&
                              !rec.hasActiveCorrection && (
                                <button
                                  type="button"
                                  onClick={() => startCorrectionForRecord(rec)}
                                  className="px-3 py-1.5 text-xs font-semibold bg-purple-600 text-white rounded-lg hover:bg-purple-700 cursor-pointer"
                                >
                                  Raise Correction Request
                                </button>
                              )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 5. SUBJECT-WISE ATTENDANCE */}
          {activeTab === 'subjects' && dashboard && (
            <div className="space-y-6">
              <h1 className="font-display text-2xl font-bold text-slate-900">
                Subject-Wise Attendance Summary
              </h1>
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Code</th>
                        <th className="py-3 px-4">Subject Name</th>
                        <th className="py-3 px-4 text-right">Conducted</th>
                        <th className="py-3 px-4 text-right">Attended</th>
                        <th className="py-3 px-4 text-right">Missed</th>
                        <th className="py-3 px-4 text-right">Percentage</th>
                        <th className="py-3 px-4">Standing</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {dashboard.subjectCards.map((sub) => (
                        <tr key={sub.subjectId}>
                          <td className="py-3 px-4 font-mono-data text-xs font-semibold text-blue-700">
                            {sub.subjectCode}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">
                            {sub.subjectName}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-data">
                            {sub.totalClasses}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-data text-emerald-700">
                            {sub.attendedClasses}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-data text-rose-700">
                            {sub.missedClasses}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-data font-semibold">
                            {sub.percentage}%
                          </td>
                          <td className="py-3 px-4">
                            {sub.belowThreshold ? (
                              <span className="text-xs font-semibold text-rose-700">
                                Below {sub.requiredThreshold}%
                              </span>
                            ) : (
                              <span className="text-xs font-semibold text-emerald-700">
                                Meets {sub.requiredThreshold}%
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 6. CORRECTION REQUESTS */}
          {activeTab === 'corrections' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Attendance Correction Requests
                </h1>
                <p className="text-sm text-slate-600">
                  Submit an appeal for an attendance record. Requests are automatically routed to the assigned subject teacher.
                </p>
              </div>

              <form
                onSubmit={handleSubmitCorrection}
                className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 max-w-3xl"
              >
                <h2 className="text-base font-semibold text-slate-900">
                  Submit New Correction Request
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Attendance Session (Subject & Date)
                    </label>
                    <select
                      required
                      value={corrRecordId}
                      onChange={(e) => setCorrRecordId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Select eligible absent/uncertain record</option>
                      {eligibleCorrectionRecords.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.sessionDate} · {r.subjectCode} ({r.status}) — {r.teacherName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Requested Status
                    </label>
                    <select
                      value={corrRequestedStatus}
                      onChange={(e) =>
                        setCorrRequestedStatus(e.target.value as 'PRESENT' | 'EXCUSED')
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="PRESENT">Present (Was physically in class)</option>
                      <option value="EXCUSED">Excused (Authorized OD / Medical)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Explanation / Reason
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={corrReason}
                    onChange={(e) => setCorrReason(e.target.value)}
                    placeholder="Explain clearly where you were seated or attach OD/medical proof..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Optional Supporting Document (PDF, JPEG, PNG)
                  </label>
                  <input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={(e) => setCorrDoc(e.target.files?.[0] || null)}
                    className="text-sm text-slate-700"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submittingCorr}
                  className="px-5 py-2.5 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-50"
                >
                  {submittingCorr ? 'Submitting...' : 'Submit Correction Request'}
                </button>
              </form>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 font-semibold text-sm text-slate-900">
                  Request History ({corrections.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Submitted</th>
                        <th className="py-3 px-4">Subject & Date</th>
                        <th className="py-3 px-4">Subject Teacher</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Teacher Response</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {corrections.map((c) => (
                        <tr key={c.id}>
                          <td className="py-3 px-4 text-xs text-slate-500 tabular-nums">
                            {new Date(c.createdAt).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-800">
                            {c.subjectCode} · {c.sessionDate} ({c.currentStatus} →{' '}
                            {c.requestedStatus})
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700">
                            {c.teacherName}
                          </td>
                          <td className="py-3 px-4">
                            <StatusText status={c.status} />
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">
                            {c.teacherResponse || 'Awaiting review'}
                            {c.reviewedAt && (
                              <div className="text-[11px] text-slate-400">
                                {new Date(c.reviewedAt).toLocaleDateString()}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 7. NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Notifications
                </h1>
                <button
                  type="button"
                  onClick={() => markAllNotificationsRead()}
                  className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
                >
                  Mark All Read
                </button>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                {notifications.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No notifications yet.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-4 flex items-start justify-between gap-4 ${
                        !n.isRead ? 'bg-blue-50/40' : ''
                      }`}
                    >
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{n.title}</div>
                        <div className="text-xs text-slate-600 mt-1">{n.message}</div>
                        <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                          {new Date(n.createdAt).toLocaleString()}
                        </div>
                      </div>
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => markNotificationRead(n.id)}
                          className="text-xs font-semibold text-blue-600 cursor-pointer"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* 8. DOWNLOAD REPORTS */}
          {activeTab === 'reports' && dashboard && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Personal Attendance Reports
                </h1>
                <p className="text-sm text-slate-600">
                  Export your official attendance statements and correction history as CSV or PDF.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  {
                    title: 'Personal Attendance Statement',
                    desc: 'Complete chronological record of every conducted class session.',
                    csv: () =>
                      downloadCsvReport(
                        `${dashboard.student.usn}_attendance_statement.csv`,
                        ['Date', 'Time', 'Subject Code', 'Subject', 'Teacher', 'Status'],
                        records.map((r) => [
                          r.sessionDate,
                          r.sessionTime,
                          r.subjectCode,
                          r.subjectName,
                          r.teacherName,
                          r.status,
                        ])
                      ),
                    pdf: () =>
                      downloadPdfReport({
                        filename: `${dashboard.student.usn}_attendance_statement.pdf`,
                        title: `Attendance Statement · ${dashboard.student.fullName} (${dashboard.student.usn})`,
                        subtitle: `${dashboard.student.departmentCode} · ${dashboard.student.semesterName}`,
                        headers: ['Date', 'Time', 'Code', 'Subject', 'Teacher', 'Status'],
                        rows: records.map((r) => [
                          r.sessionDate,
                          r.sessionTime,
                          r.subjectCode,
                          r.subjectName,
                          r.teacherName,
                          r.status,
                        ]),
                      }),
                  },
                  {
                    title: 'Subject-Wise Attendance Summary',
                    desc: 'Subject percentages compared against configured requirements.',
                    csv: () =>
                      downloadCsvReport(
                        `${dashboard.student.usn}_subject_attendance.csv`,
                        ['Code', 'Subject', 'Conducted', 'Attended', 'Missed', 'Percentage'],
                        dashboard.subjectCards.map((s) => [
                          s.subjectCode,
                          s.subjectName,
                          s.totalClasses,
                          s.attendedClasses,
                          s.missedClasses,
                          `${s.percentage}%`,
                        ])
                      ),
                    pdf: () =>
                      downloadPdfReport({
                        filename: `${dashboard.student.usn}_subject_attendance.pdf`,
                        title: `Subject-Wise Attendance · ${dashboard.student.usn}`,
                        subtitle: dashboard.student.fullName,
                        headers: ['Code', 'Subject', 'Conducted', 'Attended', 'Missed', '%'],
                        rows: dashboard.subjectCards.map((s) => [
                          s.subjectCode,
                          s.subjectName,
                          s.totalClasses,
                          s.attendedClasses,
                          s.missedClasses,
                          `${s.percentage}%`,
                        ]),
                      }),
                  },
                  {
                    title: 'Monthly Attendance Summary',
                    desc: 'Attendance summary grouped by calendar month.',
                    csv: () => {
                      const monthMap = new Map<string, { present: number; total: number }>();
                      records.forEach((r) => {
                        const ym = r.sessionDate.slice(0, 7);
                        const cur = monthMap.get(ym) || { present: 0, total: 0 };
                        cur.total += 1;
                        if (r.status === 'PRESENT' || r.status === 'EXCUSED') cur.present += 1;
                        monthMap.set(ym, cur);
                      });
                      downloadCsvReport(
                        `${dashboard.student.usn}_monthly_summary.csv`,
                        ['Month', 'Attended', 'Total Classes', 'Percentage'],
                        Array.from(monthMap.entries()).map(([m, v]) => [
                          m,
                          v.present,
                          v.total,
                          `${((v.present / v.total) * 100).toFixed(1)}%`,
                        ])
                      );
                    },
                    pdf: () => {
                      const monthMap = new Map<string, { present: number; total: number }>();
                      records.forEach((r) => {
                        const ym = r.sessionDate.slice(0, 7);
                        const cur = monthMap.get(ym) || { present: 0, total: 0 };
                        cur.total += 1;
                        if (r.status === 'PRESENT' || r.status === 'EXCUSED') cur.present += 1;
                        monthMap.set(ym, cur);
                      });
                      downloadPdfReport({
                        filename: `${dashboard.student.usn}_monthly_summary.pdf`,
                        title: `Monthly Attendance Summary · ${dashboard.student.usn}`,
                        subtitle: dashboard.student.fullName,
                        headers: ['Month', 'Attended', 'Total Classes', 'Percentage'],
                        rows: Array.from(monthMap.entries()).map(([m, v]) => [
                          m,
                          v.present,
                          v.total,
                          `${((v.present / v.total) * 100).toFixed(1)}%`,
                        ]),
                      });
                    },
                  },
                  {
                    title: 'Correction Request History',
                    desc: 'All submitted attendance correction appeals and outcomes.',
                    csv: () =>
                      downloadCsvReport(
                        `${dashboard.student.usn}_corrections.csv`,
                        ['Date', 'Subject', 'Requested', 'Status', 'Teacher Response'],
                        corrections.map((c) => [
                          c.sessionDate,
                          c.subjectCode,
                          c.requestedStatus,
                          c.status,
                          c.teacherResponse || '',
                        ])
                      ),
                    pdf: () =>
                      downloadPdfReport({
                        filename: `${dashboard.student.usn}_corrections.pdf`,
                        title: `Correction Request History · ${dashboard.student.usn}`,
                        subtitle: dashboard.student.fullName,
                        headers: ['Date', 'Subject', 'Requested', 'Status', 'Teacher Response'],
                        rows: corrections.map((c) => [
                          c.sessionDate,
                          c.subjectCode,
                          c.requestedStatus,
                          c.status,
                          c.teacherResponse || 'Pending',
                        ]),
                      }),
                  },
                ].map((rep) => (
                  <div
                    key={rep.title}
                    className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between space-y-4"
                  >
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">{rep.title}</h3>
                      <p className="mt-1 text-xs text-slate-600">{rep.desc}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={rep.csv}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={rep.pdf}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Classroom Photograph Modal */}
      {inspectPhotoUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Authorized Classroom Session Photograph
              </h3>
              <button
                type="button"
                onClick={() => setInspectPhotoUrl(null)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="p-6 bg-slate-50">
              <AuthImage
                src={inspectPhotoUrl}
                alt="Original classroom photograph"
                className="w-full max-h-[65vh] object-contain rounded-lg border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
