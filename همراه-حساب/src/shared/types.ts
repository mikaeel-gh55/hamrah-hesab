export type UserRole = 'ADMIN' | 'ACCOUNTANT' | 'INVESTOR';

export type InvestorConfirmationStatus = 'PENDING' | 'CONFIRMED' | 'DISPUTED';

export type CheckStatus =
  | 'RECEIVED'
  | 'ASSIGNED'
  | 'DUE_SOON'
  | 'OVERDUE'
  | 'COLLECTED'
  | 'BOUNCED'
  | 'RETURNED'
  | 'SETTLED';

export type RecoursePolicy = 'OWNER_RECOURSE' | 'INVESTOR_COLLECTS';

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export type TxType =
  | 'CASH_RECEIPT'
  | 'CASH_PAYMENT'
  | 'INCOME'
  | 'EXPENSE'
  | 'TRANSFER'
  | 'INVESTOR_CAPITAL_IN'
  | 'INVESTOR_WITHDRAWAL'
  | 'INVESTOR_PROFIT_OBLIGATION'
  | 'INVESTOR_PAYMENT'
  | 'COLLEAGUE_CHECK_RECEIPT'
  | 'COLLEAGUE_PAYMENT'
  | 'COLLEAGUE_COMMISSION'
  | 'CUSTOMER_PAYMENT'
  | 'CHECK_ASSIGNMENT_ADVANCE'
  | 'CHECK_COLLECTION'
  | 'BOUNCED_REIMBURSEMENT'
  | 'INSTALLMENT_SALE_OBLIGATION'
  | 'REVERSAL';

export const CHECK_STATUS_LABELS: Record<CheckStatus, string> = {
  RECEIVED: 'دریافت‌شده',
  ASSIGNED: 'واگذارشده',
  DUE_SOON: 'نزدیک سررسید',
  OVERDUE: 'سررسید گذشته',
  COLLECTED: 'وصول‌شده',
  BOUNCED: 'برگشتی',
  RETURNED: 'عودت‌داده شده',
  SETTLED: 'تسویه‌شده',
};

export const TX_TYPE_LABELS: Record<TxType, string> = {
  CASH_RECEIPT: 'دریافت نقدی',
  CASH_PAYMENT: 'پرداخت نقدی',
  INCOME: 'درآمد',
  EXPENSE: 'هزینه',
  TRANSFER: 'انتقال بین حساب',
  INVESTOR_CAPITAL_IN: 'آورده سرمایه سرمایه‌گذار',
  INVESTOR_WITHDRAWAL: 'برداشت سرمایه سرمایه‌گذار',
  INVESTOR_PROFIT_OBLIGATION: 'تعهد سود سرمایه‌گذار',
  INVESTOR_PAYMENT: 'پرداخت به سرمایه‌گذار',
  COLLEAGUE_CHECK_RECEIPT: 'دریافت چک از همکار',
  COLLEAGUE_PAYMENT: 'پرداخت نقدی به همکار',
  COLLEAGUE_COMMISSION: 'کمیسیون توافقی همکار',
  CUSTOMER_PAYMENT: 'دریافت وجه از مشتری',
  CHECK_ASSIGNMENT_ADVANCE: 'پیش‌پرداخت واگذاری چک',
  CHECK_COLLECTION: 'وصول چک',
  BOUNCED_REIMBURSEMENT: 'بازپرداخت چک برگشتی',
  INSTALLMENT_SALE_OBLIGATION: 'تعهد فروش اقساطی',
  REVERSAL: 'سند معکوس (اصلاحی)',
};

export const OPERATION_TYPE_LABELS: Record<string, string> = {
  UPDATE_CHECK: 'ویرایش چک',
  DELETE_CHECK: 'حذف چک',
  REVERSE_TRANSACTION: 'برگشت تراکنش',
  UPDATE_CONTRACT: 'ویرایش قرارداد اقساطی',
  DELETE_CONTRACT: 'حذف قرارداد اقساطی',
  UPDATE_ASSIGNMENT: 'ویرایش واگذاری چک',
  DELETE_ASSIGNMENT: 'لغو/حذف واگذاری چک',
  DELETE_CUSTOMER: 'غیرفعال‌سازی مشتری',
  DELETE_COLLEAGUE: 'غیرفعال‌سازی همکار',
  DELETE_INVESTOR: 'غیرفعال‌سازی سرمایه‌گذار',
  CHANGE_RECOURSE_POLICY: 'تغییر سیاست پیگیری چک برگشتی',
};

// Valid controlled check status transitions
export const ALLOWED_CHECK_TRANSITIONS: Record<CheckStatus, CheckStatus[]> = {
  RECEIVED: ['ASSIGNED', 'DUE_SOON', 'OVERDUE', 'COLLECTED', 'BOUNCED', 'RETURNED'],
  ASSIGNED: ['DUE_SOON', 'OVERDUE', 'COLLECTED', 'BOUNCED', 'RETURNED', 'SETTLED'],
  DUE_SOON: ['ASSIGNED', 'OVERDUE', 'COLLECTED', 'BOUNCED', 'RETURNED'],
  OVERDUE: ['ASSIGNED', 'COLLECTED', 'BOUNCED', 'RETURNED'],
  COLLECTED: ['SETTLED'],
  BOUNCED: ['RETURNED', 'SETTLED', 'COLLECTED'],
  RETURNED: ['SETTLED'],
  SETTLED: [],
};

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'مدیر (مالک)',
  ACCOUNTANT: 'حسابدار',
  INVESTOR: 'سرمایه‌گذار',
};

export const INVESTOR_CONFIRMATION_LABELS: Record<InvestorConfirmationStatus, string> = {
  PENDING: 'در انتظار تایید سرمایه‌گذار',
  CONFIRMED: 'تاییدشده توسط سرمایه‌گذار',
  DISPUTED: 'اعلام مغایرت توسط سرمایه‌گذار',
};

export interface AuthUser {
  id: number;
  uid: string | null;
  username: string | null;
  email: string | null;
  phone: string | null;
  fullName: string;
  role: UserRole;
  investorId: number | null;
  isActive: boolean;
  lastLoginAt: string | null;
}
