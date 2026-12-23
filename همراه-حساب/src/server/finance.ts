// Pure BigInt financial ledger calculation engine (shared by backend routes and unit tests).
// No floating-point math. No hardcoded totals. Never double-counts reversed entries.

export interface LedgerTxRecord {
  id: number;
  txType: string;
  amount: bigint;
  direction: string; // 'IN' | 'OUT' | 'INTERNAL'
  txDate: string;
  cashAccountId: number | null;
  counterCashAccountId: number | null;
  entityType: string | null;
  entityId: number | null;
  isReversed: boolean;
  reversalOfId: number | null;
}

export interface BouncedRecord {
  id: number;
  checkId: number;
  investorId: number | null;
  recoursePolicy: string;
  expectedReimbursement: bigint;
  settlementStatus: string;
}

export interface RepaymentRecord {
  bouncedCheckId: number;
  amount: bigint;
}

// Compute effective sign (+1 / -1) for a transaction on a cash account
export function computeCashAccountBalance(
  openingBalance: bigint,
  cashAccountId: number,
  txList: LedgerTxRecord[],
): bigint {
  let balance = openingBalance;
  for (const tx of txList) {
    if (tx.txType === 'TRANSFER') {
      if (tx.cashAccountId === cashAccountId) {
        balance -= tx.amount;
      }
      if (tx.counterCashAccountId === cashAccountId) {
        balance += tx.amount;
      }
      continue;
    }
    if (tx.cashAccountId !== cashAccountId) continue;
    if (tx.direction === 'IN') {
      balance += tx.amount;
    } else if (tx.direction === 'OUT') {
      balance -= tx.amount;
    }
  }
  return balance;
}

// Customer balance (positive = customer owes business / receivable)
// INSTALLMENT_SALE_OBLIGATION increases receivable; CUSTOMER_PAYMENT & CHECK_COLLECTION reduce receivable
export function computeCustomerBalance(customerId: number, txList: LedgerTxRecord[]): {
  totalObligations: bigint;
  totalPayments: bigint;
  receivableBalance: bigint;
} {
  let totalObligations = 0n;
  let totalPayments = 0n;

  for (const tx of txList) {
    if (tx.entityType !== 'CUSTOMER' || tx.entityId !== customerId) continue;
    if (tx.txType === 'INSTALLMENT_SALE_OBLIGATION') {
      totalObligations += tx.amount;
    } else if (
      tx.txType === 'CUSTOMER_PAYMENT' ||
      tx.txType === 'CHECK_COLLECTION' ||
      tx.txType === 'CASH_RECEIPT'
    ) {
      totalPayments += tx.amount;
    } else if (tx.txType === 'REVERSAL') {
      // Reversal mirrors inverse direction directly
      if (tx.direction === 'IN') totalObligations += tx.amount;
      if (tx.direction === 'OUT') totalPayments += tx.amount;
    }
  }

  return {
    totalObligations,
    totalPayments,
    receivableBalance: totalObligations - totalPayments,
  };
}

// Colleague balance (distinguishes check face value received vs cash paid vs agreed commission)
// Positive balance = business still owes colleague (face value received - cash paid - commission)
export function computeColleagueSummary(colleagueId: number, txList: LedgerTxRecord[]): {
  totalChecksFaceValue: bigint;
  totalCashPaid: bigint;
  totalCommissions: bigint;
  netBalance: bigint;
} {
  let totalChecksFaceValue = 0n;
  let totalCashPaid = 0n;
  let totalCommissions = 0n;

  for (const tx of txList) {
    if (tx.entityType !== 'COLLEAGUE' || tx.entityId !== colleagueId) continue;
    if (tx.txType === 'COLLEAGUE_CHECK_RECEIPT') {
      totalChecksFaceValue += tx.amount;
    } else if (tx.txType === 'COLLEAGUE_PAYMENT' || tx.txType === 'CASH_PAYMENT') {
      totalCashPaid += tx.amount;
    } else if (tx.txType === 'COLLEAGUE_COMMISSION') {
      totalCommissions += tx.amount;
    } else if (tx.txType === 'REVERSAL') {
      if (tx.direction === 'OUT') totalChecksFaceValue -= tx.amount;
      if (tx.direction === 'IN') totalCashPaid -= tx.amount;
    }
  }

  return {
    totalChecksFaceValue,
    totalCashPaid,
    totalCommissions,
    netBalance: totalChecksFaceValue - totalCashPaid - totalCommissions,
  };
}

// Investor summary (capital contributions, withdrawals, profit earned, payouts, payable balance)
// payableBalance = capitalIn - withdrawals + profitObligations - investorPayments + bouncedObligationsRemaining
export function computeInvestorSummary(
  investorId: number,
  initialCapital: bigint,
  txList: LedgerTxRecord[],
  bouncedList: BouncedRecord[],
  repayments: RepaymentRecord[],
): {
  totalCapital: bigint;
  capitalIn: bigint;
  withdrawals: bigint;
  profitEarned: bigint;
  totalPaidToInvestor: bigint;
  outstandingBouncedReimbursement: bigint;
  payableBalance: bigint;
} {
  let capitalIn = 0n;
  let withdrawals = 0n;
  let profitEarned = 0n;
  let totalPaidToInvestor = 0n;

  const reversedIds = new Set(
    txList.filter((t) => t.reversalOfId !== null).map((t) => t.reversalOfId as number),
  );

  for (const tx of txList) {
    if (tx.entityType !== 'INVESTOR' || tx.entityId !== investorId) continue;
    if (tx.isReversed || reversedIds.has(tx.id) || tx.txType === 'REVERSAL') continue;
    if (tx.txType === 'INVESTOR_CAPITAL_IN') {
      capitalIn += tx.amount;
    } else if (tx.txType === 'INVESTOR_WITHDRAWAL') {
      withdrawals += tx.amount;
    } else if (tx.txType === 'INVESTOR_PROFIT_OBLIGATION') {
      profitEarned += tx.amount;
    } else if (tx.txType === 'INVESTOR_PAYMENT') {
      totalPaidToInvestor += tx.amount;
    }
  }

  // Remaining owner recourse reimbursement obligations for this investor
  let outstandingBouncedReimbursement = 0n;
  for (const b of bouncedList) {
    if (b.investorId !== investorId) continue;
    if (b.recoursePolicy !== 'OWNER_RECOURSE') continue;
    const paid = repayments
      .filter((r) => r.bouncedCheckId === b.id)
      .reduce((acc, r) => acc + r.amount, 0n);
    const remaining = b.expectedReimbursement - paid;
    if (remaining > 0n) outstandingBouncedReimbursement += remaining;
  }

  const totalCapital = initialCapital + capitalIn - withdrawals;
  // Payable balance: profit + bounced reimbursements not yet paid out (note: BOUNCED_REIMBURSEMENT payments are already tracked in repayments!)
  const unpaidProfit = profitEarned - totalPaidToInvestor;
  const payableBalance =
    (unpaidProfit > 0n ? unpaidProfit : 0n) + outstandingBouncedReimbursement;

  return {
    totalCapital,
    capitalIn,
    withdrawals,
    profitEarned,
    totalPaidToInvestor,
    outstandingBouncedReimbursement,
    payableBalance,
  };
}

// Compute actual cash inflows and outflows (excludes internal transfers & non-cash obligation entries)
export function computeCashFlowSummary(txList: LedgerTxRecord[]): {
  totalInflows: bigint;
  totalOutflows: bigint;
  netCashFlow: bigint;
  advancesReceived: bigint;
  paymentsToColleagues: bigint;
  receiptsFromCustomers: bigint;
  paymentsToInvestors: bigint;
  recordedCommissions: bigint;
  totalIncome: bigint;
  totalExpenses: bigint;
  colleagueReconciliationDifference: bigint;
} {
  let totalInflows = 0n;
  let totalOutflows = 0n;
  let advancesReceived = 0n;
  let paymentsToColleagues = 0n;
  let receiptsFromCustomers = 0n;
  let paymentsToInvestors = 0n;
  let recordedCommissions = 0n;
  let totalIncome = 0n;
  let totalExpenses = 0n;

  for (const tx of txList) {
    if (tx.txType === 'TRANSFER') continue;
    if (tx.txType === 'COLLEAGUE_COMMISSION') {
      recordedCommissions += tx.amount;
      continue;
    }

    if (tx.direction === 'IN') {
      totalInflows += tx.amount;
      if (tx.txType === 'CHECK_ASSIGNMENT_ADVANCE') advancesReceived += tx.amount;
      if (tx.txType === 'CUSTOMER_PAYMENT' || tx.txType === 'CHECK_COLLECTION') {
        receiptsFromCustomers += tx.amount;
      }
      if (tx.txType === 'INCOME') totalIncome += tx.amount;
    } else if (tx.direction === 'OUT') {
      totalOutflows += tx.amount;
      if (tx.txType === 'COLLEAGUE_PAYMENT') paymentsToColleagues += tx.amount;
      if (tx.txType === 'INVESTOR_PAYMENT' || tx.txType === 'BOUNCED_REIMBURSEMENT') {
        paymentsToInvestors += tx.amount;
      }
      if (tx.txType === 'EXPENSE') totalExpenses += tx.amount;
    }
  }

  // Explicitly NOT labeled as profit — reconciliation difference only!
  const colleagueReconciliationDifference =
    advancesReceived - paymentsToColleagues - recordedCommissions;

  return {
    totalInflows,
    totalOutflows,
    netCashFlow: totalInflows - totalOutflows,
    advancesReceived,
    paymentsToColleagues,
    receiptsFromCustomers,
    paymentsToInvestors,
    recordedCommissions,
    totalIncome,
    totalExpenses,
    colleagueReconciliationDifference,
  };
}

// Strict validation for check assignments: Cash Advance + Investor Profit === Face Amount
export function validateCheckAssignmentTerms(
  faceAmount: bigint,
  cashAdvance: bigint,
  investorProfit: bigint,
): { valid: boolean; error?: string } {
  if (faceAmount <= 0n) {
    return { valid: false, error: 'مبلغ چک باید بزرگ‌تر از صفر باشد.' };
  }
  if (cashAdvance < 0n) {
    return { valid: false, error: 'پیش‌پرداخت نقدی نمی‌تواند منفی باشد.' };
  }
  if (investorProfit < 0n) {
    return { valid: false, error: 'سود سرمایه‌گذار نمی‌تواند منفی باشد.' };
  }
  if (cashAdvance + investorProfit !== faceAmount) {
    return {
      valid: false,
      error: 'عدم تطابق مالی: پیش‌پرداخت نقدی + سود سرمایه‌گذار باید دقیقاً برابر با مبلغ چک باشد.',
    };
  }
  return { valid: true };
}

export function computeBouncedRemaining(
  recoursePolicy: string,
  expectedReimbursement: bigint,
  repaymentsTotal: bigint,
): { remaining: bigint; settlementStatus: 'OPEN' | 'PARTIAL' | 'SETTLED' | 'NOT_APPLICABLE' } {
  if (recoursePolicy === 'INVESTOR_COLLECTS' && expectedReimbursement === 0n) {
    return { remaining: 0n, settlementStatus: 'NOT_APPLICABLE' };
  }
  const remaining = expectedReimbursement - repaymentsTotal;
  if (remaining <= 0n) {
    return { remaining: 0n, settlementStatus: 'SETTLED' };
  }
  if (repaymentsTotal > 0n) {
    return { remaining, settlementStatus: 'PARTIAL' };
  }
  return { remaining, settlementStatus: 'OPEN' };
}
