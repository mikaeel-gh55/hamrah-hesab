import { Router } from 'express';
import { eq, desc, and, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  checks,
  checkStatusHistory,
  checkAssignments,
  bouncedChecks,
  bouncedRepayments,
  customers,
  colleagues,
  investors,
  cashAccounts,
  transactions,
  approvalRequests,
  businessSettings,
} from '../../db/schema.ts';
import { requireAuth, requireStaff, type AuthRequest } from '../auth.ts';
import { sanitizeDbError, toJsonSafe, writeAuditLog, generateTxCode } from '../helpers.ts';
import { validateCheckAssignmentTerms, computeBouncedRemaining } from '../finance.ts';
import { executeUpdateAssignment, executeCancelAssignment } from '../assignmentOps.ts';
import { parseTomanBigInt } from '../../shared/money.ts';
import { todayIso, addDaysIso } from '../../shared/jalali.ts';
import { ALLOWED_CHECK_TRANSITIONS, type CheckStatus } from '../../shared/types.ts';

export const checkRouter = Router();
checkRouter.use(requireAuth, requireStaff);

// Helper: dynamically classify active checks as DUE_SOON / OVERDUE when listing if still RECEIVED/ASSIGNED
async function getDueSoonWindowDays(): Promise<number> {
  const [s] = await db.select().from(businessSettings).limit(1);
  return s?.defaultDueSoonDays ?? 7;
}

// ── List Checks with Joins & Filters ────────────────────────────────────────
checkRouter.get('/checks', async (_req, res) => {
  try {
    const [checkRows, custRows, colRows, assignRows, invRows, bouncedRows, repRows, dueSoonDays] =
      await Promise.all([
        db.select().from(checks).where(eq(checks.isDeleted, false)).orderBy(desc(checks.maturityDate), desc(checks.id)),
        db.select().from(customers),
        db.select().from(colleagues),
        db.select().from(checkAssignments),
        db.select().from(investors),
        db.select().from(bouncedChecks),
        db.select().from(bouncedRepayments),
        getDueSoonWindowDays(),
      ]);

    const today = todayIso();
    const soonLimit = addDaysIso(today, dueSoonDays);

    const enriched = checkRows.map((ch) => {
      const assignment = assignRows.find((a) => a.checkId === ch.id && a.status !== 'CANCELLED') ?? null;
      const investor = assignment ? invRows.find((i) => i.id === assignment.investorId) ?? null : null;
      const customer = ch.customerId ? custRows.find((c) => c.id === ch.customerId) ?? null : null;
      const colleague = ch.colleagueId ? colRows.find((c) => c.id === ch.colleagueId) ?? null : null;
      const bounced = bouncedRows.find((b) => b.checkId === ch.id) ?? null;
      let bouncedPaid = 0n;
      let bouncedRemaining = 0n;
      if (bounced) {
        bouncedPaid = repRows
          .filter((r) => r.bouncedCheckId === bounced.id)
          .reduce((acc, r) => acc + r.amount, 0n);
        bouncedRemaining = computeBouncedRemaining(
          bounced.recoursePolicy,
          bounced.expectedReimbursement,
          bouncedPaid,
        ).remaining;
      }

      // Dynamic due warning flag (does not silently mutate stored status)
      const isDueSoon =
        ['RECEIVED', 'ASSIGNED', 'DUE_SOON'].includes(ch.status) &&
        ch.maturityDate >= today &&
        ch.maturityDate <= soonLimit;
      const isOverdue =
        ['RECEIVED', 'ASSIGNED', 'DUE_SOON', 'OVERDUE'].includes(ch.status) &&
        ch.maturityDate < today;

      return {
        ...ch,
        customerName: customer?.fullName ?? null,
        colleagueName: colleague?.fullName ?? null,
        assignment: assignment
          ? {
              ...assignment,
              investorName: investor?.fullName ?? null,
            }
          : null,
        bounced: bounced
          ? {
              ...bounced,
              investorName: invRows.find((i) => i.id === bounced.investorId)?.fullName ?? null,
              paidTotal: bouncedPaid,
              remainingObligation: bouncedRemaining,
            }
          : null,
        isDueSoon,
        isOverdue,
      };
    });

    res.json({ checks: toJsonSafe(enriched) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت فهرست چک‌ها.');
    res.status(status).json({ error: message });
  }
});

// ── Single Check Detail ─────────────────────────────────────────────────────
checkRouter.get('/checks/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'شناسه چک نامعتبر است.' });
    return;
  }

  try {
    const [ch] = await db
      .select()
      .from(checks)
      .where(and(eq(checks.id, id), eq(checks.isDeleted, false)))
      .limit(1);

    if (!ch) {
      res.status(404).json({ error: 'چک یافت نشد.' });
      return;
    }

    const [history, assignmentRows, bouncedRows, invRows, custRows, colRows, txRows] = await Promise.all([
      db.select().from(checkStatusHistory).where(eq(checkStatusHistory.checkId, id)).orderBy(desc(checkStatusHistory.createdAt)),
      db.select().from(checkAssignments).where(and(eq(checkAssignments.checkId, id), ne(checkAssignments.status, 'CANCELLED'))).limit(1),
      db.select().from(bouncedChecks).where(eq(bouncedChecks.checkId, id)).limit(1),
      db.select().from(investors),
      ch.customerId ? db.select().from(customers).where(eq(customers.id, ch.customerId)).limit(1) : Promise.resolve([]),
      ch.colleagueId ? db.select().from(colleagues).where(eq(colleagues.id, ch.colleagueId)).limit(1) : Promise.resolve([]),
      db.select().from(transactions).where(eq(transactions.checkId, id)).orderBy(desc(transactions.createdAt)),
    ]);

    const assignment = assignmentRows[0] ?? null;
    const bounced = bouncedRows[0] ?? null;
    let repayments: (typeof bouncedRepayments.$inferSelect)[] = [];
    let bouncedPaid = 0n;
    let bouncedRemaining = 0n;
    if (bounced) {
      repayments = await db
        .select()
        .from(bouncedRepayments)
        .where(eq(bouncedRepayments.bouncedCheckId, bounced.id))
        .orderBy(desc(bouncedRepayments.repaymentDate), desc(bouncedRepayments.id));
      bouncedPaid = repayments.reduce((acc, r) => acc + r.amount, 0n);
      bouncedRemaining = computeBouncedRemaining(
        bounced.recoursePolicy,
        bounced.expectedReimbursement,
        bouncedPaid,
      ).remaining;
    }

    res.json({
      check: toJsonSafe({
        ...ch,
        customerName: custRows[0]?.fullName ?? null,
        colleagueName: colRows[0]?.fullName ?? null,
        assignment: assignment
          ? {
              ...assignment,
              investorName: invRows.find((i) => i.id === assignment.investorId)?.fullName ?? null,
            }
          : null,
        bounced: bounced
          ? {
              ...bounced,
              investorName: invRows.find((i) => i.id === bounced.investorId)?.fullName ?? null,
              paidTotal: bouncedPaid,
              remainingObligation: bouncedRemaining,
              repayments,
            }
          : null,
        history,
        transactions: txRows,
      }),
    });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت جزئیات چک.');
    res.status(status).json({ error: message });
  }
});

// ── Create Check (with Duplicate Sayad ID & Number+Bank Prevention) ─────────
const createCheckSchema = z.object({
  checkNumber: z.string().trim().min(2, 'شماره چک الزامی است.'),
  sayadId: z.string().trim().optional().nullable(),
  issuerName: z.string().trim().min(2, 'نام صادرکننده الزامی است.'),
  issuerPhone: z.string().trim().optional().nullable(),
  bankName: z.string().trim().min(2, 'نام بانک الزامی است.'),
  bankBranch: z.string().trim().optional().nullable(),
  accountNumber: z.string().trim().optional().nullable(),
  amount: z.string().min(1, 'مبلغ چک الزامی است.'),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاریخ صدور نامعتبر است.'),
  maturityDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاریخ سررسید نامعتبر است.'),
  receivedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاریخ دریافت نامعتبر است.'),
  purpose: z.string().trim().optional().nullable(),
  relatedEntityType: z.enum(['CUSTOMER', 'COLLEAGUE']).optional().nullable(),
  customerId: z.number().int().positive().optional().nullable(),
  colleagueId: z.number().int().positive().optional().nullable(),
  contractId: z.number().int().positive().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  frontImageRef: z.string().trim().optional().nullable(),
  backImageRef: z.string().trim().optional().nullable(),
  idempotencyKey: z.string().trim().optional(),
});

checkRouter.post('/checks', async (req: AuthRequest, res) => {
  const parsed = createCheckSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات چک نامعتبر است.' });
    return;
  }

  try {
    const amount = parseTomanBigInt(parsed.data.amount);
    if (amount <= 0n) {
      res.status(400).json({ error: 'مبلغ چک باید بزرگ‌تر از صفر باشد.' });
      return;
    }

    const sayadClean = parsed.data.sayadId ? parsed.data.sayadId.replace(/\s+/g, '') : null;
    if (sayadClean && !/^\d{16}$/.test(sayadClean)) {
      res.status(400).json({ error: 'شناسه صیاد باید دقیقاً ۱۶ رقم باشد.' });
      return;
    }

    // Duplicate prevention: Sayad ID or same (checkNumber + bankName)
    if (sayadClean) {
      const dupSayad = await db
        .select({ id: checks.id })
        .from(checks)
        .where(and(eq(checks.sayadId, sayadClean), eq(checks.isDeleted, false)))
        .limit(1);
      if (dupSayad.length > 0) {
        res.status(409).json({ error: 'چکی با این شناسه صیاد قبلاً در سیستم ثبت شده است.' });
        return;
      }
    }

    const dupNumBank = await db
      .select({ id: checks.id })
      .from(checks)
      .where(
        and(
          eq(checks.checkNumber, parsed.data.checkNumber),
          eq(checks.bankName, parsed.data.bankName),
          eq(checks.isDeleted, false),
        ),
      )
      .limit(1);
    if (dupNumBank.length > 0) {
      res.status(409).json({ error: 'چکی با همین شماره چک و نام بانک قبلاً ثبت شده است.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(checks)
        .values({
          checkNumber: parsed.data.checkNumber,
          sayadId: sayadClean,
          issuerName: parsed.data.issuerName,
          issuerPhone: parsed.data.issuerPhone || null,
          bankName: parsed.data.bankName,
          bankBranch: parsed.data.bankBranch || null,
          accountNumber: parsed.data.accountNumber || null,
          amount,
          issueDate: parsed.data.issueDate,
          maturityDate: parsed.data.maturityDate,
          receivedDate: parsed.data.receivedDate,
          purpose: parsed.data.purpose || null,
          relatedEntityType: parsed.data.relatedEntityType ?? null,
          customerId: parsed.data.relatedEntityType === 'CUSTOMER' ? parsed.data.customerId ?? null : null,
          colleagueId: parsed.data.relatedEntityType === 'COLLEAGUE' ? parsed.data.colleagueId ?? null : null,
          contractId: parsed.data.contractId ?? null,
          status: 'RECEIVED',
          notes: parsed.data.notes || null,
          frontImageRef: parsed.data.frontImageRef || null,
          backImageRef: parsed.data.backImageRef || null,
          createdBy: req.currentUser!.id,
        })
        .returning();

      await tx.insert(checkStatusHistory).values({
        checkId: row.id,
        fromStatus: null,
        toStatus: 'RECEIVED',
        reason: 'ثبت اولیه چک در سیستم',
        changedBy: req.currentUser!.id,
        changedByName: req.currentUser!.fullName,
      });

      // If check received from colleague, record COLLEAGUE_CHECK_RECEIPT (face value — clearly separate from cash paid!)
      if (row.colleagueId) {
        await tx.insert(transactions).values({
          txCode: generateTxCode('COL'),
          txType: 'COLLEAGUE_CHECK_RECEIPT',
          amount: row.amount,
          direction: 'INTERNAL',
          txDate: row.receivedDate,
          entityType: 'COLLEAGUE',
          entityId: row.colleagueId,
          checkId: row.id,
          description: `دریافت چک شماره ${row.checkNumber} (${row.bankName}) از همکار`,
          idempotencyKey: parsed.data.idempotencyKey ? `${parsed.data.idempotencyKey}-col` : undefined,
          createdBy: req.currentUser!.id,
          createdByName: req.currentUser!.fullName,
          auditRef: `CHECK-${row.id}`,
        });
      }

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action: 'CREATE_CHECK',
        entityType: 'CHECK',
        entityId: row.id,
        summary: `ثبت چک جدید شماره ${row.checkNumber} — مبلغ ${amount.toString()} تومان`,
        afterData: row,
      });

      return row;
    });

    res.status(201).json({ check: toJsonSafe(created) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت چک.');
    res.status(status).json({ error: message });
  }
});

// ── Update Check Image Reference Metadata (non-sensitive device-local ref) ──
checkRouter.patch('/checks/:id/image-refs', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'شناسه چک نامعتبر است.' });
    return;
  }

  try {
    const [existing] = await db.select().from(checks).where(eq(checks.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'چک یافت نشد.' });
      return;
    }

    const patch: Partial<typeof checks.$inferInsert> = { updatedAt: new Date() };
    if (req.body?.frontImageRef !== undefined) patch.frontImageRef = req.body.frontImageRef || null;
    if (req.body?.backImageRef !== undefined) patch.backImageRef = req.body.backImageRef || null;

    const [updated] = await db.update(checks).set(patch).where(eq(checks.id, id)).returning();
    res.json({ check: toJsonSafe(updated) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در به‌روزرسانی مرجع تصویر.');
    res.status(status).json({ error: message });
  }
});

// ── Update Check (Sensitive changes by ACCOUNTANT require Admin approval!) ─
checkRouter.patch('/checks/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'شناسه چک نامعتبر است.' });
    return;
  }

  try {
    const [existing] = await db
      .select()
      .from(checks)
      .where(and(eq(checks.id, id), eq(checks.isDeleted, false)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'چک یافت نشد.' });
      return;
    }

    const proposed: Record<string, unknown> = {};
    if (req.body.amount !== undefined) proposed.amount = parseTomanBigInt(String(req.body.amount)).toString();
    if (req.body.checkNumber !== undefined) proposed.checkNumber = String(req.body.checkNumber).trim();
    if (req.body.sayadId !== undefined) proposed.sayadId = req.body.sayadId ? String(req.body.sayadId).trim() : null;
    if (req.body.issuerName !== undefined) proposed.issuerName = String(req.body.issuerName).trim();
    if (req.body.issuerPhone !== undefined) proposed.issuerPhone = req.body.issuerPhone ? String(req.body.issuerPhone).trim() : null;
    if (req.body.bankName !== undefined) proposed.bankName = String(req.body.bankName).trim();
    if (req.body.bankBranch !== undefined) proposed.bankBranch = req.body.bankBranch ? String(req.body.bankBranch).trim() : null;
    if (req.body.accountNumber !== undefined) proposed.accountNumber = req.body.accountNumber ? String(req.body.accountNumber).trim() : null;
    if (req.body.issueDate !== undefined) proposed.issueDate = String(req.body.issueDate);
    if (req.body.maturityDate !== undefined) proposed.maturityDate = String(req.body.maturityDate);
    if (req.body.purpose !== undefined) proposed.purpose = req.body.purpose ? String(req.body.purpose).trim() : null;
    if (req.body.notes !== undefined) proposed.notes = req.body.notes ? String(req.body.notes).trim() : null;

    if (req.currentUser!.role !== 'ADMIN') {
      const reason = String(req.body.reason ?? '').trim();
      if (!reason) {
        res.status(400).json({ error: 'حسابدار برای ویرایش اطلاعات چک باید دلیل درخواست را ثبت کند.' });
        return;
      }

      const [approval] = await db
        .insert(approvalRequests)
        .values({
          requestedBy: req.currentUser!.id,
          requestedByName: req.currentUser!.fullName,
          operationType: 'UPDATE_CHECK',
          targetTable: 'checks',
          targetId: id,
          summary: `درخواست ویرایش چک شماره ${existing.checkNumber}`,
          originalData: toJsonSafe({
            checkNumber: existing.checkNumber,
            sayadId: existing.sayadId,
            amount: existing.amount,
            issuerName: existing.issuerName,
            bankName: existing.bankName,
            maturityDate: existing.maturityDate,
            notes: existing.notes,
          }),
          proposedData: proposed,
          reason,
        })
        .returning();

      await writeAuditLog({
        actor: req.currentUser!,
        action: 'REQUEST_UPDATE_CHECK',
        entityType: 'CHECK',
        entityId: id,
        summary: `ارسال درخواست ویرایش چک ${existing.checkNumber} جهت تایید مدیر`,
        approvalRequestId: approval.id,
      });

      res.status(202).json({
        requiresApproval: true,
        approvalRequest: toJsonSafe(approval),
        message: 'درخواست ویرایش ثبت شد و پس از تایید مدیر اعمال خواهد شد.',
      });
      return;
    }

    // ADMIN executes directly with audit log
    const dbPatch: Partial<typeof checks.$inferInsert> = { updatedAt: new Date() };
    if (proposed.amount !== undefined) dbPatch.amount = BigInt(proposed.amount as string);
    if (proposed.checkNumber !== undefined) dbPatch.checkNumber = proposed.checkNumber as string;
    if (proposed.sayadId !== undefined) dbPatch.sayadId = proposed.sayadId as string | null;
    if (proposed.issuerName !== undefined) dbPatch.issuerName = proposed.issuerName as string;
    if (proposed.issuerPhone !== undefined) dbPatch.issuerPhone = proposed.issuerPhone as string | null;
    if (proposed.bankName !== undefined) dbPatch.bankName = proposed.bankName as string;
    if (proposed.bankBranch !== undefined) dbPatch.bankBranch = proposed.bankBranch as string | null;
    if (proposed.accountNumber !== undefined) dbPatch.accountNumber = proposed.accountNumber as string | null;
    if (proposed.issueDate !== undefined) dbPatch.issueDate = proposed.issueDate as string;
    if (proposed.maturityDate !== undefined) dbPatch.maturityDate = proposed.maturityDate as string;
    if (proposed.purpose !== undefined) dbPatch.purpose = proposed.purpose as string | null;
    if (proposed.notes !== undefined) dbPatch.notes = proposed.notes as string | null;

    const [updated] = await db.update(checks).set(dbPatch).where(eq(checks.id, id)).returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'UPDATE_CHECK',
      entityType: 'CHECK',
      entityId: id,
      summary: `ویرایش مستقیم چک شماره ${updated.checkNumber} توسط مدیر`,
      beforeData: existing,
      afterData: updated,
    });

    res.json({ check: toJsonSafe(updated) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ویرایش چک.');
    res.status(status).json({ error: message });
  }
});

// ── Delete Check (Soft delete; ACCOUNTANT MUST go through approval) ─────────
checkRouter.delete('/checks/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'شناسه چک نامعتبر است.' });
    return;
  }

  try {
    const [existing] = await db
      .select()
      .from(checks)
      .where(and(eq(checks.id, id), eq(checks.isDeleted, false)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'چک یافت نشد.' });
      return;
    }

    if (req.currentUser!.role !== 'ADMIN') {
      const reason = String(req.body?.reason ?? '').trim();
      if (!reason) {
        res.status(400).json({ error: 'ثبت دلیل برای درخواست حذف چک الزامی است.' });
        return;
      }

      const [approval] = await db
        .insert(approvalRequests)
        .values({
          requestedBy: req.currentUser!.id,
          requestedByName: req.currentUser!.fullName,
          operationType: 'DELETE_CHECK',
          targetTable: 'checks',
          targetId: id,
          summary: `درخواست حذف چک شماره ${existing.checkNumber} (${existing.bankName})`,
          originalData: toJsonSafe(existing),
          proposedData: { isDeleted: true },
          reason,
        })
        .returning();

      await writeAuditLog({
        actor: req.currentUser!,
        action: 'REQUEST_DELETE_CHECK',
        entityType: 'CHECK',
        entityId: id,
        summary: `درخواست حذف چک شماره ${existing.checkNumber} جهت تایید مدیر`,
        approvalRequestId: approval.id,
      });

      res.status(202).json({
        requiresApproval: true,
        approvalRequest: toJsonSafe(approval),
        message: 'درخواست حذف چک ثبت شد و منتظر تایید مدیر است.',
      });
      return;
    }

    await db.update(checks).set({ isDeleted: true, updatedAt: new Date() }).where(eq(checks.id, id));

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'DELETE_CHECK',
      entityType: 'CHECK',
      entityId: id,
      summary: `حذف چک شماره ${existing.checkNumber} توسط مدیر`,
      beforeData: existing,
    });

    res.json({ ok: true, message: 'چک با موفقیت حذف شد.' });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در حذف چک.');
    res.status(status).json({ error: message });
  }
});

// ── Check Assignment to Investor ────────────────────────────────────────────
checkRouter.get('/assignments', async (_req, res) => {
  try {
    const [rows, checkRows, invRows] = await Promise.all([
      db.select().from(checkAssignments).orderBy(desc(checkAssignments.createdAt)),
      db.select().from(checks).where(eq(checks.isDeleted, false)),
      db.select().from(investors),
    ]);

    const enriched = rows.map((a) => {
      const ch = checkRows.find((c) => c.id === a.checkId);
      const inv = invRows.find((i) => i.id === a.investorId);
      return {
        ...a,
        checkNumber: ch?.checkNumber ?? null,
        bankName: ch?.bankName ?? null,
        maturityDate: ch?.maturityDate ?? null,
        checkStatus: ch?.status ?? null,
        investorName: inv?.fullName ?? null,
      };
    });

    res.json({ assignments: toJsonSafe(enriched) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت واگذاری‌ها.');
    res.status(status).json({ error: message });
  }
});

const assignSchema = z.object({
  checkId: z.number().int().positive(),
  investorId: z.number().int().positive(),
  assignmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cashAdvance: z.string().min(1),
  investorProfit: z.string().min(1),
  settlementTerms: z.string().trim().optional().nullable(),
  cashAccountId: z.number().int().positive().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  idempotencyKey: z.string().trim().optional(),
});

checkRouter.post('/assignments', async (req: AuthRequest, res) => {
  const parsed = assignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات واگذاری نامعتبر است.' });
    return;
  }

  try {
    const cashAdvance = parseTomanBigInt(parsed.data.cashAdvance);
    const investorProfit = parseTomanBigInt(parsed.data.investorProfit);

    const result = await db.transaction(async (tx) => {
      const [ch] = await tx
        .select()
        .from(checks)
        .where(and(eq(checks.id, parsed.data.checkId), eq(checks.isDeleted, false)))
        .limit(1);
      if (!ch) return { status: 404 as const, error: 'چک انتخاب‌شده یافت نشد.' };

      const [inv] = await tx
        .select()
        .from(investors)
        .where(eq(investors.id, parsed.data.investorId))
        .limit(1);
      if (!inv) return { status: 404 as const, error: 'سرمایه‌گذار انتخاب‌شده یافت نشد.' };

      // Check accidental duplicate assignment
      const existingAssign = await tx
        .select({ id: checkAssignments.id })
        .from(checkAssignments)
        .where(and(eq(checkAssignments.checkId, ch.id), ne(checkAssignments.status, 'CANCELLED')))
        .limit(1);
      if (existingAssign.length > 0) {
        return { status: 409 as const, error: 'این چک قبلاً به یک سرمایه‌گذار واگذار شده است.' };
      }

      // Mandatory formula: Cash Advance + Investor Profit = Check Face Amount
      const validation = validateCheckAssignmentTerms(ch.amount, cashAdvance, investorProfit);
      if (!validation.valid) {
        return { status: 400 as const, error: validation.error! };
      }

      // Resolve cash account
      let accountId = parsed.data.cashAccountId ?? null;
      if (!accountId) {
        const [firstAcc] = await tx.select().from(cashAccounts).limit(1);
        accountId = firstAcc?.id ?? null;
      }

      const [assignment] = await tx
        .insert(checkAssignments)
        .values({
          checkId: ch.id,
          investorId: inv.id,
          assignmentDate: parsed.data.assignmentDate,
          faceAmount: ch.amount,
          cashAdvance,
          investorProfit,
          settlementTerms: parsed.data.settlementTerms || null,
          status: 'ACTIVE',
          cashAccountId: accountId,
          notes: parsed.data.notes || null,
          createdBy: req.currentUser!.id,
        })
        .returning();

      const fromStatus = ch.status;
      await tx
        .update(checks)
        .set({ status: 'ASSIGNED', updatedAt: new Date() })
        .where(eq(checks.id, ch.id));

      await tx.insert(checkStatusHistory).values({
        checkId: ch.id,
        fromStatus,
        toStatus: 'ASSIGNED',
        reason: `واگذاری به سرمایه‌گذار ${inv.fullName}`,
        changedBy: req.currentUser!.id,
        changedByName: req.currentUser!.fullName,
      });

      // Record cash advance inflow from investor
      if (cashAdvance > 0n) {
        await tx.insert(transactions).values({
          txCode: generateTxCode('ADV'),
          txType: 'CHECK_ASSIGNMENT_ADVANCE',
          amount: cashAdvance,
          direction: 'IN',
          txDate: parsed.data.assignmentDate,
          cashAccountId: accountId,
          entityType: 'INVESTOR',
          entityId: inv.id,
          checkId: ch.id,
          assignmentId: assignment.id,
          description: `پیش‌پرداخت نقدی واگذاری چک #${ch.checkNumber} از ${inv.fullName}`,
          idempotencyKey: parsed.data.idempotencyKey ? `${parsed.data.idempotencyKey}-adv` : undefined,
          createdBy: req.currentUser!.id,
          createdByName: req.currentUser!.fullName,
          auditRef: `ASSIGN-${assignment.id}`,
        });
      }

      // Record investor profit obligation (non-cash accounting obligation)
      if (investorProfit > 0n) {
        await tx.insert(transactions).values({
          txCode: generateTxCode('PRF'),
          txType: 'INVESTOR_PROFIT_OBLIGATION',
          amount: investorProfit,
          direction: 'INTERNAL',
          txDate: parsed.data.assignmentDate,
          entityType: 'INVESTOR',
          entityId: inv.id,
          checkId: ch.id,
          assignmentId: assignment.id,
          description: `سود توافقی سرمایه‌گذار (${inv.fullName}) بابت چک #${ch.checkNumber}`,
          idempotencyKey: parsed.data.idempotencyKey ? `${parsed.data.idempotencyKey}-prf` : undefined,
          createdBy: req.currentUser!.id,
          createdByName: req.currentUser!.fullName,
          auditRef: `ASSIGN-${assignment.id}`,
        });
      }

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action: 'ASSIGN_CHECK',
        entityType: 'CHECK_ASSIGNMENT',
        entityId: assignment.id,
        summary: `واگذاری چک #${ch.checkNumber} به ${inv.fullName} (نقدی: ${cashAdvance.toString()} + سود: ${investorProfit.toString()} = ${ch.amount.toString()})`,
        afterData: assignment,
      });

      return { assignment };
    });

    if ('error' in result) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }

    res.status(201).json({ assignment: toJsonSafe(result.assignment) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت واگذاری چک.');
    res.status(status).json({ error: message });
  }
});

// ── Mark Physical Check Stub as Handed Over (locks edit/delete) ─────────────
const handoverSchema = z.object({
  handedOverDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().trim().max(500).optional().nullable(),
});

checkRouter.post('/assignments/:id/handover', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'شناسه واگذاری نامعتبر است.' });
    return;
  }

  const parsed = handoverSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات تحویل نامعتبر است.' });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(checkAssignments)
        .where(eq(checkAssignments.id, id))
        .limit(1);
      if (!existing) return { status: 404 as const, error: 'رکورد واگذاری یافت نشد.' };
      if (existing.status !== 'ACTIVE') {
        return { status: 409 as const, error: 'فقط برای واگذاری‌های فعال می‌توان تحویل لاشه چک را ثبت کرد.' };
      }
      if (existing.physicalHandedOver) {
        return { status: 409 as const, error: 'تحویل لاشه چک قبلاً ثبت شده است.' };
      }

      const handedOverDate = parsed.data.handedOverDate ?? todayIso();
      const [updated] = await tx
        .update(checkAssignments)
        .set({
          physicalHandedOver: true,
          physicalHandedOverAt: handedOverDate,
          updatedAt: new Date(),
        })
        .where(eq(checkAssignments.id, id))
        .returning();

      const [ch] = await tx.select().from(checks).where(eq(checks.id, existing.checkId)).limit(1);
      await tx.insert(checkStatusHistory).values({
        checkId: existing.checkId,
        fromStatus: ch?.status ?? 'ASSIGNED',
        toStatus: ch?.status ?? 'ASSIGNED',
        reason: parsed.data.note?.trim()
          ? `تحویل لاشه چک به سرمایه‌گذار — ${parsed.data.note.trim()}`
          : 'تحویل لاشه چک به سرمایه‌گذار (قفل اصلاح/حذف واگذاری)',
        changedBy: req.currentUser!.id,
        changedByName: req.currentUser!.fullName,
      });

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action: 'HANDOVER_PHYSICAL_CHECK',
        entityType: 'CHECK_ASSIGNMENT',
        entityId: id,
        summary: `ثبت تحویل لاشه چک #${ch?.checkNumber ?? existing.checkId} به سرمایه‌گذار`,
        beforeData: { physicalHandedOver: false },
        afterData: { physicalHandedOver: true, physicalHandedOverAt: handedOverDate },
      });

      return { assignment: updated };
    });

    if ('error' in result) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }

    res.json({ assignment: toJsonSafe(result.assignment) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت تحویل لاشه چک.');
    res.status(status).json({ error: message });
  }
});

// ── Edit Check Assignment (ONLY before physical check handover) ─────────────
const updateAssignSchema = z.object({
  investorId: z.number().int().positive(),
  assignmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cashAdvance: z.string().min(1),
  investorProfit: z.string().min(1),
  settlementTerms: z.string().trim().optional().nullable(),
  cashAccountId: z.number().int().positive().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  reason: z.string().trim().optional(),
});

checkRouter.patch('/assignments/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'شناسه واگذاری نامعتبر است.' });
    return;
  }

  const parsed = updateAssignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات اصلاح واگذاری نامعتبر است.' });
    return;
  }

  try {
    const [existing] = await db
      .select()
      .from(checkAssignments)
      .where(eq(checkAssignments.id, id))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'رکورد واگذاری یافت نشد.' });
      return;
    }
    if (existing.status !== 'ACTIVE') {
      res.status(409).json({ error: 'فقط واگذاری‌های فعال قابل اصلاح هستند.' });
      return;
    }
    if (existing.physicalHandedOver) {
      res.status(409).json({
        error: 'لاشه چک به سرمایه‌گذار تحویل داده شده است و دیگر امکان اصلاح واگذاری وجود ندارد.',
      });
      return;
    }

    const cashAdvance = parseTomanBigInt(parsed.data.cashAdvance);
    const investorProfit = parseTomanBigInt(parsed.data.investorProfit);
    const validation = validateCheckAssignmentTerms(existing.faceAmount, cashAdvance, investorProfit);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error! });
      return;
    }

    if (req.currentUser!.role !== 'ADMIN') {
      const reason = String(parsed.data.reason ?? '').trim();
      if (!reason) {
        res.status(400).json({ error: 'حسابدار برای درخواست اصلاح واگذاری باید دلیل را وارد کند.' });
        return;
      }

      const [ch] = await db.select().from(checks).where(eq(checks.id, existing.checkId)).limit(1);
      const [approval] = await db
        .insert(approvalRequests)
        .values({
          requestedBy: req.currentUser!.id,
          requestedByName: req.currentUser!.fullName,
          operationType: 'UPDATE_ASSIGNMENT',
          targetTable: 'check_assignments',
          targetId: id,
          summary: `درخواست اصلاح واگذاری چک #${ch?.checkNumber ?? existing.checkId} (پیش از تحویل لاشه چک)`,
          originalData: toJsonSafe({
            investorId: existing.investorId,
            assignmentDate: existing.assignmentDate,
            cashAdvance: existing.cashAdvance,
            investorProfit: existing.investorProfit,
            cashAccountId: existing.cashAccountId,
            settlementTerms: existing.settlementTerms,
            notes: existing.notes,
          }),
          proposedData: toJsonSafe({
            investorId: parsed.data.investorId,
            assignmentDate: parsed.data.assignmentDate,
            cashAdvance,
            investorProfit,
            cashAccountId: parsed.data.cashAccountId ?? existing.cashAccountId,
            settlementTerms: parsed.data.settlementTerms ?? null,
            notes: parsed.data.notes ?? null,
          }),
          reason,
        })
        .returning();

      await writeAuditLog({
        actor: req.currentUser!,
        action: 'REQUEST_UPDATE_ASSIGNMENT',
        entityType: 'CHECK_ASSIGNMENT',
        entityId: id,
        summary: `ارسال درخواست اصلاح واگذاری چک #${ch?.checkNumber ?? existing.checkId} جهت تایید مدیر`,
        approvalRequestId: approval.id,
      });

      res.status(202).json({
        requiresApproval: true,
        approvalRequest: toJsonSafe(approval),
        message: 'درخواست اصلاح واگذاری ثبت شد و پس از تایید مدیر اعمال خواهد شد.',
      });
      return;
    }

    const result = await db.transaction((tx) =>
      executeUpdateAssignment(
        tx,
        id,
        {
          investorId: parsed.data.investorId,
          assignmentDate: parsed.data.assignmentDate,
          cashAdvance,
          investorProfit,
          cashAccountId: parsed.data.cashAccountId ?? null,
          settlementTerms: parsed.data.settlementTerms ?? null,
          notes: parsed.data.notes ?? null,
        },
        req.currentUser!,
        parsed.data.reason?.trim() || 'اصلاح توسط مدیر',
        `ASSIGN-UPD-${id}-${Date.now()}`,
      ),
    );

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({ assignment: toJsonSafe(result.assignment), message: 'واگذاری چک با موفقیت اصلاح شد.' });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در اصلاح واگذاری چک.');
    res.status(status).json({ error: message });
  }
});

// ── Cancel / Delete Check Assignment (ONLY before physical check handover) ──
checkRouter.delete('/assignments/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'شناسه واگذاری نامعتبر است.' });
    return;
  }

  try {
    const [existing] = await db
      .select()
      .from(checkAssignments)
      .where(eq(checkAssignments.id, id))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'رکورد واگذاری یافت نشد.' });
      return;
    }
    if (existing.status !== 'ACTIVE') {
      res.status(409).json({ error: 'فقط واگذاری‌های فعال قابل لغو یا حذف هستند.' });
      return;
    }
    if (existing.physicalHandedOver) {
      res.status(409).json({
        error: 'لاشه چک به سرمایه‌گذار تحویل داده شده است و دیگر امکان حذف یا لغو واگذاری وجود ندارد.',
      });
      return;
    }

    const reason = String(req.body?.reason ?? '').trim();
    if (req.currentUser!.role !== 'ADMIN') {
      if (!reason) {
        res.status(400).json({ error: 'ثبت دلیل برای درخواست حذف واگذاری الزامی است.' });
        return;
      }

      const [ch] = await db.select().from(checks).where(eq(checks.id, existing.checkId)).limit(1);
      const [approval] = await db
        .insert(approvalRequests)
        .values({
          requestedBy: req.currentUser!.id,
          requestedByName: req.currentUser!.fullName,
          operationType: 'DELETE_ASSIGNMENT',
          targetTable: 'check_assignments',
          targetId: id,
          summary: `درخواست لغو/حذف واگذاری چک #${ch?.checkNumber ?? existing.checkId} (پیش از تحویل لاشه چک)`,
          originalData: toJsonSafe(existing),
          proposedData: { status: 'CANCELLED', revertCheckStatus: 'RECEIVED' },
          reason,
        })
        .returning();

      await writeAuditLog({
        actor: req.currentUser!,
        action: 'REQUEST_DELETE_ASSIGNMENT',
        entityType: 'CHECK_ASSIGNMENT',
        entityId: id,
        summary: `ارسال درخواست حذف واگذاری چک #${ch?.checkNumber ?? existing.checkId} جهت تایید مدیر`,
        approvalRequestId: approval.id,
      });

      res.status(202).json({
        requiresApproval: true,
        approvalRequest: toJsonSafe(approval),
        message: 'درخواست لغو واگذاری ثبت شد و منتظر تایید مدیر است.',
      });
      return;
    }

    const result = await db.transaction((tx) =>
      executeCancelAssignment(
        tx,
        id,
        req.currentUser!,
        reason || 'لغو توسط مدیر',
        `ASSIGN-DEL-${id}-${Date.now()}`,
      ),
    );

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({
      ok: true,
      assignment: toJsonSafe(result.assignment),
      message: 'واگذاری لغو شد، اسناد مالی آن معکوس گردید و چک به وضعیت دریافت‌شده بازگشت.',
    });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در لغو واگذاری چک.');
    res.status(status).json({ error: message });
  }
});

// ── Record Check Collection ─────────────────────────────────────────────────
checkRouter.post('/checks/:id/collect', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const collectedDate = String(req.body?.collectedDate ?? todayIso());
  const cashAccountId = req.body?.cashAccountId ? Number(req.body.cashAccountId) : null;
  const note = String(req.body?.note ?? '').trim();

  try {
    const result = await db.transaction(async (tx) => {
      const [ch] = await tx
        .select()
        .from(checks)
        .where(and(eq(checks.id, id), eq(checks.isDeleted, false)))
        .limit(1);
      if (!ch) return { status: 404 as const, error: 'چک یافت نشد.' };

      const allowed = ALLOWED_CHECK_TRANSITIONS[ch.status as CheckStatus] ?? [];
      if (!allowed.includes('COLLECTED')) {
        return { status: 400 as const, error: `امکان تغییر وضعیت چک از «${ch.status}» به «وصول‌شده» وجود ندارد.` };
      }

      let accountId = cashAccountId;
      if (!accountId) {
        const [firstAcc] = await tx.select().from(cashAccounts).limit(1);
        accountId = firstAcc?.id ?? null;
      }

      const [updated] = await tx
        .update(checks)
        .set({ status: 'COLLECTED', collectedAt: collectedDate, updatedAt: new Date() })
        .where(eq(checks.id, id))
        .returning();

      await tx.insert(checkStatusHistory).values({
        checkId: id,
        fromStatus: ch.status,
        toStatus: 'COLLECTED',
        reason: note || 'ثبت وصول چک',
        changedBy: req.currentUser!.id,
        changedByName: req.currentUser!.fullName,
      });

      // Mark assignment as COLLECTED if assigned
      const [assign] = await tx
        .select()
        .from(checkAssignments)
        .where(and(eq(checkAssignments.checkId, id), ne(checkAssignments.status, 'CANCELLED')))
        .limit(1);
      if (assign) {
        await tx
          .update(checkAssignments)
          .set({ status: 'COLLECTED', updatedAt: new Date() })
          .where(eq(checkAssignments.id, assign.id));
      }

      // If check was NOT assigned to an investor, cash inflow lands directly in business cash account.
      // If assigned to an investor, avoid double-counting cash advance already received!
      if (!assign) {
        await tx.insert(transactions).values({
          txCode: generateTxCode('CLR'),
          txType: 'CHECK_COLLECTION',
          amount: ch.amount,
          direction: 'IN',
          txDate: collectedDate,
          cashAccountId: accountId,
          entityType: ch.customerId ? 'CUSTOMER' : ch.colleagueId ? 'COLLEAGUE' : 'BUSINESS',
          entityId: ch.customerId ?? ch.colleagueId ?? null,
          checkId: id,
          contractId: ch.contractId,
          description: `وصول چک شماره ${ch.checkNumber} (${ch.issuerName})`,
          createdBy: req.currentUser!.id,
          createdByName: req.currentUser!.fullName,
          auditRef: `COLLECT-${id}`,
        });
      }

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action: 'COLLECT_CHECK',
        entityType: 'CHECK',
        entityId: id,
        summary: `ثبت وصول چک شماره ${ch.checkNumber}`,
        beforeData: ch,
        afterData: updated,
      });

      return { check: updated };
    });

    if ('error' in result) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }

    res.json({ check: toJsonSafe(result.check) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت وصول چک.');
    res.status(status).json({ error: message });
  }
});

// ── Return / Settle Check Status Transition ─────────────────────────────────
checkRouter.post('/checks/:id/status', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const toStatus = String(req.body?.status ?? '') as CheckStatus;
  const reason = String(req.body?.reason ?? '').trim();

  if (!ALLOWED_CHECK_TRANSITIONS[toStatus]) {
    res.status(400).json({ error: 'وضعیت انتخاب‌شده نامعتبر است.' });
    return;
  }

  try {
    const [ch] = await db
      .select()
      .from(checks)
      .where(and(eq(checks.id, id), eq(checks.isDeleted, false)))
      .limit(1);
    if (!ch) {
      res.status(404).json({ error: 'چک یافت نشد.' });
      return;
    }

    const allowed = ALLOWED_CHECK_TRANSITIONS[ch.status as CheckStatus] ?? [];
    if (!allowed.includes(toStatus)) {
      res.status(400).json({ error: `انتقال وضعیت از «${ch.status}» به «${toStatus}» مجاز نیست.` });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(checks)
        .set({ status: toStatus, updatedAt: new Date() })
        .where(eq(checks.id, id))
        .returning();

      await tx.insert(checkStatusHistory).values({
        checkId: id,
        fromStatus: ch.status,
        toStatus,
        reason: reason || `تغییر وضعیت به ${toStatus}`,
        changedBy: req.currentUser!.id,
        changedByName: req.currentUser!.fullName,
      });

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action: 'UPDATE_CHECK_STATUS',
        entityType: 'CHECK',
        entityId: id,
        summary: `تغییر وضعیت چک #${ch.checkNumber} از ${ch.status} به ${toStatus}`,
        beforeData: { status: ch.status },
        afterData: { status: toStatus },
      });

      return row;
    });

    res.json({ check: toJsonSafe(updated) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در تغییر وضعیت چک.');
    res.status(status).json({ error: message });
  }
});

// ── Register Bounced Check (OWNER_RECOURSE vs INVESTOR_COLLECTS) ────────────
const bounceSchema = z.object({
  bounceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  bounceReason: z.string().trim().min(2, 'دلیل برگشت چک الزامی است.'),
  recoursePolicy: z.enum(['OWNER_RECOURSE', 'INVESTOR_COLLECTS']),
  expectedReimbursement: z.string().optional(),
  physicalCheckStatus: z
    .enum(['AT_BANK', 'WITH_INVESTOR', 'WITH_OWNER', 'RETURNED_TO_ISSUER'])
    .optional(),
  notes: z.string().trim().optional().nullable(),
});

checkRouter.post('/checks/:id/bounce', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = bounceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات چک برگشتی نامعتبر است.' });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [ch] = await tx
        .select()
        .from(checks)
        .where(and(eq(checks.id, id), eq(checks.isDeleted, false)))
        .limit(1);
      if (!ch) return { status: 404 as const, error: 'چک یافت نشد.' };

      const [assign] = await tx
        .select()
        .from(checkAssignments)
        .where(and(eq(checkAssignments.checkId, id), ne(checkAssignments.status, 'CANCELLED')))
        .limit(1);

      // Default expected reimbursement:
      // OWNER_RECOURSE -> check face amount unless explicitly overridden
      // INVESTOR_COLLECTS -> defaults to 0 unless explicitly specified
      let expected = 0n;
      if (parsed.data.expectedReimbursement !== undefined && parsed.data.expectedReimbursement !== '') {
        expected = parseTomanBigInt(parsed.data.expectedReimbursement);
      } else if (parsed.data.recoursePolicy === 'OWNER_RECOURSE') {
        expected = ch.amount;
      }

      if (expected < 0n) {
        return { status: 400 as const, error: 'مبلغ تعهد بازپرداخت نمی‌تواند منفی باشد.' };
      }

      const { settlementStatus } = computeBouncedRemaining(parsed.data.recoursePolicy, expected, 0n);

      const [bounced] = await tx
        .insert(bouncedChecks)
        .values({
          checkId: id,
          investorId: assign?.investorId ?? null,
          bounceDate: parsed.data.bounceDate,
          bounceReason: parsed.data.bounceReason,
          recoursePolicy: parsed.data.recoursePolicy,
          expectedReimbursement: expected,
          physicalCheckStatus: parsed.data.physicalCheckStatus ?? 'WITH_OWNER',
          settlementStatus,
          notes: parsed.data.notes || null,
          createdBy: req.currentUser!.id,
        })
        .returning();

      await tx
        .update(checks)
        .set({ status: 'BOUNCED', updatedAt: new Date() })
        .where(eq(checks.id, id));

      if (assign) {
        await tx
          .update(checkAssignments)
          .set({ status: 'BOUNCED', updatedAt: new Date() })
          .where(eq(checkAssignments.id, assign.id));
      }

      await tx.insert(checkStatusHistory).values({
        checkId: id,
        fromStatus: ch.status,
        toStatus: 'BOUNCED',
        reason: `برگشت چک: ${parsed.data.bounceReason} (${parsed.data.recoursePolicy})`,
        changedBy: req.currentUser!.id,
        changedByName: req.currentUser!.fullName,
      });

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action: 'REGISTER_BOUNCED_CHECK',
        entityType: 'BOUNCED_CHECK',
        entityId: bounced.id,
        summary: `ثبت برگشت چک #${ch.checkNumber} — سیاست: ${parsed.data.recoursePolicy}`,
        afterData: bounced,
      });

      return { bounced };
    });

    if ('error' in result) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }

    res.status(201).json({ bounced: toJsonSafe(result.bounced) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت چک برگشتی.');
    res.status(status).json({ error: message });
  }
});

// ── List Bounced Checks with Partial Repayments ─────────────────────────────
checkRouter.get('/bounced-checks', async (_req, res) => {
  try {
    const [bouncedRows, checkRows, invRows, repRows] = await Promise.all([
      db.select().from(bouncedChecks).orderBy(desc(bouncedChecks.bounceDate), desc(bouncedChecks.id)),
      db.select().from(checks),
      db.select().from(investors),
      db.select().from(bouncedRepayments).orderBy(desc(bouncedRepayments.repaymentDate), desc(bouncedRepayments.id)),
    ]);

    const enriched = bouncedRows.map((b) => {
      const ch = checkRows.find((c) => c.id === b.checkId);
      const inv = b.investorId ? invRows.find((i) => i.id === b.investorId) : null;
      const repayments = repRows.filter((r) => r.bouncedCheckId === b.id);
      const paidTotal = repayments.reduce((acc, r) => acc + r.amount, 0n);
      const calc = computeBouncedRemaining(b.recoursePolicy, b.expectedReimbursement, paidTotal);
      return {
        ...b,
        checkNumber: ch?.checkNumber ?? null,
        bankName: ch?.bankName ?? null,
        issuerName: ch?.issuerName ?? null,
        faceAmount: ch?.amount ?? 0n,
        investorName: inv?.fullName ?? null,
        paidTotal,
        remainingObligation: calc.remaining,
        repayments,
      };
    });

    res.json({ bouncedChecks: toJsonSafe(enriched) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت چک‌های برگشتی.');
    res.status(status).json({ error: message });
  }
});

// ── Record Partial or Full Repayment for Bounced Check ──────────────────────
const repaymentSchema = z.object({
  amount: z.string().min(1, 'مبلغ بازپرداخت الزامی است.'),
  repaymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cashAccountId: z.number().int().positive().optional().nullable(),
  description: z.string().trim().optional().nullable(),
  idempotencyKey: z.string().trim().optional(),
});

checkRouter.post('/bounced-checks/:id/repayments', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const parsed = repaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات بازپرداخت نامعتبر است.' });
    return;
  }

  try {
    const amount = parseTomanBigInt(parsed.data.amount);
    if (amount <= 0n) {
      res.status(400).json({ error: 'مبلغ بازپرداخت باید بزرگ‌تر از صفر باشد.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [b] = await tx.select().from(bouncedChecks).where(eq(bouncedChecks.id, id)).limit(1);
      if (!b) return { status: 404 as const, error: 'رکورد چک برگشتی یافت نشد.' };

      const [ch] = await tx.select().from(checks).where(eq(checks.id, b.checkId)).limit(1);
      const existingReps = await tx
        .select()
        .from(bouncedRepayments)
        .where(eq(bouncedRepayments.bouncedCheckId, id));
      const paidBefore = existingReps.reduce((acc, r) => acc + r.amount, 0n);

      let accountId = parsed.data.cashAccountId ?? null;
      if (!accountId) {
        const [firstAcc] = await tx.select().from(cashAccounts).limit(1);
        accountId = firstAcc?.id ?? null;
      }

      const [ledgerTx] = await tx
        .insert(transactions)
        .values({
          txCode: generateTxCode('BRP'),
          txType: 'BOUNCED_REIMBURSEMENT',
          amount,
          direction: 'OUT',
          txDate: parsed.data.repaymentDate,
          cashAccountId: accountId,
          entityType: b.investorId ? 'INVESTOR' : 'BUSINESS',
          entityId: b.investorId ?? null,
          checkId: b.checkId,
          bouncedCheckId: b.id,
          description:
            parsed.data.description || `بازپرداخت جزئی/کامل چک برگشتی #${ch?.checkNumber ?? b.checkId}`,
          idempotencyKey: parsed.data.idempotencyKey,
          createdBy: req.currentUser!.id,
          createdByName: req.currentUser!.fullName,
          auditRef: `BOUNCED-${b.id}`,
        })
        .returning();

      const [rep] = await tx
        .insert(bouncedRepayments)
        .values({
          bouncedCheckId: id,
          amount,
          repaymentDate: parsed.data.repaymentDate,
          cashAccountId: accountId,
          description: parsed.data.description || null,
          transactionId: ledgerTx.id,
          createdBy: req.currentUser!.id,
        })
        .returning();

      const newPaidTotal = paidBefore + amount;
      const calc = computeBouncedRemaining(b.recoursePolicy, b.expectedReimbursement, newPaidTotal);

      await tx
        .update(bouncedChecks)
        .set({ settlementStatus: calc.settlementStatus, updatedAt: new Date() })
        .where(eq(bouncedChecks.id, id));

      if (calc.settlementStatus === 'SETTLED') {
        await tx
          .update(checks)
          .set({ status: 'SETTLED', updatedAt: new Date() })
          .where(eq(checks.id, b.checkId));
      }

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action: 'BOUNCED_REPAYMENT',
        entityType: 'BOUNCED_CHECK',
        entityId: id,
        summary: `ثبت بازپرداخت ${amount.toString()} تومان بابت چک برگشتی #${ch?.checkNumber ?? b.checkId}`,
        afterData: rep,
      });

      return { repayment: rep, paidTotal: newPaidTotal, remaining: calc.remaining, settlementStatus: calc.settlementStatus };
    });

    if ('error' in result) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }

    res.status(201).json(toJsonSafe(result));
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت بازپرداخت.');
    res.status(status).json({ error: message });
  }
});

// ── Update Recourse Policy / Physical Check Status (ACCOUNTANT requires approval) ─
checkRouter.patch('/bounced-checks/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const [existing] = await db.select().from(bouncedChecks).where(eq(bouncedChecks.id, id)).limit(1);
  if (!existing) {
    res.status(404).json({ error: 'رکورد چک برگشتی یافت نشد.' });
    return;
  }

  const proposedPolicy = req.body?.recoursePolicy as 'OWNER_RECOURSE' | 'INVESTOR_COLLECTS' | undefined;
  const proposedExpected =
    req.body?.expectedReimbursement !== undefined && req.body?.expectedReimbursement !== ''
      ? parseTomanBigInt(String(req.body.expectedReimbursement))
      : undefined;
  const proposedPhysical = req.body?.physicalCheckStatus as string | undefined;

  // Changing recourse policy or expected reimbursement by Accountant requires Admin approval!
  if (
    req.currentUser!.role !== 'ADMIN' &&
    ((proposedPolicy && proposedPolicy !== existing.recoursePolicy) ||
      (proposedExpected !== undefined && proposedExpected !== existing.expectedReimbursement))
  ) {
    const [approval] = await db
      .insert(approvalRequests)
      .values({
        requestedBy: req.currentUser!.id,
        requestedByName: req.currentUser!.fullName,
        operationType: 'CHANGE_RECOURSE_POLICY',
        targetTable: 'bounced_checks',
        targetId: id,
        summary: `تغییر سیاست بازپرداخت چک برگشتی #${existing.checkId}`,
        originalData: toJsonSafe({
          recoursePolicy: existing.recoursePolicy,
          expectedReimbursement: existing.expectedReimbursement,
        }),
        proposedData: toJsonSafe({
          recoursePolicy: proposedPolicy ?? existing.recoursePolicy,
          expectedReimbursement: proposedExpected ?? existing.expectedReimbursement,
        }),
        reason: String(req.body?.reason ?? 'تغییر سیاست پیگیری چک برگشتی'),
      })
      .returning();

    res.status(202).json({ requiresApproval: true, approvalRequest: toJsonSafe(approval) });
    return;
  }

  try {
    const reps = await db.select().from(bouncedRepayments).where(eq(bouncedRepayments.bouncedCheckId, id));
    const paidTotal = reps.reduce((acc, r) => acc + r.amount, 0n);
    const finalPolicy = proposedPolicy ?? existing.recoursePolicy;
    const finalExpected =
      proposedExpected !== undefined
        ? proposedExpected
        : proposedPolicy === 'INVESTOR_COLLECTS' && existing.recoursePolicy === 'OWNER_RECOURSE'
          ? 0n
          : existing.expectedReimbursement;
    const calc = computeBouncedRemaining(finalPolicy, finalExpected, paidTotal);

    const [updated] = await db
      .update(bouncedChecks)
      .set({
        recoursePolicy: finalPolicy,
        expectedReimbursement: finalExpected,
        physicalCheckStatus: proposedPhysical ?? existing.physicalCheckStatus,
        settlementStatus: calc.settlementStatus,
        updatedAt: new Date(),
      })
      .where(eq(bouncedChecks.id, id))
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'UPDATE_BOUNCED_CHECK',
      entityType: 'BOUNCED_CHECK',
      entityId: id,
      summary: `به‌روزرسانی وضعیت/سیاست چک برگشتی #${existing.checkId}`,
      beforeData: existing,
      afterData: updated,
    });

    res.json({ bounced: toJsonSafe(updated) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در به‌روزرسانی چک برگشتی.');
    res.status(status).json({ error: message });
  }
});
