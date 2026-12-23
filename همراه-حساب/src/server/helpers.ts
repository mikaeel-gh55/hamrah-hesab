import crypto from 'crypto';
import { db } from '../db/index.ts';
import { auditLogs, cashAccounts, businessSettings } from '../db/schema.ts';
import type { AuthenticatedUser } from './auth.ts';

// Serialize BigInt fields safely in JSON responses
export function toJsonSafe<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v)),
  ) as T;
}

export function generateTxCode(prefix = 'TX'): string {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  return `${prefix}-${ts}-${rand}`;
}

export function sanitizeDbError(error: unknown, fallbackMessage: string): { status: number; message: string } {
  const err = error as { code?: string; cause?: { code?: string }; message?: string };
  const pgCode = err?.code || err?.cause?.code;

  if (pgCode === '23505') {
    return { status: 409, message: 'رکورد تکراری وجود دارد (مقدار یکتا مانند شناسه صیاد یا شماره قرارداد قبلاً ثبت شده است).' };
  }
  if (pgCode === '23503') {
    return { status: 400, message: 'ارجاع به اطلاعات مرتبط نامعتبر است یا رکورد دارای سابقه مالی است.' };
  }
  if (pgCode === '22P02') {
    return { status: 400, message: 'فرمت اطلاعات ورودی نامعتبر است.' };
  }
  console.error('Database error:', error);
  return { status: 500, message: fallbackMessage };
}

export async function writeAuditLog(params: {
  tx?: Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;
  actor: AuthenticatedUser | { id: number | null; fullName: string; role: string };
  action: string;
  entityType: string;
  entityId?: number | null;
  summary: string;
  beforeData?: unknown;
  afterData?: unknown;
  approvalRequestId?: number | null;
}) {
  const executor = params.tx ?? db;
  await executor.insert(auditLogs).values({
    actorId: params.actor.id,
    actorName: params.actor.fullName,
    actorRole: params.actor.role,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId ?? null,
    summary: params.summary,
    beforeData: params.beforeData ? toJsonSafe(params.beforeData) : null,
    afterData: params.afterData ? toJsonSafe(params.afterData) : null,
    approvalRequestId: params.approvalRequestId ?? null,
  });
}

// Ensure baseline business settings row and primary cash account exist on first authorized use
export async function ensureSystemDefaults(actorId: number | null) {
  const existingSettings = await db.select().from(businessSettings).limit(1);
  if (existingSettings.length === 0) {
    await db.insert(businessSettings).values({
      businessName: 'همراه حساب',
      currency: 'تومان',
      defaultDueSoonDays: 7,
      updatedBy: actorId,
    });
  }

  const existingAccounts = await db.select().from(cashAccounts).limit(1);
  if (existingAccounts.length === 0) {
    await db
      .insert(cashAccounts)
      .values({
        name: 'صندوق نقدی مرکزی',
        bankName: 'صندوق نقدی',
        openingBalance: 0n,
        isActive: true,
        createdBy: actorId,
      })
      .onConflictDoNothing();
  }
}
