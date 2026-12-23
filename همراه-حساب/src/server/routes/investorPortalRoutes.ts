import { Router } from 'express';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  investors,
  checkAssignments,
  checks,
  bouncedChecks,
  bouncedRepayments,
  transactions,
  checkStatusHistory,
  businessSettings,
} from '../../db/schema.ts';
import { requireAuth, requireInvestor, type AuthRequest } from '../auth.ts';
import { sanitizeDbError, toJsonSafe, writeAuditLog } from '../helpers.ts';
import { computeInvestorSummary, computeBouncedRemaining } from '../finance.ts';
import { todayIso, addDaysIso } from '../../shared/jalali.ts';

export const investorPortalRouter = Router();

// Every route under /api/investor-portal strictly requires an authenticated INVESTOR
// bound to a single valid investorId on the server.
investorPortalRouter.use(requireAuth, requireInvestor);

// ── GET /api/investor-portal/dashboard ──────────────────────────────────────
// Returns strictly scoped data belonging ONLY to req.currentUser.investorId.
// Never accepts investorId from query/body/params and never exposes customers,
// colleagues, other investors, or internal cash account balances.
investorPortalRouter.get('/dashboard', async (req: AuthRequest, res) => {
  const investorId = req.currentUser!.investorId!;

  try {
    const [investorRows, settingsRows, assignmentRows, txRows] = await Promise.all([
      db.select().from(investors).where(eq(investors.id, investorId)).limit(1),
      db
        .select({
          businessName: businessSettings.businessName,
          currency: businessSettings.currency,
          defaultDueSoonDays: businessSettings.defaultDueSoonDays,
        })
        .from(businessSettings)
        .limit(1),
      db
        .select()
        .from(checkAssignments)
        .where(
          and(
            eq(checkAssignments.investorId, investorId),
            ne(checkAssignments.status, 'CANCELLED'),
          ),
        )
        .orderBy(desc(checkAssignments.assignmentDate), desc(checkAssignments.id)),
      db
        .select({
          id: transactions.id,
          txCode: transactions.txCode,
          txType: transactions.txType,
          amount: transactions.amount,
          direction: transactions.direction,
          txDate: transactions.txDate,
          cashAccountId: transactions.cashAccountId,
          counterCashAccountId: transactions.counterCashAccountId,
          entityType: transactions.entityType,
          entityId: transactions.entityId,
          checkId: transactions.checkId,
          assignmentId: transactions.assignmentId,
          description: transactions.description,
          isReversed: transactions.isReversed,
          reversalOfId: transactions.reversalOfId,
          createdAt: transactions.createdAt,
        })
        .from(transactions)
        .where(and(eq(transactions.entityType, 'INVESTOR'), eq(transactions.entityId, investorId)))
        .orderBy(desc(transactions.txDate), desc(transactions.id)),
    ]);

    const investor = investorRows[0];
    if (!investor) {
      res.status(404).json({ error: 'پرونده سرمایه‌گذار یافت نشد.' });
      return;
    }

    const settings = settingsRows[0] ?? {
      businessName: 'همراه حساب',
      currency: 'تومان',
      defaultDueSoonDays: 7,
    };

    const checkIds = Array.from(new Set(assignmentRows.map((a) => a.checkId)));

    const [checkRows, bouncedRows] = checkIds.length
      ? await Promise.all([
          db
            .select({
              id: checks.id,
              checkNumber: checks.checkNumber,
              sayadId: checks.sayadId,
              issuerName: checks.issuerName,
              bankName: checks.bankName,
              bankBranch: checks.bankBranch,
              amount: checks.amount,
              issueDate: checks.issueDate,
              maturityDate: checks.maturityDate,
              status: checks.status,
              collectedAt: checks.collectedAt,
              isDeleted: checks.isDeleted,
            })
            .from(checks)
            .where(inArray(checks.id, checkIds)),
          db
            .select({
              id: bouncedChecks.id,
              checkId: bouncedChecks.checkId,
              investorId: bouncedChecks.investorId,
              bounceDate: bouncedChecks.bounceDate,
              bounceReason: bouncedChecks.bounceReason,
              recoursePolicy: bouncedChecks.recoursePolicy,
              expectedReimbursement: bouncedChecks.expectedReimbursement,
              physicalCheckStatus: bouncedChecks.physicalCheckStatus,
              settlementStatus: bouncedChecks.settlementStatus,
            })
            .from(bouncedChecks)
            .where(
              and(
                inArray(bouncedChecks.checkId, checkIds),
                eq(bouncedChecks.investorId, investorId),
              ),
            ),
        ])
      : [[], []];

    const bouncedIds = bouncedRows.map((b) => b.id);
    const repaymentRows = bouncedIds.length
      ? await db
          .select({
            id: bouncedRepayments.id,
            bouncedCheckId: bouncedRepayments.bouncedCheckId,
            amount: bouncedRepayments.amount,
            repaymentDate: bouncedRepayments.repaymentDate,
            description: bouncedRepayments.description,
          })
          .from(bouncedRepayments)
          .where(inArray(bouncedRepayments.bouncedCheckId, bouncedIds))
          .orderBy(desc(bouncedRepayments.repaymentDate), desc(bouncedRepayments.id))
      : [];

    const summary = computeInvestorSummary(
      investor.id,
      investor.initialCapital,
      txRows,
      bouncedRows,
      repaymentRows,
    );

    const today = todayIso();
    const soonLimit = addDaysIso(today, settings.defaultDueSoonDays);

    const assignments = assignmentRows
      .map((a) => {
        const ch = checkRows.find((c) => c.id === a.checkId && !c.isDeleted);
        if (!ch) return null;

        let displayStatus = ch.status;
        if (ch.status === 'RECEIVED' || ch.status === 'ASSIGNED') {
          if (ch.maturityDate < today) displayStatus = 'OVERDUE';
          else if (ch.maturityDate <= soonLimit) displayStatus = 'DUE_SOON';
        }

        const bounced = bouncedRows.find((b) => b.checkId === ch.id) ?? null;
        const bouncedRepaymentsList = bounced
          ? repaymentRows.filter((r) => r.bouncedCheckId === bounced.id)
          : [];
        const bouncedPaid = bouncedRepaymentsList.reduce((acc, r) => acc + r.amount, 0n);
        const bouncedRemaining = bounced
          ? computeBouncedRemaining(
              bounced.recoursePolicy,
              bounced.expectedReimbursement,
              bouncedPaid,
            ).remaining
          : 0n;

        return {
          assignmentId: a.id,
          checkId: ch.id,
          assignmentDate: a.assignmentDate,
          faceAmount: a.faceAmount,
          cashAdvance: a.cashAdvance,
          investorProfit: a.investorProfit,
          settlementTerms: a.settlementTerms,
          assignmentStatus: a.status,
          physicalHandedOver: a.physicalHandedOver,
          physicalHandedOverAt: a.physicalHandedOverAt,
          investorConfirmationStatus: a.investorConfirmationStatus,
          investorConfirmedAt: a.investorConfirmedAt ? a.investorConfirmedAt.toISOString() : null,
          investorConfirmationNote: a.investorConfirmationNote,
          check: {
            checkNumber: ch.checkNumber,
            sayadId: ch.sayadId,
            issuerName: ch.issuerName,
            bankName: ch.bankName,
            bankBranch: ch.bankBranch,
            amount: ch.amount,
            issueDate: ch.issueDate,
            maturityDate: ch.maturityDate,
            status: ch.status,
            displayStatus,
            collectedAt: ch.collectedAt,
          },
          bounced: bounced
            ? {
                bounceDate: bounced.bounceDate,
                bounceReason: bounced.bounceReason,
                recoursePolicy: bounced.recoursePolicy,
                expectedReimbursement: bounced.expectedReimbursement,
                physicalCheckStatus: bounced.physicalCheckStatus,
                settlementStatus: bounced.settlementStatus,
                paidAmount: bouncedPaid,
                remainingAmount: bouncedRemaining,
                repayments: bouncedRepaymentsList,
              }
            : null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const counts = {
      total: assignments.length,
      pendingConfirmation: assignments.filter((a) => a.investorConfirmationStatus === 'PENDING')
        .length,
      confirmed: assignments.filter((a) => a.investorConfirmationStatus === 'CONFIRMED').length,
      disputed: assignments.filter((a) => a.investorConfirmationStatus === 'DISPUTED').length,
      collected: assignments.filter(
        (a) => a.check.status === 'COLLECTED' || a.check.status === 'SETTLED',
      ).length,
      bounced: assignments.filter((a) => a.check.status === 'BOUNCED').length,
    };

    const ledger = txRows.map((tx) => ({
      id: tx.id,
      txCode: tx.txCode,
      txType: tx.txType,
      amount: tx.amount,
      direction: tx.direction,
      txDate: tx.txDate,
      description: tx.description,
      isReversed: tx.isReversed,
      checkId: tx.checkId,
    }));

    res.json(
      toJsonSafe({
        businessName: settings.businessName,
        currency: settings.currency,
        investor: {
          id: investor.id,
          fullName: investor.fullName,
          phone: investor.phone,
          defaultProfitRateBps: investor.defaultProfitRateBps,
          bankInfo: investor.bankInfo,
          isActive: investor.isActive,
        },
        summary,
        counts,
        assignments,
        transactions: ledger,
      }),
    );
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در دریافت اطلاعات پنل سرمایه‌گذار.');
    res.status(status).json({ error: message });
  }
});

// ── POST /api/investor-portal/assignments/:id/confirm ───────────────────────
// Allows an investor to confirm or flag a discrepancy on their OWN assigned check only.
const confirmAssignmentSchema = z
  .object({
    decision: z.enum(['CONFIRMED', 'DISPUTED']),
    note: z.string().trim().max(500, 'یادداشت نباید بیشتر از ۵۰۰ کاراکتر باشد.').optional(),
  })
  .refine((val) => val.decision === 'CONFIRMED' || (val.note && val.note.trim().length >= 3), {
    message: 'برای اعلام مغایرت، ثبت توضیح (حداقل ۳ کاراکتر) الزامی است.',
    path: ['note'],
  });

investorPortalRouter.post('/assignments/:id/confirm', async (req: AuthRequest, res) => {
  const assignmentId = Number(req.params.id);
  if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
    res.status(400).json({ error: 'شناسه واگذاری نامعتبر است.' });
    return;
  }

  const parsed = confirmAssignmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'اطلاعات ارسالی نامعتبر است.' });
    return;
  }

  const investorId = req.currentUser!.investorId!;

  try {
    const result = await db.transaction(async (tx) => {
      const [assignment] = await tx
        .select()
        .from(checkAssignments)
        .where(
          and(
            eq(checkAssignments.id, assignmentId),
            eq(checkAssignments.investorId, investorId),
          ),
        )
        .limit(1);

      if (!assignment) {
        return {
          error: 'این چک در فهرست واگذاری‌های شما یافت نشد.',
          status: 404 as const,
        };
      }

      if (assignment.status === 'CANCELLED') {
        return {
          error: 'این واگذاری لغو شده است و امکان ثبت تایید وجود ندارد.',
          status: 409 as const,
        };
      }

      const [check] = await tx
        .select({
          id: checks.id,
          checkNumber: checks.checkNumber,
          status: checks.status,
          isDeleted: checks.isDeleted,
        })
        .from(checks)
        .where(eq(checks.id, assignment.checkId))
        .limit(1);

      if (!check || check.isDeleted) {
        return { error: 'چک مرتبط یافت نشد.', status: 404 as const };
      }

      const now = new Date();
      const noteValue = parsed.data.note?.trim() || null;

      const [updated] = await tx
        .update(checkAssignments)
        .set({
          investorConfirmationStatus: parsed.data.decision,
          investorConfirmedAt: now,
          investorConfirmationNote: noteValue,
          updatedAt: now,
        })
        .where(
          and(
            eq(checkAssignments.id, assignment.id),
            eq(checkAssignments.investorId, investorId),
          ),
        )
        .returning();

      const actionLabel =
        parsed.data.decision === 'CONFIRMED'
          ? `تایید چک واگذارشده شماره ${check.checkNumber} توسط سرمایه‌گذار`
          : `اعلام مغایرت روی چک واگذارشده شماره ${check.checkNumber} توسط سرمایه‌گذار`;

      await tx.insert(checkStatusHistory).values({
        checkId: check.id,
        fromStatus: check.status,
        toStatus: check.status,
        reason: noteValue ? `${actionLabel} — ${noteValue}` : actionLabel,
        changedBy: req.currentUser!.id,
        changedByName: `${req.currentUser!.fullName} (سرمایه‌گذار)`,
      });

      await writeAuditLog({
        tx,
        actor: req.currentUser!,
        action:
          parsed.data.decision === 'CONFIRMED'
            ? 'INVESTOR_CONFIRM_ASSIGNMENT'
            : 'INVESTOR_DISPUTE_ASSIGNMENT',
        entityType: 'CHECK_ASSIGNMENT',
        entityId: assignment.id,
        summary: noteValue ? `${actionLabel} — یادداشت: ${noteValue}` : actionLabel,
        beforeData: {
          investorConfirmationStatus: assignment.investorConfirmationStatus,
          investorConfirmationNote: assignment.investorConfirmationNote,
        },
        afterData: {
          investorConfirmationStatus: updated.investorConfirmationStatus,
          investorConfirmedAt: now.toISOString(),
          investorConfirmationNote: updated.investorConfirmationNote,
        },
      });

      return { updated };
    });

    if ('error' in result) {
      res.status(result.status ?? 400).json({ error: result.error });
      return;
    }

    res.json(
      toJsonSafe({
        ok: true,
        assignmentId: result.updated.id,
        investorConfirmationStatus: result.updated.investorConfirmationStatus,
        investorConfirmedAt: result.updated.investorConfirmedAt
          ? result.updated.investorConfirmedAt.toISOString()
          : null,
        investorConfirmationNote: result.updated.investorConfirmationNote,
      }),
    );
  } catch (error) {
    const { status, message } = sanitizeDbError(error, 'خطا در ثبت وضعیت تایید سرمایه‌گذار.');
    res.status(status).json({ error: message });
  }
});
