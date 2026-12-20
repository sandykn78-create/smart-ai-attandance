import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const STORAGE_ROOT = path.resolve(process.cwd(), 'storage');
export const STORAGE_BUCKETS = {
  classroom_photos: path.resolve(STORAGE_ROOT, 'classroom_photos'),
  student_profiles: path.resolve(STORAGE_ROOT, 'student_profiles'),
  teacher_profiles: path.resolve(STORAGE_ROOT, 'teacher_profiles'),
  admin_profiles: path.resolve(STORAGE_ROOT, 'admin_profiles'),
  biometric_samples: path.resolve(STORAGE_ROOT, 'biometric_samples'),
  learned_faces: path.resolve(STORAGE_ROOT, 'learned_faces'),
  correction_docs: path.resolve(STORAGE_ROOT, 'correction_docs'),
} as const;

export type StorageBucket = keyof typeof STORAGE_BUCKETS;

export const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_DOC_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export function ensureStorageDirs(): void {
  if (!fs.existsSync(STORAGE_ROOT)) {
    fs.mkdirSync(STORAGE_ROOT, { recursive: true });
  }
  for (const dir of Object.values(STORAGE_BUCKETS)) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function extensionForMime(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case 'image/jpeg':
    case 'image/jpg':
      return '.jpg';
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'application/pdf':
      return '.pdf';
    default:
      return '.bin';
  }
}

export function verifyImageMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  const mime = mimeType.toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mime === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mime === 'application/pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

export function saveBufferToBucket(
  bucket: StorageBucket,
  filenamePrefix: string,
  mimeType: string,
  buffer: Buffer
): { relativePath: string; checksum: string; sizeBytes: number } {
  ensureStorageDirs();
  const safePrefix = filenamePrefix.replace(/[^a-zA-Z0-9_-]/g, '_');
  const randomSuffix = crypto.randomBytes(8).toString('hex');
  const ext = extensionForMime(mimeType);
  const fileName = `${safePrefix}_${Date.now()}_${randomSuffix}${ext}`;
  const bucketDir = STORAGE_BUCKETS[bucket];
  const resolved = path.resolve(bucketDir, fileName);

  if (!resolved.startsWith(bucketDir + path.sep)) {
    throw new Error('Invalid storage path traversal attempt');
  }

  fs.writeFileSync(resolved, buffer);
  return {
    relativePath: `${bucket}/${fileName}`,
    checksum: computeSha256(buffer),
    sizeBytes: buffer.byteLength,
  };
}

export function resolveConfinedStoragePath(relativePath: string): string | null {
  ensureStorageDirs();
  const normalized = relativePath.replace(/^\/+/, '');
  const resolved = path.resolve(STORAGE_ROOT, normalized);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}

export function copyAssetToClassroomBucket(
  assetRelativePath: string,
  targetName: string
): { relativePath: string; checksum: string; sizeBytes: number } | null {
  ensureStorageDirs();
  const workspaceRoot = process.cwd();
  const srcPath = path.resolve(workspaceRoot, assetRelativePath.replace(/^\/+/, ''));
  if (!srcPath.startsWith(workspaceRoot + path.sep) || !fs.existsSync(srcPath)) {
    return null;
  }
  const buffer = fs.readFileSync(srcPath);
  const bucketDir = STORAGE_BUCKETS.classroom_photos;
  const safeName = targetName.replace(/[^a-zA-Z0-9_.-]/g, '_');
  const destPath = path.resolve(bucketDir, safeName);
  if (!destPath.startsWith(bucketDir + path.sep)) {
    return null;
  }
  fs.writeFileSync(destPath, buffer);
  return {
    relativePath: `classroom_photos/${safeName}`,
    checksum: computeSha256(buffer),
    sizeBytes: buffer.byteLength,
  };
}

export function clearStorageFiles(): void {
  ensureStorageDirs();
  for (const bucketDir of Object.values(STORAGE_BUCKETS)) {
    if (!bucketDir.startsWith(STORAGE_ROOT + path.sep) || !fs.existsSync(bucketDir)) {
      continue;
    }
    for (const entry of fs.readdirSync(bucketDir)) {
      const target = path.resolve(bucketDir, entry);
      if (target.startsWith(bucketDir + path.sep)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
    }
  }
}
