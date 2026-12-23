import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCashAccountBalance,
  computeCustomerBalance,
  computeColleagueSummary,
  computeInvestorSummary,
  computeCashFlowSummary,
  validateCheckAssignmentTerms,
  computeBouncedRemaining,
  type LedgerTxRecord,
} from '../src/server/finance.ts';
import { parseTomanBigInt, formatToman, applyRateBps } from '../src/shared/money.ts';
import { signSessionToken, verifySessionToken } from '../src/server/security.ts';

function tx(overrides: Partial<LedgerTxRecord> & Pick<LedgerTxRecord, 'id' | 'txType' | 'amount' | 'direction'>): LedgerTxRecord {
  return {
    txDate: '2026-03-21',
    cashAccountId: 1,
    counterCashAccountId: null,
    entityType: null,
    entityId: null,
    isReversed: false,
    reversalOfId: null,
    ...overrides,
  };
}

test('BigInt Toman parsing and formatting avoid floating-point errors', () => {
  assert.equal(parseTomanBigInt('۲۵۰,۰۰۰,۰۰۰'), 250000000n);
  assert.equal(parseTomanBigInt('12500000'), 12500000n);
  assert.equal(formatToman(125000000n), '۱۲۵,۰۰۰,۰۰۰');
  // 3.5% (350 bps) of 100,000,000 = 3,500,000
  assert.equal(applyRateBps(100000000n, 350), 3500000n);
});

test('validateCheckAssignmentTerms strictly enforces advance + profit = faceAmount', () => {
  assert.equal(validateCheckAssignmentTerms(100000000n, 95000000n, 5000000n).valid, true);
  assert.equal(validateCheckAssignmentTerms(100000000n, 90000000n, 5000000n).valid, false);
  assert.equal(validateCheckAssignmentTerms(100000000n, -1000n, 100001000n).valid, false);
  assert.equal(validateCheckAssignmentTerms(0n, 0n, 0n).valid, false);
});

test('computeCashAccountBalance handles IN, OUT, TRANSFER, and REVERSAL accurately', () => {
  const list: LedgerTxRecord[] = [
    tx({ id: 1, txType: 'INCOME', amount: 50000000n, direction: 'IN', cashAccountId: 1 }),
    tx({ id: 2, txType: 'EXPENSE', amount: 12000000n, direction: 'OUT', cashAccountId: 1 }),
    tx({ id: 3, txType: 'TRANSFER', amount: 10000000n, direction: 'INTERNAL', cashAccountId: 1, counterCashAccountId: 2 }),
    tx({ id: 4, txType: 'REVERSAL', amount: 12000000n, direction: 'IN', cashAccountId: 1, reversalOfId: 2 }),
  ];
  // 100M + 50M - 12M - 10M + 12M = 140M
  assert.equal(computeCashAccountBalance(100000000n, 1, list), 140000000n);
  // Account 2 receives 10M transfer
  assert.equal(computeCashAccountBalance(0n, 2, list), 10000000n);
});

test('computeCustomerBalance tracks installment obligations and partial payments', () => {
  const list: LedgerTxRecord[] = [
    tx({ id: 1, txType: 'INSTALLMENT_SALE_OBLIGATION', amount: 80000000n, direction: 'INTERNAL', entityType: 'CUSTOMER', entityId: 7 }),
    tx({ id: 2, txType: 'CUSTOMER_PAYMENT', amount: 25000000n, direction: 'IN', entityType: 'CUSTOMER', entityId: 7 }),
    tx({ id: 3, txType: 'CHECK_COLLECTION', amount: 15000000n, direction: 'IN', entityType: 'CUSTOMER', entityId: 7 }),
  ];
  const res = computeCustomerBalance(7, list);
  assert.equal(res.totalObligations, 80000000n);
  assert.equal(res.totalPayments, 40000000n);
  assert.equal(res.receivableBalance, 40000000n);
});

test('computeColleagueSummary separates check face value, cash paid, and commissions', () => {
  const list: LedgerTxRecord[] = [
    tx({ id: 1, txType: 'COLLEAGUE_CHECK_RECEIPT', amount: 100000000n, direction: 'INTERNAL', entityType: 'COLLEAGUE', entityId: 3 }),
    tx({ id: 2, txType: 'COLLEAGUE_PAYMENT', amount: 90000000n, direction: 'OUT', entityType: 'COLLEAGUE', entityId: 3 }),
    tx({ id: 3, txType: 'COLLEAGUE_COMMISSION', amount: 2000000n, direction: 'INTERNAL', entityType: 'COLLEAGUE', entityId: 3 }),
  ];
  const res = computeColleagueSummary(3, list);
  assert.equal(res.totalChecksFaceValue, 100000000n);
  assert.equal(res.totalCashPaid, 90000000n);
  assert.equal(res.totalCommissions, 2000000n);
  assert.equal(res.netBalance, 8000000n);
});

test('computeBouncedRemaining handles OWNER_RECOURSE vs INVESTOR_COLLECTS and partial repayments', () => {
  assert.deepEqual(computeBouncedRemaining('INVESTOR_COLLECTS', 0n, 0n), {
    remaining: 0n,
    settlementStatus: 'NOT_APPLICABLE',
  });
  assert.deepEqual(computeBouncedRemaining('OWNER_RECOURSE', 50000000n, 0n), {
    remaining: 50000000n,
    settlementStatus: 'OPEN',
  });
  assert.deepEqual(computeBouncedRemaining('OWNER_RECOURSE', 50000000n, 20000000n), {
    remaining: 30000000n,
    settlementStatus: 'PARTIAL',
  });
  assert.deepEqual(computeBouncedRemaining('OWNER_RECOURSE', 50000000n, 50000000n), {
    remaining: 0n,
    settlementStatus: 'SETTLED',
  });
});

test('computeInvestorSummary includes unpaid profit and owner-recourse bounced obligations', () => {
  const list: LedgerTxRecord[] = [
    tx({ id: 1, txType: 'INVESTOR_CAPITAL_IN', amount: 200000000n, direction: 'IN', entityType: 'INVESTOR', entityId: 5 }),
    tx({ id: 2, txType: 'INVESTOR_WITHDRAWAL', amount: 50000000n, direction: 'OUT', entityType: 'INVESTOR', entityId: 5 }),
    tx({ id: 3, txType: 'INVESTOR_PROFIT_OBLIGATION', amount: 12000000n, direction: 'INTERNAL', entityType: 'INVESTOR', entityId: 5 }),
    tx({ id: 4, txType: 'INVESTOR_PAYMENT', amount: 5000000n, direction: 'OUT', entityType: 'INVESTOR', entityId: 5 }),
  ];
  const bounced = [
    { id: 1, checkId: 10, investorId: 5, recoursePolicy: 'OWNER_RECOURSE', expectedReimbursement: 40000000n, settlementStatus: 'PARTIAL' },
    { id: 2, checkId: 11, investorId: 5, recoursePolicy: 'INVESTOR_COLLECTS', expectedReimbursement: 0n, settlementStatus: 'NOT_APPLICABLE' },
  ];
  const reps = [{ bouncedCheckId: 1, amount: 15000000n }];

  const res = computeInvestorSummary(5, 100000000n, list, bounced, reps);
  assert.equal(res.totalCapital, 250000000n);
  assert.equal(res.outstandingBouncedReimbursement, 25000000n);
  // unpaid profit (12M - 5M = 7M) + bounced remaining (25M) = 32M
  assert.equal(res.payableBalance, 32000000n);
});

test('computeCashFlowSummary excludes internal transfers from inflows/outflows', () => {
  const list: LedgerTxRecord[] = [
    tx({ id: 1, txType: 'CHECK_ASSIGNMENT_ADVANCE', amount: 95000000n, direction: 'IN' }),
    tx({ id: 2, txType: 'TRANSFER', amount: 30000000n, direction: 'INTERNAL', cashAccountId: 1, counterCashAccountId: 2 }),
    tx({ id: 3, txType: 'COLLEAGUE_PAYMENT', amount: 90000000n, direction: 'OUT' }),
    tx({ id: 4, txType: 'COLLEAGUE_COMMISSION', amount: 2000000n, direction: 'INTERNAL' }),
  ];
  const res = computeCashFlowSummary(list);
  assert.equal(res.totalInflows, 95000000n);
  assert.equal(res.totalOutflows, 90000000n);
  assert.equal(res.netCashFlow, 5000000n);
  assert.equal(res.colleagueReconciliationDifference, 3000000n);
});

test('computeInvestorSummary ignores reversed profit obligations after assignment edit or cancellation', () => {
  const list: LedgerTxRecord[] = [
    tx({ id: 1, txType: 'INVESTOR_PROFIT_OBLIGATION', amount: 8000000n, direction: 'INTERNAL', entityType: 'INVESTOR', entityId: 9, isReversed: true }),
    tx({ id: 2, txType: 'REVERSAL', amount: 8000000n, direction: 'INTERNAL', entityType: 'INVESTOR', entityId: 9, reversalOfId: 1 }),
    tx({ id: 3, txType: 'INVESTOR_PROFIT_OBLIGATION', amount: 5000000n, direction: 'INTERNAL', entityType: 'INVESTOR', entityId: 9 }),
  ];
  const res = computeInvestorSummary(9, 0n, list, [], []);
  assert.equal(res.profitEarned, 5000000n);
  assert.equal(res.payableBalance, 5000000n);
});

test('session tokens accept INVESTOR role and isolate summaries per investorId', () => {
  const token = signSessionToken(42, 'INVESTOR', 1);
  const payload = verifySessionToken(token);
  assert.ok(payload);
  assert.equal(payload.userId, 42);
  assert.equal(payload.role, 'INVESTOR');
  assert.equal(verifySessionToken(`${token}tampered`), null);

  const list: LedgerTxRecord[] = [
    tx({ id: 1, txType: 'INVESTOR_PROFIT_OBLIGATION', amount: 10000000n, direction: 'INTERNAL', entityType: 'INVESTOR', entityId: 1 }),
    tx({ id: 2, txType: 'INVESTOR_PROFIT_OBLIGATION', amount: 77000000n, direction: 'INTERNAL', entityType: 'INVESTOR', entityId: 2 }),
  ];
  const inv1 = computeInvestorSummary(1, 50000000n, list, [], []);
  const inv2 = computeInvestorSummary(2, 0n, list, [], []);
  assert.equal(inv1.profitEarned, 10000000n);
  assert.equal(inv2.profitEarned, 77000000n);
});
