import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export interface StudentReferencePhoto {
  buffer: Buffer;
  mimeType: string;
  source: 'ADAPTIVE_CROP' | 'BIOMETRIC_SAMPLE' | 'PROFILE';
}

export interface EnrolledStudentCandidate {
  studentId: number;
  usn: string;
  fullName: string;
  hasBiometricTemplate: boolean;
  embeddingVector?: number[] | null;
  referencePhotoBuffer?: Buffer | null;
  referencePhotoMimeType?: string | null;
  referencePhotos?: StudentReferencePhoto[];
}

export interface KnownPersonCandidate {
  knownPersonId: number;
  personCode: string;
  label: string;
  category: string;
  referencePhotoBuffer: Buffer;
  referencePhotoMimeType: string;
}

export interface DetectedFaceProposal {
  detectionId: string;
  matchedStudentId: number | null;
  matchedKnownPersonId: number | null;
  knownPersonCode: string | null;
  knownPersonCategory: string | null;
  usn: string | null;
  studentName: string | null;
  confidence: number;
  proposedStatus: 'PRESENT' | 'NEEDS_VERIFICATION' | 'ABSENT';
  matchCategory:
    | 'RECOGNIZED'
    | 'UNCERTAIN'
    | 'UNKNOWN'
    | 'DUPLICATE_CANDIDATE'
    | 'KNOWN_PERSON';
  isDuplicateCandidate: boolean;
  boundingBox: { x: number; y: number; w: number; h: number };
  livenessStatus: 'NOT_APPLICABLE_STILL' | 'PASSED' | 'UNCERTAIN' | 'FAILED';
  livenessNote: string;
}

export type RecognitionEngineMode =
  | 'PYTHON_AI'
  | 'GEMINI_VISION'
  | 'ENGINE_UNAVAILABLE';

export interface RecognitionPipelineResult {
  engineMode: RecognitionEngineMode;
  engineBanner: string;
  livenessDisclosure: string;
  detectedFaceCount: number;
  recognizedCount: number;
  uncertainCount: number;
  unknownCount: number;
  knownPersonCount: number;
  adaptiveMemoryStats: {
    learnedStudentSamples: number;
    knownPersonsLoaded: number;
    correctionHintsApplied: number;
  };
  duplicateWarnings: string[];
  proposals: DetectedFaceProposal[];
  absentCandidates: Array<{
    studentId: number;
    usn: string;
    studentName: string;
    proposedStatus: 'NEEDS_VERIFICATION' | 'ABSENT';
  }>;
}

export interface BiometricSampleValidationResult {
  engine: 'PYTHON_AI' | 'GEMINI_VISION' | 'BASIC_FILE_ONLY';
  valid: boolean;
  faceCount: number;
  qualityScore: number;
  vector: number[] | null;
  modelName: string;
  embeddingVersion: string;
  reason: string;
}

export class AiServiceUpstreamError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'AiServiceUpstreamError';
    this.statusCode = statusCode;
  }
}

function getConfiguredGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return key;
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function normalizeBox2dToPercent(
  box2d: [number, number, number, number]
): { x: number; y: number; w: number; h: number } | null {
  if (!Array.isArray(box2d) || box2d.length !== 4) return null;
  const [yminRaw, xminRaw, ymaxRaw, xmaxRaw] = box2d.map((n) => Number(n));
  if ([yminRaw, xminRaw, ymaxRaw, xmaxRaw].some((n) => !Number.isFinite(n))) {
    return null;
  }
  const ymin = clamp(yminRaw, 0, 1000);
  const xmin = clamp(xminRaw, 0, 1000);
  const ymax = clamp(ymaxRaw, 0, 1000);
  const xmax = clamp(xmaxRaw, 0, 1000);
  if (xmax <= xmin || ymax <= ymin) return null;

  return {
    x: Number((xmin / 10).toFixed(1)),
    y: Number((ymin / 10).toFixed(1)),
    w: Number(Math.max(1.5, (xmax - xmin) / 10).toFixed(1)),
    h: Number(Math.max(1.5, (ymax - ymin) / 10).toFixed(1)),
  };
}

function parseModelJson<T>(rawText: string | undefined): T {
  const trimmed = (rawText ?? '{}')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(trimmed || '{}') as T;
}

async function withTimeoutAndRetry<T>(
  fn: () => Promise<T>,
  timeoutMs = 15000,
  retryTransient = true
): Promise<T> {
  const runOnce = async () => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      return await Promise.race([
        fn(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Vision API request timed out after ${Math.round(timeoutMs / 1000)}s.`)),
            timeoutMs
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    return await runOnce();
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    const isRateLimit =
      msg.includes('429') ||
      msg.includes('resource_exhausted') ||
      msg.includes('quota');
    const isTransient =
      msg.includes('503') ||
      msg.includes('unavailable') ||
      msg.includes('econnreset') ||
      msg.includes('etimedout') ||
      msg.includes('fetch failed');
    if ((!isTransient && !isRateLimit) || !retryTransient) throw err;
    await new Promise((r) => setTimeout(r, isRateLimit ? 1200 : 600));
    return await runOnce();
  }
}

function isQuotaOrRateLimitError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('resource_exhausted') ||
    msg.includes('429') ||
    msg.includes('quota')
  );
}

async function generateVisionWithFallback(
  ai: GoogleGenAI,
  buildRequest: (
    model: 'gemini-3.5-flash-lite' | 'gemini-3.1-flash-lite',
    thinkingLevel: ThinkingLevel
  ) => Parameters<GoogleGenAI['models']['generateContent']>[0],
  timeoutMs = 15000
) {
  try {
    const response = await withTimeoutAndRetry(
      () =>
        ai.models.generateContent(
          buildRequest('gemini-3.5-flash-lite', ThinkingLevel.MINIMAL)
        ),
      timeoutMs,
      false
    );
    return { response, modelUsed: 'gemini-3.5-flash-lite' as const };
  } catch (err) {
    const errorText = (err instanceof Error ? err.message : String(err)).toLowerCase();
    const isUnavailable =
      errorText.includes('503') ||
      errorText.includes('unavailable') ||
      errorText.includes('timed out') ||
      errorText.includes('econnreset') ||
      errorText.includes('etimedout');
    if (!isQuotaOrRateLimitError(err) && !isUnavailable) {
      throw err;
    }
    console.warn(
      'Gemini 3.5 Flash-Lite is rate limited or unavailable; trying gemini-3.1-flash-lite.'
    );
    const response = await withTimeoutAndRetry(
      () =>
        ai.models.generateContent(
          buildRequest('gemini-3.1-flash-lite', ThinkingLevel.MINIMAL)
        ),
      timeoutMs,
      false
    );
    return { response, modelUsed: 'gemini-3.1-flash-lite' as const };
  }
}

function mapGeminiError(err: unknown): AiServiceUpstreamError {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return new AiServiceUpstreamError(
      'Face recognition service key is invalid or unauthorized. Please verify GEMINI_API_KEY in Settings > Secrets.',
      502
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new AiServiceUpstreamError(
      'Face recognition quota temporarily exceeded. Please retry shortly or upgrade the API quota in Settings > Secrets.',
      429
    );
  }
  if (lower.includes('timed out')) {
    return new AiServiceUpstreamError(
      'Face recognition request timed out. Please try a smaller classroom image or retry.',
      504
    );
  }
  return new AiServiceUpstreamError(
    `Face recognition vision request failed: ${raw}`,
    502
  );
}

export async function checkPythonAiHealth(): Promise<{
  connected: boolean;
  pythonConnected: boolean;
  geminiConfigured: boolean;
  activeEngine: RecognitionEngineMode;
  url: string | null;
  details: string;
}> {
  const serviceUrl = process.env.PYTHON_AI_SERVICE_URL?.trim() || null;
  const geminiConfigured = Boolean(getConfiguredGeminiApiKey());

  if (serviceUrl && !geminiConfigured) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2000);
      const resp = await fetch(`${serviceUrl.replace(/\/$/, '')}/health`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (resp.ok) {
        return {
          connected: true,
          pythonConnected: true,
          geminiConfigured,
          activeEngine: 'PYTHON_AI',
          url: serviceUrl,
          details: 'Python FastAPI + OpenCV/MediaPipe/InsightFace service online.',
        };
      }
    } catch {
      // Fall through to check Gemini Vision availability
    }
  }

  if (geminiConfigured) {
    return {
      connected: true,
      pythonConnected: false,
      geminiConfigured: true,
      activeEngine: 'GEMINI_VISION',
      url: serviceUrl,
      details:
        'Server-side Vision multi-face detection and biometric matching engine active.',
    };
  }

  return {
    connected: false,
    pythonConnected: false,
    geminiConfigured: false,
    activeEngine: 'ENGINE_UNAVAILABLE',
    url: serviceUrl,
    details:
      'Neither Python CV microservice nor Gemini Vision API key is configured. Automated face detection is unavailable; manual roster verification remains active.',
  };
}

export async function extractAndValidateBiometricSample(params: {
  imageBuffer: Buffer;
  mimeType: string;
  studentName: string;
}): Promise<BiometricSampleValidationResult> {
  const { imageBuffer, mimeType, studentName } = params;

  // 1. Try Python InsightFace microservice for 512-d ArcFace embedding extraction
  const serviceUrl = getConfiguredGeminiApiKey()
    ? undefined
    : process.env.PYTHON_AI_SERVICE_URL?.trim();
  if (serviceUrl) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      const resp = await fetch(
        `${serviceUrl.replace(/\/$/, '')}/api/ai/extract-embedding`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image_base64: imageBuffer.toString('base64'),
            mime_type: mimeType,
          }),
          signal: controller.signal,
        }
      );
      clearTimeout(timeout);
      if (resp.ok) {
        const data = (await resp.json()) as {
          face_count: number;
          quality_score: number;
          vector: number[] | null;
          model_name?: string;
          embedding_version?: string;
          reason?: string;
        };
        const valid =
          data.face_count === 1 &&
          Array.isArray(data.vector) &&
          data.vector.length > 0 &&
          data.quality_score >= 0.4;
        return {
          engine: 'PYTHON_AI',
          valid,
          faceCount: data.face_count ?? 0,
          qualityScore: Number((data.quality_score ?? 0).toFixed(2)),
          vector: valid ? data.vector : null,
          modelName: data.model_name || 'InsightFace-ArcFace-r100',
          embeddingVersion: data.embedding_version || 'buffalo_l',
          reason:
            data.reason ||
            (valid
              ? 'Single clear human face verified and 512-d ArcFace embedding extracted.'
              : data.face_count === 0
              ? 'No human face detected in the biometric sample.'
              : data.face_count > 1
              ? `Detected ${data.face_count} faces. Biometric enrollment requires exactly 1 student face.`
              : 'Face image quality is too low/blurry for biometric enrollment.'),
        };
      }
    } catch {
      // Fall back to Gemini Vision validation if Python service is not running
    }
  }

  // 2. Server-side Gemini Vision validation for single-face biometric sample quality
  const apiKey = getConfiguredGeminiApiKey();
  if (apiKey) {
    try {
      const ai = createGeminiClient(apiKey);
      const { response, modelUsed } = await generateVisionWithFallback(ai, (model, thinkingLevel) => ({
        model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: imageBuffer.toString('base64'),
              },
            },
            {
              text:
                `Evaluate whether this photograph is a valid biometric enrollment sample for student "${studentName}". ` +
                'Count all visible human faces, judge whether there is exactly 1 clear unobstructed frontal/near-frontal face suitable for attendance matching, and assign a qualityScore from 0.0 to 1.0.',
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel },
          systemInstruction:
            'You are a strict biometric enrollment quality gate. Never approve images with 0 faces, multiple prominent faces, heavy occlusion, or non-human subjects.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              faceCount: { type: Type.INTEGER },
              singleClearFace: { type: Type.BOOLEAN },
              qualityScore: { type: Type.NUMBER },
              reason: { type: Type.STRING },
            },
            required: ['faceCount', 'singleClearFace', 'qualityScore', 'reason'],
          },
        },
      }));

      const parsed = parseModelJson<{
        faceCount?: number;
        singleClearFace?: boolean;
        qualityScore?: number;
        reason?: string;
      }>(response.text);
      const faceCount = Math.max(0, Number(parsed.faceCount ?? 0));
      const qualityScore = clamp(Number(parsed.qualityScore ?? 0), 0, 1);
      const valid = faceCount === 1 && Boolean(parsed.singleClearFace) && qualityScore >= 0.5;
      return {
        engine: 'GEMINI_VISION',
        valid,
        faceCount,
        qualityScore: Number(qualityScore.toFixed(2)),
        vector: null,
        modelName: 'Gemini-Vision-FaceReference',
        embeddingVersion: modelUsed,
        reason:
          parsed.reason ||
          (valid
            ? 'Single clear biometric reference face verified.'
            : 'Biometric sample did not contain exactly one clear frontal face.'),
      };
    } catch (err) {
      throw mapGeminiError(err);
    }
  }

  return {
    engine: 'BASIC_FILE_ONLY',
    valid: true,
    faceCount: 1,
    qualityScore: 0.75,
    vector: null,
    modelName: 'ReferencePhoto-Stored',
    embeddingVersion: 'pending-cv-extraction',
    reason:
      'Reference photograph saved. Connect Python InsightFace or configure GEMINI_API_KEY for automated biometric verification.',
  };
}

export async function runClassroomRecognitionPipeline(params: {
  imageBuffer: Buffer;
  mimeType: string;
  imageChecksum: string;
  challengeImageBuffer?: Buffer | null;
  challengeMimeType?: string | null;
  challengeChecksum?: string | null;
  livenessPrompt?: string | null;
  confidenceThreshold: number;
  enrolledStudents: EnrolledStudentCandidate[];
  knownPersons?: KnownPersonCandidate[];
  adaptiveHints?: string[];
  livenessCheckMode: 'STILL_PHOTO' | 'ACTIVE_CHALLENGE';
}): Promise<RecognitionPipelineResult> {
  const {
    imageBuffer,
    mimeType,
    imageChecksum,
    challengeImageBuffer,
    challengeMimeType,
    challengeChecksum,
    livenessPrompt,
    confidenceThreshold,
    enrolledStudents,
    knownPersons = [],
    adaptiveHints = [],
    livenessCheckMode,
  } = params;

  const hasDistinctChallengeFrame = Boolean(
    challengeImageBuffer &&
      challengeMimeType &&
      challengeChecksum &&
      challengeChecksum !== imageChecksum
  );
  const identicalReplayDetected = Boolean(
    livenessCheckMode === 'ACTIVE_CHALLENGE' &&
      challengeImageBuffer &&
      challengeChecksum &&
      challengeChecksum === imageChecksum
  );

  let learnedStudentSamplesCount = 0;
  for (const st of enrolledStudents) {
    if (st.referencePhotos) {
      learnedStudentSamplesCount += st.referencePhotos.filter(
        (p) => p.source === 'ADAPTIVE_CROP'
      ).length;
    }
  }

  // 1. Attempt live Python FastAPI + InsightFace + MediaPipe pipeline if configured and reachable
  const serviceUrl = getConfiguredGeminiApiKey()
    ? undefined
    : process.env.PYTHON_AI_SERVICE_URL?.trim();
  if (serviceUrl) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const resp = await fetch(
        `${serviceUrl.replace(/\/$/, '')}/api/ai/detect-and-recognize`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image_base64: imageBuffer.toString('base64'),
            mime_type: mimeType,
            challenge_image_base64: challengeImageBuffer
              ? challengeImageBuffer.toString('base64')
              : null,
            challenge_mime_type: challengeMimeType || null,
            liveness_prompt: livenessPrompt || null,
            confidence_threshold: confidenceThreshold,
            liveness_mode: livenessCheckMode,
            enrolled_students: enrolledStudents.map((s) => ({
              student_id: s.studentId,
              usn: s.usn,
              full_name: s.fullName,
              has_template: Boolean(
                s.hasBiometricTemplate &&
                  Array.isArray(s.embeddingVector) &&
                  s.embeddingVector.length > 0
              ),
              vector:
                Array.isArray(s.embeddingVector) && s.embeddingVector.length > 0
                  ? s.embeddingVector
                  : null,
            })),
          }),
          signal: controller.signal,
        }
      );
      clearTimeout(timeout);
      if (resp.ok) {
        const data = (await resp.json()) as RecognitionPipelineResult;
        return {
          ...data,
          engineMode: 'PYTHON_AI',
          knownPersonCount: data.knownPersonCount ?? 0,
          adaptiveMemoryStats: {
            learnedStudentSamples: learnedStudentSamplesCount,
            knownPersonsLoaded: knownPersons.length,
            correctionHintsApplied: adaptiveHints.length,
          },
          proposals: (data.proposals || []).map((p) => ({
            ...p,
            matchedKnownPersonId: p.matchedKnownPersonId ?? null,
            knownPersonCode: p.knownPersonCode ?? null,
            knownPersonCategory: p.knownPersonCategory ?? null,
          })),
        };
      }
      console.warn(`Python AI service HTTP ${resp.status}, checking Gemini Vision fallback.`);
    } catch (err) {
      console.warn(
        'Python AI service unreachable, checking Gemini Vision fallback:',
        err instanceof Error ? err.message : 'unknown'
      );
    }
  }

  // 2. Real Server-Side Gemini Vision Multi-Face Detection & Adaptive Reference Matching
  const apiKey = getConfiguredGeminiApiKey();
  if (apiKey) {
    const enrolledWithRefs = enrolledStudents.filter(
      (s) =>
        (s.referencePhotos && s.referencePhotos.length > 0) ||
        (s.referencePhotoBuffer && s.referencePhotoMimeType)
    );
    const candidateById = new Map(enrolledStudents.map((s) => [s.studentId, s]));
    const knownById = new Map(knownPersons.map((k) => [k.knownPersonId, k]));

    const perStudentSampleLimit =
      enrolledWithRefs.length <= 6 ? 3 : enrolledWithRefs.length <= 24 ? 2 : 1;
    const maxImagesPerBatch = 18;

    type StudentGalleryBatch = Array<{
      candidate: EnrolledStudentCandidate;
      samples: StudentReferencePhoto[];
    }>;

    const studentBatches: StudentGalleryBatch[] = [];
    let currentBatch: StudentGalleryBatch = [];
    let currentBatchImages = 0;

    for (const ref of enrolledWithRefs) {
      const samples: StudentReferencePhoto[] =
        ref.referencePhotos && ref.referencePhotos.length > 0
          ? ref.referencePhotos.slice(0, perStudentSampleLimit)
          : ref.referencePhotoBuffer && ref.referencePhotoMimeType
          ? [
              {
                buffer: ref.referencePhotoBuffer,
                mimeType: ref.referencePhotoMimeType,
                source: 'BIOMETRIC_SAMPLE',
              },
            ]
          : [];
      if (samples.length === 0) continue;

      if (
        currentBatch.length > 0 &&
        currentBatchImages + samples.length > maxImagesPerBatch
      ) {
        studentBatches.push(currentBatch);
        currentBatch = [];
        currentBatchImages = 0;
      }
      currentBatch.push({ candidate: ref, samples });
      currentBatchImages += samples.length;
    }
    if (currentBatch.length > 0) {
      studentBatches.push(currentBatch);
    }

    // Bound total student batches to 5 (up to ~90 enrolled students at 1 sample/student)
    const activeStudentBatches = studentBatches.slice(0, 5);
    const firstBatch = activeStudentBatches[0] ?? [];
    const firstBatchImageCount = firstBatch.reduce(
      (sum, item) => sum + item.samples.length,
      0
    );
    const hasAdditionalStudentBatches = activeStudentBatches.length > 1;
    const firstPassKnownLimit = hasAdditionalStudentBatches
      ? 0
      : Math.max(0, 24 - firstBatchImageCount);
    const firstPassKnownRefs = knownPersons.slice(0, firstPassKnownLimit);
    const overflowKnownRefs = knownPersons.slice(firstPassKnownLimit);

    const parts: Array<
      | { inlineData: { mimeType: string; data: string } }
      | { text: string }
    > = [];

    parts.push({
      text: 'PRIMARY_CLASSROOM_IMAGE: Detect every visible human face in this image and report exact box_2d coordinates [ymin, xmin, ymax, xmax] normalized 0..1000.',
    });
    parts.push({
      inlineData: {
        mimeType,
        data: imageBuffer.toString('base64'),
      },
    });

    if (livenessCheckMode === 'ACTIVE_CHALLENGE' && challengeImageBuffer && challengeMimeType) {
      parts.push({
        text: `CHALLENGE_BASELINE_FRAME (captured ~2s earlier for active liveness prompt "${livenessPrompt || 'blink and turn head slightly'}"): Compare this baseline frame with PRIMARY_CLASSROOM_IMAGE to verify whether natural live facial motion (blink, head-pose change, expression shift) occurred rather than a frozen/static replay or holding up a phone/printed photo.`,
      });
      parts.push({
        inlineData: {
          mimeType: challengeMimeType,
          data: challengeImageBuffer.toString('base64'),
        },
      });
    }

    if (adaptiveHints.length > 0) {
      parts.push({
        text:
          'ADAPTIVE_CORRECTION_HINTS (Mistakes previously corrected by the teacher — apply carefully):\n' +
          adaptiveHints.slice(0, 12).map((h, i) => `${i + 1}. ${h}`).join('\n'),
      });
    }

    if (firstBatch.length > 0) {
      const batchLabel = hasAdditionalStudentBatches
        ? `batch 1/${activeStudentBatches.length}, ${firstBatch.length} of ${enrolledWithRefs.length} enrolled students`
        : `${enrolledWithRefs.length} enrolled students`;
      parts.push({
        text: `ENROLLED_STUDENT_REFERENCE_GALLERY (${batchLabel}). Compare detected classroom faces strictly against these reference faces (multiple samples per student include teacher-verified classroom crops). Only assign matchedStudentId when facial identity genuinely matches; otherwise leave matchedStudentId null:`,
      });
      for (const item of firstBatch) {
        const ref = item.candidate;
        for (let sIdx = 0; sIdx < item.samples.length; sIdx++) {
          const samp = item.samples[sIdx];
          parts.push({
            text: `Enrolled candidate studentId=${ref.studentId}, usn=${ref.usn}, fullName="${ref.fullName}", sampleSource=${samp.source} (${sIdx + 1}/${item.samples.length})`,
          });
          parts.push({
            inlineData: {
              mimeType: samp.mimeType,
              data: samp.buffer.toString('base64'),
            },
          });
        }
      }
    } else {
      parts.push({
        text: 'No enrolled student reference photographs are registered for this section yet. Still detect every visible human face accurately with box_2d coordinates, and set matchedStudentId to null unless matched to LEARNED_KNOWN_PERSONS_GALLERY.',
      });
    }

    if (firstPassKnownRefs.length > 0) {
      parts.push({
        text: `LEARNED_KNOWN_PERSONS_GALLERY (${firstPassKnownRefs.length} previously unknown/non-roster persons taught by teachers). If a detected face does NOT match an enrolled student above, check if it matches one of these learned persons and set matchedKnownPersonId:`,
      });
      for (const kp of firstPassKnownRefs) {
        parts.push({
          text: `Learned person knownPersonId=${kp.knownPersonId}, code=${kp.personCode}, label="${kp.label}", category=${kp.category}`,
        });
        parts.push({
          inlineData: {
            mimeType: kp.referencePhotoMimeType,
            data: kp.referencePhotoBuffer.toString('base64'),
          },
        });
      }
    }

    const ai = createGeminiClient(apiKey);
    try {
      const { response } = await generateVisionWithFallback(ai, (model, thinkingLevel) => ({
        model,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel },
          systemInstruction:
            'You are an adaptive multi-face classroom attendance detector. ' +
            'Rules: (1) Detect ONLY real human faces actually visible in PRIMARY_CLASSROOM_IMAGE. Never invent faces or coordinates. If 0 faces are visible, return an empty faces array. ' +
            '(2) box_2d must be [ymin, xmin, ymax, xmax] scaled 0..1000 tightly around each face in PRIMARY_CLASSROOM_IMAGE. ' +
            '(3) Prioritize ADAPTIVE_CORRECTION_HINTS and ADAPTIVE_CROP samples when distinguishing lookalike students. Only set matchedStudentId to an ID from ENROLLED_STUDENT_REFERENCE_GALLERY when facial features match; never guess randomly. ' +
            '(4) If a face is not an enrolled student, compare against LEARNED_KNOWN_PERSONS_GALLERY and set matchedKnownPersonId if it matches a previously learned person (leave matchedStudentId null). Never set both matchedStudentId and matchedKnownPersonId on the same face. ' +
            '(5) Set antiSpoofingIssue=true if you observe clear signs of a phone/tablet screen bezel, pixel moire, or printed photo held up to the camera. ' +
            '(6) For activeLivenessPassed: only true when CHALLENGE_BASELINE_FRAME was provided AND natural live facial motion/blink/pose change is visible between frames.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              faces: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    box_2d: {
                      type: Type.ARRAY,
                      items: { type: Type.NUMBER },
                    },
                    matchedStudentId: {
                      type: Type.INTEGER,
                      nullable: true,
                    },
                    matchedKnownPersonId: {
                      type: Type.INTEGER,
                      nullable: true,
                    },
                    confidence: { type: Type.NUMBER },
                    antiSpoofingIssue: { type: Type.BOOLEAN },
                    antiSpoofingNote: { type: Type.STRING },
                  },
                  required: ['box_2d', 'confidence', 'antiSpoofingIssue'],
                },
              },
              activeLivenessPassed: {
                type: Type.BOOLEAN,
                nullable: true,
              },
              activeLivenessNote: { type: Type.STRING },
            },
            required: ['faces'],
          },
        },
      }));

      const parsed = parseModelJson<{
        faces?: Array<{
          box_2d?: [number, number, number, number];
          matchedStudentId?: number | null;
          matchedKnownPersonId?: number | null;
          confidence?: number;
          antiSpoofingIssue?: boolean;
          antiSpoofingNote?: string;
        }>;
        activeLivenessPassed?: boolean | null;
        activeLivenessNote?: string;
      }>(response.text);

      const rawFaces = Array.isArray(parsed.faces) ? parsed.faces : [];
      const minimumMatchFloor = Math.max(0.45, confidenceThreshold - 0.14);
      const minimumKnownFloor = Math.max(0.55, confidenceThreshold - 0.08);

      const normalizedEntries: Array<{
        box2d: [number, number, number, number];
        bbox: { x: number; y: number; w: number; h: number };
        candidate: EnrolledStudentCandidate | null;
        knownPerson: KnownPersonCandidate | null;
        confidence: number;
        antiSpoofingIssue: boolean;
        antiSpoofingNote: string;
      }> = [];

      for (const face of rawFaces) {
        if (!face.box_2d || face.box_2d.length !== 4) continue;
        const bbox = normalizeBox2dToPercent(face.box_2d);
        if (!bbox) continue;

        const conf = clamp(Number(face.confidence ?? 0), 0, 0.99);
        const rawCand =
          face.matchedStudentId && candidateById.has(face.matchedStudentId)
            ? candidateById.get(face.matchedStudentId)!
            : null;
        const cand = rawCand && conf >= minimumMatchFloor ? rawCand : null;

        const rawKnown =
          !cand &&
          face.matchedKnownPersonId &&
          knownById.has(face.matchedKnownPersonId)
            ? knownById.get(face.matchedKnownPersonId)!
            : null;
        const knownPerson = rawKnown && conf >= minimumKnownFloor ? rawKnown : null;

        normalizedEntries.push({
          box2d: face.box_2d.map((n) => Math.round(clamp(Number(n), 0, 1000))) as [
            number,
            number,
            number,
            number,
          ],
          bbox,
          candidate: cand,
          knownPerson,
          confidence: cand || knownPerson ? Number(conf.toFixed(2)) : Number(conf.toFixed(2)),
          antiSpoofingIssue: Boolean(face.antiSpoofingIssue),
          antiSpoofingNote: face.antiSpoofingNote || '',
        });
      }

      let executedBatchPasses = 1;

      // Run additional student gallery batches ONLY for still-unmatched / sub-threshold faces
      if (normalizedEntries.length > 0 && hasAdditionalStudentBatches) {
        for (let bIdx = 1; bIdx < activeStudentBatches.length; bIdx++) {
          const targetIndices = normalizedEntries
            .map((entry, idx) => ({ entry, idx }))
            .filter(
              ({ entry }) =>
                entry.candidate === null || entry.confidence < confidenceThreshold
            )
            .map(({ idx }) => idx);

          if (targetIndices.length === 0) break;

          const batch = activeStudentBatches[bIdx];
          const batchCandidateIds = new Set(batch.map((item) => item.candidate.studentId));
          const batchParts: Array<
            | { inlineData: { mimeType: string; data: string } }
            | { text: string }
          > = [
            {
              text:
                'PRIMARY_CLASSROOM_IMAGE: Compare ONLY the listed target face regions below against this additional batch of enrolled students.',
            },
            {
              inlineData: {
                mimeType,
                data: imageBuffer.toString('base64'),
              },
            },
            {
              text:
                'TARGET_UNMATCHED_FACES (box_2d is [ymin, xmin, ymax, xmax] scaled 0..1000):\n' +
                targetIndices
                  .map(
                    (idx) =>
                      `targetFaceIndex=${idx}, box_2d=[${normalizedEntries[idx].box2d.join(', ')}]`
                  )
                  .join('\n'),
            },
          ];

          if (adaptiveHints.length > 0) {
            batchParts.push({
              text:
                'ADAPTIVE_CORRECTION_HINTS:\n' +
                adaptiveHints.slice(0, 12).map((h, i) => `${i + 1}. ${h}`).join('\n'),
            });
          }

          batchParts.push({
            text: `ENROLLED_STUDENT_REFERENCE_GALLERY (batch ${bIdx + 1}/${activeStudentBatches.length}):`,
          });
          for (const item of batch) {
            const ref = item.candidate;
            for (let sIdx = 0; sIdx < item.samples.length; sIdx++) {
              const samp = item.samples[sIdx];
              batchParts.push({
                text: `Enrolled candidate studentId=${ref.studentId}, usn=${ref.usn}, fullName="${ref.fullName}", sampleSource=${samp.source} (${sIdx + 1}/${item.samples.length})`,
              });
              batchParts.push({
                inlineData: {
                  mimeType: samp.mimeType,
                  data: samp.buffer.toString('base64'),
                },
              });
            }
          }

          try {
            await new Promise((r) => setTimeout(r, 350));
            const { response: batchResp } = await generateVisionWithFallback(
              ai,
              (model, thinkingLevel) => ({
                model,
                contents: { parts: batchParts },
                config: {
                  thinkingConfig: { thinkingLevel },
                  systemInstruction:
                    'You are matching specific pre-detected targetFaceIndex regions in PRIMARY_CLASSROOM_IMAGE against an enrolled student reference batch. Only return a match when facial features genuinely match an enrolled student in this batch; otherwise set matchedStudentId to null.',
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      matches: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            targetFaceIndex: { type: Type.INTEGER },
                            matchedStudentId: { type: Type.INTEGER, nullable: true },
                            confidence: { type: Type.NUMBER },
                          },
                          required: ['targetFaceIndex', 'confidence'],
                        },
                      },
                    },
                    required: ['matches'],
                  },
                },
              }),
              25000
            );
            executedBatchPasses += 1;

            const batchParsed = parseModelJson<{
              matches?: Array<{
                targetFaceIndex?: number;
                matchedStudentId?: number | null;
                confidence?: number;
              }>;
            }>(batchResp.text);

            const targetSet = new Set(targetIndices);
            for (const m of batchParsed.matches ?? []) {
              const tIdx = Number(m.targetFaceIndex);
              if (!targetSet.has(tIdx)) continue;
              const sid = m.matchedStudentId ? Number(m.matchedStudentId) : null;
              if (!sid || !batchCandidateIds.has(sid)) continue;
              const cand = candidateById.get(sid);
              if (!cand) continue;
              const conf = clamp(Number(m.confidence ?? 0), 0, 0.99);
              if (conf < minimumMatchFloor) continue;

              const current = normalizedEntries[tIdx];
              const currentStudentScore = current.candidate ? current.confidence : 0;
              if (conf > currentStudentScore) {
                current.candidate = cand;
                current.knownPerson = null;
                current.confidence = Number(conf.toFixed(2));
              }
            }
          } catch (batchErr) {
            console.warn(
              `Student batch ${bIdx + 1} pass skipped due to upstream error:`,
              batchErr instanceof Error ? batchErr.message : 'unknown'
            );
          }
        }
      }

      // Check overflow Learned Known Persons for any faces still not matched to an enrolled student
      if (normalizedEntries.length > 0 && overflowKnownRefs.length > 0) {
        const unmatchedForKnown = normalizedEntries
          .map((entry, idx) => ({ entry, idx }))
          .filter(({ entry }) => entry.candidate === null && entry.knownPerson === null)
          .map(({ idx }) => idx);

        if (unmatchedForKnown.length > 0) {
          const knownBatch = overflowKnownRefs.slice(0, 18);
          const knownBatchIds = new Set(knownBatch.map((k) => k.knownPersonId));
          const knownParts: Array<
            | { inlineData: { mimeType: string; data: string } }
            | { text: string }
          > = [
            {
              text:
                'PRIMARY_CLASSROOM_IMAGE: Compare ONLY the listed unmatched target face regions against LEARNED_KNOWN_PERSONS_GALLERY.',
            },
            {
              inlineData: {
                mimeType,
                data: imageBuffer.toString('base64'),
              },
            },
            {
              text:
                'TARGET_UNMATCHED_FACES:\n' +
                unmatchedForKnown
                  .map(
                    (idx) =>
                      `targetFaceIndex=${idx}, box_2d=[${normalizedEntries[idx].box2d.join(', ')}]`
                  )
                  .join('\n'),
            },
            {
              text: `LEARNED_KNOWN_PERSONS_GALLERY (${knownBatch.length} non-roster persons taught by teachers):`,
            },
            ...knownBatch.flatMap((kp) => [
              {
                text: `Learned person knownPersonId=${kp.knownPersonId}, code=${kp.personCode}, label="${kp.label}", category=${kp.category}`,
              },
              {
                inlineData: {
                  mimeType: kp.referencePhotoMimeType,
                  data: kp.referencePhotoBuffer.toString('base64'),
                },
              },
            ]),
          ];

          try {
            await new Promise((r) => setTimeout(r, 350));
            const { response: knownResp } = await generateVisionWithFallback(
              ai,
              (model, thinkingLevel) => ({
                model,
                contents: { parts: knownParts },
                config: {
                  thinkingConfig: { thinkingLevel },
                  systemInstruction:
                    'Match pre-detected targetFaceIndex regions against LEARNED_KNOWN_PERSONS_GALLERY. Only return matchedKnownPersonId when facial identity genuinely matches; otherwise return null.',
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      matches: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            targetFaceIndex: { type: Type.INTEGER },
                            matchedKnownPersonId: { type: Type.INTEGER, nullable: true },
                            confidence: { type: Type.NUMBER },
                          },
                          required: ['targetFaceIndex', 'confidence'],
                        },
                      },
                    },
                    required: ['matches'],
                  },
                },
              }),
              25000
            );
            executedBatchPasses += 1;

            const knownParsed = parseModelJson<{
              matches?: Array<{
                targetFaceIndex?: number;
                matchedKnownPersonId?: number | null;
                confidence?: number;
              }>;
            }>(knownResp.text);

            const targetSet = new Set(unmatchedForKnown);
            for (const m of knownParsed.matches ?? []) {
              const tIdx = Number(m.targetFaceIndex);
              if (!targetSet.has(tIdx)) continue;
              const kId = m.matchedKnownPersonId ? Number(m.matchedKnownPersonId) : null;
              if (!kId || !knownBatchIds.has(kId)) continue;
              const kp = knownById.get(kId);
              if (!kp) continue;
              const conf = clamp(Number(m.confidence ?? 0), 0, 0.99);
              if (conf < minimumKnownFloor) continue;

              const current = normalizedEntries[tIdx];
              if (!current.candidate) {
                current.knownPerson = kp;
                current.confidence = Number(conf.toFixed(2));
              }
            }
          } catch (knownErr) {
            console.warn(
              'Known persons overflow batch skipped due to upstream error:',
              knownErr instanceof Error ? knownErr.message : 'unknown'
            );
          }
        }
      }

      const proposals: DetectedFaceProposal[] = [];
      const duplicateWarnings: string[] = [];
      const matchedCountByStudent = new Map<number, number>();
      for (const entry of normalizedEntries) {
        if (entry.candidate && entry.confidence >= minimumMatchFloor) {
          matchedCountByStudent.set(
            entry.candidate.studentId,
            (matchedCountByStudent.get(entry.candidate.studentId) ?? 0) + 1
          );
        }
      }

      const duplicateStudentIds = new Set<number>();
      for (const [sid, count] of matchedCountByStudent.entries()) {
        if (count > 1) {
          duplicateStudentIds.add(sid);
          const st = candidateById.get(sid);
          if (st) {
            duplicateWarnings.push(
              `Student ${st.fullName} (${st.usn}) matched ${count} face detections. Flagged for teacher verification.`
            );
          }
        }
      }

      let unknownIdx = 0;
      normalizedEntries.forEach((entry, idx) => {
        const cand = entry.candidate;
        const kp = entry.knownPerson;
        const isMatched =
          cand !== null && entry.confidence >= confidenceThreshold;
        const isUncertainBand =
          cand !== null &&
          !isMatched &&
          entry.confidence >= minimumMatchFloor;
        const isDup =
          cand !== null &&
          (isMatched || isUncertainBand) &&
          duplicateStudentIds.has(cand.studentId);
        const isKnownPersonMatch =
          !cand && kp !== null && entry.confidence >= minimumKnownFloor;

        let category: DetectedFaceProposal['matchCategory'];
        let proposedStatus: DetectedFaceProposal['proposedStatus'];
        if (entry.antiSpoofingIssue) {
          category = isMatched || isUncertainBand ? 'UNCERTAIN' : isKnownPersonMatch ? 'KNOWN_PERSON' : 'UNKNOWN';
          proposedStatus = 'NEEDS_VERIFICATION';
        } else if (isDup) {
          category = 'DUPLICATE_CANDIDATE';
          proposedStatus = 'NEEDS_VERIFICATION';
        } else if (isMatched) {
          category = 'RECOGNIZED';
          proposedStatus = 'PRESENT';
        } else if (isUncertainBand) {
          category = 'UNCERTAIN';
          proposedStatus = 'NEEDS_VERIFICATION';
        } else if (isKnownPersonMatch) {
          category = 'KNOWN_PERSON';
          proposedStatus = 'NEEDS_VERIFICATION';
        } else {
          unknownIdx += 1;
          category = 'UNKNOWN';
          proposedStatus = 'NEEDS_VERIFICATION';
        }

        let livenessStatus: DetectedFaceProposal['livenessStatus'];
        let livenessNote: string;

        if (entry.antiSpoofingIssue) {
          livenessStatus = 'FAILED';
          livenessNote =
            entry.antiSpoofingNote ||
            'Presentation-attack cue detected (possible screen replay or printed photo). Manual verification required.';
        } else if (identicalReplayDetected) {
          livenessStatus = 'FAILED';
          livenessNote =
            'Active challenge frames were byte-identical (static replay detected).';
          proposedStatus = 'NEEDS_VERIFICATION';
        } else if (livenessCheckMode === 'ACTIVE_CHALLENGE') {
          if (!hasDistinctChallengeFrame) {
            livenessStatus = 'UNCERTAIN';
            livenessNote =
              'Active liveness mode selected, but only a single still frame was submitted. Record a 2-second liveness clip to compare motion across two frames.';
          } else if (parsed.activeLivenessPassed === true) {
            livenessStatus = 'PASSED';
            livenessNote =
              parsed.activeLivenessNote ||
              'Two-frame active liveness check verified natural blink/head movement between t=0s and t=2s.';
          } else {
            livenessStatus = 'UNCERTAIN';
            livenessNote =
              parsed.activeLivenessNote ||
              'Insufficient facial motion/blink detected between baseline and challenge frames; teacher review required.';
            proposedStatus = 'NEEDS_VERIFICATION';
          }
        } else {
          livenessStatus = 'NOT_APPLICABLE_STILL';
          livenessNote =
            category === 'KNOWN_PERSON' && kp
              ? `Recognized previously learned ${kp.category.replace(/_/g, ' ').toLowerCase()} (${kp.label}). Non-roster person; excluded from enrolled attendance unless linked to a student.`
              : 'Single still classroom photograph: face similarity only. Still photos cannot prove physical liveness.';
        }

        proposals.push({
          detectionId: `face_${idx + 1}`,
          matchedStudentId:
            category === 'UNKNOWN' || category === 'KNOWN_PERSON' || !cand
              ? null
              : cand.studentId,
          matchedKnownPersonId:
            category === 'KNOWN_PERSON' && kp ? kp.knownPersonId : null,
          knownPersonCode:
            category === 'KNOWN_PERSON' && kp ? kp.personCode : null,
          knownPersonCategory:
            category === 'KNOWN_PERSON' && kp ? kp.category : null,
          usn:
            category === 'KNOWN_PERSON' && kp
              ? kp.personCode
              : category === 'UNKNOWN' || !cand
              ? null
              : cand.usn,
          studentName:
            category === 'KNOWN_PERSON' && kp
              ? kp.label
              : category === 'UNKNOWN' || !cand
              ? `Unrecognized Face #${unknownIdx}`
              : cand.fullName,
          confidence: entry.confidence,
          proposedStatus,
          matchCategory: category,
          isDuplicateCandidate: isDup,
          boundingBox: entry.bbox,
          livenessStatus,
          livenessNote,
        });
      });

      const confidentlyMatchedIds = new Set<number>(
        proposals
          .filter((p) => p.matchCategory === 'RECOGNIZED' && p.matchedStudentId)
          .map((p) => p.matchedStudentId!)
      );

      const absentCandidates = enrolledStudents
        .filter((s) => !confidentlyMatchedIds.has(s.studentId))
        .map((s) => ({
          studentId: s.studentId,
          usn: s.usn,
          studentName: s.fullName,
          proposedStatus: 'NEEDS_VERIFICATION' as const,
        }));

      const refNotice =
        enrolledStudents.length > 0 && enrolledWithRefs.length === 0 && knownPersons.length === 0
          ? ' No biometric sample or profile photos are enrolled yet for this section, so detected faces are marked Unrecognized for teacher assignment or teaching.'
          : '';
      const batchNotice =
        executedBatchPasses > 1
          ? ` Matched across ${executedBatchPasses} gallery passes.`
          : '';
      const memoryNotice =
        learnedStudentSamplesCount > 0 || knownPersons.length > 0 || adaptiveHints.length > 0
          ? ` Adaptive Memory active (${learnedStudentSamplesCount} learned student crop(s), ${knownPersons.length} learned person(s), ${adaptiveHints.length} correction hint(s)).`
          : '';

      return {
        engineMode: 'GEMINI_VISION',
        engineBanner: `Live Multi-Face Vision Detection (Gemini Vision): detected ${proposals.length} real face(s) in classroom image.${batchNotice}${refNotice}${memoryNotice}`,
        livenessDisclosure:
          livenessCheckMode === 'ACTIVE_CHALLENGE'
            ? hasDistinctChallengeFrame
              ? 'Active 2-frame liveness verification evaluated motion/blink cues between baseline and challenge frames. Any duplicate, low-confidence, or failed-liveness detections remain Needs Verification.'
              : 'Active liveness mode selected without a 2-frame clip; treated as single-frame check requiring teacher confirmation.'
            : 'Important: A single still classroom photograph cannot prove physical liveness for every student. Group-photo matching is separated from individual active liveness verification. Uncertain or unmatched cases remain marked Needs Verification until confirmed by the teacher.',
        detectedFaceCount: proposals.length,
        recognizedCount: proposals.filter((p) => p.matchCategory === 'RECOGNIZED').length,
        uncertainCount: proposals.filter((p) => p.matchCategory === 'UNCERTAIN').length,
        unknownCount: proposals.filter((p) => p.matchCategory === 'UNKNOWN').length,
        knownPersonCount: proposals.filter((p) => p.matchCategory === 'KNOWN_PERSON').length,
        adaptiveMemoryStats: {
          learnedStudentSamples: learnedStudentSamplesCount,
          knownPersonsLoaded: knownPersons.length,
          correctionHintsApplied: adaptiveHints.length,
        },
        duplicateWarnings,
        proposals,
        absentCandidates,
      };
    } catch (err) {
      throw mapGeminiError(err);
    }
  }

  // 3. Honest Engine Unavailable fallback (0 fabricated detections; never invents fake faces)
  const sessionFingerprint = crypto
    .createHash('sha256')
    .update(imageChecksum)
    .digest('hex')
    .slice(0, 8);

  return {
    engineMode: 'ENGINE_UNAVAILABLE',
    engineBanner: `Face Detection Engine Not Configured (ref ${sessionFingerprint}): Neither Python FastAPI CV service nor GEMINI_API_KEY is available in this runtime. Zero automated face boxes were generated—please verify the roster manually below.`,
    livenessDisclosure:
      'Automated biometric inference is currently offline. Confirm each student status manually before publishing.',
    detectedFaceCount: 0,
    recognizedCount: 0,
    uncertainCount: 0,
    unknownCount: 0,
    knownPersonCount: 0,
    adaptiveMemoryStats: {
      learnedStudentSamples: learnedStudentSamplesCount,
      knownPersonsLoaded: knownPersons.length,
      correctionHintsApplied: adaptiveHints.length,
    },
    duplicateWarnings: [],
    proposals: [],
    absentCandidates: enrolledStudents.map((s) => ({
      studentId: s.studentId,
      usn: s.usn,
      studentName: s.fullName,
      proposedStatus: 'NEEDS_VERIFICATION' as const,
    })),
  };
}
