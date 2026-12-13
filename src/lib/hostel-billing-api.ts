export type BillingCycle = 'MONTHLY' | 'QUARTERLY' | 'HALF_YEARLY' | 'ANNUAL';
export type PricingScope =
  | 'HOSTEL_DEFAULT'
  | 'BUILDING'
  | 'ROOM_TYPE'
  | 'ROOM'
  | 'BED';
export type PricingBasis = 'PER_BED' | 'PER_ROOM';
export type AllocationEventType =
  | 'ADMISSION'
  | 'ROOM_CHANGE'
  | 'BED_CHANGE'
  | 'BUILDING_TRANSFER'
  | 'CHECKOUT';
export type AdjustmentType =
  | 'ADDITIONAL_CHARGE'
  | 'DISCOUNT'
  | 'CREDIT_ADJUSTMENT'
  | 'BILLING_CORRECTION'
  | 'TRANSFER_CHECKOUT_ADJUSTMENT';
export type LedgerDirection = 'DEBIT' | 'CREDIT';
export type PaymentGatewayProvider = 'RAZORPAY' | 'STRIPE' | 'MANUAL_OFFLINE';
export type PaymentGatewayMode = 'TEST' | 'LIVE';
export type OfflinePaymentMethod = 'UPI_MANUAL' | 'BANK_TRANSFER' | 'CASH';
export type NotificationEventType =
  | 'INVOICE_GENERATED'
  | 'UPCOMING_DUE_DATE'
  | 'OVERDUE_PAYMENT'
  | 'PAYMENT_SUCCEEDED'
  | 'PAYMENT_FAILED'
  | 'REFUND_OR_CREDIT';

export interface AccommodationSummaryDto {
  totalBuildings: number;
  activeBuildings: number;
  totalRooms: number;
  availableRooms: number;
  reservedRooms: number;
  occupiedRooms: number;
  maintenanceRooms: number;
  totalBeds: number;
  vacantBeds: number;
  reservedBeds: number;
  occupiedBeds: number;
  maintenanceBeds: number;
  occupancyPct: number;
  unassignedRoomsCount: number;
}

export interface BuildingDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  totalFloors: number;
  addressNotes: string | null;
  isActive: boolean;
}

export interface RoomDto {
  id: string;
  buildingId: string | null;
  blockName: string;
  roomNumber: string;
  floorLabel: string | null;
  roomType: string;
  pricingBasis?: PricingBasis;
  occupancyPolicy: string;
  genderRestriction: string | null;
  notes: string | null;
  capacity: number;
  status: string;
}

export interface PricingBreakdownDto {
  roomId: string;
  bedId: string | null;
  pricingBasis: PricingBasis;
  billingCycle: BillingCycle;
  onDate: string;
  roomTypeDefaultRule: PricingRuleDto | null;
  buildingRule: PricingRuleDto | null;
  hostelDefaultRule: PricingRuleDto | null;
  roomOverrideRule: PricingRuleDto | null;
  bedOverrideRule: PricingRuleDto | null;
  resolvedRule: PricingRuleDto | null;
  resolvedAmountPaise: number | null;
  resolvedSource: PricingScope | 'NONE';
  history: PricingRuleDto[];
}

export interface BulkPricingPreviewItemDto {
  scope: PricingScope;
  targetId: string;
  label: string;
  currentAmountPaise: number | null;
  proposedAmountPaise: number;
  deltaPaise: number;
}

export interface BedDto {
  id: string;
  roomId: string;
  bedCode: string;
  assignedStudentId: string | null;
  notes: string | null;
  status: 'VACANT' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE';
}

export type StudentPaymentStatus = 'PAID' | 'PARTIAL' | 'PENDING' | 'OVERDUE';

export interface StudentManagementDirectoryRowDto {
  studentId: string;
  userId: string;
  studentCode: string;
  fullName: string;
  email: string;
  phone: string | null;
  residencyStatus: 'APPLICANT' | 'ACTIVE' | 'CHECKED_OUT' | 'SUSPENDED';
  accountStatus: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  admissionDate: string | null;
  checkOutDate: string | null;
  buildingId: string | null;
  buildingName: string | null;
  floorLabel: string | null;
  roomId: string | null;
  roomNumber: string | null;
  roomType: string | null;
  bedCodes: string[];
  feePlanId: string | null;
  feePlanName: string | null;
  billingCycle: BillingCycle | null;
  pricingBasis: PricingBasis | null;
  effectiveMonthlyFeePaise: number;
  hasActiveOverride: boolean;
  totalInvoicedPaise: number;
  totalPaidPaise: number;
  outstandingPaise: number;
  nextDueDate: string | null;
  paymentStatus: StudentPaymentStatus;
}

export interface BuildingOccupancyDto {
  buildingId: string;
  buildingName: string;
  buildingCode: string;
  totalRooms: number;
  totalBeds: number;
  occupiedBeds: number;
  vacantBeds: number;
  reservedBeds: number;
  maintenanceBeds: number;
  occupancyPercent: number;
  rooms: Array<{
    roomId: string;
    roomNumber: string;
    floorLabel: string;
    roomType: string;
    capacity: number;
    status: string;
    occupiedBeds: number;
    vacantBeds: number;
    reservedBeds: number;
    beds: Array<{
      id: string;
      bedCode: string;
      status: 'VACANT' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE';
      assignedStudentId: string | null;
      assignedStudentName: string | null;
      assignedStudentCode: string | null;
    }>;
  }>;
}

export interface StudentManagementDashboardDto {
  summary: {
    totalStudents: number;
    activeResidents: number;
    checkedOutStudents: number;
    totalOccupiedBeds: number;
    totalVacantBeds: number;
    paymentsReceivedPaise: number;
    outstandingAmountPaise: number;
  };
  students: StudentManagementDirectoryRowDto[];
  buildingOccupancy: BuildingOccupancyDto[];
}

export interface StudentManagementDetailDto {
  student: StudentDto;
  assignedBeds: Array<{
    bedId: string;
    bedCode: string;
    status: string;
    roomId: string | null;
    roomNumber: string | null;
    floorLabel: string | null;
    roomType: string | null;
    pricingBasis: PricingBasis | null;
    buildingId: string | null;
    buildingName: string | null;
  }>;
  feeInfo: {
    feePlanName: string | null;
    billingCycle: BillingCycle | null;
    pricingBasis: PricingBasis | null;
    standardAmountPaise: number;
    effectiveAgreedRatePaise: number;
    activeOverride: FeeOverrideDto | null;
    overridesHistory: FeeOverrideDto[];
  };
  financialSummary: {
    totalInvoicedPaise: number;
    totalPaidPaise: number;
    outstandingPaise: number;
    nextDueDate: string | null;
    paymentStatus: StudentPaymentStatus;
  };
  invoices: Array<
    InvoiceDto & {
      remainingPaise: number;
      payments: CapturedPaymentDto[];
    }
  >;
  allocations: Array<{
    id: string;
    studentId: string;
    buildingId: string | null;
    roomId: string | null;
    bedId: string | null;
    eventType: AllocationEventType;
    effectiveFrom: string;
    effectiveTo: string | null;
    notes: string | null;
    createdAt: string;
    buildingName: string | null;
    roomNumber: string | null;
    bedCode: string | null;
  }>;
  auditLogs: FinancialAuditDto[];
}

export interface StudentDto {
  studentId: string;
  userId: string;
  email: string;
  fullName: string;
  phone: string | null;
  studentCode: string;
  residencyStatus: 'APPLICANT' | 'ACTIVE' | 'CHECKED_OUT' | 'SUSPENDED';
  accountStatus: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  checkInDate: string | null;
  checkOutDate: string | null;
  currentAllocation: {
    allocationId: string;
    buildingId: string | null;
    buildingName: string | null;
    roomId: string | null;
    roomNumber: string | null;
    roomType: string | null;
    bedId: string | null;
    bedCode: string | null;
    effectiveFrom: string;
  } | null;
}

export interface FeePlanDto {
  id: string;
  name: string;
  description: string | null;
  billingCycle: BillingCycle;
  currency: string;
  defaultAmountPaise: number;
  defaultDiscountPaise: number;
  lateFeePaise: number;
  gracePeriodDays: number;
  isActive: boolean;
}

export interface PricingRuleDto {
  id: string;
  feePlanId: string | null;
  scope: PricingScope;
  buildingId: string | null;
  roomType: string | null;
  roomId: string | null;
  bedId: string | null;
  billingCycle: BillingCycle;
  amountPaise: number;
  currency: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
  isActive: boolean;
}

export interface FeeAssignmentDto {
  id: string;
  studentId: string;
  feePlanId: string;
  billingCycle: BillingCycle;
  standardAmountPaise: number;
  currency: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
}

export interface FeeOverrideDto {
  id: string;
  studentId: string;
  assignmentId: string | null;
  originalStandardAmountPaise: number;
  adjustedAmountPaise: number;
  currency: string;
  reason: string;
  adjustedByUserId: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  previousOverrideId: string | null;
  isActive: boolean;
  revokedAt: string | null;
  createdAt: string;
}

export interface ProRataBreakdownDto {
  eventType: AllocationEventType;
  billingCycle: BillingCycle;
  periodStart: string;
  periodEnd: string;
  effectiveDate: string;
  daysInPeriod: number;
  previousAccommodationLabel: string | null;
  newAccommodationLabel: string | null;
  previousRatePaise: number;
  newRatePaise: number;
  previousDaysCharged: number;
  newDaysCharged: number;
  previousChargePaise: number;
  newChargePaise: number;
  baselineBilledPaise: number;
  recomputedTotalPaise: number;
  netAdjustmentPaise: number;
  adjustmentDirection: 'DEBIT' | 'CREDIT' | 'ZERO';
  absoluteAdjustmentPaise: number;
  dayCountConvention: string;
}

export interface ProRataCalculationDto {
  id: string;
  studentId: string;
  allocationId: string | null;
  feeRecordId: string | null;
  eventType: AllocationEventType;
  billingCycle: BillingCycle;
  periodStart: string;
  periodEnd: string;
  effectiveDate: string;
  previousAccommodationLabel: string | null;
  previousRatePaise: number | null;
  newAccommodationLabel: string | null;
  newRatePaise: number | null;
  daysInPeriod: number;
  previousDaysCharged: number;
  newDaysCharged: number;
  previousChargePaise: number;
  newChargePaise: number;
  netAdjustmentPaise: number;
  mode: 'AUTOMATIC' | 'MANUAL';
  status: 'PREVIEWED' | 'POSTED' | 'CANCELLED';
  breakdownJson: ProRataBreakdownDto;
  idempotencyKey: string;
  postedAt: string | null;
  createdAt: string;
}

export interface InvoiceDto {
  id: string;
  studentId: string;
  feePlanId: string | null;
  invoiceNumber: string | null;
  billingCycle: BillingCycle | null;
  periodStart: string | null;
  periodEnd: string | null;
  currency: string;
  billingPeriodLabel: string;
  subtotalPaise: number;
  discountPaise: number;
  lateFeePaise: number;
  creditPaise: number;
  amountDuePaise: number;
  amountPaidPaise: number;
  dueDate: string;
  status: 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'WAIVED';
  createdAt: string;
}

export interface InvoiceLineItemDto {
  id: string;
  feeRecordId: string;
  kind: string;
  direction: LedgerDirection;
  description: string;
  quantityDays: number | null;
  totalPeriodDays: number | null;
  unitRatePaise: number | null;
  amountPaise: number;
  createdAt: string;
}

export interface BillingAdjustmentDto {
  id: string;
  studentId: string;
  feeRecordId: string | null;
  proRataCalculationId: string | null;
  adjustmentType: AdjustmentType;
  mode: 'AUTOMATIC' | 'MANUAL';
  direction: LedgerDirection;
  amountPaise: number;
  reason: string;
  previousOutstandingPaise: number;
  newOutstandingPaise: number;
  performedByUserId: string | null;
  createdAt: string;
}

export interface CapturedPaymentDto {
  id: string;
  feeRecordId: string;
  studentId: string;
  amountPaise: number;
  currency: string;
  paymentMethod: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  status: string;
  paidAt: string;
}

export interface PaymentAttemptDto {
  id: string;
  feeRecordId: string;
  studentId: string;
  provider: PaymentGatewayProvider;
  amountPaise: number;
  currency: string;
  gatewayOrderId: string;
  status: string;
  createdAt: string;
}

export interface PaymentRefundDto {
  id: string;
  paymentId: string;
  feeRecordId: string;
  studentId: string;
  amountPaise: number;
  currency: string;
  reason: string;
  status: string;
  processedAt: string | null;
}

export interface FinancialAuditDto {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  reason: string | null;
  createdAt: string;
}

export interface FinancialOverviewDto {
  totalStudents: number;
  activeResidents: number;
  totalInvoicedPaise: number;
  totalCollectedPaise: number;
  totalRefundedPaise: number;
  netRevenuePaise: number;
  totalDiscountsPaise: number;
  totalCreditsPaise: number;
  totalOutstandingPaise: number;
  overdueInvoicesCount: number;
  activeOverridesCount: number;
  revenueByCycle: Record<BillingCycle, number>;
}

export interface GatewaySummaryDto {
  id: string;
  provider: PaymentGatewayProvider;
  mode: PaymentGatewayMode;
  displayName: string;
  keyIdMasked: string;
  hasWebhookSecret: boolean;
  isActive: boolean;
  updatedAt: string;
}

export interface NotificationTemplateDto {
  id: string;
  eventType: NotificationEventType;
  emailEnabled: boolean;
  inAppEnabled: boolean;
  smsEnabled: boolean;
  whatsappEnabled: boolean;
  subjectTemplate: string;
  bodyTemplate: string;
  isActive: boolean;
  updatedAt: string;
}

export interface NotificationLogDto {
  id: string;
  studentId: string | null;
  eventType: NotificationEventType;
  channel: string;
  recipient: string;
  subject: string;
  bodyRendered: string;
  status: string;
  idempotencyKey: string;
  sentAt: string | null;
  createdAt: string;
}

export type FinancialAccountType = 'CASH' | 'BANK' | 'UPI';
export type AccountTransactionDirection = 'CREDIT' | 'DEBIT';
export type AccountTransactionSourceType =
  | 'STUDENT_PAYMENT'
  | 'EXPENSE_PAYMENT'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT'
  | 'RECONCILIATION'
  | 'OPENING_BALANCE'
  | 'REVERSAL';
export type ExpensePaymentStatus =
  | 'UNPAID'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'REVERSED';
export type RecurringFrequency =
  | 'DAILY'
  | 'WEEKLY'
  | 'MONTHLY'
  | 'QUARTERLY'
  | 'HALF_YEARLY'
  | 'YEARLY'
  | 'ANNUAL';
export type RecurringScheduleStatus =
  | 'ACTIVE'
  | 'PAUSED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'ENDED';
export type RecurringOccurrenceStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'DISMISSED'
  | 'POSTPONED';

export interface FinancialAccountDto {
  id: string;
  accountName: string;
  accountType: FinancialAccountType;
  currency: string;
  openingBalancePaise: number;
  currentBalancePaise: number;
  accountNumberMasked: string | null;
  upiHandle: string | null;
  isDefault: boolean;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AccountTransactionDto {
  id: string;
  accountId: string;
  direction: AccountTransactionDirection;
  amountPaise: number;
  currency: string;
  transactionDate: string;
  sourceType: AccountTransactionSourceType;
  sourceId: string | null;
  transferGroupId: string | null;
  counterparty: string | null;
  description: string;
  referenceCode: string | null;
  idempotencyKey: string;
  createdByUserId: string | null;
  createdAt: string;
}

export interface ExpenseCategoryDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface HostelExpenseDto {
  id: string;
  expenseNumber: string;
  categoryId: string;
  categoryName?: string | null;
  categoryCode?: string | null;
  recurringScheduleId: string | null;
  title: string;
  vendorName: string | null;
  expenseDate: string;
  dueDate: string | null;
  totalAmountPaise: number;
  paidAmountPaise: number;
  remainingAmountPaise: number;
  currency: string;
  paymentStatus: ExpensePaymentStatus;
  paymentMethodNote: string | null;
  notes: string | null;
  isReversed: boolean;
  reversedAt: string | null;
  reversalReason: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpensePaymentDto {
  id: string;
  expenseId: string;
  accountId: string;
  amountPaise: number;
  paymentDate: string;
  paymentMethod: string;
  referenceCode: string | null;
  notes: string | null;
  isReversal: boolean;
  idempotencyKey: string;
  createdByUserId: string | null;
  createdAt: string;
}

export interface ExpenseAttachmentDto {
  id: string;
  expenseId: string;
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedByUserId: string | null;
  createdAt: string;
}

export interface RecurringExpenseScheduleDto {
  id: string;
  scheduleName: string;
  categoryId: string;
  categoryName?: string;
  expectedAmountPaise: number;
  frequency: RecurringFrequency;
  intervalCount: number;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  yearlyMonth: number | null;
  yearlyDay: number | null;
  startDate: string;
  endDate: string | null;
  nextExpectedDate: string;
  lastConfirmedDate: string | null;
  vendorName: string | null;
  defaultAccountId: string | null;
  defaultAccountName?: string | null;
  status: RecurringScheduleStatus;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PendingRecurringOccurrenceDto {
  id: string;
  scheduleId: string;
  occurrenceDate: string;
  periodKey: string;
  expectedAmountPaise: number;
  status: RecurringOccurrenceStatus;
  postponedToDate: string | null;
  confirmedExpenseId: string | null;
  decisionReason: string | null;
  scheduleName: string;
  frequency: RecurringFrequency;
  categoryId: string;
  categoryName: string;
  vendorName: string | null;
  defaultAccountId: string | null;
  defaultAccountName: string | null;
  scheduleStatus: RecurringScheduleStatus;
}

export interface FinanceOverviewDto {
  filters: {
    fromDate: string | null;
    toDate: string | null;
  };
  incomeSummary: {
    totalStudentInvoicedPaise: number;
    totalCapturedStudentPaymentsPaise: number;
    totalRefundedPaise: number;
    outstandingStudentFeesPaise: number;
    overdueStudentFeesPaise: number;
  };
  expenseSummary: {
    totalExpensesIncurredPaise: number;
    totalExpensesPaidPaise: number;
    unpaidExpensesPaise: number;
    byCategory: Array<{
      categoryId: string;
      categoryName: string;
      incurredPaise: number;
      paidPaise: number;
      count: number;
    }>;
  };
  cashPosition: {
    cashInHandPaise: number;
    bankBalancesPaise: number;
    upiBalancesPaise: number;
    totalAvailableBalancePaise: number;
  };
  performance: {
    accountingBasisLabel: string;
    capturedIncomePaise: number;
    incurredExpensesPaise: number;
    paidExpensesPaise: number;
    netCashFlowPaise: number;
    operationalSurplusPaise: number;
    monthlyTrends: Array<{
      month: string;
      capturedIncomePaise: number;
      invoicedIncomePaise?: number;
      expensesIncurredPaise?: number;
      expensesPaidPaise?: number;
      incurredExpensesPaise?: number;
      paidExpensesPaise?: number;
    }>;
  };
  studentIncome: Array<{
    studentId: string;
    studentCode: string;
    fullName: string;
    residencyStatus: string;
    buildingName: string | null;
    roomNumber: string | null;
    bedCodes: string[];
    invoiceCount: number;
    totalInvoicedPaise: number;
    amountPaidPaise: number;
    outstandingPaise: number;
    overduePaise: number;
    latestPaymentDate: string | null;
    paymentStatus: 'PAID' | 'PARTIAL' | 'PENDING' | 'OVERDUE';
  }>;
}

export class BillingApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode = 500, code = 'BILLING_ERROR') {
    super(message);
    this.name = 'BillingApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function formatPaise(amountPaise: number, currency = 'INR'): string {
  const major = amountPaise / 100;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

export function rupeesInputToPaise(raw: string): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return -1;
  return Math.round(num * 100);
}

export function getTenantApiPrefix(hostelSlug?: string): string {
  const trimmed = hostelSlug?.trim().toLowerCase();
  if (!trimmed) {
    return '/api/tenant';
  }
  return `/api/dev/hostels/${encodeURIComponent(trimmed)}`;
}

async function requestJson<T>(
  url: string,
  options: {
    method?: string;
    csrfToken?: string;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.csrfToken) {
    headers['X-CSRF-Token'] = options.csrfToken;
  }

  const response = await fetch(url, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;

  if (!response.ok) {
    throw new BillingApiError(
      payload?.error?.message ?? 'Billing operation failed.',
      response.status,
      payload?.error?.code ?? 'BILLING_ERROR'
    );
  }

  return payload as T;
}

export function createHostelBillingApi(hostelSlug?: string, csrfToken?: string) {
  const prefix = getTenantApiPrefix(hostelSlug);

  return {
    prefix,
    getOverview: () =>
      requestJson<{ overview: FinancialOverviewDto }>(
        `${prefix}/admin/billing/overview`
      ),

    getAccommodations: () =>
      requestJson<{
        buildings: BuildingDto[];
        rooms: RoomDto[];
        beds: BedDto[];
        summary?: AccommodationSummaryDto;
      }>(`${prefix}/admin/accommodations`),

    createBuilding: (body: {
      code: string;
      name: string;
      description?: string;
      totalFloors?: number;
      addressNotes?: string | null;
    }) =>
      requestJson<{ building: BuildingDto }>(
        `${prefix}/admin/accommodations/buildings`,
        { method: 'POST', csrfToken, body }
      ),

    updateBuilding: (
      buildingId: string,
      body: {
        code?: string;
        name?: string;
        description?: string | null;
        totalFloors?: number;
        addressNotes?: string | null;
        isActive?: boolean;
      }
    ) =>
      requestJson<{ building: BuildingDto }>(
        `${prefix}/admin/accommodations/buildings/${encodeURIComponent(buildingId)}`,
        { method: 'PUT', csrfToken, body }
      ),

    deleteBuilding: (buildingId: string) =>
      requestJson<{ deletedBuildingId: string }>(
        `${prefix}/admin/accommodations/buildings/${encodeURIComponent(buildingId)}`,
        { method: 'DELETE', csrfToken }
      ),

    createRoom: (body: {
      buildingId: string;
      blockName?: string;
      roomNumber: string;
      floorLabel: string;
      roomType: string;
      pricingBasis?: PricingBasis;
      occupancyPolicy?: string;
      genderRestriction?: string | null;
      notes?: string | null;
      capacity: number;
      initialBedCount?: number;
      roomPricing?: Array<{
        billingCycle: BillingCycle;
        amountPaise: number;
        effectiveFrom?: string;
      }>;
      bedPricing?: Array<{
        bedIndex: number;
        billingCycle: BillingCycle;
        amountPaise: number;
        effectiveFrom?: string;
      }>;
    }) =>
      requestJson<{ room: RoomDto; beds?: BedDto[]; pricingRules?: PricingRuleDto[] }>(
        `${prefix}/admin/accommodations/rooms`,
        {
          method: 'POST',
          csrfToken,
          body,
        }
      ),

    updateRoom: (
      roomId: string,
      body: {
        buildingId?: string | null;
        blockName?: string;
        roomNumber?: string;
        floorLabel?: string | null;
        roomType?: string;
        pricingBasis?: PricingBasis;
        occupancyPolicy?: string;
        genderRestriction?: string | null;
        notes?: string | null;
        capacity?: number;
        status?: 'AVAILABLE' | 'FULL' | 'MAINTENANCE' | 'INACTIVE';
      }
    ) =>
      requestJson<{ room: RoomDto }>(
        `${prefix}/admin/accommodations/rooms/${encodeURIComponent(roomId)}`,
        { method: 'PUT', csrfToken, body }
      ),

    deleteRoom: (roomId: string) =>
      requestJson<{ deletedRoomId: string }>(
        `${prefix}/admin/accommodations/rooms/${encodeURIComponent(roomId)}`,
        { method: 'DELETE', csrfToken }
      ),

    createBed: (body: {
      roomId: string;
      buildingId?: string | null;
      floorLabel?: string | null;
      bedCode: string;
      notes?: string | null;
      bedPricing?: Array<{
        billingCycle: BillingCycle;
        amountPaise: number;
        effectiveFrom?: string;
      }>;
    }) =>
      requestJson<{ bed: BedDto }>(`${prefix}/admin/accommodations/beds`, {
        method: 'POST',
        csrfToken,
        body,
      }),

    updateBed: (
      bedId: string,
      body: {
        bedCode?: string;
        status?: 'VACANT' | 'RESERVED' | 'MAINTENANCE';
        notes?: string | null;
      }
    ) =>
      requestJson<{ bed: BedDto }>(
        `${prefix}/admin/accommodations/beds/${encodeURIComponent(bedId)}`,
        { method: 'PUT', csrfToken, body }
      ),

    deleteBed: (bedId: string) =>
      requestJson<{ deletedBedId: string }>(
        `${prefix}/admin/accommodations/beds/${encodeURIComponent(bedId)}`,
        { method: 'DELETE', csrfToken }
      ),

    getStudentsData: () =>
      requestJson<{
        students: StudentDto[];
        assignments: FeeAssignmentDto[];
        overrides: FeeOverrideDto[];
      }>(`${prefix}/admin/students`),

    getStudentManagementDashboard: () =>
      requestJson<StudentManagementDashboardDto>(
        `${prefix}/admin/students/dashboard`
      ),

    getStudentManagementDetail: (studentId: string) =>
      requestJson<StudentManagementDetailDto>(
        `${prefix}/admin/students/${encodeURIComponent(studentId)}/detail`
      ),

    createStudent: (body: {
      fullName: string;
      email: string;
      phone?: string;
      studentCode: string;
      temporaryPassword: string;
      checkInDate?: string;
      activateAccount?: boolean;
    }) =>
      requestJson<{ student: StudentDto }>(`${prefix}/admin/students`, {
        method: 'POST',
        csrfToken,
        body,
      }),

    activateStudentAccount: (studentId: string) =>
      requestJson<{ student: StudentDto }>(
        `${prefix}/admin/students/${encodeURIComponent(studentId)}/activate`,
        { method: 'POST', csrfToken, body: {} }
      ),

    deactivateStudentAccount: (studentId: string, reason?: string) =>
      requestJson<{ student: StudentDto }>(
        `${prefix}/admin/students/${encodeURIComponent(studentId)}/deactivate`,
        { method: 'POST', csrfToken, body: { reason } }
      ),

    recordAllocationTransition: (body: {
      studentId: string;
      eventType: AllocationEventType;
      effectiveDate: string;
      newRoomId?: string | null;
      newBedId?: string | null;
      billingCycle?: BillingCycle;
      notes?: string;
      idempotencyKey?: string;
    }) =>
      requestJson<{
        allocation: { id: string; eventType: AllocationEventType };
        proRataPreview: ProRataCalculationDto | null;
      }>(`${prefix}/admin/allocations`, { method: 'POST', csrfToken, body }),

    getStudentEffectiveRate: (
      studentId: string,
      billingCycle: BillingCycle,
      onDate?: string
    ) =>
      requestJson<{
        rate: {
          standardAmountPaise: number;
          effectiveAmountPaise: number;
          source: string;
          currency: string;
          billingCycle: BillingCycle;
        };
      }>(
        `${prefix}/admin/students/${encodeURIComponent(studentId)}/effective-rate?billingCycle=${encodeURIComponent(billingCycle)}${onDate ? `&onDate=${encodeURIComponent(onDate)}` : ''}`
      ),

    getFeePlansAndRules: () =>
      requestJson<{
        feePlans: FeePlanDto[];
        pricingRules: PricingRuleDto[];
      }>(`${prefix}/admin/fee-plans`),

    createFeePlan: (body: {
      name: string;
      description?: string | null;
      billingCycle: BillingCycle;
      defaultAmountPaise: number;
      defaultDiscountPaise?: number;
      lateFeePaise?: number;
      gracePeriodDays?: number;
    }) =>
      requestJson<{ feePlan: FeePlanDto }>(`${prefix}/admin/fee-plans`, {
        method: 'POST',
        csrfToken,
        body,
      }),

    createPricingRule: (body: {
      feePlanId?: string | null;
      scope: PricingScope;
      buildingId?: string | null;
      roomType?: string | null;
      roomId?: string | null;
      bedId?: string | null;
      billingCycle: BillingCycle;
      amountPaise: number;
      effectiveFrom: string;
      effectiveTo?: string | null;
      notes?: string;
      autoClosePrevious?: boolean;
    }) =>
      requestJson<{ pricingRule: PricingRuleDto }>(
        `${prefix}/admin/pricing-rules`,
        {
          method: 'POST',
          csrfToken,
          body,
        }
      ),

    updatePricingRule: (
      ruleId: string,
      body: {
        amountPaise?: number;
        effectiveFrom?: string;
        effectiveTo?: string | null;
        notes?: string | null;
        isActive?: boolean;
      }
    ) =>
      requestJson<{ pricingRule: PricingRuleDto }>(
        `${prefix}/admin/pricing-rules/${encodeURIComponent(ruleId)}`,
        { method: 'PUT', csrfToken, body }
      ),

    getPricingPreview: (params: {
      roomId: string;
      bedId?: string | null;
      billingCycle: BillingCycle;
      onDate?: string;
    }) => {
      const qs = new URLSearchParams({
        roomId: params.roomId,
        billingCycle: params.billingCycle,
      });
      if (params.bedId) qs.set('bedId', params.bedId);
      if (params.onDate) qs.set('onDate', params.onDate);
      return requestJson<{ breakdown: PricingBreakdownDto }>(
        `${prefix}/admin/accommodations/pricing-preview?${qs.toString()}`
      );
    },

    previewBulkPricing: (body: {
      targetScope: 'ROOM_TYPE' | 'BUILDING' | 'ROOM' | 'BED';
      targetIds: string[];
      roomTypes?: string[];
      billingCycle: BillingCycle;
      mode: 'INCREASE' | 'DECREASE' | 'SET';
      amountPaise: number;
      effectiveFrom: string;
    }) =>
      requestJson<{
        preview: {
          billingCycle: BillingCycle;
          effectiveFrom: string;
          items: BulkPricingPreviewItemDto[];
        };
      }>(`${prefix}/admin/pricing-rules/bulk-preview`, {
        method: 'POST',
        csrfToken,
        body,
      }),

    applyBulkPricing: (body: {
      targetScope: 'ROOM_TYPE' | 'BUILDING' | 'ROOM' | 'BED';
      targetIds: string[];
      roomTypes?: string[];
      billingCycle: BillingCycle;
      mode: 'INCREASE' | 'DECREASE' | 'SET';
      amountPaise: number;
      effectiveFrom: string;
      confirmExplicit: boolean;
      notes?: string | null;
    }) =>
      requestJson<{ createdRules: PricingRuleDto[] }>(
        `${prefix}/admin/pricing-rules/bulk-apply`,
        { method: 'POST', csrfToken, body }
      ),

    assignStudentFeePlan: (body: {
      studentId: string;
      feePlanId: string;
      effectiveFrom: string;
    }) =>
      requestJson<{ assignment: FeeAssignmentDto }>(
        `${prefix}/admin/assignments`,
        { method: 'POST', csrfToken, body }
      ),

    createStudentOverride: (body: {
      studentId: string;
      adjustedAmountPaise: number;
      reason: string;
      effectiveFrom: string;
      effectiveTo?: string | null;
    }) =>
      requestJson<{ override: FeeOverrideDto }>(`${prefix}/admin/overrides`, {
        method: 'POST',
        csrfToken,
        body,
      }),

    getInvoicesLedger: () =>
      requestJson<{
        invoices: InvoiceDto[];
        adjustments: BillingAdjustmentDto[];
        proRataCalculations: ProRataCalculationDto[];
        payments: CapturedPaymentDto[];
        refunds: PaymentRefundDto[];
        auditLogs: FinancialAuditDto[];
      }>(`${prefix}/admin/invoices`),

    getInvoiceDetail: (feeRecordId: string) =>
      requestJson<{
        invoice: InvoiceDto;
        lines: InvoiceLineItemDto[];
        payments: CapturedPaymentDto[];
        attempts: PaymentAttemptDto[];
        adjustments: BillingAdjustmentDto[];
      }>(`${prefix}/admin/invoices/${encodeURIComponent(feeRecordId)}`),

    generateInvoice: (body: {
      studentId: string;
      billingCycle: BillingCycle;
      periodAnchorDate: string;
      dueDate: string;
      applyLateFee?: boolean;
    }) =>
      requestJson<{ invoice: InvoiceDto }>(`${prefix}/admin/invoices`, {
        method: 'POST',
        csrfToken,
        body,
      }),

    confirmProRata: (
      proRataId: string,
      body: { feeRecordId?: string | null; dueDate?: string }
    ) =>
      requestJson<{
        proRata: ProRataCalculationDto;
        adjustment: BillingAdjustmentDto | null;
        invoice: InvoiceDto;
      }>(`${prefix}/admin/pro-rata/${encodeURIComponent(proRataId)}/confirm`, {
        method: 'POST',
        csrfToken,
        body,
      }),

    applyManualAdjustment: (body: {
      studentId: string;
      feeRecordId: string;
      adjustmentType: AdjustmentType;
      direction: LedgerDirection;
      amountPaise: number;
      reason: string;
      idempotencyKey?: string;
    }) =>
      requestJson<{ adjustment: BillingAdjustmentDto }>(
        `${prefix}/admin/adjustments`,
        { method: 'POST', csrfToken, body }
      ),

    getIntegrationStatus: () =>
      requestJson<{ integrationStatus: Record<string, unknown> | null; managedBy: string }>(
        `${prefix}/admin/integration-status`
      ),

    createPaymentAttempt: (body: {
      feeRecordId: string;
      provider: PaymentGatewayProvider;
      amountPaise: number;
    }) =>
      requestJson<{ attempt: PaymentAttemptDto }>(
        `${prefix}/admin/payments/attempts`,
        {
          method: 'POST',
          csrfToken,
          body,
        }
      ),

    recordOfflinePayment: (body: {
      feeRecordId: string;
      amountPaise: number;
      paymentMethod: OfflinePaymentMethod;
      referenceCode?: string | null;
      paymentDate?: string;
      accountId?: string | null;
      idempotencyKey?: string;
    }) =>
      requestJson<{ payment: CapturedPaymentDto }>(
        `${prefix}/admin/payments/offline`,
        { method: 'POST', csrfToken, body }
      ),

    refundPayment: (
      paymentId: string,
      body: { amountPaise: number; reason: string; idempotencyKey?: string }
    ) =>
      requestJson<{ refund: PaymentRefundDto }>(
        `${prefix}/admin/payments/${encodeURIComponent(paymentId)}/refund`,
        { method: 'POST', csrfToken, body }
      ),

    getNotifications: () =>
      requestJson<{
        templates: NotificationTemplateDto[];
        logs: NotificationLogDto[];
      }>(`${prefix}/admin/notifications`),

    saveNotificationTemplate: (body: {
      eventType: NotificationEventType;
      emailEnabled: boolean;
      inAppEnabled: boolean;
      smsEnabled: boolean;
      whatsappEnabled: boolean;
      subjectTemplate: string;
      bodyTemplate: string;
      isActive: boolean;
    }) =>
      requestJson<{ template: NotificationTemplateDto }>(
        `${prefix}/admin/notifications/templates`,
        { method: 'PUT', csrfToken, body }
      ),

    dispatchDueReminders: (asOfDate?: string) =>
      requestJson<{ upcomingSent: number; overdueSent: number }>(
        `${prefix}/admin/notifications/reminders`,
        { method: 'POST', csrfToken, body: { asOfDate } }
      ),

    getFinanceOverview: (params?: { fromDate?: string; toDate?: string }) => {
      const qs = new URLSearchParams();
      if (params?.fromDate) qs.set('fromDate', params.fromDate);
      if (params?.toDate) qs.set('toDate', params.toDate);
      const q = qs.toString();
      return requestJson<FinanceOverviewDto>(
        `${prefix}/admin/finance/overview${q ? `?${q}` : ''}`
      );
    },

    listExpenseCategories: () =>
      requestJson<{ categories: ExpenseCategoryDto[] }>(
        `${prefix}/admin/finance/categories`
      ),

    createExpenseCategory: (name: string) =>
      requestJson<{ category: ExpenseCategoryDto }>(
        `${prefix}/admin/finance/categories`,
        { method: 'POST', csrfToken, body: { name } }
      ),

    updateExpenseCategory: (
      categoryId: string,
      body: { name?: string; isActive?: boolean }
    ) =>
      requestJson<{ category: ExpenseCategoryDto }>(
        `${prefix}/admin/finance/categories/${encodeURIComponent(categoryId)}`,
        { method: 'PATCH', csrfToken, body }
      ),

    deleteExpenseCategory: (categoryId: string) =>
      requestJson<{ deletedCategoryId: string }>(
        `${prefix}/admin/finance/categories/${encodeURIComponent(categoryId)}`,
        { method: 'DELETE', csrfToken }
      ),

    listFinancialAccounts: () =>
      requestJson<{ accounts: FinancialAccountDto[] }>(
        `${prefix}/admin/finance/accounts`
      ),

    createFinancialAccount: (body: {
      accountName: string;
      accountType: FinancialAccountType;
      openingBalancePaise?: number;
      accountNumberMasked?: string | null;
      upiHandle?: string | null;
      isDefault?: boolean;
      notes?: string | null;
    }) =>
      requestJson<{ account: FinancialAccountDto }>(
        `${prefix}/admin/finance/accounts`,
        { method: 'POST', csrfToken, body }
      ),

    listAccountTransactions: (params?: {
      accountId?: string;
      fromDate?: string;
      toDate?: string;
    }) => {
      const qs = new URLSearchParams();
      if (params?.accountId) qs.set('accountId', params.accountId);
      if (params?.fromDate) qs.set('fromDate', params.fromDate);
      if (params?.toDate) qs.set('toDate', params.toDate);
      const q = qs.toString();
      return requestJson<{ transactions: AccountTransactionDto[] }>(
        `${prefix}/admin/finance/accounts/transactions${q ? `?${q}` : ''}`
      );
    },

    transferBetweenAccounts: (body: {
      fromAccountId: string;
      toAccountId: string;
      amountPaise: number;
      transactionDate?: string;
      referenceCode?: string | null;
      description?: string;
      idempotencyKey?: string;
    }) =>
      requestJson<{ transferGroupId: string; transactions: AccountTransactionDto[] }>(
        `${prefix}/admin/finance/accounts/transfer`,
        { method: 'POST', csrfToken, body }
      ),

    reconcileAccountBalance: (
      accountId: string,
      body: {
        actualBalancePaise: number;
        transactionDate?: string;
        reason: string;
        referenceCode?: string | null;
        idempotencyKey?: string;
      }
    ) =>
      requestJson<{ transaction: AccountTransactionDto | null; account: FinancialAccountDto }>(
        `${prefix}/admin/finance/accounts/${encodeURIComponent(accountId)}/reconcile`,
        { method: 'POST', csrfToken, body }
      ),

    listExpenses: (params?: {
      categoryId?: string;
      paymentStatus?: ExpensePaymentStatus;
      fromDate?: string;
      toDate?: string;
    }) => {
      const qs = new URLSearchParams();
      if (params?.categoryId) qs.set('categoryId', params.categoryId);
      if (params?.paymentStatus) qs.set('paymentStatus', params.paymentStatus);
      if (params?.fromDate) qs.set('fromDate', params.fromDate);
      if (params?.toDate) qs.set('toDate', params.toDate);
      const q = qs.toString();
      return requestJson<{ expenses: HostelExpenseDto[] }>(
        `${prefix}/admin/finance/expenses${q ? `?${q}` : ''}`
      );
    },

    createExpense: (body: {
      categoryId: string;
      title: string;
      vendorName?: string | null;
      expenseDate: string;
      dueDate?: string | null;
      totalAmountPaise: number;
      paidAmountPaise?: number;
      accountId?: string | null;
      paymentMethod?: string | null;
      referenceCode?: string | null;
      notes?: string | null;
      idempotencyKey?: string;
    }) =>
      requestJson<{ expense: HostelExpenseDto }>(
        `${prefix}/admin/finance/expenses`,
        { method: 'POST', csrfToken, body }
      ),

    getExpenseDetail: (expenseId: string) =>
      requestJson<{
        expense: HostelExpenseDto;
        payments: ExpensePaymentDto[];
        attachments: ExpenseAttachmentDto[];
      }>(`${prefix}/admin/finance/expenses/${encodeURIComponent(expenseId)}`),

    recordExpensePayment: (
      expenseId: string,
      body: {
        accountId: string;
        amountPaise: number;
        paymentDate: string;
        paymentMethod?: string;
        referenceCode?: string | null;
        notes?: string | null;
        idempotencyKey?: string;
      }
    ) =>
      requestJson<{ expense: HostelExpenseDto; payment: ExpensePaymentDto }>(
        `${prefix}/admin/finance/expenses/${encodeURIComponent(expenseId)}/payments`,
        { method: 'POST', csrfToken, body }
      ),

    reverseExpense: (
      expenseId: string,
      body: { reason: string; reversalDate?: string; idempotencyKey?: string }
    ) =>
      requestJson<{ expense: HostelExpenseDto }>(
        `${prefix}/admin/finance/expenses/${encodeURIComponent(expenseId)}/reverse`,
        { method: 'POST', csrfToken, body }
      ),

    uploadExpenseAttachment: async (
      expenseId: string,
      file: File
    ): Promise<{ attachment: ExpenseAttachmentDto }> => {
      const formData = new FormData();
      formData.append('file', file);
      const headers: Record<string, string> = {};
      if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
      const response = await fetch(
        `${prefix}/admin/finance/expenses/${encodeURIComponent(expenseId)}/attachments`,
        {
          method: 'POST',
          credentials: 'include',
          headers,
          body: formData,
        }
      );
      const payload = (await response.json().catch(() => null)) as
        | { attachment?: ExpenseAttachmentDto; error?: { message?: string; code?: string }; message?: string }
        | null;
      if (!response.ok || !payload?.attachment) {
        throw new BillingApiError(
          payload?.error?.message ?? payload?.message ?? 'Failed to upload receipt.',
          response.status,
          payload?.error?.code ?? 'ATTACHMENT_UPLOAD_FAILED'
        );
      }
      return { attachment: payload.attachment };
    },

    getAttachmentDownloadUrl: (attachmentId: string) =>
      `${prefix}/admin/finance/attachments/${encodeURIComponent(attachmentId)}/download`,

    deleteExpenseAttachment: (attachmentId: string) =>
      requestJson<{ deletedAttachmentId: string }>(
        `${prefix}/admin/finance/attachments/${encodeURIComponent(attachmentId)}`,
        { method: 'DELETE', csrfToken }
      ),

    listRecurringSchedules: () =>
      requestJson<{ schedules: RecurringExpenseScheduleDto[] }>(
        `${prefix}/admin/finance/recurring-schedules`
      ),

    createRecurringSchedule: (body: {
      categoryId: string;
      scheduleName: string;
      vendorName?: string | null;
      expectedAmountPaise: number;
      frequency: RecurringFrequency;
      intervalCount?: number;
      dayOfWeek?: number | null;
      dayOfMonth?: number | null;
      yearlyMonth?: number | null;
      yearlyDay?: number | null;
      startDate: string;
      endDate?: string | null;
      defaultAccountId?: string | null;
      notes?: string | null;
    }) =>
      requestJson<{ schedule: RecurringExpenseScheduleDto }>(
        `${prefix}/admin/finance/recurring-schedules`,
        { method: 'POST', csrfToken, body }
      ),

    updateRecurringSchedule: (
      scheduleId: string,
      body: {
        scheduleName?: string;
        categoryId?: string;
        expectedAmountPaise?: number;
        frequency?: RecurringFrequency;
        intervalCount?: number;
        dayOfWeek?: number | null;
        dayOfMonth?: number | null;
        yearlyMonth?: number | null;
        yearlyDay?: number | null;
        endDate?: string | null;
        vendorName?: string | null;
        defaultAccountId?: string | null;
        notes?: string | null;
        reason?: string | null;
      }
    ) =>
      requestJson<{ schedule: RecurringExpenseScheduleDto }>(
        `${prefix}/admin/finance/recurring-schedules/${encodeURIComponent(scheduleId)}`,
        { method: 'PATCH', csrfToken, body }
      ),

    updateRecurringScheduleStatus: (
      scheduleId: string,
      status: RecurringScheduleStatus,
      reason?: string
    ) =>
      requestJson<{ schedule: RecurringExpenseScheduleDto }>(
        `${prefix}/admin/finance/recurring-schedules/${encodeURIComponent(scheduleId)}/status`,
        { method: 'POST', csrfToken, body: { status, reason } }
      ),

    listPendingRecurringOccurrences: (asOfDate?: string) => {
      const qs = asOfDate ? `?asOfDate=${encodeURIComponent(asOfDate)}` : '';
      return requestJson<{ occurrences: PendingRecurringOccurrenceDto[] }>(
        `${prefix}/admin/finance/recurring-occurrences/pending${qs}`
      );
    },

    confirmPendingRecurringOccurrence: (
      occurrenceId: string,
      body: {
        actualAmountPaise: number;
        expenseDate: string;
        paidAmountPaise?: number;
        accountId?: string | null;
        paymentMethod?: string;
        referenceNumber?: string | null;
        vendorName?: string | null;
        notes?: string | null;
        idempotencyKey?: string;
      }
    ) =>
      requestJson<{
        occurrence: PendingRecurringOccurrenceDto;
        expense: HostelExpenseDto;
      }>(
        `${prefix}/admin/finance/recurring-occurrences/${encodeURIComponent(occurrenceId)}/confirm`,
        { method: 'POST', csrfToken, body }
      ),

    decidePendingRecurringOccurrence: (
      occurrenceId: string,
      body: {
        action: 'DISMISS' | 'POSTPONE';
        postponedToDate?: string | null;
        reason: string;
      }
    ) =>
      requestJson<{ occurrence: PendingRecurringOccurrenceDto }>(
        `${prefix}/admin/finance/recurring-occurrences/${encodeURIComponent(occurrenceId)}/decide`,
        { method: 'POST', csrfToken, body }
      ),

    generateExpenseFromSchedule: (
      scheduleId: string,
      overrideAmountPaise?: number
    ) =>
      requestJson<{ expense: HostelExpenseDto }>(
        `${prefix}/admin/finance/recurring-schedules/${encodeURIComponent(scheduleId)}/generate`,
        { method: 'POST', csrfToken, body: { overrideAmountPaise } }
      ),

    listCashPaymentRequests: (status?: string) =>
      requestJson<{
        requests: Array<{
          id: string;
          feeRecordId: string;
          studentId: string;
          studentName: string;
          studentCode: string;
          invoiceNumber: string;
          billingPeriodLabel: string;
          invoiceOutstandingPaise: number;
          amountPaise: number;
          currency: string;
          paymentDate: string;
          notes: string | null;
          status: 'PENDING_VERIFICATION' | 'APPROVED' | 'REJECTED';
          rejectionReason: string | null;
          createdAt: string;
        }>;
      }>(
        `${prefix}/admin/payments/cash-requests${
          status ? `?status=${encodeURIComponent(status)}` : ''
        }`
      ),

    reviewCashPaymentRequest: (
      requestId: string,
      body: {
        decision: 'APPROVE' | 'REJECT';
        rejectionReason?: string | null;
        accountId?: string | null;
      }
    ) =>
      requestJson<{ request: unknown; payment: unknown }>(
        `${prefix}/admin/payments/cash-requests/${encodeURIComponent(requestId)}/review`,
        { method: 'POST', csrfToken, body }
      ),
  };
}

export type HostelBillingApiClient = ReturnType<typeof createHostelBillingApi>;
