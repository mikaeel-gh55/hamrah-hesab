import { Router } from 'express';
import { eq, desc, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  installmentContracts,
  installmentSchedules,
  checks,
  checkAssignments,
  customers,
  colleagues,
  investors,
  cashAccounts,
  bouncedChecks,
  bouncedRepayments,
  transactions,
  approvalRequests,
  auditLogs,
  businessSettings,
} from '../../db/schema.ts';
import { requireAuth, requireAdmin, requireStaff, type AuthRequest } from '../auth.ts';
import { sanitizeDbError, toJsonSafe, writeAuditLog, generateTxCode } from '../helpers.ts';
import {
  computeCustomerBalance,
  computeColleagueSummary,
  computeInvestorSummary,
  computeCashFlowSummary,
  computeCashAccountBalance,
  computeBouncedRemaining,
} from '../finance.ts';
import { executeUpdateAssignment, executeCancelAssignment } from '../assignmentOps.ts';
import { parseTomanBigInt } from '../../shared/money.ts';
import { todayIso, addDaysIso, addMonthsJalaliIso } from '../../shared/jalali.ts';

export const ledgerRouter = Router();
ledgerRouter.use(requireAuth, requireStaff);

// ── Installment Contracts ───────────────────────────────────────────────────
ledgerRouter.get('/contracts', async (_req, res) => {
  try {
    const [contractRows, scheduleRows, custRows, checkRows] = await Promise.all([
      db.select().from(installmentContracts).orderBy(desc(installmentContracts.createdAt)),
      db.select().from(installmentSchedules).orderBy(installmentSchedules.installmentNo),
      db.select().from(customers),
      db.select().from(checks).where(eq(checks.isDeleted, false)),
    ]);

    const enriched = contractRows.map((ct) => ({
      ...ct,
      customerName: custRows.find((c) => c.id === ct.customerId)?.fullName ?? null,
      schedules: scheduleRows.filter((s) => s.contractId === ct.id),
      relatedChecks: checkRows.filter((ch) => ch.contractId === ct.id),
    }));

    res.json({ contracts: toJsonSafe(enriched) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت قراردادهای اقساطی.');
    res.status(status).json({ error: message });
  }
});

const contractSchema = z.object({
  contractNumber: z.string().trim().min(1, 'شماره قرارداد الزامی است.'),
  customerId: z.number().int().positive('انتخاب مشتری الزامی است.'),
  productDescription: z.string().trim().min(2, 'شرح کالا/خدمت الزامی است.'),
  saleAmount: z.string().min(1),
  downPayment: z.string().optional(),
  principalAmount: z.string().min(1),
  interestOrFee: z.string().optional(),
  installmentCount: z.number().int().min(1).max(120),
  paymentFrequency: z.enum(['MONTHLY', 'BIWEEKLY', 'WEEKLY', 'QUARTERLY', 'CUSTOM']),
  installmentAmount: z.string().min(1),
  firstDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  guarantees: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
});

ledgerRouter.post('/contracts', async (req: AuthRequest, res) => {
  const parsed = contractSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات قرارداد نامعتبر است.' });
    return;
  }

  try {
    const saleAmount = parseTomanBigInt(parsed.data.saleAmount);
    const downPayment = parsed.data.downPayment ? parseTomanBigInt(parsed.data.downPayment) : 0n;
    const principalAmount = parseTomanBigInt(parsed.data.principalAmount);
    const interestOrFee = parsed.data.interestOrFee ? parseTomanBigInt(parsed.data.interestOrFee) : 0n;
    const installmentAmount = parseTomanBigInt(parsed.data.installmentAmount);

    if (saleAmount <= 0n || installmentAmount <= 0n || principalAmount < 0n) {
      res.status(400).json({ error: 'مبالغ قرارداد نامعتبر است.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [ct] = await tx
        .insert(installmentContracts)
        .values({
          contractNumber: parsed.data.contractNumber,
          customerId: parsed.data.customerId,
          productDescription: parsed.data.productDescription,
          saleAmount,
          downPayment,
          principalAmount,
          interestOrFee,
          installmentCount: parsed.data.installmentCount,
          paymentFrequency: parsed.data.paymentFrequency,
          installmentAmount,
          firstDueDate: parsed.data.firstDueDate,
          guarantees: parsed.data.guarantees || null,
          notes: parsed.data.notes || null,
          status: 'ACTIVE',
          createdBy: req.currentUser!.id,
        })
        .returning();

      // Generate schedule rows strictly from explicit agreed values (no invented interest formulas!)
      const totalObligation = principalAmount + interestOrFee;
      let assignedSum = 0n;
      for (let i = 0; i < parsed.data.installmentCount; i++) {
        let dueDate = parsed.data.firstDueDate;
        if (i > 0) {
          if (parsed.data.paymentFrequency === 'MONTHLY') dueDate = addMonthsJalaliIso(parsed.data.firstDueDate, i);
          else if (parsed.data.paymentFrequency === 'QUARTERLY') dueDate = addMonthsJalaliIso(parsed.data.firstDueDate, i * 3);
          else if (parsed.data.paymentFrequency === 'BIWEEKLY') dueDate = addDaysIso(parsed.data.firstDueDate, i * 14);
          else if (parsed.data.paymentFrequency === 'WEEKLY') dueDate = addDaysIso(parsed.data.firstDueDate, i * 7);
          else dueDate = addMonthsJalaliIso(parsed.data.firstDueDate, i);
        }

        const isLast = i === parsed.data.installmentCount - 1;
        const rowAmount = isLast && totalObligation > assignedSum ? totalObligation - assignedSum : installmentAmount;
        assignedSum += rowAmount;

        await tx.insert(installmentSchedules).values({
          contractId: ct.id,
          installmentNo: i + 1,
          dueDate,
          amount: rowAmount,
          paidAmount: 0n,
          status: 'PENDING',
        });
      }

      // Record explicit customer receivable obligation in ledger
      await tx.insert(transactions).values({
        txCode: generateTxCode('CTR'),
        txType: 'INSTALLMENT_SALE_OBLIGATION',
        amount: totalObligation,
        direction: 'INTERNAL',
        txDate: parsed.data.firstDueDate,
        entityType: 'CUSTOMER',
        entityId: parsed.data.customerId,
        contractId: ct.id,
        description: `تعهد قرارداد فروش اقساطی شماره ${ct.contractNumber} (${ct.productDescription})`,
        createdBy: req.currentUser!.id,
        createdByName: req.currentUser!.fullName,
        auditRef: `CONTRACT-${ct.id}`,
      });

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action: 'CREATE_CONTRACT',
        entityType: 'INSTALLMENT_CONTRACT',
        entityId: ct.id,
        summary: `ثبت قرارداد اقساطی #${ct.contractNumber}`,
        afterData: ct,
      });

      return ct;
    });

    res.status(201).json({ contract: toJsonSafe(created) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت قرارداد اقساطی.');
    res.status(status).json({ error: message });
  }
});

// Record partial/full payment on an installment schedule row
ledgerRouter.post('/contracts/:contractId/schedules/:scheduleId/pay', async (req: AuthRequest, res) => {
  const contractId = Number(req.params.contractId);
  const scheduleId = Number(req.params.scheduleId);
  const payDate = String(req.body?.payDate ?? todayIso());
  const cashAccountId = req.body?.cashAccountId ? Number(req.body.cashAccountId) : null;

  try {
    const amount = parseTomanBigInt(String(req.body?.amount ?? '0'));
    if (amount <= 0n) {
      res.status(400).json({ error: 'مبلغ پرداخت باید بزرگ‌تر از صفر باشد.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [ct] = await tx
        .select()
        .from(installmentContracts)
        .where(eq(installmentContracts.id, contractId))
        .limit(1);
      const [sch] = await tx
        .select()
        .from(installmentSchedules)
        .where(eq(installmentSchedules.id, scheduleId))
        .limit(1);
      if (!ct || !sch || sch.contractId !== contractId) {
        return { status: 404 as const, error: 'قسط یا قرارداد یافت نشد.' };
      }

      let accountId = cashAccountId;
      if (!accountId) {
        const [firstAcc] = await tx.select().from(cashAccounts).limit(1);
        accountId = firstAcc?.id ?? null;
      }

      const newPaid = sch.paidAmount + amount;
      const newStatus = newPaid >= sch.amount ? 'PAID' : 'PARTIAL';

      const [updatedSch] = await tx
        .update(installmentSchedules)
        .set({ paidAmount: newPaid, status: newStatus })
        .where(eq(installmentSchedules.id, scheduleId))
        .returning();

      await tx.insert(transactions).values({
        txCode: generateTxCode('INS'),
        txType: 'CUSTOMER_PAYMENT',
        amount,
        direction: 'IN',
        txDate: payDate,
        cashAccountId: accountId,
        entityType: 'CUSTOMER',
        entityId: ct.customerId,
        contractId: ct.id,
        description: `پرداخت قسط ${sch.installmentNo} قرارداد #${ct.contractNumber}`,
        createdBy: req.currentUser!.id,
        createdByName: req.currentUser!.fullName,
        auditRef: `SCH-${sch.id}`,
      });

      // Check if all installments paid
      const allSch = await tx
        .select()
        .from(installmentSchedules)
        .where(eq(installmentSchedules.contractId, contractId));
      const allPaid = allSch.every((s) => (s.id === scheduleId ? newStatus === 'PAID' : s.status === 'PAID'));
      if (allPaid) {
        await tx
          .update(installmentContracts)
          .set({ status: 'COMPLETED', updatedAt: new Date() })
          .where(eq(installmentContracts.id, contractId));
      }

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action: 'PAY_INSTALLMENT',
        entityType: 'INSTALLMENT_CONTRACT',
        entityId: contractId,
        summary: `دریافت ${amount.toString()} تومان بابت قسط ${sch.installmentNo} قرارداد #${ct.contractNumber}`,
      });

      return { schedule: updatedSch };
    });

    if ('error' in result) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }

    res.json({ schedule: toJsonSafe(result.schedule) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت پرداخت قسط.');
    res.status(status).json({ error: message });
  }
});

// ── Financial Transactions Ledger ───────────────────────────────────────────
ledgerRouter.get('/transactions', async (_req, res) => {
  try {
    const [txRows, custRows, colRows, invRows, accRows] = await Promise.all([
      db.select().from(transactions).orderBy(desc(transactions.txDate), desc(transactions.id)),
      db.select().from(customers),
      db.select().from(colleagues),
      db.select().from(investors),
      db.select().from(cashAccounts),
    ]);

    const enriched = txRows.map((t) => {
      let entityName: string | null = null;
      if (t.entityType === 'CUSTOMER' && t.entityId) {
        entityName = custRows.find((c) => c.id === t.entityId)?.fullName ?? null;
      } else if (t.entityType === 'COLLEAGUE' && t.entityId) {
        entityName = colRows.find((c) => c.id === t.entityId)?.fullName ?? null;
      } else if (t.entityType === 'INVESTOR' && t.entityId) {
        entityName = invRows.find((i) => i.id === t.entityId)?.fullName ?? null;
      }
      return {
        ...t,
        entityName,
        cashAccountName: t.cashAccountId ? accRows.find((a) => a.id === t.cashAccountId)?.name ?? null : null,
        counterCashAccountName: t.counterCashAccountId
          ? accRows.find((a) => a.id === t.counterCashAccountId)?.name ?? null
          : null,
      };
    });

    res.json({ transactions: toJsonSafe(enriched) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت دفتر تراکنش‌ها.');
    res.status(status).json({ error: message });
  }
});

const txSchema = z.object({
  txType: z.enum([
    'CASH_RECEIPT',
    'CASH_PAYMENT',
    'INCOME',
    'EXPENSE',
    'TRANSFER',
    'INVESTOR_CAPITAL_IN',
    'INVESTOR_WITHDRAWAL',
    'INVESTOR_PAYMENT',
    'COLLEAGUE_PAYMENT',
    'COLLEAGUE_COMMISSION',
    'CUSTOMER_PAYMENT',
  ]),
  amount: z.string().min(1, 'مبلغ الزامی است.'),
  txDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cashAccountId: z.number().int().positive().optional().nullable(),
  counterCashAccountId: z.number().int().positive().optional().nullable(),
  entityType: z.enum(['CUSTOMER', 'COLLEAGUE', 'INVESTOR', 'BUSINESS']).optional().nullable(),
  entityId: z.number().int().positive().optional().nullable(),
  description: z.string().trim().min(2, 'توضیحات تراکنش الزامی است.'),
  idempotencyKey: z.string().trim().optional(),
});

ledgerRouter.post('/transactions', async (req: AuthRequest, res) => {
  const parsed = txSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات تراکنش نامعتبر است.' });
    return;
  }

  try {
    const amount = parseTomanBigInt(parsed.data.amount);
    if (amount <= 0n) {
      res.status(400).json({ error: 'مبلغ تراکنش باید بزرگ‌تر از صفر باشد.' });
      return;
    }

    const type = parsed.data.txType;
    if (type === 'TRANSFER') {
      if (!parsed.data.cashAccountId || !parsed.data.counterCashAccountId) {
        res.status(400).json({ error: 'انتخاب حساب مبدا و مقصد برای انتقال الزامی است.' });
        return;
      }
      if (parsed.data.cashAccountId === parsed.data.counterCashAccountId) {
        res.status(400).json({ error: 'حساب مبدا و مقصد نمی‌توانند یکسان باشند.' });
        return;
      }
    }

    // Derive direction strictly from txType (server-authoritative)
    let direction: 'IN' | 'OUT' | 'INTERNAL' = 'INTERNAL';
    if (['CASH_RECEIPT', 'INCOME', 'INVESTOR_CAPITAL_IN', 'CUSTOMER_PAYMENT'].includes(type)) {
      direction = 'IN';
    } else if (['CASH_PAYMENT', 'EXPENSE', 'INVESTOR_WITHDRAWAL', 'INVESTOR_PAYMENT', 'COLLEAGUE_PAYMENT'].includes(type)) {
      direction = 'OUT';
    }

    let cashAccountId = parsed.data.cashAccountId ?? null;
    if (!cashAccountId && type !== 'COLLEAGUE_COMMISSION') {
      const [firstAcc] = await db.select().from(cashAccounts).limit(1);
      cashAccountId = firstAcc?.id ?? null;
    }

    const [created] = await db
      .insert(transactions)
      .values({
        txCode: generateTxCode(type.slice(0, 3)),
        txType: type,
        amount,
        direction,
        txDate: parsed.data.txDate,
        cashAccountId,
        counterCashAccountId: type === 'TRANSFER' ? parsed.data.counterCashAccountId ?? null : null,
        entityType: parsed.data.entityType ?? (type.startsWith('INVESTOR') ? 'INVESTOR' : type.startsWith('COLLEAGUE') ? 'COLLEAGUE' : type === 'CUSTOMER_PAYMENT' ? 'CUSTOMER' : 'BUSINESS'),
        entityId: parsed.data.entityId ?? null,
        description: parsed.data.description,
        idempotencyKey: parsed.data.idempotencyKey,
        createdBy: req.currentUser!.id,
        createdByName: req.currentUser!.fullName,
      })
      .returning();

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'CREATE_TRANSACTION',
      entityType: 'TRANSACTION',
      entityId: created.id,
      summary: `ثبت تراکنش ${created.txCode}: ${created.description} (${amount.toString()} تومان)`,
      afterData: created,
    });

    res.status(201).json({ transaction: toJsonSafe(created) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت تراکنش.');
    res.status(status).json({ error: message });
  }
});

// ── Reversal Entry (Never mutate historical ledger transactions directly!) ───
ledgerRouter.post('/transactions/:id/reverse', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const reason = String(req.body?.reason ?? '').trim();
  if (!reason) {
    res.status(400).json({ error: 'ثبت دلیل برای سند معکوس (اصلاحی) الزامی است.' });
    return;
  }

  try {
    const [orig] = await db.select().from(transactions).where(eq(transactions.id, id)).limit(1);
    if (!orig) {
      res.status(404).json({ error: 'تراکنش یافت نشد.' });
      return;
    }
    if (orig.isReversed) {
      res.status(409).json({ error: 'این تراکنش قبلاً معکوس شده است.' });
      return;
    }

    if (req.currentUser!.role !== 'ADMIN') {
      const [approval] = await db
        .insert(approvalRequests)
        .values({
          requestedBy: req.currentUser!.id,
          requestedByName: req.currentUser!.fullName,
          operationType: 'REVERSE_TRANSACTION',
          targetTable: 'transactions',
          targetId: id,
          summary: `درخواست برگشت تراکنش ${orig.txCode}`,
          originalData: toJsonSafe(orig),
          proposedData: { action: 'CREATE_REVERSAL_ENTRY', reversalAmount: orig.amount.toString() },
          reason,
        })
        .returning();

      res.status(202).json({ requiresApproval: true, approvalRequest: toJsonSafe(approval) });
      return;
    }

    const revDir = orig.direction === 'IN' ? 'OUT' : orig.direction === 'OUT' ? 'IN' : 'INTERNAL';
    const reversal = await db.transaction(async (tx) => {
      await tx.update(transactions).set({ isReversed: true }).where(eq(transactions.id, id));
      const [rev] = await tx
        .insert(transactions)
        .values({
          txCode: generateTxCode('REV'),
          txType: 'REVERSAL',
          amount: orig.amount,
          direction: revDir,
          txDate: todayIso(),
          cashAccountId: orig.cashAccountId,
          counterCashAccountId: orig.counterCashAccountId,
          entityType: orig.entityType,
          entityId: orig.entityId,
          checkId: orig.checkId,
          contractId: orig.contractId,
          description: `سند معکوس تراکنش ${orig.txCode} — دلیل: ${reason}`,
          reversalOfId: orig.id,
          createdBy: req.currentUser!.id,
          createdByName: req.currentUser!.fullName,
          auditRef: `REV-${orig.id}`,
        })
        .returning();

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action: 'REVERSE_TRANSACTION',
        entityType: 'TRANSACTION',
        entityId: id,
        summary: `برگشت تراکنش ${orig.txCode} با سند ${rev.txCode}`,
        beforeData: orig,
        afterData: rev,
      });

      return rev;
    });

    res.json({ reversal: toJsonSafe(reversal) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت سند معکوس.');
    res.status(status).json({ error: message });
  }
});

// ── Approval Center (List + Admin Approve/Reject with Transactional Execution) ─
ledgerRouter.get('/approvals', async (req: AuthRequest, res) => {
  try {
    const rows =
      req.currentUser!.role === 'ADMIN'
        ? await db.select().from(approvalRequests).orderBy(desc(approvalRequests.createdAt))
        : await db
            .select()
            .from(approvalRequests)
            .where(eq(approvalRequests.requestedBy, req.currentUser!.id))
            .orderBy(desc(approvalRequests.createdAt));

    res.json({ approvals: toJsonSafe(rows) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت درخواست‌های تایید.');
    res.status(status).json({ error: message });
  }
});

ledgerRouter.post('/approvals/:id/decide', requireAdmin, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const decision = String(req.body?.decision ?? '') as 'APPROVED' | 'REJECTED';
  const decisionNote = String(req.body?.decisionNote ?? '').trim();

  if (decision !== 'APPROVED' && decision !== 'REJECTED') {
    res.status(400).json({ error: 'تصمیم باید تایید یا رد باشد.' });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [reqRow] = await tx
        .select()
        .from(approvalRequests)
        .where(eq(approvalRequests.id, id))
        .limit(1);
      if (!reqRow) return { status: 404 as const, error: 'درخواست یافت نشد.' };
      if (reqRow.status !== 'PENDING') {
        return { status: 409 as const, error: 'این درخواست قبلاً تعیین تکلیف شده است.' };
      }

      if (decision === 'APPROVED' && reqRow.targetId) {
        const proposed = (reqRow.proposedData ?? {}) as Record<string, unknown>;
        if (reqRow.operationType === 'DELETE_CHECK') {
          await tx
            .update(checks)
            .set({ isDeleted: true, updatedAt: new Date() })
            .where(eq(checks.id, reqRow.targetId));
        } else if (reqRow.operationType === 'UPDATE_CHECK') {
          const patch: Partial<typeof checks.$inferInsert> = { updatedAt: new Date() };
          if (proposed.amount !== undefined) patch.amount = BigInt(String(proposed.amount));
          if (proposed.checkNumber !== undefined) patch.checkNumber = String(proposed.checkNumber);
          if (proposed.sayadId !== undefined) patch.sayadId = proposed.sayadId ? String(proposed.sayadId) : null;
          if (proposed.issuerName !== undefined) patch.issuerName = String(proposed.issuerName);
          if (proposed.bankName !== undefined) patch.bankName = String(proposed.bankName);
          if (proposed.maturityDate !== undefined) patch.maturityDate = String(proposed.maturityDate);
          if (proposed.notes !== undefined) patch.notes = proposed.notes ? String(proposed.notes) : null;
          await tx.update(checks).set(patch).where(eq(checks.id, reqRow.targetId));
        } else if (reqRow.operationType === 'DELETE_CUSTOMER') {
          await tx
            .update(customers)
            .set({ isActive: false, updatedAt: new Date() })
            .where(eq(customers.id, reqRow.targetId));
        } else if (reqRow.operationType === 'CHANGE_RECOURSE_POLICY') {
          const reps = await tx
            .select()
            .from(bouncedRepayments)
            .where(eq(bouncedRepayments.bouncedCheckId, reqRow.targetId));
          const paidTotal = reps.reduce((acc, r) => acc + r.amount, 0n);
          const newPolicy = String(proposed.recoursePolicy);
          const newExpected = BigInt(String(proposed.expectedReimbursement ?? '0'));
          const calc = computeBouncedRemaining(newPolicy, newExpected, paidTotal);
          await tx
            .update(bouncedChecks)
            .set({
              recoursePolicy: newPolicy,
              expectedReimbursement: newExpected,
              settlementStatus: calc.settlementStatus,
              updatedAt: new Date(),
            })
            .where(eq(bouncedChecks.id, reqRow.targetId));
        } else if (reqRow.operationType === 'REVERSE_TRANSACTION') {
          const [orig] = await tx
            .select()
            .from(transactions)
            .where(eq(transactions.id, reqRow.targetId))
            .limit(1);
          if (orig && !orig.isReversed) {
            const revDir = orig.direction === 'IN' ? 'OUT' : orig.direction === 'OUT' ? 'IN' : 'INTERNAL';
            await tx.update(transactions).set({ isReversed: true }).where(eq(transactions.id, orig.id));
            await tx.insert(transactions).values({
              txCode: generateTxCode('REV'),
              txType: 'REVERSAL',
              amount: orig.amount,
              direction: revDir,
              txDate: todayIso(),
              cashAccountId: orig.cashAccountId,
              counterCashAccountId: orig.counterCashAccountId,
              entityType: orig.entityType,
              entityId: orig.entityId,
              checkId: orig.checkId,
              contractId: orig.contractId,
              description: `سند معکوس تراکنش ${orig.txCode} (تایید مدیر)`,
              reversalOfId: orig.id,
              createdBy: req.currentUser!.id,
              createdByName: req.currentUser!.fullName,
              auditRef: `APR-${id}`,
            });
          }
        } else if (reqRow.operationType === 'UPDATE_ASSIGNMENT') {
          const updRes = await executeUpdateAssignment(
            tx,
            reqRow.targetId,
            {
              investorId: Number(proposed.investorId),
              assignmentDate: String(proposed.assignmentDate),
              cashAdvance: BigInt(String(proposed.cashAdvance)),
              investorProfit: BigInt(String(proposed.investorProfit)),
              cashAccountId: proposed.cashAccountId ? Number(proposed.cashAccountId) : null,
              settlementTerms: proposed.settlementTerms ? String(proposed.settlementTerms) : null,
              notes: proposed.notes ? String(proposed.notes) : null,
            },
            req.currentUser!,
            reqRow.reason,
            `APR-${id}`,
          );
          if ('error' in updRes) return updRes;
        } else if (reqRow.operationType === 'DELETE_ASSIGNMENT') {
          const delRes = await executeCancelAssignment(
            tx,
            reqRow.targetId,
            req.currentUser!,
            reqRow.reason,
            `APR-${id}`,
          );
          if ('error' in delRes) return delRes;
        }
      }

      const [updated] = await tx
        .update(approvalRequests)
        .set({
          status: decision,
          decidedBy: req.currentUser!.id,
          decidedByName: req.currentUser!.fullName,
          decisionNote: decisionNote || null,
          decidedAt: new Date(),
        })
        .where(eq(approvalRequests.id, id))
        .returning();

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action: decision === 'APPROVED' ? 'APPROVAL_APPROVED' : 'APPROVAL_REJECTED',
        entityType: 'APPROVAL_REQUEST',
        entityId: id,
        summary: `${decision === 'APPROVED' ? 'تایید' : 'رد'} درخواست: ${reqRow.summary}`,
        beforeData: reqRow.originalData,
        afterData: reqRow.proposedData,
        approvalRequestId: id,
      });

      return { approval: updated };
    });

    if ('error' in result) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }

    res.json({ approval: toJsonSafe(result.approval) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت تصمیم مدیر.');
    res.status(status).json({ error: message });
  }
});

// ── Immutable Audit Log (Admin Only) ────────────────────────────────────────
ledgerRouter.get('/audit-logs', requireAdmin, async (_req, res) => {
  try {
    const rows = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(300);
    res.json({ logs: toJsonSafe(rows) });
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت گزارش ممیزی.');
    res.status(status).json({ error: message });
  }
});

// ── Dashboard & Comprehensive Reports (100% live DB calculations) ───────────
ledgerRouter.get('/dashboard', async (_req, res) => {
  try {
    const [
      checkRows,
      invRows,
      custRows,
      colRows,
      accRows,
      txRows,
      bouncedRows,
      repRows,
      pendingRes,
      settingsRows,
    ] = await Promise.all([
      db.select().from(checks).where(eq(checks.isDeleted, false)),
      db.select().from(investors),
      db.select().from(customers),
      db.select().from(colleagues),
      db.select().from(cashAccounts),
      db.select().from(transactions).orderBy(desc(transactions.txDate), desc(transactions.id)),
      db.select().from(bouncedChecks),
      db.select().from(bouncedRepayments),
      db.select({ count: sql<number>`count(*)::int` }).from(approvalRequests).where(eq(approvalRequests.status, 'PENDING')),
      db.select().from(businessSettings).limit(1),
    ]);

    const today = todayIso();
    const dueSoonDays = settingsRows[0]?.defaultDueSoonDays ?? 7;
    const soonLimit = addDaysIso(today, dueSoonDays);

    const activeChecks = checkRows.filter((c) => !['COLLECTED', 'SETTLED', 'RETURNED'].includes(c.status));
    const totalActiveFaceValue = activeChecks.reduce((acc, c) => acc + c.amount, 0n);

    const dueSoonChecks = activeChecks.filter(
      (c) => c.status !== 'BOUNCED' && c.maturityDate >= today && c.maturityDate <= soonLimit,
    );
    const overdueChecks = activeChecks.filter(
      (c) => c.status !== 'BOUNCED' && c.maturityDate < today,
    );
    const collectedChecks = checkRows.filter((c) => c.status === 'COLLECTED' || c.status === 'SETTLED');
    const bouncedOnly = checkRows.filter((c) => c.status === 'BOUNCED');

    const investorSummaries = invRows.map((i) =>
      computeInvestorSummary(i.id, i.initialCapital, txRows, bouncedRows, repRows),
    );
    const totalInvestorCapital = investorSummaries.reduce((acc, s) => acc + s.totalCapital, 0n);
    const totalInvestorPayable = investorSummaries.reduce((acc, s) => acc + s.payableBalance, 0n);

    const customerReceivables = custRows.reduce((acc, c) => {
      const bal = computeCustomerBalance(c.id, txRows).receivableBalance;
      return acc + (bal > 0n ? bal : 0n);
    }, 0n);

    const colleaguePayables = colRows.reduce((acc, c) => {
      const bal = computeColleagueSummary(c.id, txRows).netBalance;
      return acc + (bal > 0n ? bal : 0n);
    }, 0n);

    const cashFlow = computeCashFlowSummary(txRows);
    const availableCashBalance = accRows.reduce(
      (acc, a) => acc + computeCashAccountBalance(a.openingBalance, a.id, txRows),
      0n,
    );

    const bouncedObligationRemaining = bouncedRows.reduce((acc, b) => {
      const paid = repRows.filter((r) => r.bouncedCheckId === b.id).reduce((s, r) => s + r.amount, 0n);
      return acc + computeBouncedRemaining(b.recoursePolicy, b.expectedReimbursement, paid).remaining;
    }, 0n);

    res.json(
      toJsonSafe({
        activeChecksCount: activeChecks.length,
        totalActiveFaceValue,
        dueSoonCount: dueSoonChecks.length,
        dueSoonAmount: dueSoonChecks.reduce((acc, c) => acc + c.amount, 0n),
        overdueCount: overdueChecks.length,
        overdueAmount: overdueChecks.reduce((acc, c) => acc + c.amount, 0n),
        collectedCount: collectedChecks.length,
        collectedAmount: collectedChecks.reduce((acc, c) => acc + c.amount, 0n),
        bouncedCount: bouncedOnly.length,
        bouncedAmount: bouncedOnly.reduce((acc, c) => acc + c.amount, 0n),
        bouncedObligationRemaining,
        totalInvestorCapital,
        totalInvestorPayable,
        customerReceivables,
        colleaguePayables,
        availableCashBalance,
        cashFlow,
        pendingApprovalsCount: pendingRes[0]?.count ?? 0,
        recentTransactions: txRows.slice(0, 6),
        businessName: settingsRows[0]?.businessName ?? 'همراه حساب',
      }),
    );
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در محاسبه آمار داشبورد.');
    res.status(status).json({ error: message });
  }
});

// ── Reports Endpoint (all 10+ report datasets from live DB) ─────────────────
ledgerRouter.get('/reports', async (req, res) => {
  const fromDate = typeof req.query.from === 'string' && req.query.from ? req.query.from : null;
  const toDate = typeof req.query.to === 'string' && req.query.to ? req.query.to : null;

  try {
    const [
      checkRows,
      invRows,
      custRows,
      colRows,
      assignRows,
      contractRows,
      bouncedRows,
      repRows,
      txRowsAll,
      accRows,
    ] = await Promise.all([
      db.select().from(checks).where(eq(checks.isDeleted, false)).orderBy(desc(checks.maturityDate)),
      db.select().from(investors),
      db.select().from(customers),
      db.select().from(colleagues),
      db.select().from(checkAssignments),
      db.select().from(installmentContracts),
      db.select().from(bouncedChecks),
      db.select().from(bouncedRepayments),
      db.select().from(transactions).orderBy(desc(transactions.txDate), desc(transactions.id)),
      db.select().from(cashAccounts),
    ]);

    const inRange = (d: string) => (!fromDate || d >= fromDate) && (!toDate || d <= toDate);
    const filteredChecks = checkRows.filter((c) => inRange(c.maturityDate));
    const filteredTx = txRowsAll.filter((t) => inRange(t.txDate));

    const cashFlow = computeCashFlowSummary(filteredTx);
    const investorBalances = invRows.map((i) => ({
      id: i.id,
      fullName: i.fullName,
      phone: i.phone,
      defaultProfitRateBps: i.defaultProfitRateBps,
      ...computeInvestorSummary(i.id, i.initialCapital, txRowsAll, bouncedRows, repRows),
    }));
    const customerBalances = custRows.map((c) => ({
      id: c.id,
      fullName: c.fullName,
      phone: c.phone,
      ...computeCustomerBalance(c.id, txRowsAll),
    }));
    const colleagueBalances = colRows.map((c) => ({
      id: c.id,
      fullName: c.fullName,
      companyName: c.companyName,
      phone: c.phone,
      ...computeColleagueSummary(c.id, txRowsAll),
    }));
    const cashAccountsBalances = accRows.map((a) => ({
      id: a.id,
      name: a.name,
      bankName: a.bankName,
      balance: computeCashAccountBalance(a.openingBalance, a.id, txRowsAll),
    }));
    const bouncedSummary = bouncedRows.map((b) => {
      const ch = checkRows.find((c) => c.id === b.checkId);
      const paid = repRows.filter((r) => r.bouncedCheckId === b.id).reduce((s, r) => s + r.amount, 0n);
      const calc = computeBouncedRemaining(b.recoursePolicy, b.expectedReimbursement, paid);
      return {
        ...b,
        checkNumber: ch?.checkNumber ?? null,
        issuerName: ch?.issuerName ?? null,
        investorName: invRows.find((i) => i.id === b.investorId)?.fullName ?? null,
        paidTotal: paid,
        remainingObligation: calc.remaining,
      };
    });

    res.json(
      toJsonSafe({
        filters: { fromDate, toDate },
        checks: filteredChecks,
        assignments: assignRows,
        investorBalances,
        customerBalances,
        colleagueBalances,
        contracts: contractRows,
        bouncedSummary,
        cashAccountsBalances,
        cashFlow,
        transactions: filteredTx,
      }),
    );
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در تهیه گزارش.');
    res.status(status).json({ error: message });
  }
});

// ── Database Backup & Validated Restore (Admin Only) ────────────────────────
ledgerRouter.get('/backup/export', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const [
      settingsRows,
      accRows,
      custRows,
      colRows,
      invRows,
      contractRows,
      scheduleRows,
      checkRows,
      assignRows,
      bouncedRows,
      repRows,
      txRows,
      aprRows,
    ] = await Promise.all([
      db.select().from(businessSettings),
      db.select().from(cashAccounts),
      db.select().from(customers),
      db.select().from(colleagues),
      db.select().from(investors),
      db.select().from(installmentContracts),
      db.select().from(installmentSchedules),
      db.select().from(checks),
      db.select().from(checkAssignments),
      db.select().from(bouncedChecks),
      db.select().from(bouncedRepayments),
      db.select().from(transactions),
      db.select().from(approvalRequests),
    ]);

    const backup = {
      format: 'HAMRAH_HESAB_DB_BACKUP',
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      exportedBy: req.currentUser!.fullName,
      note: 'تصاویر چک‌ها به صورت محلی روی حافظه دستگاه ذخیره می‌شوند و در فایل جداگانه پشتیبان‌گیری می‌گردند.',
      counts: {
        customers: custRows.length,
        colleagues: colRows.length,
        investors: invRows.length,
        checks: checkRows.length,
        contracts: contractRows.length,
        transactions: txRows.length,
      },
      data: toJsonSafe({
        businessSettings: settingsRows,
        cashAccounts: accRows,
        customers: custRows,
        colleagues: colRows,
        investors: invRows,
        installmentContracts: contractRows,
        installmentSchedules: scheduleRows,
        checks: checkRows,
        checkAssignments: assignRows,
        bouncedChecks: bouncedRows,
        bouncedRepayments: repRows,
        transactions: txRows,
        approvalRequests: aprRows,
      }),
    };

    await writeAuditLog({
      actor: req.currentUser!,
      action: 'EXPORT_BACKUP',
      entityType: 'BACKUP',
      summary: `تهیه نسخه پشتیبان کامل از پایگاه داده (${checkRows.length} چک، ${txRows.length} تراکنش)`,
    });

    res.json(backup);
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در تهیه نسخه پشتیبان.');
    res.status(status).json({ error: message });
  }
});

// Safe validation & duplicate inspection (never silently overwrites financial records!)
ledgerRouter.post('/backup/validate', requireAdmin, async (req, res) => {
  try {
    const payload = req.body;
    if (!payload || payload.format !== 'HAMRAH_HESAB_DB_BACKUP' || !payload.version || !payload.data) {
      res.status(400).json({
        valid: false,
        error: 'فایل پشتیبان نامعتبر یا ناقص است (فرمت همراه حساب شناسایی نشد).',
      });
      return;
    }

    const backupChecks = Array.isArray(payload.data.checks) ? payload.data.checks : [];
    const backupTxs = Array.isArray(payload.data.transactions) ? payload.data.transactions : [];
    const existingChecks = await db.select({ sayadId: checks.sayadId, checkNumber: checks.checkNumber, bankName: checks.bankName }).from(checks);
    const existingTxs = await db.select({ txCode: transactions.txCode }).from(transactions);

    const existingSayad = new Set(existingChecks.map((c) => c.sayadId).filter(Boolean));
    const existingTxCodes = new Set(existingTxs.map((t) => t.txCode));

    const duplicateChecks = backupChecks.filter((c: { sayadId?: string }) => c.sayadId && existingSayad.has(c.sayadId)).length;
    const duplicateTxs = backupTxs.filter((t: { txCode?: string }) => t.txCode && existingTxCodes.has(t.txCode)).length;

    res.json({
      valid: true,
      version: payload.version,
      exportedAt: payload.exportedAt,
      counts: {
        customers: Array.isArray(payload.data.customers) ? payload.data.customers.length : 0,
        colleagues: Array.isArray(payload.data.colleagues) ? payload.data.colleagues.length : 0,
        investors: Array.isArray(payload.data.investors) ? payload.data.investors.length : 0,
        checks: backupChecks.length,
        transactions: backupTxs.length,
      },
      duplicatesDetected: {
        checks: duplicateChecks,
        transactions: duplicateTxs,
      },
      message:
        duplicateChecks > 0 || duplicateTxs > 0
          ? 'برخی رکوردها قبلاً در سیستم وجود دارند. جهت حفظ یکپارچگی مالی، هیچ رکوردی به‌صورت خودکار بازنویسی نمی‌شود.'
          : 'فایل پشتیبان معتبر است و هیچ رکورد تکراری شناسایی نشد.',
    });
  } catch (error) {
    console.error('Backup validation error:', error);
    res.status(400).json({ valid: false, error: 'فایل پشتیبان خراب یا غیرقابل خواندن است.' });
  }
});
