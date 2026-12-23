import { Router } from 'express';
import { eq, sql, desc } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { users, investors } from '../../db/schema.ts';
import {
  requireAuth,
  requireAdmin,
  serializeUser,
  normalizeRole,
  type AuthRequest,
} from '../auth.ts';
import { hashPassword, verifyPassword, signSessionToken, safeEqualStrings } from '../security.ts';
import { sanitizeDbError, writeAuditLog, ensureSystemDefaults } from '../helpers.ts';

export const authRouter = Router();

// Public bootstrap status so Login screen knows whether first-run Admin setup is needed
authRouter.get('/bootstrap-status', async (_req, res) => {
  try {
    const resCount = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'ADMIN'));
    const adminCount = resCount[0]?.count ?? 0;
    res.json({
      hasAdmin: adminCount > 0,
      hasEnvPasscode: Boolean(process.env['ADMIN_BOOTSTRAP_PASSCODE']?.trim()),
    });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در بررسی وضعیت اولیه سیستم.');
    res.status(status).json({ error: message });
  }
});

// One-time first-run Admin claim (locks itself permanently once an Admin exists)
const claimSchema = z.object({
  fullName: z.string().trim().min(2, 'نام و نام خانوادگی الزامی است.'),
  username: z.string().trim().min(4, 'نام کاربری یا شماره موبایل حداقل ۴ کاراکتر باشد.'),
  password: z.string().min(8, 'رمز عبور باید حداقل ۸ کاراکتر باشد.'),
  bootstrapPasscode: z.string().optional(),
});

authRouter.post('/claim-admin', async (req, res) => {
  const parsed = claimSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات نامعتبر است.' });
    return;
  }

  try {
    const envPass = process.env['ADMIN_BOOTSTRAP_PASSCODE']?.trim();
    if (envPass) {
      if (!parsed.data.bootstrapPasscode || !safeEqualStrings(parsed.data.bootstrapPasscode, envPass)) {
        res.status(403).json({ error: 'کد راه‌اندازی اولیه مدیر نامعتبر است.' });
        return;
      }
    }

    const result = await db.transaction(async (tx) => {
      const existingAdmins = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(eq(users.role, 'ADMIN'));
      if ((existingAdmins[0]?.count ?? 0) > 0) {
        return { error: 'مدیر کسب‌وکار قبلاً ثبت شده است. لطفاً وارد حساب خود شوید.', status: 409 as const };
      }

      const [created] = await tx
        .insert(users)
        .values({
          fullName: parsed.data.fullName,
          username: parsed.data.username,
          phone: parsed.data.username,
          role: 'ADMIN',
          passwordHash: hashPassword(parsed.data.password),
          isActive: true,
          lastLoginAt: new Date(),
        })
        .returning();

      await writeAuditLog({
        tx,
        actor: { id: created.id, fullName: created.fullName, role: 'ADMIN' },
        action: 'ADMIN_CLAIMED',
        entityType: 'USER',
        entityId: created.id,
        summary: `راه‌اندازی اولیه حساب مدیر کسب‌وکار (${created.username})`,
      });

      return { user: created };
    });

    if ('error' in result) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }

    await ensureSystemDefaults(result.user.id);
    const token = signSessionToken(result.user.id, 'ADMIN', result.user.tokenVersion);
    res.status(201).json({ token, user: serializeUser(result.user) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ایجاد حساب مدیر.');
    res.status(status).json({ error: message });
  }
});

// Username / mobile + password login
const loginSchema = z.object({
  username: z.string().trim().min(1, 'نام کاربری یا شماره موبایل الزامی است.'),
  password: z.string().min(1, 'رمز عبور الزامی است.'),
});

authRouter.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات ورود ناقص است.' });
    return;
  }

  try {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.username, parsed.data.username))
      .limit(1);

    if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'نام کاربری یا رمز عبور اشتباه است.' });
      return;
    }

    if (!user.isActive) {
      res.status(403).json({ error: 'این حساب کاربری غیرفعال شده است.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, user.id))
      .returning();

    const role = normalizeRole(updated.role);
    if (role === 'INVESTOR' && (!updated.investorId || updated.investorId <= 0)) {
      res.status(403).json({ error: 'حساب سرمایه‌گذار به هیچ پرونده‌ای متصل نیست.' });
      return;
    }

    await ensureSystemDefaults(updated.id);
    await writeAuditLog({
      actor: { id: updated.id, fullName: updated.fullName, role: updated.role },
      action: 'LOGIN',
      entityType: 'USER',
      entityId: updated.id,
      summary: `ورود به سیستم (${updated.fullName})`,
    });

    const token = signSessionToken(updated.id, role, updated.tokenVersion);
    res.json({ token, user: serializeUser(updated) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ورود به حساب کاربری.');
    res.status(status).json({ error: message });
  }
});

// Get current authenticated user (also used after Firebase Google Sign-In)
authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSystemDefaults(req.currentUser!.id);
    res.json({
      user: {
        ...req.currentUser!,
        lastLoginAt: req.currentUser!.lastLoginAt ? req.currentUser!.lastLoginAt.toISOString() : null,
      },
    });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت اطلاعات کاربر.');
    res.status(status).json({ error: message });
  }
});

// Change own password
const changePasswordSchema = z.object({
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8, 'رمز عبور جدید باید حداقل ۸ کاراکتر باشد.'),
});

authRouter.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'رمز عبور نامعتبر است.' });
    return;
  }

  try {
    const [user] = await db.select().from(users).where(eq(users.id, req.currentUser!.id)).limit(1);
    if (!user) {
      res.status(404).json({ error: 'کاربر یافت نشد.' });
      return;
    }

    if (user.passwordHash) {
      if (!parsed.data.currentPassword || !verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
        res.status(400).json({ error: 'رمز عبور فعلی اشتباه است.' });
        return;
      }
    }

    const newVersion = user.tokenVersion + 1;
    const [updated] = await db
      .update(users)
      .set({
        passwordHash: hashPassword(parsed.data.newPassword),
        tokenVersion: newVersion,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'CHANGE_PASSWORD',
      entityType: 'USER',
      entityId: user.id,
      summary: `تغییر رمز عبور حساب (${user.fullName})`,
    });

    const role = normalizeRole(updated.role);
    const token = signSessionToken(updated.id, role, updated.tokenVersion);
    res.json({ ok: true, token, message: 'رمز عبور با موفقیت تغییر یافت.' });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در تغییر رمز عبور.');
    res.status(status).json({ error: message });
  }
});

// ── Admin-Only User Account Management (Accountant & Investor Portal) ───────
authRouter.get('/users', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const [rows, invRows] = await Promise.all([
      db.select().from(users).orderBy(desc(users.createdAt)),
      db.select().from(investors),
    ]);
    const invMap = new Map(invRows.map((i) => [i.id, i.fullName]));
    res.json({
      users: rows.map((u) => ({
        ...serializeUser(u),
        investorName: u.investorId ? invMap.get(u.investorId) ?? null : null,
      })),
    });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت فهرست کاربران.');
    res.status(status).json({ error: message });
  }
});

const createUserSchema = z.object({
  fullName: z.string().trim().min(2, 'نام و نام خانوادگی الزامی است.'),
  username: z.string().trim().min(4, 'نام کاربری یا شماره موبایل حداقل ۴ کاراکتر باشد.'),
  phone: z.string().trim().optional(),
  email: z.string().trim().email('ایمیل نامعتبر است.').optional().or(z.literal('')),
  password: z.string().min(8, 'رمز عبور باید حداقل ۸ کاراکتر باشد.'),
  role: z.enum(['ACCOUNTANT', 'INVESTOR']).default('ACCOUNTANT'),
  investorId: z.number().int().positive().optional().nullable(),
});

authRouter.post('/users', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات کاربر نامعتبر است.' });
    return;
  }

  try {
    const targetRole = parsed.data.role;
    let linkedInvestorId: number | null = null;
    let linkedInvestorName: string | null = null;

    if (targetRole === 'INVESTOR') {
      if (!parsed.data.investorId) {
        res.status(400).json({ error: 'برای حساب سرمایه‌گذار، انتخاب پرونده سرمایه‌گذار الزامی است.' });
        return;
      }
      const [inv] = await db
        .select()
        .from(investors)
        .where(eq(investors.id, parsed.data.investorId))
        .limit(1);
      if (!inv) {
        res.status(404).json({ error: 'سرمایه‌گذار انتخاب‌شده یافت نشد.' });
        return;
      }
      if (!inv.isActive) {
        res.status(400).json({ error: 'امکان ایجاد دسترسی ورود برای سرمایه‌گذار غیرفعال وجود ندارد.' });
        return;
      }
      linkedInvestorId = inv.id;
      linkedInvestorName = inv.fullName;
    }

    // Admin can create ACCOUNTANT or strictly-isolated INVESTOR accounts (never additional ADMIN via this route)
    const [created] = await db
      .insert(users)
      .values({
        fullName: parsed.data.fullName,
        username: parsed.data.username,
        phone: parsed.data.phone || parsed.data.username,
        email: parsed.data.email || null,
        role: targetRole,
        investorId: linkedInvestorId,
        passwordHash: hashPassword(parsed.data.password),
        isActive: true,
      })
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: targetRole === 'INVESTOR' ? 'CREATE_INVESTOR_ACCESS' : 'CREATE_ACCOUNTANT',
      entityType: 'USER',
      entityId: created.id,
      summary:
        targetRole === 'INVESTOR'
          ? `ایجاد دسترسی ورود سرمایه‌گذار: ${created.fullName} (${created.username}) متصل به ${linkedInvestorName}`
          : `ایجاد حساب حسابدار جدید: ${created.fullName} (${created.username})`,
      afterData: serializeUser(created),
    });

    res.status(201).json({
      user: {
        ...serializeUser(created),
        investorName: linkedInvestorName,
      },
    });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ایجاد حساب کاربری.');
    res.status(status).json({ error: message });
  }
});

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).optional(),
  phone: z.string().trim().optional(),
  email: z.string().trim().email().optional().or(z.literal('')),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(8).optional(),
});

authRouter.patch('/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'شناسه کاربر نامعتبر است.' });
    return;
  }

  const parsed = updateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات نامعتبر است.' });
    return;
  }

  try {
    const [existing] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'کاربر یافت نشد.' });
      return;
    }

    if (existing.id === req.currentUser!.id && parsed.data.isActive === false) {
      res.status(400).json({ error: 'امکان غیرفعال کردن حساب خودتان وجود ندارد.' });
      return;
    }

    const patch: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.fullName !== undefined) patch.fullName = parsed.data.fullName;
    if (parsed.data.phone !== undefined) patch.phone = parsed.data.phone;
    if (parsed.data.email !== undefined) patch.email = parsed.data.email || null;
    if (parsed.data.isActive !== undefined) {
      patch.isActive = parsed.data.isActive;
      patch.tokenVersion = existing.tokenVersion + 1;
    }
    if (parsed.data.newPassword) {
      patch.passwordHash = hashPassword(parsed.data.newPassword);
      patch.tokenVersion = existing.tokenVersion + 1;
    }

    const [updated] = await db.update(users).set(patch).where(eq(users.id, id)).returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'UPDATE_USER',
      entityType: 'USER',
      entityId: id,
      summary: `ویرایش حساب کاربری: ${updated.fullName}`,
      beforeData: serializeUser(existing),
      afterData: serializeUser(updated),
    });

    res.json({ user: serializeUser(updated) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ویرایش حساب کاربری.');
    res.status(status).json({ error: message });
  }
});
