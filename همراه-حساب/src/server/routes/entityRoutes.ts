import { Router } from 'express';
import { eq, desc } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  customers,
  colleagues,
  investors,
  cashAccounts,
  businessSettings,
  transactions,
  checks,
  checkAssignments,
  installmentContracts,
  bouncedChecks,
  bouncedRepayments,
  approvalRequests,
} from '../../db/schema.ts';
import { requireAuth, requireAdmin, requireStaff, type AuthRequest } from '../auth.ts';
import { sanitizeDbError, toJsonSafe, writeAuditLog } from '../helpers.ts';
import {
  computeCustomerBalance,
  computeColleagueSummary,
  computeInvestorSummary,
  computeCashAccountBalance,
} from '../finance.ts';
import { parseTomanBigInt } from '../../shared/money.ts';
import { todayIso } from '../../shared/jalali.ts';

export const entityRouter = Router();
entityRouter.use(requireAuth, requireStaff);

// ── Business Settings ───────────────────────────────────────────────────────
entityRouter.get('/settings', async (_req, res) => {
  try {
    const [row] = await db.select().from(businessSettings).limit(1);
    res.json({ settings: toJsonSafe(row ?? null) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت تنظیمات.');
    res.status(status).json({ error: message });
  }
});

const settingsSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  defaultDueSoonDays: z.number().int().min(1).max(60),
  notes: z.string().max(1000).optional().nullable(),
});

entityRouter.patch('/settings', requireAdmin, async (req: AuthRequest, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'تنظیمات نامعتبر است.' });
    return;
  }

  try {
    const [existing] = await db.select().from(businessSettings).limit(1);
    let updated;
    if (existing) {
      [updated] = await db
        .update(businessSettings)
        .set({
          businessName: parsed.data.businessName,
          defaultDueSoonDays: parsed.data.defaultDueSoonDays,
          notes: parsed.data.notes ?? null,
          updatedBy: req.currentUser!.id,
          updatedAt: new Date(),
        })
        .where(eq(businessSettings.id, existing.id))
        .returning();
    } else {
      [updated] = await db
        .insert(businessSettings)
        .values({
          businessName: parsed.data.businessName,
          currency: 'تومان',
          defaultDueSoonDays: parsed.data.defaultDueSoonDays,
          notes: parsed.data.notes ?? null,
          updatedBy: req.currentUser!.id,
        })
        .returning();
    }

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'UPDATE_SETTINGS',
      entityType: 'SETTINGS',
      entityId: updated.id,
      summary: 'به‌روزرسانی تنظیمات کسب‌وکار',
      beforeData: existing ?? null,
      afterData: updated,
    });

    res.json({ settings: toJsonSafe(updated) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ذخیره تنظیمات.');
    res.status(status).json({ error: message });
  }
});

// ── Cash / Bank Accounts ────────────────────────────────────────────────────
entityRouter.get('/cash-accounts', async (_req, res) => {
  try {
    const [accounts, txList] = await Promise.all([
      db.select().from(cashAccounts).orderBy(cashAccounts.id),
      db.select().from(transactions),
    ]);

    const enriched = accounts.map((acc) => ({
      ...acc,
      currentBalance: computeCashAccountBalance(acc.openingBalance, acc.id, txList),
    }));

    res.json({ accounts: toJsonSafe(enriched) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت حساب‌های نقدی و بانکی.');
    res.status(status).json({ error: message });
  }
});

const cashAccountSchema = z.object({
  name: z.string().trim().min(2, 'نام حساب الزامی است.'),
  bankName: z.string().trim().optional(),
  accountNumber: z.string().trim().optional(),
  openingBalance: z.string().optional(),
});

entityRouter.post('/cash-accounts', requireAdmin, async (req: AuthRequest, res) => {
  const parsed = cashAccountSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات حساب نامعتبر است.' });
    return;
  }

  try {
    const openingBalance = parsed.data.openingBalance ? parseTomanBigInt(parsed.data.openingBalance) : 0n;
    const [created] = await db
      .insert(cashAccounts)
      .values({
        name: parsed.data.name,
        bankName: parsed.data.bankName || null,
        accountNumber: parsed.data.accountNumber || null,
        openingBalance,
        createdBy: req.currentUser!.id,
      })
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'CREATE_CASH_ACCOUNT',
      entityType: 'CASH_ACCOUNT',
      entityId: created.id,
      summary: `ایجاد حساب بانکی/صندوق جدید: ${created.name}`,
      afterData: created,
    });

    res.status(201).json({ account: toJsonSafe(created) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت حساب.');
    res.status(status).json({ error: message });
  }
});

entityRouter.post('/cash-accounts/:id/reconcile', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'شناسه حساب نامعتبر است.' });
    return;
  }

  try {
    const [acc] = await db.select().from(cashAccounts).where(eq(cashAccounts.id, id)).limit(1);
    if (!acc) {
      res.status(404).json({ error: 'حساب یافت نشد.' });
      return;
    }

    const txList = await db.select().from(transactions);
    const computed = computeCashAccountBalance(acc.openingBalance, acc.id, txList);
    const statementBalance =
      req.body?.statementBalance !== undefined && req.body?.statementBalance !== ''
        ? parseTomanBigInt(String(req.body.statementBalance))
        : computed;

    const [updated] = await db
      .update(cashAccounts)
      .set({
        reconciledBalance: statementBalance,
        reconciledAt: todayIso(),
      })
      .where(eq(cashAccounts.id, id))
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'RECONCILE_CASH_ACCOUNT',
      entityType: 'CASH_ACCOUNT',
      entityId: id,
      summary: `تطبیق حساب ${acc.name} — مانده دفتر: ${computed.toString()} / صورت‌حساب: ${statementBalance.toString()}`,
    });

    res.json({
      account: toJsonSafe(updated),
      bookBalance: computed.toString(),
      statementBalance: statementBalance.toString(),
      difference: (statementBalance - computed).toString(),
    });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در تطبیق حساب.');
    res.status(status).json({ error: message });
  }
});

// ── Customers CRUD + Statement ──────────────────────────────────────────────
entityRouter.get('/customers', async (_req, res) => {
  try {
    const [rows, txList, checkList, contractList] = await Promise.all([
      db.select().from(customers).orderBy(desc(customers.createdAt)),
      db.select().from(transactions).orderBy(desc(transactions.txDate), desc(transactions.id)),
      db.select().from(checks).where(eq(checks.isDeleted, false)),
      db.select().from(installmentContracts),
    ]);

    const enriched = rows.map((c) => {
      const summary = computeCustomerBalance(c.id, txList);
      const relatedChecks = checkList.filter((ch) => ch.customerId === c.id);
      const relatedContracts = contractList.filter((ct) => ct.customerId === c.id);
      const statement = txList.filter((tx) => tx.entityType === 'CUSTOMER' && tx.entityId === c.id);
      return {
        ...c,
        totalObligations: summary.totalObligations,
        totalPayments: summary.totalPayments,
        receivableBalance: summary.receivableBalance,
        checksCount: relatedChecks.length,
        activeChecksCount: relatedChecks.filter((ch) => !['COLLECTED', 'SETTLED', 'RETURNED'].includes(ch.status)).length,
        contractsCount: relatedContracts.length,
        relatedChecks,
        relatedContracts,
        statement,
      };
    });

    res.json({ customers: toJsonSafe(enriched) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت فهرست مشتریان.');
    res.status(status).json({ error: message });
  }
});

const customerSchema = z.object({
  fullName: z.string().trim().min(2, 'نام مشتری الزامی است.'),
  phone: z.string().trim().min(7, 'شماره تماس معتبر نیست.'),
  nationalId: z.string().trim().optional().nullable(),
  address: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
});

entityRouter.post('/customers', async (req: AuthRequest, res) => {
  const parsed = customerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات مشتری نامعتبر است.' });
    return;
  }

  try {
    const [created] = await db
      .insert(customers)
      .values({
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
        nationalId: parsed.data.nationalId || null,
        address: parsed.data.address || null,
        notes: parsed.data.notes || null,
        createdBy: req.currentUser!.id,
      })
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'CREATE_CUSTOMER',
      entityType: 'CUSTOMER',
      entityId: created.id,
      summary: `ثبت مشتری جدید: ${created.fullName}`,
      afterData: created,
    });

    res.status(201).json({ customer: toJsonSafe(created) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت مشتری.');
    res.status(status).json({ error: message });
  }
});

entityRouter.patch('/customers/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = customerSchema.partial().safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'اطلاعات ویرایش مشتری نامعتبر است.' });
    return;
  }

  try {
    const [existing] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'مشتری یافت نشد.' });
      return;
    }

    const [updated] = await db
      .update(customers)
      .set({
        fullName: parsed.data.fullName ?? existing.fullName,
        phone: parsed.data.phone ?? existing.phone,
        nationalId: parsed.data.nationalId !== undefined ? parsed.data.nationalId : existing.nationalId,
        address: parsed.data.address !== undefined ? parsed.data.address : existing.address,
        notes: parsed.data.notes !== undefined ? parsed.data.notes : existing.notes,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, id))
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'UPDATE_CUSTOMER',
      entityType: 'CUSTOMER',
      entityId: id,
      summary: `ویرایش مشخصات مشتری: ${updated.fullName}`,
      beforeData: existing,
      afterData: updated,
    });

    res.json({ customer: toJsonSafe(updated) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ویرایش مشتری.');
    res.status(status).json({ error: message });
  }
});

entityRouter.delete('/customers/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const [existing] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
  if (!existing) {
    res.status(404).json({ error: 'مشتری یافت نشد.' });
    return;
  }

  if (req.currentUser!.role !== 'ADMIN') {
    const reason = String(req.body?.reason ?? 'درخواست غیرفعال‌سازی مشتری').trim();
    const [reqRow] = await db
      .insert(approvalRequests)
      .values({
        requestedBy: req.currentUser!.id,
        requestedByName: req.currentUser!.fullName,
        operationType: 'DELETE_CUSTOMER',
        targetTable: 'customers',
        targetId: id,
        summary: `درخواست غیرفعال‌سازی مشتری: ${existing.fullName}`,
        originalData: toJsonSafe(existing),
        proposedData: { isActive: false },
        reason,
      })
      .returning();
    res.status(202).json({ requiresApproval: true, approvalRequest: toJsonSafe(reqRow) });
    return;
  }

  try {
    const [updated] = await db
      .update(customers)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(customers.id, id))
      .returning();
    await writeAuditLog({
      actor: req.currentUser!,
      action: 'DEACTIVATE_CUSTOMER',
      entityType: 'CUSTOMER',
      entityId: id,
      summary: `غیرفعال‌سازی مشتری: ${existing.fullName}`,
      beforeData: existing,
      afterData: updated,
    });
    res.json({ customer: toJsonSafe(updated) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در غیرفعال‌سازی مشتری.');
    res.status(status).json({ error: message });
  }
});

// ── Colleagues CRUD + Summary ───────────────────────────────────────────────
entityRouter.get('/colleagues', async (_req, res) => {
  try {
    const [rows, txList, checkList] = await Promise.all([
      db.select().from(colleagues).orderBy(desc(colleagues.createdAt)),
      db.select().from(transactions).orderBy(desc(transactions.txDate), desc(transactions.id)),
      db.select().from(checks).where(eq(checks.isDeleted, false)),
    ]);

    const enriched = rows.map((col) => {
      const summary = computeColleagueSummary(col.id, txList);
      const relatedChecks = checkList.filter((ch) => ch.colleagueId === col.id);
      const statement = txList.filter((tx) => tx.entityType === 'COLLEAGUE' && tx.entityId === col.id);
      return {
        ...col,
        ...summary,
        checksCount: relatedChecks.length,
        relatedChecks,
        statement,
      };
    });

    res.json({ colleagues: toJsonSafe(enriched) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت فهرست همکاران.');
    res.status(status).json({ error: message });
  }
});

const colleagueSchema = z.object({
  fullName: z.string().trim().min(2, 'نام همکار الزامی است.'),
  companyName: z.string().trim().optional().nullable(),
  phone: z.string().trim().min(7, 'شماره تماس معتبر نیست.'),
  defaultCommissionRateBps: z.number().int().min(0).max(5000).optional(),
  notes: z.string().trim().optional().nullable(),
});

entityRouter.post('/colleagues', async (req: AuthRequest, res) => {
  const parsed = colleagueSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات همکار نامعتبر است.' });
    return;
  }

  try {
    const [created] = await db
      .insert(colleagues)
      .values({
        fullName: parsed.data.fullName,
        companyName: parsed.data.companyName || null,
        phone: parsed.data.phone,
        defaultCommissionRateBps: parsed.data.defaultCommissionRateBps ?? 0,
        notes: parsed.data.notes || null,
        createdBy: req.currentUser!.id,
      })
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'CREATE_COLLEAGUE',
      entityType: 'COLLEAGUE',
      entityId: created.id,
      summary: `ثبت همکار تجاری جدید: ${created.fullName}`,
      afterData: created,
    });

    res.status(201).json({ colleague: toJsonSafe(created) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت همکار.');
    res.status(status).json({ error: message });
  }
});

entityRouter.patch('/colleagues/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = colleagueSchema.partial().safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'اطلاعات ویرایش همکار نامعتبر است.' });
    return;
  }

  try {
    const [existing] = await db.select().from(colleagues).where(eq(colleagues.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'همکار یافت نشد.' });
      return;
    }

    const [updated] = await db
      .update(colleagues)
      .set({
        fullName: parsed.data.fullName ?? existing.fullName,
        companyName: parsed.data.companyName !== undefined ? parsed.data.companyName : existing.companyName,
        phone: parsed.data.phone ?? existing.phone,
        defaultCommissionRateBps:
          parsed.data.defaultCommissionRateBps ?? existing.defaultCommissionRateBps,
        notes: parsed.data.notes !== undefined ? parsed.data.notes : existing.notes,
        updatedAt: new Date(),
      })
      .where(eq(colleagues.id, id))
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'UPDATE_COLLEAGUE',
      entityType: 'COLLEAGUE',
      entityId: id,
      summary: `ویرایش همکار تجاری: ${updated.fullName}`,
      beforeData: existing,
      afterData: updated,
    });

    res.json({ colleague: toJsonSafe(updated) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ویرایش همکار.');
    res.status(status).json({ error: message });
  }
});

// ── Investors CRUD + Statement ──────────────────────────────────────────────
entityRouter.get('/investors', async (_req, res) => {
  try {
    const [rows, txList, assignments, checkList, bouncedList, repayments] = await Promise.all([
      db.select().from(investors).orderBy(desc(investors.createdAt)),
      db.select().from(transactions).orderBy(desc(transactions.txDate), desc(transactions.id)),
      db.select().from(checkAssignments),
      db.select().from(checks).where(eq(checks.isDeleted, false)),
      db.select().from(bouncedChecks),
      db.select().from(bouncedRepayments),
    ]);

    const enriched = rows.map((inv) => {
      const summary = computeInvestorSummary(inv.id, inv.initialCapital, txList, bouncedList, repayments);
      const assigned = assignments
        .filter((a) => a.investorId === inv.id && a.status !== 'CANCELLED')
        .map((a) => ({
          ...a,
          check: checkList.find((ch) => ch.id === a.checkId) ?? null,
        }));
      const statement = txList.filter((tx) => tx.entityType === 'INVESTOR' && tx.entityId === inv.id);
      return {
        ...inv,
        ...summary,
        assignedChecksCount: assigned.length,
        assignments: assigned,
        statement,
      };
    });

    res.json({ investors: toJsonSafe(enriched) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت فهرست سرمایه‌گذاران.');
    res.status(status).json({ error: message });
  }
});

const investorSchema = z.object({
  fullName: z.string().trim().min(2, 'نام سرمایه‌گذار الزامی است.'),
  phone: z.string().trim().min(7, 'شماره تماس معتبر نیست.'),
  defaultProfitRateBps: z.number().int().min(0).max(5000).optional(),
  initialCapital: z.string().optional(),
  bankInfo: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
});

entityRouter.post('/investors', async (req: AuthRequest, res) => {
  const parsed = investorSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات سرمایه‌گذار نامعتبر است.' });
    return;
  }

  try {
    const initialCapital = parsed.data.initialCapital ? parseTomanBigInt(parsed.data.initialCapital) : 0n;
    if (initialCapital < 0n) {
      res.status(400).json({ error: 'سرمایه اولیه نمی‌تواند منفی باشد.' });
      return;
    }

    const [created] = await db
      .insert(investors)
      .values({
        fullName: parsed.data.fullName,
        phone: parsed.data.phone,
        defaultProfitRateBps: parsed.data.defaultProfitRateBps ?? 0,
        initialCapital,
        bankInfo: parsed.data.bankInfo || null,
        notes: parsed.data.notes || null,
        createdBy: req.currentUser!.id,
      })
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'CREATE_INVESTOR',
      entityType: 'INVESTOR',
      entityId: created.id,
      summary: `ثبت سرمایه‌گذار جدید: ${created.fullName}`,
      afterData: created,
    });

    res.status(201).json({ investor: toJsonSafe(created) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت سرمایه‌گذار.');
    res.status(status).json({ error: message });
  }
});

// Updating investor default profit rate NEVER overwrites existing check assignment terms!
entityRouter.patch('/investors/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = investorSchema.partial().safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'اطلاعات ویرایش سرمایه‌گذار نامعتبر است.' });
    return;
  }

  try {
    const [existing] = await db.select().from(investors).where(eq(investors.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'سرمایه‌گذار یافت نشد.' });
      return;
    }

    const [updated] = await db
      .update(investors)
      .set({
        fullName: parsed.data.fullName ?? existing.fullName,
        phone: parsed.data.phone ?? existing.phone,
        defaultProfitRateBps: parsed.data.defaultProfitRateBps ?? existing.defaultProfitRateBps,
        bankInfo: parsed.data.bankInfo !== undefined ? parsed.data.bankInfo : existing.bankInfo,
        notes: parsed.data.notes !== undefined ? parsed.data.notes : existing.notes,
        updatedAt: new Date(),
      })
      .where(eq(investors.id, id))
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'UPDATE_INVESTOR',
      entityType: 'INVESTOR',
      entityId: id,
      summary: `ویرایش مشخصات سرمایه‌گذار: ${updated.fullName} (نرخ پیش‌فرض فقط برای واگذاری‌های جدید اعمال می‌شود)`,
      beforeData: existing,
      afterData: updated,
    });

    res.json({ investor: toJsonSafe(updated) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ویرایش سرمایه‌گذار.');
    res.status(status).json({ error: message });
  }
});
