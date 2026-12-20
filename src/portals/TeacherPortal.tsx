import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  BrainCircuit,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileSpreadsheet,
  Inbox,
  LayoutDashboard,
  Link2,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Video,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import {
  AppShell,
  AuthImage,
  ConfirmDialog,
  StatusText,
  type NavItem,
} from '../components/CommonUI';
import { downloadCsvReport, downloadPdfReport } from '../utils/exportReports';

interface AssignmentItem {
  id: number;
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  sectionId: number;
  sectionName: string;
  departmentId: number;
  departmentCode: string;
  departmentName: string;
  semesterId: number;
  semesterName: string;
}

interface TeacherDashboardData {
  teacher: {
    id: number;
    employeeCode: string;
    fullName: string;
    email: string;
    phone: string;
    designation: string;
    canCaptureAttendance: boolean;
    canEditStudents: boolean;
    canApproveCorrections: boolean;
    photoEndpoint?: string | null;
  };
  stats: {
    assignedSubjectsCount: number;
    assignedClassesCount: number;
    totalEnrolledStudents: number;
    todayAttendancePercent: number | null;
    averageClassAttendance: number;
    pendingCorrectionsCount: number;
    lowAttendanceCount: number;
    configuredThreshold: number;
  };
  highestAbsences: Array<{
    studentId: number;
    usn: string;
    fullName: string;
    absentCount: number;
    attendancePercent: number;
  }>;
  lowAttendanceStudents: Array<{
    studentId: number;
    usn: string;
    fullName: string;
    absentCount: number;
    attendancePercent: number;
  }>;
  recentSessions: Array<{
    id: number;
    sessionCode: string;
    subjectCode: string;
    subjectName: string;
    sectionName: string;
    sessionDate: string;
    sessionTime: string;
    processingStatus: string;
    photoUrl: string;
  }>;
}

interface AnalyzeProposal {
  detectionId: string;
  matchedStudentId: number | null;
  matchedKnownPersonId?: number | null;
  knownPersonCode?: string | null;
  knownPersonCategory?: string | null;
  usn: string | null;
  studentName: string | null;
  confidence: number;
  proposedStatus: 'PRESENT' | 'NEEDS_VERIFICATION' | 'ABSENT';
  matchCategory: string;
  isDuplicateCandidate: boolean;
  boundingBox: { x: number; y: number; w: number; h: number };
  livenessStatus: string;
  livenessNote: string;
}

interface AnalyzeResponse {
  session: {
    id: number;
    sessionCode: string;
    sessionDate: string;
    sessionTime: string;
    photoUrl: string;
  };
  enrolledStudents: Array<{ id: number; usn: string; fullName: string }>;
  analysis: {
    engineMode: 'PYTHON_AI' | 'GEMINI_VISION' | 'ENGINE_UNAVAILABLE' | 'DEMO_INTEGRATION';
    engineBanner: string;
    livenessDisclosure: string;
    detectedFaceCount: number;
    recognizedCount: number;
    uncertainCount: number;
    unknownCount: number;
    knownPersonCount?: number;
    adaptiveMemoryStats?: {
      learnedStudentSamples: number;
      knownPersonsLoaded: number;
      correctionHintsApplied: number;
    };
    duplicateWarnings: string[];
    proposals: AnalyzeProposal[];
    absentCandidates: Array<{
      studentId: number;
      usn: string;
      studentName: string;
      proposedStatus: 'NEEDS_VERIFICATION' | 'ABSENT';
    }>;
  };
}

interface KnownPersonItem {
  id: number;
  personCode: string;
  label: string;
  category: string;
  notes: string | null;
  sampleCount: number;
  lastSeenAt: string;
  createdAt: string;
  photoUrl: string;
}

interface FeedbackHistoryItem {
  id: number;
  sessionId: number;
  detectionId: string;
  feedbackType: string;
  originalStudentName: string | null;
  originalStudentUsn: string | null;
  correctedStudentName: string | null;
  correctedStudentUsn: string | null;
  learnedPersonLabel: string | null;
  learnedPersonCode: string | null;
  notes: string | null;
  appliedToGallery: boolean;
  cropUrl: string | null;
  createdAt: string;
}

interface AiMemoryData {
  knownPersons: KnownPersonItem[];
  feedbackHistory: FeedbackHistoryItem[];
  stats: {
    learnedStudentSamples: number;
    knownPersonsCount: number;
    totalCorrectionsLearned: number;
  };
}

interface SessionItem {
  id: number;
  sessionCode: string;
  subjectCode: string;
  subjectName: string;
  sectionName: string;
  sessionDate: string;
  sessionTime: string;
  sessionType: string;
  processingStatus: string;
  recognitionEngineMode: string;
  photoUrl: string;
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  needsVerificationCount: number;
}

interface TeacherStudent {
  id: number;
  usn: string;
  fullName: string;
  dob: string;
  gender: string | null;
  email: string;
  phone: string;
  address: string;
  sectionId: number;
  departmentCode: string;
  semesterName: string;
  sectionName: string;
  biometricConsent: boolean;
  photoEndpoint: string | null;
  parents: {
    fatherName: string;
    fatherPhone: string;
    motherName: string;
    motherPhone: string;
    guardianName: string | null;
    guardianEmail: string | null;
    emergencyContact: string;
  } | null;
  faceRegistration: { status: string; sampleCount: number } | null;
  changeHistory: Array<{ id: number; action: string; reason: string | null; createdAt: string }>;
}

interface TeacherCorrection {
  id: number;
  studentName: string;
  studentUsn: string;
  subjectCode: string;
  subjectName: string;
  sessionDate: string;
  currentStatus: string;
  requestedStatus: string;
  reason: string;
  status: string;
  teacherResponse: string | null;
  sessionPhotoUrl: string | null;
  supportingDocUrl: string | null;
  supportingDocName: string | null;
  createdAt: string;
}

interface AnalyticsData {
  configuredThreshold: number;
  summary: {
    totalClassesConducted: number;
    averageClassAttendance: number;
    belowThresholdCount: number;
    approachingShortageCount: number;
  };
  absenceRanking: Array<{
    studentId: number;
    usn: string;
    fullName: string;
    sectionName: string;
    totalClasses: number;
    presentCount: number;
    absentCount: number;
    attendancePercent: number;
    belowThreshold: boolean;
    approachingShortage: boolean;
  }>;
  subjectStats: Array<{
    subjectId: number;
    subjectCode: string;
    subjectName: string;
    presentCount: number;
    absentCount: number;
    attendancePercent: number;
  }>;
  trendData: Array<{ date: string; attendancePercent: number; present: number; absent: number }>;
  distribution: Array<{ name: string; value: number }>;
}

function TimeInput12Hour({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (nextValue: string) => void;
}) {
  const [rawHour = '09', minute = '00'] = value.split(':');
  const hour24 = Number(rawHour);
  const hour12 = hour24 % 12 || 12;
  const period = hour24 >= 12 ? 'PM' : 'AM';

  function update(hour: string, minutes: string, nextPeriod: string) {
    let hour24Value = Number(hour) % 12;
    if (nextPeriod === 'PM') hour24Value += 12;
    onChange(`${String(hour24Value).padStart(2, '0')}:${minutes}`);
  }

  return (
    <div className="grid grid-cols-3 gap-1">
      <select
        aria-label={`${label} hour`}
        value={String(hour12)}
        onChange={(event) => update(event.target.value, minute, period)}
        className="min-w-0 px-1.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
      >
        {Array.from({ length: 12 }, (_, index) => String(index + 1)).map((hour) => (
          <option key={hour} value={hour}>
            {hour}
          </option>
        ))}
      </select>
      <select
        aria-label={`${label} minute`}
        value={minute}
        onChange={(event) => update(String(hour12), event.target.value, period)}
        className="min-w-0 px-1.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
      >
        {Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0')).map((minutes) => (
          <option key={minutes} value={minutes}>
            {minutes}
          </option>
        ))}
      </select>
      <select
        aria-label={`${label} AM or PM`}
        value={period}
        onChange={(event) => update(String(hour12), minute, event.target.value)}
        className="min-w-0 px-1.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
      >
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </div>
  );
}

const PIE_COLORS = ['#16a34a', '#dc2626', '#2563eb', '#d97706'];

export function TeacherPortal() {
  const {
    token,
    apiFetch,
    refreshProfile,
    notifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
  } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [editingOwnProfile, setEditingOwnProfile] = useState(false);
  const [ownProfileForm, setOwnProfileForm] = useState({
    fullName: '',
    phone: '',
    designation: '',
  });
  const [savingOwnProfile, setSavingOwnProfile] = useState(false);
  const [uploadingOwnPhoto, setUploadingOwnPhoto] = useState(false);

  const [dashboard, setDashboard] = useState<TeacherDashboardData | null>(null);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [students, setStudents] = useState<TeacherStudent[]>([]);
  const [corrections, setCorrections] = useState<TeacherCorrection[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);

  // Capture Attendance state
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>('');
  const [sessionDate, setSessionDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [sessionStartTime, setSessionStartTime] = useState('09:00');
  const [sessionEndTime, setSessionEndTime] = useState('10:00');
  const [sessionType, setSessionType] = useState('LECTURE');
  const [livenessMode, setLivenessMode] = useState<'STILL_PHOTO' | 'ACTIVE_CHALLENGE'>(
    'STILL_PHOTO'
  );
  const [livenessPrompt, setLivenessPrompt] = useState<string>(
    'Blink twice and turn head slightly left'
  );
  const [confidenceThreshold, setConfidenceThreshold] = useState('0.68');
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [challengeFile, setChallengeFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [recordingVideo, setRecordingVideo] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [quotaFallbackAvailable, setQuotaFallbackAvailable] = useState(false);
  const [analyzeResult, setAnalyzeResult] = useState<AnalyzeResponse | null>(null);
  const [selectedDetectionId, setSelectedDetectionId] = useState<string | null>(null);
  const [draftRecords, setDraftRecords] = useState<
    Record<number, 'PRESENT' | 'ABSENT' | 'NEEDS_VERIFICATION' | 'EXCUSED'>
  >({});
  const [publishing, setPublishing] = useState(false);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [rollCallActive, setRollCallActive] = useState(false);
  const [rollCallIndex, setRollCallIndex] = useState(0);
  const [rollCallSessionId, setRollCallSessionId] = useState<number | null>(null);
  const [rollCallBusy, setRollCallBusy] = useState(false);
  const [rollCallResults, setRollCallResults] = useState<
    Record<number, { status: 'PRESENT' | 'ABSENT'; confidence: number | null; note: string }>
  >({});

  // Adaptive AI Learning & Unknown-Person Memory state
  const [aiMemory, setAiMemory] = useState<AiMemoryData | null>(null);
  const [showAiMemoryPanel, setShowAiMemoryPanel] = useState(true);
  const [initialAiProposals, setInitialAiProposals] = useState<
    Record<
      string,
      {
        studentId: number | null;
        matchCategory: string;
        confidence: number;
      }
    >
  >({});
  const [initialAiDrafts, setInitialAiDrafts] = useState<
    Record<number, 'PRESENT' | 'ABSENT' | 'NEEDS_VERIFICATION' | 'EXCUSED'>
  >({});
  const [pendingTeachStudentIds, setPendingTeachStudentIds] = useState<
    Record<string, number>
  >({});
  const [learnedDetections, setLearnedDetections] = useState<Record<string, string>>({});
  const [savingLearnDetectionId, setSavingLearnDetectionId] = useState<string | null>(null);
  const [teachUnknownDetectionId, setTeachUnknownDetectionId] = useState<string | null>(
    null
  );
  const [teachUnknownForm, setTeachUnknownForm] = useState<{
    mode: 'NEW' | 'EXISTING';
    knownPersonId: string;
    label: string;
    category: string;
    notes: string;
  }>({
    mode: 'NEW',
    knownPersonId: '',
    label: '',
    category: 'VISITOR',
    notes: '',
  });
  const [editingKnownPersonId, setEditingKnownPersonId] = useState<number | null>(null);
  const [editKnownPersonForm, setEditKnownPersonForm] = useState<{
    label: string;
    category: string;
    notes: string;
    linkStudentId: string;
  }>({
    label: '',
    category: 'VISITOR',
    notes: '',
    linkStudentId: '',
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const clipTimerRef = useRef<number | null>(null);

  // Session detail modal
  const [sessionDetail, setSessionDetail] = useState<{
    session: SessionItem;
    records: Array<{
      id: number;
      usn: string;
      studentName: string;
      status: string;
      recognitionConfidence: number | null;
      livenessStatus: string;
    }>;
  } | null>(null);

  // Student Management state
  const [studentSearch, setStudentSearch] = useState('');
  const [editingStudent, setEditingStudent] = useState<TeacherStudent | null>(null);
  const [editReason, setEditReason] = useState('');
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [newStudentForm, setNewStudentForm] = useState({
    usn: '',
    fullName: '',
    email: '',
    password: '',
    phone: '',
    dob: '2005-05-01',
    address: '',
    sectionId: '',
    fatherName: '',
    fatherPhone: '',
  });
  const [photoUploadStudent, setPhotoUploadStudent] = useState<TeacherStudent | null>(null);
  const [photoType, setPhotoType] = useState<'PROFILE' | 'BIOMETRIC_SAMPLE'>('PROFILE');
  const [consentChecked, setConsentChecked] = useState(false);
  const [studentPhotoFile, setStudentPhotoFile] = useState<File | null>(null);

  // Analytics Filters
  const [analyticsFilters, setAnalyticsFilters] = useState({
    subjectId: 'ALL',
    sectionId: 'ALL',
    startDate: '',
    endDate: '',
    search: '',
    minPercent: '0',
    maxPercent: '100',
  });

  // Corrections Review
  const [reviewingCorr, setReviewingCorr] = useState<TeacherCorrection | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [inspectPhotoUrl, setInspectPhotoUrl] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    const qs = new URLSearchParams();
    Object.entries(analyticsFilters).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    const res = await apiFetch<AnalyticsData>(`/api/teacher/analytics?${qs.toString()}`);
    setAnalytics(res);
  }, [analyticsFilters, apiFetch]);

  const loadAiMemory = useCallback(async () => {
    try {
      const memRes = await apiFetch<AiMemoryData>('/api/teacher/ai-memory');
      setAiMemory(memRes);
    } catch {
      // Non-fatal if teacher permissions or memory fetch temporarily unavailable
    }
  }, [apiFetch]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, assignRes, sesRes, stuRes, corrRes, memRes] = await Promise.all([
        apiFetch<TeacherDashboardData>('/api/teacher/dashboard'),
        apiFetch<{ assignments: AssignmentItem[] }>('/api/teacher/assignments'),
        apiFetch<{ sessions: SessionItem[] }>('/api/teacher/sessions'),
        apiFetch<{ students: TeacherStudent[] }>('/api/teacher/students'),
        apiFetch<{ corrections: TeacherCorrection[] }>('/api/teacher/corrections'),
        apiFetch<AiMemoryData>('/api/teacher/ai-memory').catch(() => null),
      ]);
      setDashboard(dashRes);
      setAssignments(assignRes.assignments);
      if (assignRes.assignments.length > 0 && !selectedAssignmentId) {
        setSelectedAssignmentId(String(assignRes.assignments[0].id));
      }
      setSessions(sesRes.sessions);
      setStudents(stuRes.students);
      setCorrections(corrRes.corrections);
      if (memRes) setAiMemory(memRes);
      await loadAnalytics();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load teacher portal.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, loadAnalytics, selectedAssignmentId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const updatePreviewFromBlob = useCallback((blob: Blob) => {
    setPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) {
        URL.revokeObjectURL(prev);
      }
      return URL.createObjectURL(blob);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (clipTimerRef.current !== null) {
        window.clearTimeout(clipTimerRef.current);
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopCamera = () => {
    if (clipTimerRef.current !== null) {
      window.clearTimeout(clipTimerRef.current);
      clipTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setRecordingVideo(false);
  };

  async function startCamera() {
    setError(null);
    const challenges = [
      'Blink twice and turn head slightly left',
      'Nod slowly and look straight at the camera',
      'Blink once and turn head 15 degrees right',
    ];
    setLivenessPrompt(challenges[Math.floor(Math.random() * challenges.length)]);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 60);
    } catch {
      setError(
        'Camera permission unavailable in this browser/sandbox. You can upload an existing classroom photo or load the sample classroom image below.'
      );
    }
  }

  function snapshotVideoFrame(filename: string): Promise<File | null> {
    return new Promise((resolve) => {
      const video = videoRef.current;
      if (!video) return resolve(null);
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(null);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (!blob) return resolve(null);
          resolve(new File([blob], filename, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.92
      );
    });
  }

  async function captureCameraFrame() {
    const file = await snapshotVideoFrame(`classroom_capture_${Date.now()}.jpg`);
    if (!file) return;
    setCapturedFile(file);
    setChallengeFile(null);
    setAnalyzeResult(null);
    updatePreviewFromBlob(file);
    stopCamera();
  }

  const selectedAssignment = assignments.find(
    (a) => String(a.id) === selectedAssignmentId
  );
  const rollCallRoster = useMemo(
    () =>
      students
        .filter((student) => student.sectionId === selectedAssignment?.sectionId)
        .sort((a, b) => a.usn.localeCompare(b.usn, undefined, { numeric: true })),
    [students, selectedAssignment?.sectionId]
  );

  async function startRollCall() {
    if (!selectedAssignment || rollCallRoster.length === 0) {
      setError('Select a class with enrolled students before starting roll call.');
      return;
    }
    setRollCallResults({});
    setRollCallIndex(0);
    setRollCallSessionId(null);
    setRollCallActive(true);
    await startCamera();
  }

  async function captureRollCallStudent() {
    const target = rollCallRoster[rollCallIndex];
    if (!target || !selectedAssignment) return;
    if (!cameraActive) {
      setError('Open the camera before capturing this student.');
      return;
    }
    const frame = await snapshotVideoFrame(`rollcall_${target.usn}_${Date.now()}.jpg`);
    if (!frame) {
      setError('Could not capture a camera frame. Please try again.');
      return;
    }
    setRollCallBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const photo = await compressImageForUpload(frame, 1280, 0.86);
      const form = new FormData();
      form.append('photo', photo);
      form.append('subjectId', String(selectedAssignment.subjectId));
      form.append('sectionId', String(selectedAssignment.sectionId));
      form.append('sessionDate', sessionDate);
      form.append('sessionStartTime', sessionStartTime);
      form.append('sessionEndTime', sessionEndTime);
      form.append('sessionType', sessionType);
      form.append('livenessCheckMode', 'STILL_PHOTO');
      form.append('confidenceThreshold', confidenceThreshold);
      form.append('rollCallStudentId', String(target.id));
      if (rollCallSessionId !== null) {
        form.append('rollCallSessionId', String(rollCallSessionId));
      }
      const result = await apiFetch<AnalyzeResponse>('/api/teacher/attendance/analyze', {
        method: 'POST',
        body: form,
      });
      setRollCallSessionId(result.session.id);
      const matches = result.analysis.proposals.filter(
        (proposal) =>
          proposal.matchedStudentId === target.id &&
          proposal.matchCategory === 'RECOGNIZED' &&
          !proposal.isDuplicateCandidate &&
          proposal.proposedStatus === 'PRESENT'
      );
      if (result.analysis.detectedFaceCount === 1 && matches.length === 1) {
        setRollCallResults((current) => ({
          ...current,
          [target.id]: {
            status: 'PRESENT',
            confidence: matches[0].confidence,
            note: 'Face matched the selected student.',
          },
        }));
        setFeedback(`${target.usn} verified. Moving to the next student.`);
        setRollCallIndex((index) => index + 1);
      } else {
        setFeedback(
          `Could not confidently verify ${target.usn}. Retake the photo or mark the student absent.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Student verification failed.');
    } finally {
      setRollCallBusy(false);
    }
  }

  function markRollCallAbsent() {
    const target = rollCallRoster[rollCallIndex];
    if (!target) return;
    setRollCallResults((current) => ({
      ...current,
      [target.id]: { status: 'ABSENT', confidence: null, note: 'Not verified during roll call.' },
    }));
    setFeedback(`${target.usn} marked absent.`);
    setRollCallIndex((index) => index + 1);
  }

  async function publishRollCall() {
    if (rollCallIndex < rollCallRoster.length) {
      setError('Complete every student in the roster before publishing.');
      return;
    }
    setPublishing(true);
    setError(null);
    try {
      let activeSessionId = rollCallSessionId;
      if (activeSessionId === null) {
        const emptyRoomFrame = await snapshotVideoFrame(`rollcall_session_${Date.now()}.jpg`);
        if (!emptyRoomFrame || !selectedAssignment) {
          throw new Error('Capture at least one camera frame so the attendance session can be created.');
        }
        const form = new FormData();
        form.append('photo', emptyRoomFrame);
        form.append('subjectId', String(selectedAssignment.subjectId));
        form.append('sectionId', String(selectedAssignment.sectionId));
        form.append('sessionDate', sessionDate);
        form.append('sessionStartTime', sessionStartTime);
        form.append('sessionEndTime', sessionEndTime);
        form.append('sessionType', sessionType);
        form.append('livenessCheckMode', 'STILL_PHOTO');
        form.append('confidenceThreshold', confidenceThreshold);
        if (rollCallRoster[0]) form.append('rollCallStudentId', String(rollCallRoster[0].id));
        const created = await apiFetch<AnalyzeResponse>('/api/teacher/attendance/analyze', {
          method: 'POST',
          body: form,
        });
        activeSessionId = created.session.id;
        setRollCallSessionId(activeSessionId);
      }
      await apiFetch(`/api/teacher/attendance/publish/${activeSessionId}`, {
        method: 'POST',
        body: JSON.stringify({
          records: rollCallRoster.map((student) => {
            const result = rollCallResults[student.id];
            return {
              studentId: student.id,
              status: result?.status ?? 'ABSENT',
              recognitionConfidence: result?.confidence ?? null,
              livenessStatus: 'NOT_APPLICABLE_STILL',
              livenessNote: result?.note ?? 'Not verified during roll call.',
            };
          }),
        }),
      });
      setRollCallActive(false);
      setRollCallSessionId(null);
      setRollCallResults({});
      setRollCallIndex(0);
      stopCamera();
      setFeedback('Roll-call attendance was published for the full class roster.');
      await loadAll();
      setActiveTab('records');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish roll-call attendance.');
    } finally {
      setPublishing(false);
    }
  }

  async function recordLivenessClip() {
    if (!cameraActive || !videoRef.current) return;
    setError(null);
    setRecordingVideo(true);

    // Frame 1 (t = 0s baseline)
    const baseline = await snapshotVideoFrame(`liveness_baseline_${Date.now()}.jpg`);
    if (!baseline) {
      setRecordingVideo(false);
      setError('Unable to read baseline video frame from camera.');
      return;
    }

    clipTimerRef.current = window.setTimeout(async () => {
      clipTimerRef.current = null;
      // Frame 2 (t = 2s challenge completion)
      const finalFrame = await snapshotVideoFrame(`liveness_challenge_${Date.now()}.jpg`);
      if (!finalFrame) {
        setRecordingVideo(false);
        setError('Unable to read final liveness frame from camera.');
        return;
      }
      setChallengeFile(baseline);
      setCapturedFile(finalFrame);
      setAnalyzeResult(null);
      updatePreviewFromBlob(finalFrame);
      setLivenessMode('ACTIVE_CHALLENGE');
      stopCamera();
      setFeedback('2-frame active liveness clip captured (baseline t=0s + challenge t=2s).');
    }, 2000);
  }

  function compressImageForUpload(
    file: File,
    maxDimension = 1280,
    quality = 0.84
  ): Promise<File> {
    if (file.size <= 900 * 1024 && file.type === 'image/jpeg') {
      return Promise.resolve(file);
    }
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
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const cleanName = file.name.replace(/\.[^.]+$/, '') || 'photo';
            resolve(new File([blob], `${cleanName}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    });
  }

  async function loadSampleClassroomImage() {
    try {
      const res = await fetch('/src/assets/images/classroom_lecture_sample_1796483723369.jpg');
      const blob = await res.blob();
      const file = new File([blob], 'sample_classroom_lecture.jpg', { type: 'image/jpeg' });
      setCapturedFile(file);
      setChallengeFile(null);
      setAnalyzeResult(null);
      updatePreviewFromBlob(blob);
      setFeedback('Loaded sample university lecture hall photograph for verification test.');
    } catch {
      setError('Could not load sample classroom photograph.');
    }
  }

  async function handleAnalyzePhoto(useManualFallback = false) {
    const assignment = assignments.find((a) => String(a.id) === selectedAssignmentId);
    if (!assignment) {
      setError('Please select a valid subject and section.');
      return;
    }
    if (!capturedFile) {
      setError('Please capture or upload a classroom photograph first.');
      return;
    }

    setAnalyzing(true);
    setQuotaFallbackAvailable(false);
    setError(null);
    setFeedback(null);
    try {
      // Ensure server socket is warm before sending multipart photo upload
      await fetch('/api/health').catch(() => {});
      const fd = new FormData();
      fd.append('photo', capturedFile);
      if (livenessMode === 'ACTIVE_CHALLENGE' && challengeFile) {
        fd.append('challengePhoto', challengeFile);
      }
      fd.append('subjectId', String(assignment.subjectId));
      fd.append('sectionId', String(assignment.sectionId));
      fd.append('sessionDate', sessionDate);
      fd.append('sessionStartTime', sessionStartTime);
      fd.append('sessionEndTime', sessionEndTime);
      fd.append('sessionType', sessionType);
      fd.append('livenessCheckMode', livenessMode);
      fd.append('livenessPrompt', livenessPrompt);
      fd.append('confidenceThreshold', confidenceThreshold);
      if (useManualFallback) {
        fd.append('manualFallback', 'true');
      }

      const res = await apiFetch<AnalyzeResponse>('/api/teacher/attendance/analyze', {
        method: 'POST',
        body: fd,
      });
      if (!res || !res.analysis || !res.session) {
        throw new Error(
          'The server did not return a valid face-analysis response. Please retry.'
        );
      }
      const safeProposals = Array.isArray(res.analysis.proposals)
        ? res.analysis.proposals
        : [];
      const safeEnrolled = Array.isArray(res.enrolledStudents)
        ? res.enrolledStudents
        : [];
      const normalizedRes: AnalyzeResponse = {
        ...res,
        enrolledStudents: safeEnrolled,
        analysis: {
          ...res.analysis,
          proposals: safeProposals,
          duplicateWarnings: Array.isArray(res.analysis.duplicateWarnings)
            ? res.analysis.duplicateWarnings
            : [],
        },
      };

      setAnalyzeResult(normalizedRes);
      setSelectedDetectionId(safeProposals[0]?.detectionId ?? null);
      setLearnedDetections({});
      setPendingTeachStudentIds({});
      setTeachUnknownDetectionId(null);

      const initProps: Record<
        string,
        { studentId: number | null; matchCategory: string; confidence: number }
      > = {};
      safeProposals.forEach((p) => {
        initProps[p.detectionId] = {
          studentId: p.matchedStudentId,
          matchCategory: p.matchCategory,
          confidence: p.confidence,
        };
      });
      setInitialAiProposals(initProps);

      // Build initial draft map: duplicate matches never auto-mark PRESENT
      const draft: Record<
        number,
        'PRESENT' | 'ABSENT' | 'NEEDS_VERIFICATION' | 'EXCUSED'
      > = {};
      safeEnrolled.forEach((st) => {
        draft[st.id] = 'NEEDS_VERIFICATION';
      });
      const hitCounts = new Map<number, number>();
      safeProposals.forEach((p) => {
        if (p.matchedStudentId) {
          hitCounts.set(p.matchedStudentId, (hitCounts.get(p.matchedStudentId) ?? 0) + 1);
        }
      });
      safeProposals.forEach((p) => {
        if (!p.matchedStudentId) return;
        const hits = hitCounts.get(p.matchedStudentId) ?? 0;
        if (hits > 1 || p.isDuplicateCandidate) {
          draft[p.matchedStudentId] = 'NEEDS_VERIFICATION';
        } else {
          draft[p.matchedStudentId] = p.proposedStatus;
        }
      });
      setDraftRecords(draft);
      setInitialAiDrafts({ ...draft });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to analyze classroom image.';
      setError(message);
      if (/quota|429|exceeded|timed out|unavailable|secrets/i.test(message)) {
        setQuotaFallbackAvailable(true);
      }
    } finally {
      setAnalyzing(false);
    }
  }

  async function cropFaceRegionToJpeg(
    bbox: { x: number; y: number; w: number; h: number },
    filename: string
  ): Promise<File | null> {
    let sourceUrl: string | null = null;
    let shouldRevoke = false;
    try {
      if (capturedFile) {
        sourceUrl = URL.createObjectURL(capturedFile);
        shouldRevoke = true;
      } else if (analyzeResult?.session.photoUrl) {
        const res = await fetch(analyzeResult.session.photoUrl, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) return null;
        const blob = await res.blob();
        sourceUrl = URL.createObjectURL(blob);
        shouldRevoke = true;
      }
      if (!sourceUrl) return null;

      return await new Promise<File | null>((resolve) => {
        const img = new Image();
        img.onload = () => {
          if (shouldRevoke && sourceUrl) URL.revokeObjectURL(sourceUrl);
          const padW = bbox.w * 0.25;
          const padH = bbox.h * 0.25;
          const xPct = Math.max(0, bbox.x - padW);
          const yPct = Math.max(0, bbox.y - padH);
          const wPct = Math.min(100 - xPct, bbox.w + padW * 2);
          const hPct = Math.min(100 - yPct, bbox.h + padH * 2);

          const sx = Math.floor((xPct / 100) * img.naturalWidth);
          const sy = Math.floor((yPct / 100) * img.naturalHeight);
          const sw = Math.max(24, Math.floor((wPct / 100) * img.naturalWidth));
          const sh = Math.max(24, Math.floor((hPct / 100) * img.naturalHeight));

          const targetMax = 512;
          const targetMin = 192;
          const scale = Math.min(
            targetMax / Math.max(sw, sh),
            Math.max(1, targetMin / Math.min(sw, sh))
          );
          const dw = Math.max(64, Math.round(sw * scale));
          const dh = Math.max(64, Math.round(sh * scale));

          const canvas = document.createElement('canvas');
          canvas.width = dw;
          canvas.height = dh;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
          canvas.toBlob(
            (blob) => {
              if (!blob) return resolve(null);
              resolve(new File([blob], filename, { type: 'image/jpeg' }));
            },
            'image/jpeg',
            0.9
          );
        };
        img.onerror = () => {
          if (shouldRevoke && sourceUrl) URL.revokeObjectURL(sourceUrl);
          resolve(null);
        };
        img.src = sourceUrl!;
      });
    } catch {
      if (shouldRevoke && sourceUrl) URL.revokeObjectURL(sourceUrl);
      return null;
    }
  }

  function handleAssignProposalStudent(detectionId: string, studentIdValue: string) {
    if (!analyzeResult?.analysis) return;
    const studentId = studentIdValue ? Number(studentIdValue) : null;
    const matchedStudent = studentId
      ? analyzeResult.enrolledStudents.find((s) => s.id === studentId) ?? null
      : null;

    const updatedProposals = analyzeResult.analysis.proposals.map((p) => {
      if (p.detectionId !== detectionId) return p;
      if (!matchedStudent) {
        return {
          ...p,
          matchedStudentId: null,
          matchedKnownPersonId: null,
          knownPersonCode: null,
          knownPersonCategory: null,
          usn: null,
          studentName: 'Unrecognized Face (Unassigned)',
          matchCategory: 'UNKNOWN',
          proposedStatus: 'NEEDS_VERIFICATION' as const,
        };
      }
      return {
        ...p,
        matchedStudentId: matchedStudent.id,
        matchedKnownPersonId: null,
        knownPersonCode: null,
        knownPersonCategory: null,
        usn: matchedStudent.usn,
        studentName: matchedStudent.fullName,
        matchCategory: 'RECOGNIZED',
        proposedStatus: 'PRESENT' as const,
      };
    });

    setAnalyzeResult({
      ...analyzeResult,
      analysis: {
        ...analyzeResult.analysis,
        proposals: updatedProposals,
      },
    });

    if (matchedStudent) {
      setDraftRecords((prev) => ({
        ...prev,
        [matchedStudent.id]: 'PRESENT',
      }));
      setPendingTeachStudentIds((prev) => ({
        ...prev,
        [detectionId]: matchedStudent.id,
      }));
      setLearnedDetections((prev) => {
        const next = { ...prev };
        delete next[detectionId];
        return next;
      });
    } else {
      setPendingTeachStudentIds((prev) => {
        const next = { ...prev };
        delete next[detectionId];
        return next;
      });
    }
  }

  async function teachStudentCorrection(
    proposal: AnalyzeProposal,
    targetStudentId: number,
    silent = false
  ) {
    if (!analyzeResult) return;
    setSavingLearnDetectionId(proposal.detectionId);
    if (!silent) setError(null);
    try {
      await fetch('/api/health').catch(() => {});
      const crop = await cropFaceRegionToJpeg(
        proposal.boundingBox,
        `teach_student_${targetStudentId}_${proposal.detectionId}.jpg`
      );
      const orig = initialAiProposals[proposal.detectionId];

      const fd = new FormData();
      if (crop) fd.append('faceCrop', crop);
      fd.append('sessionId', String(analyzeResult.session.id));
      fd.append('detectionId', proposal.detectionId);
      fd.append('actionType', 'TEACH_STUDENT');
      fd.append('studentId', String(targetStudentId));
      if (orig?.studentId) fd.append('originalStudentId', String(orig.studentId));
      if (orig?.matchCategory) fd.append('originalMatchCategory', orig.matchCategory);
      if (orig?.confidence !== undefined)
        fd.append('originalConfidence', String(orig.confidence));
      fd.append('boundingBoxJson', JSON.stringify(proposal.boundingBox));

      const res = await apiFetch<{
        ok: boolean;
        feedbackType: string;
        student: { id: number; usn: string; fullName: string };
      }>('/api/teacher/attendance/learn', {
        method: 'POST',
        body: fd,
      });

      setLearnedDetections((prev) => ({
        ...prev,
        [proposal.detectionId]: `Learned (${res.student.usn})`,
      }));
      setPendingTeachStudentIds((prev) => {
        const next = { ...prev };
        delete next[proposal.detectionId];
        return next;
      });
      if (!silent) {
        setFeedback(
          `AI learned face sample for ${res.student.fullName} (${res.student.usn}). Future sessions will use this verified crop.`
        );
        await loadAiMemory();
      }
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to save student learning.');
      }
    } finally {
      setSavingLearnDetectionId(null);
    }
  }

  async function handleSaveTeachUnknown(proposal: AnalyzeProposal) {
    if (!analyzeResult) return;
    if (teachUnknownForm.mode === 'NEW' && !teachUnknownForm.label.trim()) {
      setError('Please enter a label or name for this person.');
      return;
    }
    if (teachUnknownForm.mode === 'EXISTING' && !teachUnknownForm.knownPersonId) {
      setError('Please select an existing learned person.');
      return;
    }

    setSavingLearnDetectionId(proposal.detectionId);
    setError(null);
    try {
      await fetch('/api/health').catch(() => {});
      const crop = await cropFaceRegionToJpeg(
        proposal.boundingBox,
        `teach_known_${proposal.detectionId}.jpg`
      );
      if (teachUnknownForm.mode === 'NEW' && !crop) {
        setError('Could not extract face crop from image. Try re-uploading the photo.');
        setSavingLearnDetectionId(null);
        return;
      }
      const orig = initialAiProposals[proposal.detectionId];

      const fd = new FormData();
      if (crop) fd.append('faceCrop', crop);
      fd.append('sessionId', String(analyzeResult.session.id));
      fd.append('detectionId', proposal.detectionId);
      fd.append('actionType', 'TEACH_KNOWN_PERSON');
      if (teachUnknownForm.mode === 'EXISTING') {
        fd.append('knownPersonId', teachUnknownForm.knownPersonId);
      } else {
        fd.append('label', teachUnknownForm.label.trim());
        fd.append('category', teachUnknownForm.category);
      }
      if (teachUnknownForm.notes.trim()) fd.append('notes', teachUnknownForm.notes.trim());
      if (orig?.studentId) fd.append('originalStudentId', String(orig.studentId));
      if (orig?.matchCategory) fd.append('originalMatchCategory', orig.matchCategory);
      if (orig?.confidence !== undefined)
        fd.append('originalConfidence', String(orig.confidence));
      fd.append('boundingBoxJson', JSON.stringify(proposal.boundingBox));

      const res = await apiFetch<{
        ok: boolean;
        knownPerson: KnownPersonItem;
      }>('/api/teacher/attendance/learn', {
        method: 'POST',
        body: fd,
      });

      setAnalyzeResult((prev) => {
        if (!prev?.analysis) return prev;
        return {
          ...prev,
          analysis: {
            ...prev.analysis,
            proposals: prev.analysis.proposals.map((p) =>
              p.detectionId === proposal.detectionId
                ? {
                    ...p,
                    matchedStudentId: null,
                    matchedKnownPersonId: res.knownPerson.id,
                    knownPersonCode: res.knownPerson.personCode,
                    knownPersonCategory: res.knownPerson.category,
                    usn: res.knownPerson.personCode,
                    studentName: res.knownPerson.label,
                    matchCategory: 'KNOWN_PERSON',
                    proposedStatus: 'NEEDS_VERIFICATION',
                  }
                : p
            ),
          },
        };
      });

      setLearnedDetections((prev) => ({
        ...prev,
        [proposal.detectionId]: `Remembered (${res.knownPerson.personCode})`,
      }));
      setTeachUnknownDetectionId(null);
      setTeachUnknownForm({
        mode: 'NEW',
        knownPersonId: '',
        label: '',
        category: 'VISITOR',
        notes: '',
      });
      setFeedback(
        `AI learned "${res.knownPerson.label}" (${res.knownPerson.personCode}). Future sessions will automatically identify this person.`
      );
      await loadAiMemory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to teach unknown person.');
    } finally {
      setSavingLearnDetectionId(null);
    }
  }

  async function handleMarkFalsePositive(proposal: AnalyzeProposal) {
    if (!analyzeResult) return;
    setSavingLearnDetectionId(proposal.detectionId);
    setError(null);
    try {
      const crop = await cropFaceRegionToJpeg(
        proposal.boundingBox,
        `false_positive_${proposal.detectionId}.jpg`
      );
      const orig = initialAiProposals[proposal.detectionId];

      const fd = new FormData();
      if (crop) fd.append('faceCrop', crop);
      fd.append('sessionId', String(analyzeResult.session.id));
      fd.append('detectionId', proposal.detectionId);
      fd.append('actionType', 'MARK_FALSE_POSITIVE');
      if (orig?.studentId) fd.append('originalStudentId', String(orig.studentId));
      if (orig?.matchCategory) fd.append('originalMatchCategory', orig.matchCategory);
      if (orig?.confidence !== undefined)
        fd.append('originalConfidence', String(orig.confidence));
      fd.append('boundingBoxJson', JSON.stringify(proposal.boundingBox));

      await apiFetch('/api/teacher/attendance/learn', {
        method: 'POST',
        body: fd,
      });

      setAnalyzeResult((prev) => {
        if (!prev?.analysis) return prev;
        return {
          ...prev,
          analysis: {
            ...prev.analysis,
            proposals: prev.analysis.proposals.filter(
              (p) => p.detectionId !== proposal.detectionId
            ),
          },
        };
      });
      setFeedback('Marked detection as a non-face false positive for AI training.');
      await loadAiMemory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark false positive.');
    } finally {
      setSavingLearnDetectionId(null);
    }
  }

  async function handleUpdateKnownPerson(personId: number) {
    setError(null);
    try {
      const body: Record<string, unknown> = editKnownPersonForm.linkStudentId
        ? { linkedStudentId: Number(editKnownPersonForm.linkStudentId) }
        : {
            label: editKnownPersonForm.label.trim(),
            category: editKnownPersonForm.category,
            notes: editKnownPersonForm.notes.trim(),
          };

      await apiFetch(`/api/teacher/known-persons/${personId}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setEditingKnownPersonId(null);
      setFeedback(
        editKnownPersonForm.linkStudentId
          ? 'Learned person linked & promoted to enrolled student biometric profile.'
          : 'Updated learned person details.'
      );
      await loadAiMemory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update learned person.');
    }
  }

  async function handleDeleteKnownPerson(personId: number) {
    setError(null);
    try {
      await apiFetch(`/api/teacher/known-persons/${personId}`, {
        method: 'DELETE',
      });
      setFeedback('Removed person from AI learned gallery.');
      await loadAiMemory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove learned person.');
    }
  }

  async function handlePublishSession() {
    if (!analyzeResult?.analysis || !analyzeResult?.session) return;
    setPublishing(true);
    setError(null);
    try {
      // Automatically flush any unsaved teacher face corrections so AI learns from every reassignment
      const pendingEntries = Object.entries(pendingTeachStudentIds);
      for (const [detId, targetStudentId] of pendingEntries) {
        const proposal = analyzeResult.analysis.proposals.find(
          (p) => p.detectionId === detId
        );
        if (proposal) {
          await teachStudentCorrection(proposal, targetStudentId, true);
        }
      }

      const recordsPayload = analyzeResult.enrolledStudents.map((st) => {
        const studentProposals = analyzeResult.analysis.proposals.filter(
          (p) => p.matchedStudentId === st.id
        );
        const primaryProposal = studentProposals.reduce<
          AnalyzeResponse['analysis']['proposals'][number] | undefined
        >((best, cur) => (!best || cur.confidence > best.confidence ? cur : best), undefined);
        const hasDuplicate =
          studentProposals.length > 1 ||
          studentProposals.some((p) => p.isDuplicateCandidate);

        return {
          studentId: st.id,
          status: draftRecords[st.id] || 'NEEDS_VERIFICATION',
          recognitionConfidence: primaryProposal?.confidence ?? null,
          livenessStatus: primaryProposal?.livenessStatus ?? 'NOT_APPLICABLE_STILL',
          livenessNote: primaryProposal?.livenessNote ?? 'Verified manually by teacher',
          faceBoundingBox: primaryProposal?.boundingBox ?? null,
          isDuplicateCandidate: hasDuplicate,
        };
      });

      const rosterCorrections = analyzeResult.enrolledStudents
        .map((st) => {
          const initialStatus = initialAiDrafts[st.id];
          const finalStatus = draftRecords[st.id] || 'NEEDS_VERIFICATION';
          if (!initialStatus || initialStatus === finalStatus) return null;
          return {
            studentId: st.id,
            aiProposedStatus: initialStatus,
            finalStatus,
          };
        })
        .filter(Boolean);

      await apiFetch(`/api/teacher/attendance/publish/${analyzeResult.session.id}`, {
        method: 'POST',
        body: JSON.stringify({
          records: recordsPayload,
          corrections: rosterCorrections,
        }),
      });

      setConfirmPublishOpen(false);
      setAnalyzeResult(null);
      setSelectedDetectionId(null);
      setCapturedFile(null);
      setChallengeFile(null);
      setPendingTeachStudentIds({});
      setLearnedDetections({});
      setPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return null;
      });
      setFeedback(
        'Attendance verified, published, and any teacher corrections were saved to AI Adaptive Memory.'
      );
      await loadAll();
      setActiveTab('records');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish attendance.');
    } finally {
      setPublishing(false);
    }
  }

  async function openSessionDetail(ses: SessionItem) {
    try {
      const res = await apiFetch<{
        session: SessionItem;
        records: Array<{
          id: number;
          usn: string;
          studentName: string;
          status: string;
          recognitionConfidence: number | null;
          livenessStatus: string;
        }>;
      }>(`/api/teacher/sessions/${ses.id}`);
      setSessionDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open session.');
    }
  }

  async function handleDecideCorrection(
    decision: 'APPROVED' | 'REJECTED' | 'UNDER_REVIEW'
  ) {
    if (!reviewingCorr || !decisionNote.trim()) {
      setError('Please enter a response explanation before deciding.');
      return;
    }
    try {
      await apiFetch(`/api/teacher/corrections/${reviewingCorr.id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision, response: decisionNote }),
      });
      setReviewingCorr(null);
      setDecisionNote('');
      setFeedback(`Correction request marked ${decision}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process decision.');
    }
  }

  async function handleStudentPhotoUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!photoUploadStudent || !studentPhotoFile) return;
    setError(null);
    try {
      await fetch('/api/health').catch(() => {});
      const optimizedPhoto = await compressImageForUpload(studentPhotoFile, 1024, 0.88);
      const fd = new FormData();
      fd.append('photo', optimizedPhoto);
      fd.append('photoType', photoType);
      fd.append('consentGranted', String(consentChecked));
      fd.append(
        'reason',
        photoType === 'PROFILE'
          ? 'Updated profile photo (existing biometric templates preserved)'
          : 'Biometric face re-registration sample'
      );
      const res = await apiFetch<{
        validation?: { engine: string; qualityScore: number; reason: string } | null;
      }>(`/api/teacher/students/${photoUploadStudent.id}/photo`, {
        method: 'POST',
        body: fd,
      });
      setPhotoUploadStudent(null);
      setStudentPhotoFile(null);
      setFeedback(res.validation?.reason || 'Photograph saved cleanly.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo upload failed.');
    }
  }

  const pendingCorrCount = corrections.filter(
    (c) => c.status === 'PENDING' || c.status === 'UNDER_REVIEW'
  ).length;

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'capture', label: 'Capture Attendance', icon: Camera },
    { id: 'records', label: 'Attendance Records', icon: ClipboardCheck },
    { id: 'students', label: 'Student Management', icon: Users },
    { id: 'analytics', label: 'Absence Analytics', icon: BarChart3 },
    {
      id: 'corrections',
      label: 'Correction Requests',
      icon: Inbox,
      badgeCount: pendingCorrCount,
    },
    { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: Bell,
      badgeCount: unreadCount,
    },
    { id: 'profile', label: 'My Profile', icon: UserCheck },
  ];

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        s.usn.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q)
    );
  }, [students, studentSearch]);

  return (
    <AppShell
      portalTitle="Teacher Portal"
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
          {/* 1. DASHBOARD */}
          {activeTab === 'dashboard' && dashboard && (
            <div className="space-y-8">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    Welcome, {dashboard.teacher.fullName}
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    {dashboard.teacher.designation} · {dashboard.teacher.employeeCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('capture')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 cursor-pointer whitespace-nowrap"
                >
                  <Camera className="w-4 h-4" />
                  <span>Capture Classroom Attendance</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">Assigned Classes</div>
                  <div className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
                    {dashboard.stats.assignedSubjectsCount}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {dashboard.stats.assignedClassesCount} sections ·{' '}
                    {dashboard.stats.totalEnrolledStudents} enrolled students
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Average Class Attendance
                  </div>
                  <div className="mt-2 font-display text-3xl font-bold text-blue-600 tabular-nums">
                    {dashboard.stats.averageClassAttendance}%
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Today:{' '}
                    {dashboard.stats.todayAttendancePercent !== null
                      ? `${dashboard.stats.todayAttendancePercent}%`
                      : 'No session today'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Students Below {dashboard.stats.configuredThreshold}%
                  </div>
                  <div className="mt-2 font-display text-3xl font-bold text-rose-600 tabular-nums">
                    {dashboard.stats.lowAttendanceCount}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Shortage warning active
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Pending Corrections
                  </div>
                  <div className="mt-2 font-display text-3xl font-bold text-purple-700 tabular-nums">
                    {dashboard.stats.pendingCorrectionsCount}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Requires teacher verification
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Highest Absences */}
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-base font-semibold text-slate-900">
                      Students with Highest Absences
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('analytics')}
                      className="text-xs font-semibold text-blue-600 cursor-pointer"
                    >
                      Open Analytics
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {dashboard.highestAbsences.map((st) => (
                      <div
                        key={st.studentId}
                        className="px-6 py-3 flex items-center justify-between text-sm"
                      >
                        <div>
                          <div className="font-medium text-slate-900">{st.fullName}</div>
                          <div className="text-xs font-mono-data text-slate-500">
                            {st.usn}
                          </div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="text-sm font-semibold text-rose-700">
                            {st.absentCount} absences
                          </div>
                          <div className="text-xs text-slate-500">
                            {st.attendancePercent}% present
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Recent Sessions */}
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h2 className="text-base font-semibold text-slate-900">
                      Recent Attendance Sessions
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('records')}
                      className="text-xs font-semibold text-blue-600 cursor-pointer"
                    >
                      View All
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {dashboard.recentSessions.map((ses) => (
                      <div
                        key={ses.id}
                        className="px-6 py-3 flex items-center justify-between text-sm"
                      >
                        <div>
                          <div className="font-medium text-slate-900">
                            {ses.subjectCode} · Section {ses.sectionName}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {ses.sessionDate} · {ses.sessionTime} · {ses.sessionCode}
                          </div>
                        </div>
                        <StatusText status={ses.processingStatus} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. CAPTURE ATTENDANCE */}
          {activeTab === 'capture' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Classroom Attendance Capture & Multi-Face Recognition
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  Select an assigned class, capture or upload a classroom photograph, review AI matches, and publish verified attendance.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                  <div className="lg:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Assigned Subject, Department, Semester & Section
                    </label>
                    <select
                      value={selectedAssignmentId}
                      disabled={rollCallActive}
                      onChange={(e) => setSelectedAssignmentId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {assignments.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.subjectCode} — {a.subjectName} ({a.departmentCode} ·{' '}
                          {a.semesterName} · Sec {a.sectionName})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Attendance Date
                    </label>
                    <input
                      type="date"
                      value={sessionDate}
                      onChange={(e) => setSessionDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Start Time
                    </label>
                    <TimeInput12Hour
                      label="Start time"
                      value={sessionStartTime}
                      onChange={setSessionStartTime}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      End Time
                    </label>
                    <TimeInput12Hour
                      label="End time"
                      value={sessionEndTime}
                      onChange={setSessionEndTime}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Class Type
                    </label>
                    <select
                      value={sessionType}
                      onChange={(e) => setSessionType(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="LECTURE">Lecture</option>
                      <option value="LAB">Lab</option>
                      <option value="TUTORIAL">Tutorial</option>
                      <option value="SPECIAL_EXTRA">Special / Extra Class</option>
                    </select>
                  </div>
                </div>

                <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 space-y-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">Sequential Roll Call</div>
                    <p className="mt-1 text-xs text-slate-600">
                      Students appear in USN order. Capture each student individually; a clear face match marks them present, and you can retry or mark absent before moving on.
                    </p>
                  </div>
                  {!rollCallActive ? (
                    <button
                      type="button"
                      onClick={startRollCall}
                      disabled={!selectedAssignment || rollCallRoster.length === 0}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      <Users className="h-4 w-4" /> Start Roll Call ({rollCallRoster.length} students)
                    </button>
                  ) : rollCallIndex < rollCallRoster.length ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
                      <div>
                        <div className="text-xs text-slate-500">
                          Student {rollCallIndex + 1} of {rollCallRoster.length}
                        </div>
                        <div className="font-display text-lg font-bold text-slate-900">
                          {rollCallRoster[rollCallIndex].usn} · {rollCallRoster[rollCallIndex].fullName}
                        </div>
                        {rollCallRoster[rollCallIndex].faceRegistration?.status !== 'ENROLLED' && (
                          <div className="mt-1 text-xs text-amber-700">
                            No enrolled face template found; recognition may need teacher review.
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {!cameraActive && (
                          <button
                            type="button"
                            onClick={startCamera}
                            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Camera className="mr-2 inline h-4 w-4" /> Open Camera
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!cameraActive || rollCallBusy}
                          onClick={captureRollCallStudent}
                          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <Camera className="h-4 w-4" />
                          {rollCallBusy ? 'Verifying…' : 'Capture & Verify'}
                        </button>
                        <button
                          type="button"
                          disabled={rollCallBusy}
                          onClick={markRollCallAbsent}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          Mark Absent & Next
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                      <div className="text-sm font-semibold text-emerald-900">
                        Roll call complete · {Object.values(rollCallResults).filter((r) => r.status === 'PRESENT').length} present ·{' '}
                        {Object.values(rollCallResults).filter((r) => r.status === 'ABSENT').length} absent
                      </div>
                      <button
                        type="button"
                        disabled={publishing || rollCallSessionId === null}
                        onClick={publishRollCall}
                        className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {publishing ? 'Publishing…' : 'Publish Full Roster'}
                      </button>
                    </div>
                  )}
                  {rollCallActive && (
                    <button
                      type="button"
                      disabled={rollCallBusy || publishing}
                      onClick={() => {
                        setRollCallActive(false);
                        setRollCallSessionId(null);
                        setRollCallResults({});
                        setRollCallIndex(0);
                        stopCamera();
                      }}
                      className="text-xs font-medium text-slate-600 underline disabled:opacity-50"
                    >
                      Cancel roll call
                    </button>
                  )}
                </div>

                {/* Liveness & Threshold Controls */}
                {!rollCallActive && <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Verification Mode
                    </label>
                    <select
                      value={livenessMode}
                      onChange={(e) =>
                        setLivenessMode(
                          e.target.value as 'STILL_PHOTO' | 'ACTIVE_CHALLENGE'
                        )
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="STILL_PHOTO">
                        Classroom Group Still Photo (Face Matching Only)
                      </option>
                      <option value="ACTIVE_CHALLENGE">
                        Individual Active Liveness Check (Blink + Head Turn)
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Similarity Confidence Threshold ({confidenceThreshold})
                    </label>
                    <input
                      type="range"
                      min="0.50"
                      max="0.90"
                      step="0.02"
                      value={confidenceThreshold}
                      onChange={(e) => setConfidenceThreshold(e.target.value)}
                      className="w-full mt-2"
                    />
                  </div>
                </div>}

                {/* Liveness / Anti-Spoofing Honest Boundary Box */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1">
                  <div className="font-semibold text-slate-900 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-purple-600" />
                    <span>Anti-Spoofing & Liveness Boundary</span>
                  </div>
                  <p>
                    A single still photograph cannot establish physical liveness for every student
                    or prevent photo/video replay attacks by itself. Group-photo recognition
                    proposes matches only; uncertain faces remain{' '}
                    <strong>Needs Verification</strong> until confirmed by the teacher.
                    {livenessMode === 'ACTIVE_CHALLENGE' && (
                      <>
                        {' '}
                        Active challenge prompt: <strong>{livenessPrompt}</strong>
                      </>
                    )}
                  </p>
                </div>

                {/* Camera & Upload Controls */}
                {!rollCallActive && <div className="flex flex-wrap items-center gap-3">
                  {!cameraActive ? (
                    <button
                      type="button"
                      onClick={startCamera}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Open Device Camera</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={captureCameraFrame}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Capture Photo</span>
                      </button>
                      <button
                        type="button"
                        disabled={recordingVideo}
                        onClick={recordLivenessClip}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-purple-600 text-white rounded-lg hover:bg-purple-700 cursor-pointer disabled:opacity-50"
                      >
                        <Video className="w-4 h-4" />
                        <span>
                          {recordingVideo ? 'Recording 2s Clip...' : 'Record Liveness Clip (2s)'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="px-4 py-2 text-sm font-medium border border-slate-300 rounded-lg cursor-pointer"
                      >
                        Stop Camera
                      </button>
                    </>
                  )}

                  <label className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium border border-slate-300 rounded-lg bg-white hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-4 h-4 text-slate-600" />
                    <span>Upload Classroom Image</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const optimized = await compressImageForUpload(file, 1280, 0.84);
                          setCapturedFile(optimized);
                          setChallengeFile(null);
                          setAnalyzeResult(null);
                          setQuotaFallbackAvailable(false);
                          updatePreviewFromBlob(optimized);
                          stopCamera();
                        }
                      }}
                    />
                  </label>

                  <button
                    type="button"
                    onClick={loadSampleClassroomImage}
                    className="px-4 py-2 text-sm font-medium border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Use Sample Classroom Photo
                  </button>
                </div>}

                {cameraActive && (
                  <div className="rounded-xl border border-slate-200 bg-slate-900 overflow-hidden max-w-2xl">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full max-h-80 object-cover"
                    />
                  </div>
                )}

                {previewUrl && !analyzeResult && (
                  <div className="space-y-4">
                    <div className="text-xs font-semibold text-slate-700">
                      Captured Classroom Photograph Preview ({selectedAssignment?.subjectCode} ·
                      Section {selectedAssignment?.sectionName})
                      {challengeFile && ' · 2-Frame Active Liveness Pair Ready'}
                    </div>
                    <img
                      src={previewUrl}
                      alt="Classroom capture preview"
                      className="max-h-80 rounded-xl border border-slate-200 object-contain bg-slate-50"
                    />
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={analyzing}
                        onClick={() => handleAnalyzePhoto(false)}
                        className="px-5 py-2.5 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-50"
                      >
                        {analyzing
                          ? 'Uploading & Detecting Faces...'
                          : 'Upload & Run Multi-Face Detection'}
                      </button>
                      {quotaFallbackAvailable && (
                        <button
                          type="button"
                          disabled={analyzing}
                          onClick={() => handleAnalyzePhoto(true)}
                          className="px-4 py-2.5 text-sm font-semibold border border-amber-300 bg-amber-50 text-amber-900 rounded-lg hover:bg-amber-100 cursor-pointer disabled:opacity-50"
                        >
                          Continue with Manual Roster Verification
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Recognition Review Screen */}
              {analyzeResult?.analysis && analyzeResult?.session && (
                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-4">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">
                        Verification Review · {analyzeResult.session.sessionCode}
                      </h2>
                      <div className="text-xs text-slate-600 mt-0.5">
                        Detected {analyzeResult.analysis.detectedFaceCount} faces ·{' '}
                        {analyzeResult.analysis.recognizedCount} matched ·{' '}
                        {analyzeResult.analysis.knownPersonCount ?? 0} learned persons ·{' '}
                        {analyzeResult.analysis.uncertainCount} uncertain ·{' '}
                        {analyzeResult.analysis.unknownCount} unknown
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfirmPublishOpen(true)}
                      className="px-5 py-2.5 text-sm font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
                    >
                      Verify & Publish Attendance
                    </button>
                  </div>

                  {/* Honest Engine Banner */}
                  <div
                    className={`rounded-lg border p-4 text-xs space-y-1.5 ${
                      analyzeResult.analysis.engineMode === 'PYTHON_AI' ||
                      analyzeResult.analysis.engineMode === 'GEMINI_VISION'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                    }`}
                  >
                    <div className="font-semibold">
                      {analyzeResult.analysis.engineBanner}
                    </div>
                    <div>{analyzeResult.analysis.livenessDisclosure}</div>
                    {analyzeResult.analysis.adaptiveMemoryStats && (
                      <div className="pt-1 text-[11px] font-medium text-emerald-800 flex items-center gap-1.5">
                        <BrainCircuit className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Adaptive Memory: {analyzeResult.analysis.adaptiveMemoryStats.learnedStudentSamples}{' '}
                          teacher-corrected student crop(s) ·{' '}
                          {analyzeResult.analysis.adaptiveMemoryStats.knownPersonsLoaded}{' '}
                          learned unknown person(s) ·{' '}
                          {analyzeResult.analysis.adaptiveMemoryStats.correctionHintsApplied}{' '}
                          correction rule(s) active
                        </span>
                      </div>
                    )}
                  </div>

                  {analyzeResult.analysis.duplicateWarnings.length > 0 && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-1">
                      <div className="font-semibold">Duplicate Match Warnings</div>
                      {analyzeResult.analysis.duplicateWarnings.map((w, i) => (
                        <div key={i}>{w}</div>
                      ))}
                    </div>
                  )}

                  {/* Annotated Photo with Face Bounding Boxes */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-7 relative rounded-xl border border-slate-200 overflow-hidden bg-slate-900">
                      <AuthImage
                        src={analyzeResult.session.photoUrl}
                        alt="Analyzed classroom photograph"
                        className="w-full h-auto block"
                      />
                      {analyzeResult.analysis.proposals.map((p) => {
                        const isSelected = selectedDetectionId === p.detectionId;
                        return (
                          <button
                            type="button"
                            key={p.detectionId}
                            onClick={() => setSelectedDetectionId(p.detectionId)}
                            style={{
                              left: `${p.boundingBox.x}%`,
                              top: `${p.boundingBox.y}%`,
                              width: `${p.boundingBox.w}%`,
                              height: `${p.boundingBox.h}%`,
                            }}
                            className={`absolute border-2 rounded text-left cursor-pointer transition-all ${
                              p.matchCategory === 'RECOGNIZED'
                                ? 'border-emerald-400'
                                : p.matchCategory === 'KNOWN_PERSON'
                                ? 'border-sky-400'
                                : p.matchCategory === 'UNCERTAIN' ||
                                  p.matchCategory === 'DUPLICATE_CANDIDATE'
                                ? 'border-amber-400'
                                : 'border-rose-400'
                            } ${isSelected ? 'ring-2 ring-white bg-white/10' : ''}`}
                          >
                            <div className="bg-slate-900/85 text-white text-[10px] px-1.5 py-0.5 truncate font-medium">
                              {p.matchCategory === 'KNOWN_PERSON'
                                ? `${p.studentName} (${p.knownPersonCode ?? 'Learned'})`
                                : p.usn || p.detectionId}{' '}
                              ({Math.round(p.confidence * 100)}%)
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Detection & Roster Verification Table */}
                    <div className="lg:col-span-5 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-slate-900">
                          Detected Face Proposals ({analyzeResult.analysis.proposals.length})
                        </div>
                        <span className="text-[11px] text-slate-500">
                          Corrections teach AI automatically
                        </span>
                      </div>
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg max-h-[26rem] overflow-y-auto">
                        {analyzeResult.analysis.proposals.length === 0 ? (
                          <div className="p-4 text-xs text-slate-500">
                            No automated face detections returned for this photograph. Confirm each enrolled student manually below.
                          </div>
                        ) : (
                          analyzeResult.analysis.proposals.map((p) => {
                            const learnedStatus = learnedDetections[p.detectionId];
                            const pendingTargetId = pendingTeachStudentIds[p.detectionId];
                            const isTeachingThis =
                              teachUnknownDetectionId === p.detectionId;
                            const isBusy = savingLearnDetectionId === p.detectionId;

                            return (
                              <div
                                key={p.detectionId}
                                onClick={() => setSelectedDetectionId(p.detectionId)}
                                className={`p-3 text-xs space-y-2 cursor-pointer transition-colors ${
                                  selectedDetectionId === p.detectionId
                                    ? 'bg-blue-50/70'
                                    : 'hover:bg-slate-50'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-semibold text-slate-900 truncate">
                                      {p.studentName} {p.usn ? `(${p.usn})` : ''}
                                    </span>
                                    {learnedStatus && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold shrink-0">
                                        <Check className="w-3 h-3" />
                                        {learnedStatus}
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-mono-data text-slate-700 shrink-0">
                                    {(p.confidence * 100).toFixed(0)}% conf
                                  </span>
                                </div>

                                <div className="text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span>
                                    Category:{' '}
                                    <strong>
                                      {p.matchCategory === 'KNOWN_PERSON'
                                        ? `LEARNED ${p.knownPersonCategory ?? 'PERSON'}`
                                        : p.matchCategory}
                                    </strong>
                                  </span>
                                  <span>· Liveness: {p.livenessStatus}</span>
                                </div>
                                <div className="text-[11px] text-slate-500">{p.livenessNote}</div>

                                {analyzeResult.enrolledStudents.length > 0 && (
                                  <div className="pt-1 flex items-center gap-2">
                                    <span className="text-[11px] text-slate-500 shrink-0">
                                      Assign student:
                                    </span>
                                    <select
                                      value={p.matchedStudentId ? String(p.matchedStudentId) : ''}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={(e) =>
                                        handleAssignProposalStudent(p.detectionId, e.target.value)
                                      }
                                      className="w-full px-2 py-1 border border-slate-300 rounded bg-white text-[11px]"
                                    >
                                      <option value="">
                                        -- Unrecognized / Non-Roster --
                                      </option>
                                      {analyzeResult.enrolledStudents.map((st) => (
                                        <option key={st.id} value={String(st.id)}>
                                          {st.usn} · {st.fullName}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}

                                {/* Adaptive Learning Actions Row */}
                                <div
                                  className="pt-1 flex flex-wrap items-center gap-1.5"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {pendingTargetId && !learnedStatus && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        teachStudentCorrection(p, pendingTargetId)
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded bg-blue-600 text-white hover:bg-blue-700 cursor-pointer disabled:opacity-50"
                                    >
                                      <Sparkles className="w-3 h-3" />
                                      {isBusy ? 'Saving...' : 'Teach AI This Correction'}
                                    </button>
                                  )}

                                  {p.matchCategory === 'UNCERTAIN' &&
                                    p.matchedStudentId &&
                                    !pendingTargetId &&
                                    !learnedStatus && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          teachStudentCorrection(p, p.matchedStudentId!)
                                        }
                                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded bg-amber-600 text-white hover:bg-amber-700 cursor-pointer disabled:opacity-50"
                                      >
                                        <Check className="w-3 h-3" />
                                        Confirm & Teach AI
                                      </button>
                                    )}

                                  {!p.matchedStudentId && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => {
                                        if (isTeachingThis) {
                                          setTeachUnknownDetectionId(null);
                                        } else {
                                          setTeachUnknownDetectionId(p.detectionId);
                                          setTeachUnknownForm({
                                            mode:
                                              p.matchedKnownPersonId &&
                                              (aiMemory?.knownPersons.length ?? 0) > 0
                                                ? 'EXISTING'
                                                : 'NEW',
                                            knownPersonId: p.matchedKnownPersonId
                                              ? String(p.matchedKnownPersonId)
                                              : aiMemory?.knownPersons[0]
                                              ? String(aiMemory.knownPersons[0].id)
                                              : '',
                                            label:
                                              p.matchCategory === 'KNOWN_PERSON' && p.studentName
                                                ? p.studentName
                                                : '',
                                            category: p.knownPersonCategory || 'VISITOR',
                                            notes: '',
                                          });
                                        }
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded border border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 cursor-pointer"
                                    >
                                      <UserPlus className="w-3 h-3" />
                                      {isTeachingThis
                                        ? 'Cancel'
                                        : p.matchCategory === 'KNOWN_PERSON'
                                        ? 'Update / Add Sample'
                                        : 'Teach Unknown Person'}
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleMarkFalsePositive(p)}
                                    title="Mark as non-face false positive (poster/wall/screen reflection)"
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer ml-auto"
                                  >
                                    <XCircle className="w-3 h-3 text-rose-500" />
                                    Not a Face
                                  </button>
                                </div>

                                {/* Inline Teach Unknown Person Form */}
                                {isTeachingThis && (
                                  <div
                                    onClick={(e) => e.stopPropagation()}
                                    className="mt-2 p-2.5 rounded-lg border border-sky-200 bg-sky-50/70 space-y-2"
                                  >
                                    <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-800">
                                      <label className="inline-flex items-center gap-1 cursor-pointer">
                                        <input
                                          type="radio"
                                          checked={teachUnknownForm.mode === 'NEW'}
                                          onChange={() =>
                                            setTeachUnknownForm((prev) => ({
                                              ...prev,
                                              mode: 'NEW',
                                            }))
                                          }
                                        />
                                        New Person
                                      </label>
                                      {(aiMemory?.knownPersons.length ?? 0) > 0 && (
                                        <label className="inline-flex items-center gap-1 cursor-pointer">
                                          <input
                                            type="radio"
                                            checked={teachUnknownForm.mode === 'EXISTING'}
                                            onChange={() =>
                                              setTeachUnknownForm((prev) => ({
                                                ...prev,
                                                mode: 'EXISTING',
                                                knownPersonId:
                                                  prev.knownPersonId ||
                                                  String(aiMemory!.knownPersons[0].id),
                                              }))
                                            }
                                          />
                                          Existing Learned Person
                                        </label>
                                      )}
                                    </div>

                                    {teachUnknownForm.mode === 'NEW' ? (
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        <input
                                          type="text"
                                          placeholder="Name / Label (e.g., Guest Speaker)"
                                          value={teachUnknownForm.label}
                                          onChange={(e) =>
                                            setTeachUnknownForm((prev) => ({
                                              ...prev,
                                              label: e.target.value,
                                            }))
                                          }
                                          className="px-2 py-1 border border-slate-300 rounded bg-white text-[11px]"
                                        />
                                        <select
                                          value={teachUnknownForm.category}
                                          onChange={(e) =>
                                            setTeachUnknownForm((prev) => ({
                                              ...prev,
                                              category: e.target.value,
                                            }))
                                          }
                                          className="px-2 py-1 border border-slate-300 rounded bg-white text-[11px]"
                                        >
                                          <option value="VISITOR">Visitor</option>
                                          <option value="GUEST_LECTURER">Guest Lecturer</option>
                                          <option value="UNREGISTERED_STUDENT">
                                            Unregistered Student
                                          </option>
                                          <option value="STAFF">College Staff</option>
                                          <option value="UNKNOWN_RECURRING">
                                            Recurring Person
                                          </option>
                                        </select>
                                      </div>
                                    ) : (
                                      <select
                                        value={teachUnknownForm.knownPersonId}
                                        onChange={(e) =>
                                          setTeachUnknownForm((prev) => ({
                                            ...prev,
                                            knownPersonId: e.target.value,
                                          }))
                                        }
                                        className="w-full px-2 py-1 border border-slate-300 rounded bg-white text-[11px]"
                                      >
                                        {(aiMemory?.knownPersons ?? []).map((kp) => (
                                          <option key={kp.id} value={String(kp.id)}>
                                            {kp.personCode} · {kp.label} ({kp.category})
                                          </option>
                                        ))}
                                      </select>
                                    )}

                                    <div className="flex items-center gap-2">
                                      <input
                                        type="text"
                                        placeholder="Optional note (context / dept)"
                                        value={teachUnknownForm.notes}
                                        onChange={(e) =>
                                          setTeachUnknownForm((prev) => ({
                                            ...prev,
                                            notes: e.target.value,
                                          }))
                                        }
                                        className="flex-1 px-2 py-1 border border-slate-300 rounded bg-white text-[11px]"
                                      />
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleSaveTeachUnknown(p)}
                                        className="px-3 py-1 bg-sky-700 text-white rounded font-semibold text-[11px] hover:bg-sky-800 cursor-pointer disabled:opacity-50"
                                      >
                                        {isBusy ? 'Saving...' : 'Save & Teach AI'}
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>

                      <div className="text-sm font-semibold text-slate-900 pt-2">
                        Final Enrolled Student Roster Confirmation
                      </div>
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg max-h-72 overflow-y-auto">
                        {analyzeResult.enrolledStudents.map((st) => (
                          <div
                            key={st.id}
                            className="p-3 flex items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <div className="font-medium text-slate-900">{st.fullName}</div>
                              <div className="font-mono-data text-slate-500">{st.usn}</div>
                            </div>
                            <select
                              value={draftRecords[st.id] || 'NEEDS_VERIFICATION'}
                              onChange={(e) =>
                                setDraftRecords({
                                  ...draftRecords,
                                  [st.id]: e.target.value as
                                    | 'PRESENT'
                                    | 'ABSENT'
                                    | 'NEEDS_VERIFICATION'
                                    | 'EXCUSED',
                                })
                              }
                              className="px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-xs font-medium"
                            >
                              <option value="PRESENT">Present</option>
                              <option value="ABSENT">Absent</option>
                              <option value="NEEDS_VERIFICATION">Needs Verification</option>
                              <option value="EXCUSED">Excused</option>
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Adaptive AI Memory & Learned Unknown Persons Panel */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
                  <div className="flex items-center gap-2.5">
                    <BrainCircuit className="w-5 h-5 text-blue-600 shrink-0" />
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        AI Adaptive Memory & Learned Unknown Persons
                      </h2>
                      <p className="text-xs text-slate-600">
                        Faces corrected by teachers and recurring non-roster persons are stored here and used automatically in future recognitions.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAiMemoryPanel((v) => !v)}
                    className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
                  >
                    {showAiMemoryPanel ? 'Collapse Memory' : 'Inspect Memory'}
                  </button>
                </div>

                {showAiMemoryPanel && (
                  <div className="p-6 space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="rounded-lg border border-slate-200 p-4 bg-slate-50/60">
                        <div className="text-xs text-slate-500 font-medium">
                          Teacher-Verified Student Crops
                        </div>
                        <div className="text-2xl font-bold text-slate-900 mt-1 font-mono-data">
                          {aiMemory?.stats.learnedStudentSamples ?? 0}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 p-4 bg-slate-50/60">
                        <div className="text-xs text-slate-500 font-medium">
                          Learned Unknown Persons
                        </div>
                        <div className="text-2xl font-bold text-sky-700 mt-1 font-mono-data">
                          {aiMemory?.stats.knownPersonsCount ?? 0}
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 p-4 bg-slate-50/60">
                        <div className="text-xs text-slate-500 font-medium">
                          Corrections & Feedback Logged
                        </div>
                        <div className="text-2xl font-bold text-emerald-700 mt-1 font-mono-data">
                          {aiMemory?.stats.totalCorrectionsLearned ?? 0}
                        </div>
                      </div>
                    </div>

                    {/* Learned Unknown Persons Gallery */}
                    <div className="space-y-3">
                      <div className="text-sm font-semibold text-slate-900">
                        Remembered Non-Roster Persons ({aiMemory?.knownPersons.length ?? 0})
                      </div>
                      {!aiMemory || aiMemory.knownPersons.length === 0 ? (
                        <div className="text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg p-4">
                          No unknown persons taught yet. When an unrecognized face appears in a classroom photo, click{' '}
                          <strong>Teach Unknown Person</strong> on its detection card to remember them.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {aiMemory.knownPersons.map((kp) => {
                            const isEditing = editingKnownPersonId === kp.id;
                            return (
                              <div
                                key={kp.id}
                                className="rounded-lg border border-slate-200 p-3.5 space-y-3 bg-white"
                              >
                                <div className="flex items-start gap-3">
                                  <AuthImage
                                    src={kp.photoUrl}
                                    alt={kp.label}
                                    className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-100"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="font-semibold text-sm text-slate-900 truncate">
                                      {kp.label}
                                    </div>
                                    <div className="text-[11px] font-mono-data text-slate-500">
                                      {kp.personCode} · {kp.category.replace(/_/g, ' ')}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                      Seen {kp.sampleCount} time(s)
                                    </div>
                                  </div>
                                </div>

                                {kp.notes && !isEditing && (
                                  <div className="text-[11px] text-slate-600 bg-slate-50 rounded p-2">
                                    {kp.notes}
                                  </div>
                                )}

                                {isEditing ? (
                                  <div className="space-y-2 border-t border-slate-100 pt-2 text-xs">
                                    <input
                                      type="text"
                                      value={editKnownPersonForm.label}
                                      onChange={(e) =>
                                        setEditKnownPersonForm((prev) => ({
                                          ...prev,
                                          label: e.target.value,
                                        }))
                                      }
                                      placeholder="Label"
                                      className="w-full px-2 py-1 border border-slate-300 rounded text-xs"
                                    />
                                    <select
                                      value={editKnownPersonForm.category}
                                      onChange={(e) =>
                                        setEditKnownPersonForm((prev) => ({
                                          ...prev,
                                          category: e.target.value,
                                        }))
                                      }
                                      className="w-full px-2 py-1 border border-slate-300 rounded text-xs bg-white"
                                    >
                                      <option value="VISITOR">Visitor</option>
                                      <option value="GUEST_LECTURER">Guest Lecturer</option>
                                      <option value="UNREGISTERED_STUDENT">
                                        Unregistered Student
                                      </option>
                                      <option value="STAFF">College Staff</option>
                                      <option value="UNKNOWN_RECURRING">Recurring Person</option>
                                    </select>
                                    <select
                                      value={editKnownPersonForm.linkStudentId}
                                      onChange={(e) =>
                                        setEditKnownPersonForm((prev) => ({
                                          ...prev,
                                          linkStudentId: e.target.value,
                                        }))
                                      }
                                      className="w-full px-2 py-1 border border-slate-300 rounded text-xs bg-white"
                                    >
                                      <option value="">
                                        -- Or Promote / Link to Enrolled Student --
                                      </option>
                                      {students.map((st) => (
                                        <option key={st.id} value={String(st.id)}>
                                          {st.usn} · {st.fullName}
                                        </option>
                                      ))}
                                    </select>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => handleUpdateKnownPerson(kp.id)}
                                        className="px-2.5 py-1 bg-blue-600 text-white rounded text-[11px] font-semibold hover:bg-blue-700 cursor-pointer"
                                      >
                                        {editKnownPersonForm.linkStudentId
                                          ? 'Link to Student'
                                          : 'Save'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingKnownPersonId(null)}
                                        className="px-2.5 py-1 border border-slate-300 rounded text-[11px] text-slate-600 hover:bg-slate-50 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingKnownPersonId(kp.id);
                                        setEditKnownPersonForm({
                                          label: kp.label,
                                          category: kp.category,
                                          notes: kp.notes ?? '',
                                          linkStudentId: '',
                                        });
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-slate-300 rounded text-slate-700 hover:bg-slate-50 cursor-pointer"
                                    >
                                      <Link2 className="w-3 h-3" />
                                      Edit / Link Student
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteKnownPerson(kp.id)}
                                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-rose-200 rounded text-rose-700 hover:bg-rose-50 cursor-pointer ml-auto"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      Forget
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Recent Mistake Learning History */}
                    {aiMemory && aiMemory.feedbackHistory.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-sm font-semibold text-slate-900">
                          Recent AI Learning History ({aiMemory.feedbackHistory.length})
                        </div>
                        <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg max-h-64 overflow-y-auto">
                          {aiMemory.feedbackHistory.slice(0, 15).map((fb) => (
                            <div
                              key={fb.id}
                              className="p-3 flex items-center gap-3 text-xs hover:bg-slate-50/70"
                            >
                              {fb.cropUrl ? (
                                <AuthImage
                                  src={fb.cropUrl}
                                  alt={fb.feedbackType}
                                  className="w-10 h-10 rounded object-cover border border-slate-200 shrink-0 bg-slate-100"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded border border-slate-200 bg-slate-100 flex items-center justify-center shrink-0 text-slate-400">
                                  <BrainCircuit className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-slate-900">
                                  {fb.feedbackType.replace(/_/g, ' ')}
                                  {fb.correctedStudentName
                                    ? ` → ${fb.correctedStudentName} (${fb.correctedStudentUsn})`
                                    : fb.learnedPersonLabel
                                    ? ` → ${fb.learnedPersonLabel} (${fb.learnedPersonCode})`
                                    : ''}
                                </div>
                                <div className="text-[11px] text-slate-600 truncate">
                                  {fb.notes || 'Feedback recorded'}
                                </div>
                              </div>
                              <div className="text-[11px] text-slate-400 shrink-0 font-mono-data">
                                {new Date(fb.createdAt).toLocaleDateString()}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 3. ATTENDANCE RECORDS */}
          {activeTab === 'records' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Attendance Sessions & Stored Classroom Evidence
                </h1>
                <p className="text-sm text-slate-600">
                  Review published attendance sessions and inspect original captured classroom photographs.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Session Code</th>
                        <th className="py-3 px-4">Subject & Section</th>
                        <th className="py-3 px-4">Date & Time</th>
                        <th className="py-3 px-4">Present / Absent</th>
                        <th className="py-3 px-4">Engine Mode</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {sessions.map((ses) => (
                        <tr key={ses.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono-data text-xs font-semibold text-slate-900">
                            {ses.sessionCode}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-800">
                            {ses.subjectCode} — {ses.subjectName} · Sec {ses.sectionName}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600 tabular-nums">
                            {ses.sessionDate} · {ses.sessionTime}
                          </td>
                          <td className="py-3 px-4 font-mono-data text-xs text-slate-800">
                            {ses.presentCount} P / {ses.absentCount} A (Total {ses.totalStudents})
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">
                            {ses.recognitionEngineMode}
                          </td>
                          <td className="py-3 px-4">
                            <StatusText status={ses.processingStatus} />
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => openSessionDetail(ses)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Inspect</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 4. STUDENT MANAGEMENT (AUTHORIZED CLASSES ONLY) */}
          {activeTab === 'students' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    Authorized Class Student Profiles
                  </h1>
                  <p className="text-sm text-slate-600">
                    Edit authorized student & parent info, update profile photos, or initiate biometric re-registration.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddStudent((v) => !v)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Student</span>
                </button>
              </div>

              {assignments.length === 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  No classes or sections are assigned to your faculty account yet. Ask an Admin to assign a Subject &amp; Section in Admin Panel → Teacher Management → Assign Subject.
                </div>
              )}

              {showAddStudent && assignments.length > 0 && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch('/api/teacher/students', {
                        method: 'POST',
                        body: JSON.stringify({
                          ...newStudentForm,
                          sectionId: Number(
                            newStudentForm.sectionId || assignments[0]?.sectionId
                          ),
                        }),
                      });
                      setShowAddStudent(false);
                      setNewStudentForm({
                        usn: '',
                        fullName: '',
                        email: '',
                        password: '',
                        phone: '',
                        dob: '2005-05-01',
                        address: '',
                        sectionId: '',
                        fatherName: '',
                        fatherPhone: '',
                      });
                      setFeedback('Student added to your authorized section.');
                      await loadAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Add student failed.');
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <h3 className="text-base font-semibold text-slate-900">
                    Add Student to Assigned Section
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <input
                      required
                      placeholder="USN"
                      value={newStudentForm.usn}
                      onChange={(e) =>
                        setNewStudentForm({ ...newStudentForm, usn: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      placeholder="Full Name"
                      value={newStudentForm.fullName}
                      onChange={(e) =>
                        setNewStudentForm({ ...newStudentForm, fullName: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="email"
                      placeholder="Email"
                      value={newStudentForm.email}
                      onChange={(e) =>
                        setNewStudentForm({ ...newStudentForm, email: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      type="password"
                      minLength={8}
                      placeholder="Initial Login Password (min 8 chars)"
                      value={newStudentForm.password}
                      onChange={(e) =>
                        setNewStudentForm({ ...newStudentForm, password: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      placeholder="Phone"
                      value={newStudentForm.phone}
                      onChange={(e) =>
                        setNewStudentForm({ ...newStudentForm, phone: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <select
                      value={newStudentForm.sectionId}
                      onChange={(e) =>
                        setNewStudentForm({ ...newStudentForm, sectionId: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {Array.from(
                        new Map(assignments.map((a) => [a.sectionId, a])).values()
                      ).map((a) => (
                        <option key={a.sectionId} value={a.sectionId}>
                          {a.departmentCode} · {a.semesterName} · Section {a.sectionName}
                        </option>
                      ))}
                    </select>
                    <input
                      placeholder="Father's Name"
                      value={newStudentForm.fatherName}
                      onChange={(e) =>
                        setNewStudentForm({
                          ...newStudentForm,
                          fatherName: e.target.value,
                        })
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
                      className="px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg cursor-pointer"
                    >
                      Save Student
                    </button>
                  </div>
                </form>
              )}

              {editingStudent && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch(`/api/teacher/students/${editingStudent.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          fullName: editingStudent.fullName,
                          phone: editingStudent.phone,
                          address: editingStudent.address,
                          fatherName: editingStudent.parents?.fatherName,
                          fatherPhone: editingStudent.parents?.fatherPhone,
                          motherName: editingStudent.parents?.motherName,
                          motherPhone: editingStudent.parents?.motherPhone,
                          emergencyContact: editingStudent.parents?.emergencyContact,
                          reason: editReason,
                        }),
                      });
                      setEditingStudent(null);
                      setEditReason('');
                      setFeedback('Student & parent details updated and logged.');
                      await loadAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Update failed.');
                    }
                  }}
                  className="rounded-xl border border-blue-200 bg-white p-6 space-y-4"
                >
                  <h3 className="text-base font-semibold text-slate-900">
                    Edit Profile & Parent Contacts · {editingStudent.usn}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <input
                      required
                      value={editingStudent.fullName}
                      onChange={(e) =>
                        setEditingStudent({ ...editingStudent, fullName: e.target.value })
                      }
                      placeholder="Full Name"
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      value={editingStudent.phone}
                      onChange={(e) =>
                        setEditingStudent({ ...editingStudent, phone: e.target.value })
                      }
                      placeholder="Student Phone"
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      required
                      value={editingStudent.address}
                      onChange={(e) =>
                        setEditingStudent({ ...editingStudent, address: e.target.value })
                      }
                      placeholder="Residential Address"
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      value={editingStudent.parents?.fatherName || ''}
                      onChange={(e) =>
                        setEditingStudent({
                          ...editingStudent,
                          parents: editingStudent.parents
                            ? { ...editingStudent.parents, fatherName: e.target.value }
                            : null,
                        })
                      }
                      placeholder="Father's Name"
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      value={editingStudent.parents?.fatherPhone || ''}
                      onChange={(e) =>
                        setEditingStudent({
                          ...editingStudent,
                          parents: editingStudent.parents
                            ? { ...editingStudent.parents, fatherPhone: e.target.value }
                            : null,
                        })
                      }
                      placeholder="Father's Phone"
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      value={editingStudent.parents?.emergencyContact || ''}
                      onChange={(e) =>
                        setEditingStudent({
                          ...editingStudent,
                          parents: editingStudent.parents
                            ? {
                                ...editingStudent.parents,
                                emergencyContact: e.target.value,
                              }
                            : null,
                        })
                      }
                      placeholder="Emergency Contact"
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <input
                    required
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="Reason for modification (recorded in audit log)"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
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
                      Save & Log Change
                    </button>
                  </div>
                </form>
              )}

              {photoUploadStudent && (
                <form
                  onSubmit={handleStudentPhotoUpload}
                  className="rounded-xl border border-purple-200 bg-white p-6 space-y-4"
                >
                  <h3 className="text-base font-semibold text-slate-900">
                    Manage Photograph · {photoUploadStudent.fullName} ({photoUploadStudent.usn})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Photograph Purpose
                      </label>
                      <select
                        value={photoType}
                        onChange={(e) =>
                          setPhotoType(e.target.value as 'PROFILE' | 'BIOMETRIC_SAMPLE')
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="PROFILE">
                          Ordinary Profile Photo (Preserves existing biometric templates)
                        </option>
                        <option value="BIOMETRIC_SAMPLE">
                          Biometric Re-Registration Sample (Face Template)
                        </option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Select Image (JPEG, PNG, WebP)
                      </label>
                      <input
                        type="file"
                        required
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => setStudentPhotoFile(e.target.files?.[0] || null)}
                        className="w-full text-sm text-slate-700"
                      />
                    </div>
                  </div>
                  {photoType === 'BIOMETRIC_SAMPLE' && (
                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        required
                        checked={consentChecked}
                        onChange={(e) => setConsentChecked(e.target.checked)}
                      />
                      <span>
                        Student has provided explicit consent for facial biometric registration.
                      </span>
                    </label>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPhotoUploadStudent(null)}
                      className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-sm font-semibold bg-purple-600 text-white rounded-lg cursor-pointer"
                    >
                      Upload Photo
                    </button>
                  </div>
                </form>
              )}

              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search authorized students..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredStudents.map((st) => (
                  <div
                    key={st.id}
                    className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
                  >
                    <div className="flex items-start gap-3">
                      <AuthImage
                        src={st.photoEndpoint}
                        alt={st.fullName}
                        className="w-12 h-12 rounded-lg object-cover shrink-0"
                        fallbackLabel={st.usn.slice(-3)}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {st.fullName}
                        </div>
                        <div className="text-xs font-mono-data text-slate-500">
                          {st.usn} · {st.departmentCode} Sec {st.sectionName}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 truncate">
                          {st.phone} · Emergency: {st.parents?.emergencyContact || '-'}
                        </div>
                      </div>
                      <StatusText status={st.faceRegistration?.status || 'PENDING'} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setEditingStudent({ ...st, parents: st.parents ?? { fatherName: '', fatherPhone: '', motherName: '', motherPhone: '', guardianName: null, guardianEmail: null, emergencyContact: '' } })}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        Edit Profile & Parents
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoUploadStudent(st);
                          setPhotoType('PROFILE');
                          setStudentPhotoFile(null);
                          setConsentChecked(st.biometricConsent);
                        }}
                        className="px-3 py-1.5 text-xs font-medium border border-purple-200 text-purple-700 rounded-lg hover:bg-purple-50 cursor-pointer"
                      >
                        Photo / Re-Register Face
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5. ABSENCE ANALYTICS */}
          {activeTab === 'analytics' && analytics && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Absence Analytics & Shortage Threshold Monitoring
                </h1>
                <p className="text-sm text-slate-600">
                  Configured attendance threshold: {analytics.configuredThreshold}%. Filter by subject, section, date range, or attendance percentage.
                </p>
              </div>

              {/* Filter Bar */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <select
                  value={analyticsFilters.subjectId}
                  onChange={(e) =>
                    setAnalyticsFilters({ ...analyticsFilters, subjectId: e.target.value })
                  }
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="ALL">All Assigned Subjects</option>
                  {Array.from(new Map(assignments.map((a) => [a.subjectId, a])).values()).map(
                    (a) => (
                      <option key={a.subjectId} value={a.subjectId}>
                        {a.subjectCode} — {a.subjectName}
                      </option>
                    )
                  )}
                </select>
                <select
                  value={analyticsFilters.sectionId}
                  onChange={(e) =>
                    setAnalyticsFilters({ ...analyticsFilters, sectionId: e.target.value })
                  }
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="ALL">All Sections</option>
                  {Array.from(new Map(assignments.map((a) => [a.sectionId, a])).values()).map(
                    (a) => (
                      <option key={a.sectionId} value={a.sectionId}>
                        Section {a.sectionName}
                      </option>
                    )
                  )}
                </select>
                <input
                  type="date"
                  value={analyticsFilters.startDate}
                  onChange={(e) =>
                    setAnalyticsFilters({ ...analyticsFilters, startDate: e.target.value })
                  }
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="date"
                  value={analyticsFilters.endDate}
                  onChange={(e) =>
                    setAnalyticsFilters({ ...analyticsFilters, endDate: e.target.value })
                  }
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  placeholder="Student USN or name"
                  value={analyticsFilters.search}
                  onChange={(e) =>
                    setAnalyticsFilters({ ...analyticsFilters, search: e.target.value })
                  }
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => loadAnalytics()}
                  className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                >
                  Apply Filters
                </button>
              </div>

              {/* Charts Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-slate-900 mb-4">
                    Absence Ranking (Total Absences by Student)
                  </h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.absenceRanking.slice(0, 8)}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="fullName" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="absentCount" name="Absences" fill="#dc2626" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-slate-900 mb-4">
                    Subject-Wise Attendance Percentage
                  </h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.subjectStats}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="subjectCode" tick={{ fontSize: 11 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar
                          dataKey="attendancePercent"
                          name="Attendance %"
                          fill="#2563eb"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-slate-900 mb-4">
                    Session Attendance Trend (%)
                  </h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={analytics.trendData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Line
                          type="monotone"
                          dataKey="attendancePercent"
                          name="Attendance %"
                          stroke="#6d28d9"
                          strokeWidth={2}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-slate-900 mb-4">
                    Attendance Status Distribution
                  </h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={analytics.distribution}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={80}
                          label
                        >
                          {analytics.distribution.map((entry, idx) => (
                            <Cell
                              key={entry.name}
                              fill={PIE_COLORS[idx % PIE_COLORS.length]}
                            />
                          ))}
                        </Pie>
                        <Tooltip />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Ranked Student Table with Shortage Warnings */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 font-semibold text-sm text-slate-900">
                  Student Absence & Threshold Standing
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Student</th>
                        <th className="py-3 px-4">USN</th>
                        <th className="py-3 px-4 text-right">Conducted</th>
                        <th className="py-3 px-4 text-right">Present</th>
                        <th className="py-3 px-4 text-right">Absent</th>
                        <th className="py-3 px-4 text-right">Attendance %</th>
                        <th className="py-3 px-4">Standing</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {analytics.absenceRanking.map((st) => (
                        <tr key={st.studentId}>
                          <td className="py-3 px-4 font-medium text-slate-900">
                            {st.fullName}
                          </td>
                          <td className="py-3 px-4 font-mono-data text-xs text-slate-600">
                            {st.usn}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-data">
                            {st.totalClasses}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-data text-emerald-700">
                            {st.presentCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-data text-rose-700 font-semibold">
                            {st.absentCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-data font-semibold">
                            {st.attendancePercent}%
                          </td>
                          <td className="py-3 px-4">
                            {st.belowThreshold ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>Below {analytics.configuredThreshold}%</span>
                              </span>
                            ) : st.approachingShortage ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>Approaching Shortage</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Nominal</span>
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
                  Review student explanations, supporting documents, and original classroom photos before approving or rejecting updates.
                </p>
              </div>

              {reviewingCorr && (
                <div className="rounded-xl border border-blue-200 bg-white p-6 space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Review Correction · {reviewingCorr.studentName} (
                        {reviewingCorr.studentUsn})
                      </h3>
                      <div className="text-xs text-slate-600 mt-0.5">
                        {reviewingCorr.subjectCode} · {reviewingCorr.sessionDate} ·{' '}
                        {reviewingCorr.currentStatus} → {reviewingCorr.requestedStatus}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReviewingCorr(null)}
                      className="text-xs text-slate-500 underline cursor-pointer"
                    >
                      Close
                    </button>
                  </div>

                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-800">
                    {reviewingCorr.reason}
                  </div>

                  <div className="flex flex-wrap gap-3">
                    {reviewingCorr.sessionPhotoUrl && (
                      <button
                        type="button"
                        onClick={() => setInspectPhotoUrl(reviewingCorr.sessionPhotoUrl)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View Classroom Photograph</span>
                      </button>
                    )}
                    {reviewingCorr.supportingDocUrl && (
                      <button
                        type="button"
                        onClick={() => setInspectPhotoUrl(reviewingCorr.supportingDocUrl)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View Supporting Evidence ({reviewingCorr.supportingDocName})</span>
                      </button>
                    )}
                  </div>

                  <textarea
                    rows={3}
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder="Enter response or justification (recorded in audit log and sent to student)..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />

                  <div className="flex flex-wrap gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => handleDecideCorrection('UNDER_REVIEW')}
                      className="px-4 py-2 text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-800 rounded-lg cursor-pointer"
                    >
                      Request Additional Info
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecideCorrection('REJECTED')}
                      className="px-4 py-2 text-xs font-semibold bg-rose-600 text-white rounded-lg hover:bg-rose-700 cursor-pointer"
                    >
                      Reject Request
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDecideCorrection('APPROVED')}
                      className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 cursor-pointer"
                    >
                      Approve & Update Attendance
                    </button>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Student</th>
                        <th className="py-3 px-4">Subject & Date</th>
                        <th className="py-3 px-4">Requested Change</th>
                        <th className="py-3 px-4">Reason</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {corrections.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{c.studentName}</div>
                            <div className="text-xs font-mono-data text-slate-500">
                              {c.studentUsn}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700">
                            {c.subjectCode} · {c.sessionDate}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium text-slate-800">
                            {c.currentStatus} → {c.requestedStatus}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate">
                            {c.reason}
                          </td>
                          <td className="py-3 px-4">
                            <StatusText status={c.status} />
                          </td>
                          <td className="py-3 px-4 text-right">
                            {c.status === 'PENDING' || c.status === 'UNDER_REVIEW' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewingCorr(c);
                                  setDecisionNote('');
                                }}
                                className="px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                              >
                                Review
                              </button>
                            ) : (
                              <span className="text-xs text-slate-500">
                                {c.teacherResponse || 'Completed'}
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

          {/* 7. REPORTS */}
          {activeTab === 'reports' && analytics && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  Faculty Reports & Exports
                </h1>
                <p className="text-sm text-slate-600">
                  Download structured CSV and PDF reports generated directly from PostgreSQL attendance records.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[
                  {
                    title: 'Daily Attendance Report',
                    desc: 'Latest conducted classroom sessions and daily attendance counts.',
                    csv: () =>
                      downloadCsvReport(
                        'daily_attendance_report.csv',
                        ['Session', 'Subject', 'Section', 'Date', 'Present', 'Absent', 'Total'],
                        sessions.map((s) => [
                          s.sessionCode,
                          s.subjectCode,
                          s.sectionName,
                          s.sessionDate,
                          s.presentCount,
                          s.absentCount,
                          s.totalStudents,
                        ])
                      ),
                    pdf: () =>
                      downloadPdfReport({
                        filename: 'daily_attendance_report.pdf',
                        title: 'Daily Attendance Session Report',
                        subtitle: dashboard?.teacher.fullName || 'Faculty',
                        headers: ['Session', 'Subject', 'Sec', 'Date', 'Present', 'Absent', 'Total'],
                        rows: sessions.map((s) => [
                          s.sessionCode,
                          s.subjectCode,
                          s.sectionName,
                          s.sessionDate,
                          s.presentCount,
                          s.absentCount,
                          s.totalStudents,
                        ]),
                      }),
                  },
                  {
                    title: 'Monthly Attendance Summary',
                    desc: 'Chronological session attendance percentages across dates.',
                    csv: () =>
                      downloadCsvReport(
                        'monthly_attendance_trend.csv',
                        ['Date', 'Present', 'Absent', 'Attendance %'],
                        analytics.trendData.map((t) => [
                          t.date,
                          t.present,
                          t.absent,
                          `${t.attendancePercent}%`,
                        ])
                      ),
                    pdf: () =>
                      downloadPdfReport({
                        filename: 'monthly_attendance_trend.pdf',
                        title: 'Monthly Attendance Summary',
                        subtitle: dashboard?.teacher.fullName || 'Faculty',
                        headers: ['Date', 'Present', 'Absent', 'Attendance %'],
                        rows: analytics.trendData.map((t) => [
                          t.date,
                          t.present,
                          t.absent,
                          `${t.attendancePercent}%`,
                        ]),
                      }),
                  },
                  {
                    title: 'Subject-Wise Attendance',
                    desc: 'Aggregated presence and absence counts per assigned subject.',
                    csv: () =>
                      downloadCsvReport(
                        'subject_wise_attendance.csv',
                        ['Subject Code', 'Subject Name', 'Present', 'Absent', 'Attendance %'],
                        analytics.subjectStats.map((s) => [
                          s.subjectCode,
                          s.subjectName,
                          s.presentCount,
                          s.absentCount,
                          `${s.attendancePercent}%`,
                        ])
                      ),
                    pdf: () =>
                      downloadPdfReport({
                        filename: 'subject_wise_attendance.pdf',
                        title: 'Subject-Wise Attendance Report',
                        subtitle: dashboard?.teacher.fullName || 'Faculty',
                        headers: ['Code', 'Subject Name', 'Present', 'Absent', 'Attendance %'],
                        rows: analytics.subjectStats.map((s) => [
                          s.subjectCode,
                          s.subjectName,
                          s.presentCount,
                          s.absentCount,
                          `${s.attendancePercent}%`,
                        ]),
                      }),
                  },
                  {
                    title: 'Absence Ranking Report',
                    desc: 'Students ordered from highest absences to lowest.',
                    csv: () =>
                      downloadCsvReport(
                        'absence_ranking.csv',
                        ['USN', 'Student Name', 'Total Classes', 'Present', 'Absent', 'Attendance %'],
                        analytics.absenceRanking.map((s) => [
                          s.usn,
                          s.fullName,
                          s.totalClasses,
                          s.presentCount,
                          s.absentCount,
                          `${s.attendancePercent}%`,
                        ])
                      ),
                    pdf: () =>
                      downloadPdfReport({
                        filename: 'absence_ranking.pdf',
                        title: 'Student Absence Ranking Report',
                        subtitle: dashboard?.teacher.fullName || 'Faculty',
                        headers: ['USN', 'Name', 'Total', 'Present', 'Absent', 'Attendance %'],
                        rows: analytics.absenceRanking.map((s) => [
                          s.usn,
                          s.fullName,
                          s.totalClasses,
                          s.presentCount,
                          s.absentCount,
                          `${s.attendancePercent}%`,
                        ]),
                      }),
                  },
                  {
                    title: 'Student Shortage Report',
                    desc: `Students below the ${analytics.configuredThreshold}% configured threshold.`,
                    csv: () => {
                      const rows = analytics.absenceRanking.filter((s) => s.belowThreshold);
                      downloadCsvReport(
                        'shortage_report.csv',
                        ['USN', 'Student Name', 'Absent', 'Attendance %', 'Threshold'],
                        rows.map((s) => [
                          s.usn,
                          s.fullName,
                          s.absentCount,
                          `${s.attendancePercent}%`,
                          `${analytics.configuredThreshold}%`,
                        ])
                      );
                    },
                    pdf: () => {
                      const rows = analytics.absenceRanking.filter((s) => s.belowThreshold);
                      downloadPdfReport({
                        filename: 'shortage_report.pdf',
                        title: 'Attendance Shortage Report',
                        subtitle: `Threshold: ${analytics.configuredThreshold}%`,
                        headers: ['USN', 'Student Name', 'Absent', 'Attendance %', 'Threshold'],
                        rows: rows.map((s) => [
                          s.usn,
                          s.fullName,
                          s.absentCount,
                          `${s.attendancePercent}%`,
                          `${analytics.configuredThreshold}%`,
                        ]),
                      });
                    },
                  },
                  {
                    title: 'Correction Request History',
                    desc: 'All student correction appeals and teacher responses.',
                    csv: () =>
                      downloadCsvReport(
                        'correction_history.csv',
                        ['USN', 'Student', 'Subject', 'Date', 'Requested', 'Status', 'Response'],
                        corrections.map((c) => [
                          c.studentUsn,
                          c.studentName,
                          c.subjectCode,
                          c.sessionDate,
                          c.requestedStatus,
                          c.status,
                          c.teacherResponse || '',
                        ])
                      ),
                    pdf: () =>
                      downloadPdfReport({
                        filename: 'correction_history.pdf',
                        title: 'Correction Request History',
                        subtitle: dashboard?.teacher.fullName || 'Faculty',
                        headers: ['USN', 'Student', 'Subject', 'Date', 'Requested', 'Status'],
                        rows: corrections.map((c) => [
                          c.studentUsn,
                          c.studentName,
                          c.subjectCode,
                          c.sessionDate,
                          c.requestedStatus,
                          c.status,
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

          {/* 8. NOTIFICATIONS */}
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
                          className="text-xs font-semibold text-blue-600 cursor-pointer whitespace-nowrap"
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

          {/* 9. MY PROFILE */}
          {activeTab === 'profile' && dashboard && (
            <div className="space-y-6 max-w-3xl">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    Faculty Profile
                  </h1>
                  <p className="text-sm text-slate-600">
                    Manage your personal faculty details, photograph, and assigned courses.
                  </p>
                </div>
                {!editingOwnProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      setOwnProfileForm({
                        fullName: dashboard.teacher.fullName,
                        phone: dashboard.teacher.phone || '',
                        designation: dashboard.teacher.designation || '',
                      });
                      setEditingOwnProfile(true);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer self-start"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>Edit Profile</span>
                  </button>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center gap-5 pb-5 border-b border-slate-200">
                  <AuthImage
                    src={dashboard.teacher.photoEndpoint ?? null}
                    alt={dashboard.teacher.fullName}
                    className="w-20 h-20 rounded-xl object-cover border border-slate-200 bg-slate-50 shrink-0"
                    fallbackLabel="No photo"
                  />
                  <div className="space-y-2">
                    <div className="font-semibold text-lg text-slate-900">
                      {dashboard.teacher.fullName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {dashboard.teacher.employeeCode} · {dashboard.teacher.designation}
                    </div>
                    <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-blue-600" />
                      <span>
                        {uploadingOwnPhoto ? 'Uploading Photo...' : 'Change Profile Photo'}
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        disabled={uploadingOwnPhoto}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setUploadingOwnPhoto(true);
                          setError(null);
                          try {
                            const form = new FormData();
                            form.append('photo', file);
                            await apiFetch('/api/teacher/profile/photo', {
                              method: 'POST',
                              body: form,
                            });
                            setFeedback('Profile photograph updated.');
                            await Promise.all([refreshProfile(), loadAll()]);
                          } catch (err) {
                            setError(
                              err instanceof Error
                                ? err.message
                                : 'Failed to upload photograph.'
                            );
                          } finally {
                            setUploadingOwnPhoto(false);
                          }
                        }}
                      />
                    </label>
                  </div>
                </div>

                {editingOwnProfile ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSavingOwnProfile(true);
                      setError(null);
                      try {
                        await apiFetch('/api/teacher/profile', {
                          method: 'PATCH',
                          body: JSON.stringify(ownProfileForm),
                        });
                        setEditingOwnProfile(false);
                        setFeedback('Your faculty profile has been updated.');
                        await Promise.all([refreshProfile(), loadAll()]);
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : 'Failed to update profile.'
                        );
                      } finally {
                        setSavingOwnProfile(false);
                      }
                    }}
                    className="space-y-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Full Name
                        </label>
                        <input
                          required
                          value={ownProfileForm.fullName}
                          onChange={(e) =>
                            setOwnProfileForm({
                              ...ownProfileForm,
                              fullName: e.target.value,
                            })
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
                          value={ownProfileForm.phone}
                          onChange={(e) =>
                            setOwnProfileForm({
                              ...ownProfileForm,
                              phone: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Academic Designation
                        </label>
                        <input
                          required
                          value={ownProfileForm.designation}
                          onChange={(e) =>
                            setOwnProfileForm({
                              ...ownProfileForm,
                              designation: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">
                          Employee Code (Admin-Managed)
                        </div>
                        <div className="font-mono-data text-sm text-slate-700 mt-0.5">
                          {dashboard.teacher.employeeCode}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-500">
                          University Email (Admin-Managed)
                        </div>
                        <div className="text-sm text-slate-700 mt-0.5">
                          {dashboard.teacher.email}
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setEditingOwnProfile(false)}
                        className="px-4 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingOwnProfile}
                        className="px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer disabled:opacity-50"
                      >
                        {savingOwnProfile ? 'Saving...' : 'Save Profile Changes'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div>
                      <div className="text-xs text-slate-500">Full Name</div>
                      <div className="font-semibold text-slate-900">
                        {dashboard.teacher.fullName}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Employee Code</div>
                      <div className="font-mono-data text-slate-900">
                        {dashboard.teacher.employeeCode}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Designation</div>
                      <div className="text-slate-900">{dashboard.teacher.designation}</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Phone Number</div>
                      <div className="text-slate-900">{dashboard.teacher.phone || '-'}</div>
                    </div>
                    <div className="sm:col-span-2">
                      <div className="text-xs text-slate-500">Email</div>
                      <div className="text-slate-900">{dashboard.teacher.email}</div>
                    </div>
                  </div>
                )}

                <div className="border-t border-slate-200 pt-4">
                  <div className="text-xs font-semibold text-slate-700 mb-2">
                    Assigned Subjects & Sections
                  </div>
                  {assignments.length === 0 ? (
                    <div className="text-xs text-slate-500">
                      No subjects or class sections assigned yet.
                    </div>
                  ) : (
                    <div className="space-y-1.5 text-sm text-slate-700">
                      {assignments.map((a) => (
                        <div key={a.id}>
                          <span className="font-mono-data font-semibold text-blue-700">
                            {a.subjectCode}
                          </span>{' '}
                          · {a.subjectName} ({a.departmentCode} · {a.semesterName} · Section{' '}
                          {a.sectionName})
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Session Detail Modal */}
      {sessionDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {sessionDetail.session.sessionCode} · {sessionDetail.session.subjectCode}
                </h3>
                <div className="text-xs text-slate-500">
                  {sessionDetail.session.sessionDate} · {sessionDetail.session.sessionTime} ·
                  Section {sessionDetail.session.sectionName}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSessionDetail(null)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  Stored Classroom Photograph
                </div>
                <AuthImage
                  src={sessionDetail.session.photoUrl}
                  alt="Classroom evidence"
                  className="w-full rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  Attendance Records ({sessionDetail.records.length})
                </div>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {sessionDetail.records.map((r) => (
                    <div
                      key={r.id}
                      className="px-3 py-2.5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-medium text-slate-900">{r.studentName}</div>
                        <div className="font-mono-data text-slate-500">{r.usn}</div>
                      </div>
                      <StatusText status={r.status} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Evidence Inspection Modal */}
      {inspectPhotoUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Verification Evidence Viewer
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
                alt="Session or supporting document"
                className="w-full max-h-[65vh] object-contain rounded-lg border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmPublishOpen}
        title="Publish Verified Attendance"
        message={`Confirm and publish attendance for ${
          analyzeResult?.enrolledStudents.length ?? 0
        } enrolled students? Notifications will be sent automatically.`}
        confirmLabel="Publish Attendance"
        busy={publishing}
        onCancel={() => setConfirmPublishOpen(false)}
        onConfirm={handlePublishSession}
      />
    </AppShell>
  );
}
