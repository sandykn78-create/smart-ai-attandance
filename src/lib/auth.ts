import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { adminAuth } from './firebase-admin.ts';

export type UserRole = 'ADMIN' | 'TEACHER' | 'STUDENT';

export interface AuthUser {
  id: number;
  uid: string | null;
  email: string;
  fullName: string;
  role: UserRole;
  status: string;
}

export interface AuthRequest extends Request {
  authUser?: AuthUser;
}

// Runtime random secret persisted locally in storage/.jwt_secret so server restarts keep active sessions valid
let cachedJwtSecret: string | null = null;

function getJwtSecret(): string {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16) {
    return process.env.JWT_SECRET.trim();
  }
  if (cachedJwtSecret) return cachedJwtSecret;

  const storageDir = path.resolve(process.cwd(), 'storage');
  const secretFile = path.resolve(storageDir, '.jwt_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) {
        cachedJwtSecret = existing;
        return existing;
      }
    }
    if (!fs.existsSync(storageDir)) {
      fs.mkdirSync(storageDir, { recursive: true });
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    cachedJwtSecret = generated;
    return generated;
  } catch {
    cachedJwtSecret = crypto.randomBytes(32).toString('hex');
    return cachedJwtSecret;
  }
}

export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plainPassword: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(plainPassword, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function signAppToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
    },
    getJwtSecret(),
    { expiresIn: '8h', issuer: 'ai-smart-attendance' }
  );
}

export function verifyAppToken(token: string): {
  sub: number;
  email: string;
  role: UserRole;
  fullName: string;
} | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret(), {
      issuer: 'ai-smart-attendance',
    }) as unknown as {
      sub: number;
      email: string;
      role: UserRole;
      fullName: string;
    };
    return decoded;
  } catch {
    return null;
  }
}

// Simple in-memory sliding-window rate limiter for sensitive endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res
        .status(429)
        .json({ error: 'Too many requests. Please wait before retrying.' });
    }
    bucket.count += 1;
    return next();
  };
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Authentication token missing' });
  }

  // 1. Try signed app JWT first
  const jwtPayload = verifyAppToken(token);
  if (jwtPayload && typeof jwtPayload.sub === 'number') {
    try {
      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.id, jwtPayload.sub))
        .limit(1);
      if (!dbUser || dbUser.status !== 'ACTIVE') {
        return res.status(401).json({ error: 'Account inactive or not found' });
      }
      req.authUser = {
        id: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        role: dbUser.role as UserRole,
        status: dbUser.status,
      };
      return next();
    } catch (error) {
      console.error('Auth user lookup failed:', error);
      return res.status(500).json({ error: 'Authentication verification failed' });
    }
  }

  // 2. Fallback: verify Firebase ID token if sent directly
  try {
    const decodedFirebase = await adminAuth.verifyIdToken(token);
    const email = (decodedFirebase.email || '').toLowerCase();
    const [byUid] = await db
      .select()
      .from(users)
      .where(eq(users.uid, decodedFirebase.uid))
      .limit(1);

    let dbUser = byUid;
    if (!dbUser && email) {
      const [byEmail] = await db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (byEmail) {
        const [updated] = await db
          .update(users)
          .set({ uid: decodedFirebase.uid, lastLoginAt: new Date() })
          .where(eq(users.id, byEmail.id))
          .returning();
        dbUser = updated;
      }
    }

    if (!dbUser || dbUser.status !== 'ACTIVE') {
      return res
        .status(403)
        .json({ error: 'No active university portal account linked to this identity.' });
    }

    req.authUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      fullName: dbUser.fullName,
      role: dbUser.role as UserRole,
      status: dbUser.status,
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}`,
      });
    }
    return next();
  };
}
