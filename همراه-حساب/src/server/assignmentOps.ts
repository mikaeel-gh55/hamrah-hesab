import { and, eq } from 'drizzle-orm';
import {
  checkAssignments,
  checks,
  checkStatusHistory,
  investors,
  cashAccounts,
  transactions,
} from '../db/schema.ts';
import { generateTxCode, writeAuditLog } from './helpers.ts';
import { validateCheckAssignmentTerms } from './finance.ts';
import { todayIso } from '../shared/jalali.ts';

interface Actor {
  id: number;
  fullName: string;
  role: string;
}

export interface UpdateAssignmentInput {
  investorId: number;
  assignmentDate: string;
  cashAdvance: bigint;
  investorProfit: bigint;
  cashAccountId: number | null;
  settlementTerms: string | null;
  notes: string | null;
}

// Reverses all non-reversed ledger rows attached to a specific check assignment (append-only ledger).
async function reverseAssignmentLedgerRows(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  assignmentId: number,
  actor: Actor,
  reason: string,
  auditRef: string,
) {
  const linkedRows: (typeof transactions.$inferSelect)[] = await tx
    .select()
    .from(transactions)
    .where(and(eq(transactions.assignmentId, assignmentId), eq(transactions.isReversed, false)));

  for (const orig of linkedRows) {
    if (orig.txType === 'REVERSAL') continue;
    await tx.update(transactions).set({ isReversed: true }).where(eq(transactions.id, orig.id));
    const revDir = orig.direction === 'IN' ? 'OUT' : orig.direction === 'OUT' ? 'IN' : 'INTERNAL';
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
      assignmentId,
      description: `سند معکوس تراکنش ${orig.txCode} — ${reason}`,
      reversalOfId: orig.id,
      createdBy: actor.id,
      createdByName: actor.fullName,
      auditRef,
    });
  }
}

export async function executeUpdateAssignment(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  assignmentId: number,
  input: UpdateAssignmentInput,
  actor: Actor,
  reason: string,
  auditRef: string,
): Promise<{ status: number; error: string } | { assignment: typeof checkAssignments.$inferSelect }> {
  const [existing]: (typeof checkAssignments.$inferSelect)[] = await tx
    .select()
    .from(checkAssignments)
    .where(eq(checkAssignments.id, assignmentId))
    .limit(1);

  if (!existing) {
    return { status: 404, error: 'رکورد واگذاری یافت نشد.' };
  }
  if (existing.status !== 'ACTIVE') {
    return { status: 409, error: 'فقط واگذاری‌های فعال قابل اصلاح هستند.' };
  }
  if (existing.physicalHandedOver) {
    return {
      status: 409,
      error: 'لاشه چک به سرمایه‌گذار تحویل داده شده است و دیگر امکان اصلاح واگذاری وجود ندارد.',
    };
  }

  const [ch]: (typeof checks.$inferSelect)[] = await tx
    .select()
    .from(checks)
    .where(eq(checks.id, existing.checkId))
    .limit(1);
  if (!ch || ch.isDeleted) {
    return { status: 404, error: 'چک مرتبط یافت نشد.' };
  }

  const [inv]: (typeof investors.$inferSelect)[] = await tx
    .select()
    .from(investors)
    .where(eq(investors.id, input.investorId))
    .limit(1);
  if (!inv) {
    return { status: 404, error: 'سرمایه‌گذار انتخاب‌شده یافت نشد.' };
  }

  const validation = validateCheckAssignmentTerms(existing.faceAmount, input.cashAdvance, input.investorProfit);
  if (!validation.valid) {
    return { status: 400, error: validation.error! };
  }

  let accountId = input.cashAccountId;
  if (!accountId) {
    const [firstAcc]: (typeof cashAccounts.$inferSelect)[] = await tx.select().from(cashAccounts).limit(1);
    accountId = firstAcc?.id ?? null;
  }

  // Reverse old assignment ledger entries before posting updated entries
  await reverseAssignmentLedgerRows(tx, existing.id, actor, `اصلاح واگذاری چک #${ch.checkNumber}`, auditRef);

  const [updated]: (typeof checkAssignments.$inferSelect)[] = await tx
    .update(checkAssignments)
    .set({
      investorId: inv.id,
      assignmentDate: input.assignmentDate,
      cashAdvance: input.cashAdvance,
      investorProfit: input.investorProfit,
      cashAccountId: accountId,
      settlementTerms: input.settlementTerms,
      notes: input.notes,
      investorConfirmationStatus: 'PENDING',
      investorConfirmedAt: null,
      investorConfirmationNote: null,
      updatedAt: new Date(),
    })
    .where(eq(checkAssignments.id, existing.id))
    .returning();

  if (input.cashAdvance > 0n) {
    await tx.insert(transactions).values({
      txCode: generateTxCode('ADV'),
      txType: 'CHECK_ASSIGNMENT_ADVANCE',
      amount: input.cashAdvance,
      direction: 'IN',
      txDate: input.assignmentDate,
      cashAccountId: accountId,
      entityType: 'INVESTOR',
      entityId: inv.id,
      checkId: ch.id,
      assignmentId: updated.id,
      description: `پیش‌پرداخت نقدی اصلاح‌شده واگذاری چک #${ch.checkNumber} از ${inv.fullName}`,
      createdBy: actor.id,
      createdByName: actor.fullName,
      auditRef,
    });
  }

  if (input.investorProfit > 0n) {
    await tx.insert(transactions).values({
      txCode: generateTxCode('PRF'),
      txType: 'INVESTOR_PROFIT_OBLIGATION',
      amount: input.investorProfit,
      direction: 'INTERNAL',
      txDate: input.assignmentDate,
      entityType: 'INVESTOR',
      entityId: inv.id,
      checkId: ch.id,
      assignmentId: updated.id,
      description: `سود توافقی اصلاح‌شده سرمایه‌گذار (${inv.fullName}) بابت چک #${ch.checkNumber}`,
      createdBy: actor.id,
      createdByName: actor.fullName,
      auditRef,
    });
  }

  await tx.insert(checkStatusHistory).values({
    checkId: ch.id,
    fromStatus: ch.status,
    toStatus: ch.status,
    reason: `اصلاح واگذاری به ${inv.fullName} پیش از تحویل لاشه چک — ${reason}`,
    changedBy: actor.id,
    changedByName: actor.fullName,
  });

  await writeAuditLog({
    tx,
    actor,
    action: 'UPDATE_ASSIGNMENT',
    entityType: 'CHECK_ASSIGNMENT',
    entityId: updated.id,
    summary: `اصلاح واگذاری چک #${ch.checkNumber} پیش از تحویل لاشه چک (${inv.fullName})`,
    beforeData: existing,
    afterData: updated,
  });

  return { assignment: updated };
}

export async function executeCancelAssignment(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  assignmentId: number,
  actor: Actor,
  reason: string,
  auditRef: string,
): Promise<{ status: number; error: string } | { assignment: typeof checkAssignments.$inferSelect }> {
  const [existing]: (typeof checkAssignments.$inferSelect)[] = await tx
    .select()
    .from(checkAssignments)
    .where(eq(checkAssignments.id, assignmentId))
    .limit(1);

  if (!existing) {
    return { status: 404, error: 'رکورد واگذاری یافت نشد.' };
  }
  if (existing.status !== 'ACTIVE') {
    return { status: 409, error: 'فقط واگذاری‌های فعال قابل لغو یا حذف هستند.' };
  }
  if (existing.physicalHandedOver) {
    return {
      status: 409,
      error: 'لاشه چک به سرمایه‌گذار تحویل داده شده است و دیگر امکان حذف یا لغو واگذاری وجود ندارد.',
    };
  }

  const [ch]: (typeof checks.$inferSelect)[] = await tx
    .select()
    .from(checks)
    .where(eq(checks.id, existing.checkId))
    .limit(1);
  if (!ch || ch.isDeleted) {
    return { status: 404, error: 'چک مرتبط یافت نشد.' };
  }

  // Reverse linked ledger rows safely
  await reverseAssignmentLedgerRows(tx, existing.id, actor, `لغو واگذاری چک #${ch.checkNumber}`, auditRef);

  const [cancelled]: (typeof checkAssignments.$inferSelect)[] = await tx
    .update(checkAssignments)
    .set({ status: 'CANCELLED', updatedAt: new Date() })
    .where(eq(checkAssignments.id, existing.id))
    .returning();

  // Revert check status back to RECEIVED so it becomes available again
  await tx
    .update(checks)
    .set({ status: 'RECEIVED', updatedAt: new Date() })
    .where(eq(checks.id, ch.id));

  await tx.insert(checkStatusHistory).values({
    checkId: ch.id,
    fromStatus: ch.status,
    toStatus: 'RECEIVED',
    reason: `لغو واگذاری پیش از تحویل لاشه چک — ${reason}`,
    changedBy: actor.id,
    changedByName: actor.fullName,
  });

  await writeAuditLog({
    tx,
    actor,
    action: 'DELETE_ASSIGNMENT',
    entityType: 'CHECK_ASSIGNMENT',
    entityId: existing.id,
    summary: `لغو/حذف واگذاری چک #${ch.checkNumber} پیش از تحویل لاشه چک`,
    beforeData: existing,
    afterData: cancelled,
  });

  return { assignment: cancelled };
}
