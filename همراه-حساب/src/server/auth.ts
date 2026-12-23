import type { Request, Response, NextFunction } from 'express';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from './security.ts';
import type { UserRole } from '../shared/types.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string | null;
  username: string | null;
  email: string | null;
  phone: string | null;
  fullName: string;
  role: UserRole;
  investorId: number | null;
  isActive: boolean;
  lastLoginAt: Date | null;
}

export interface AuthRequest extends Request {
  currentUser?: AuthenticatedUser;
}

export function normalizeRole(role: string): UserRole {
  if (role === 'ADMIN') return 'ADMIN';
  if (role === 'INVESTOR') return 'INVESTOR';
  return 'ACCOUNTANT';
}

export function serializeUser(u: typeof users.$inferSelect) {
  return {
    id: u.id,
    uid: u.uid,
    username: u.username,
    email: u.email,
    phone: u.phone,
    fullName: u.fullName,
    role: normalizeRole(u.role),
    investorId: u.investorId ?? null,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'برای دسترسی باید وارد حساب کاربری شوید.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'توکن احراز هویت نامعتبر است.' });
    return;
  }

  try {
    // 1. Check custom HMAC session token (username/password login)
    if (token.startsWith('hh.')) {
      const payload = verifySessionToken(token);
      if (!payload) {
        res.status(401).json({ error: 'نشست شما منقضی شده است. لطفاً دوباره وارد شوید.' });
        return;
      }
      const [user] = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1);
      if (!user || !user.isActive || user.tokenVersion !== payload.tokenVersion) {
        res.status(401).json({ error: 'حساب کاربری غیرفعال است یا دسترسی تغییر کرده است.' });
        return;
      }
      const role = normalizeRole(user.role);
      if (role === 'INVESTOR' && (!user.investorId || user.investorId <= 0)) {
        res.status(403).json({ error: 'حساب سرمایه‌گذار به هیچ پرونده‌ای متصل نیست.' });
        return;
      }
      req.currentUser = {
        id: user.id,
        uid: user.uid,
        username: user.username,
        email: user.email,
        phone: user.phone,
        fullName: user.fullName,
        role,
        investorId: user.investorId ?? null,
        isActive: user.isActive,
        lastLoginAt: user.lastLoginAt,
      };
      next();
      return;
    }

    // 2. Verify Firebase ID Token (Google Sign-In)
    const decoded = await adminAuth.verifyIdToken(token);
    const uid = decoded.uid;
    const email = decoded.email ?? null;
    const displayName = decoded.name ?? email ?? 'کاربر همراه حساب';

    // Lookup existing user by Firebase UID
    let [user] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);

    if (!user) {
      // Atomic check: first user becomes ADMIN, subsequent self-signed-in users default to ACCOUNTANT
      // Wait: per spec, only ADMIN creates accountant accounts unless system has no ADMIN yet.
      const countRes = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(eq(users.role, 'ADMIN'));
      const adminCount = countRes[0]?.count ?? 0;

      if (adminCount > 0 && email) {
        // Also check if Admin pre-created an account with this email (not linked yet)
        const [matched] = await db.select().from(users).where(eq(users.email, email)).limit(1);
        if (matched && !matched.uid) {
          const [updated] = await db
            .update(users)
            .set({ uid, lastLoginAt: new Date(), updatedAt: new Date() })
            .where(eq(users.id, matched.id))
            .returning();
          user = updated;
        }
      }

      if (!user) {
        if (adminCount > 0) {
          res.status(403).json({
            error: 'این حساب گوگل توسط مدیر کسب‌وکار ثبت نشده است. لطفاً با نام کاربری و رمز عبور یا حساب مدیر وارد شوید.',
          });
          return;
        }
        const [inserted] = await db
          .insert(users)
          .values({
            uid,
            email,
            username: email ?? uid.slice(0, 16),
            fullName: displayName,
            role: 'ADMIN',
            isActive: true,
            lastLoginAt: new Date(),
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: { email, lastLoginAt: new Date() },
          })
          .returning();
        user = inserted;
      }
    }

    if (!user || !user.isActive) {
      res.status(403).json({ error: 'حساب کاربری غیرفعال است.' });
      return;
    }

    const role = normalizeRole(user.role);
    if (role === 'INVESTOR' && (!user.investorId || user.investorId <= 0)) {
      res.status(403).json({ error: 'حساب سرمایه‌گذار به هیچ پرونده‌ای متصل نیست.' });
      return;
    }

    req.currentUser = {
      id: user.id,
      uid: user.uid,
      username: user.username,
      email: user.email,
      phone: user.phone,
      fullName: user.fullName,
      role,
      investorId: user.investorId ?? null,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt,
    };
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    res.status(401).json({ error: 'احراز هویت ناموفق بود.' });
  }
};

export const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.currentUser || req.currentUser.role !== 'ADMIN') {
    res.status(403).json({ error: 'این عملیات فقط توسط مدیر کسب‌وکار (ADMIN) مجاز است.' });
    return;
  }
  next();
};

export const requireStaff = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (
    !req.currentUser ||
    (req.currentUser.role !== 'ADMIN' && req.currentUser.role !== 'ACCOUNTANT')
  ) {
    res.status(403).json({ error: 'دسترسی به این بخش فقط برای مدیر و حسابدار مجاز است.' });
    return;
  }
  next();
};

export const requireInvestor = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (
    !req.currentUser ||
    req.currentUser.role !== 'INVESTOR' ||
    !req.currentUser.investorId ||
    !Number.isInteger(req.currentUser.investorId) ||
    req.currentUser.investorId <= 0
  ) {
    res.status(403).json({ error: 'این بخش مخصوص پنل سرمایه‌گذار است.' });
    return;
  }
  next();
};
