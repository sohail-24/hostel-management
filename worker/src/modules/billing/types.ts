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

export type AdjustmentMode = 'AUTOMATIC' | 'MANUAL';

export type LedgerDirection = 'DEBIT' | 'CREDIT';

export type InvoiceLineKind =
  | 'BASE_FEE'
  | 'PRO_RATA_CHARGE'
  | 'PRO_RATA_CREDIT'
  | 'MANUAL_CHARGE'
  | 'DISCOUNT'
  | 'LATE_FEE'
  | 'CREDIT_ADJUSTMENT'
  | 'CORRECTION';

export type PaymentGatewayProvider = 'RAZORPAY' | 'STRIPE' | 'MANUAL_OFFLINE';
export type PaymentGatewayMode = 'TEST' | 'LIVE';

export type NotificationEventType =
  | 'INVOICE_GENERATED'
  | 'UPCOMING_DUE_DATE'
  | 'OVERDUE_PAYMENT'
  | 'PAYMENT_SUCCEEDED'
  | 'PAYMENT_FAILED'
  | 'REFUND_OR_CREDIT';

export type NotificationChannel = 'EMAIL' | 'IN_APP' | 'SMS' | 'WHATSAPP';

export interface ProRataCalculationInput {
  readonly eventType: AllocationEventType;
  readonly billingCycle: BillingCycle;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly effectiveDate: string;
  readonly previousAccommodationLabel?: string | null;
  readonly previousRatePaise: number;
  readonly newAccommodationLabel?: string | null;
  readonly newRatePaise: number;
  readonly residencyStartDate?: string | null;
  readonly residencyEndDate?: string | null;
  /**
   * Amount already billed on the period's baseline invoice before this event.
   * For ADMISSION defaults to 0. For transfers/checkouts defaults to `previousRatePaise`
   * when omitted (representing a standard full-period invoice already issued).
   */
  readonly baselineBilledPaise?: number;
}

export interface ProRataBreakdown {
  readonly eventType: AllocationEventType;
  readonly billingCycle: BillingCycle;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly effectiveDate: string;
  readonly daysInPeriod: number;
  readonly previousAccommodationLabel: string | null;
  readonly newAccommodationLabel: string | null;
  readonly previousRatePaise: number;
  readonly newRatePaise: number;
  readonly previousDaysCharged: number;
  readonly newDaysCharged: number;
  readonly previousChargePaise: number;
  readonly newChargePaise: number;
  readonly baselineBilledPaise: number;
  readonly recomputedTotalPaise: number;
  /** Signed delta vs `baselineBilledPaise`: positive = additional charge, negative = credit/refund. */
  readonly netAdjustmentPaise: number;
  readonly adjustmentDirection: 'DEBIT' | 'CREDIT' | 'ZERO';
  readonly absoluteAdjustmentPaise: number;
  readonly dayCountConvention: 'ACTUAL_DAYS';
}
