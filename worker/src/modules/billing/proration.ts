import { AppError } from '@worker/types/errors';
import type {
  BillingCycle,
  ProRataBreakdown,
  ProRataCalculationInput,
} from './types';

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** Parses YYYY-MM-DD strictly in UTC calendar time to guarantee timezone-independent day counts. */
export function parseIsoDateToEpochDay(isoDate: string): number {
  const trimmed = isoDate.trim();
  const match = ISO_DATE_REGEX.exec(trimmed);
  if (!match) {
    throw new AppError(
      'INVALID_DATE',
      `Invalid ISO date "${isoDate}". Expected YYYY-MM-DD.`,
      400
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new AppError(
      'INVALID_DATE',
      `Calendar date "${isoDate}" does not exist.`,
      400
    );
  }

  return Math.floor(utcMs / MS_PER_DAY);
}

export function epochDayToIsoDate(epochDay: number): string {
  return new Date(epochDay * MS_PER_DAY).toISOString().slice(0, 10);
}

export function daysBetweenInclusive(startIso: string, endIso: string): number {
  const start = parseIsoDateToEpochDay(startIso);
  const end = parseIsoDateToEpochDay(endIso);
  if (end < start) return 0;
  return end - start + 1;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function getLastDayOfMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

/**
 * Computes the recurring monthly payment date anchored to the student's
 * original joining day (e.g., Dec 13 -> Jan 13 -> Feb 13), clamping safely
 * to the last valid day of shorter months (e.g., Jan 31 -> Feb 28/29 -> Mar 31)
 * without losing the original anchor day.
 */
export function computeRecurringMonthlyPaymentDate(
  joinIsoDate: string,
  monthsAhead = 1
): string {
  parseIsoDateToEpochDay(joinIsoDate);
  const [yStr, mStr, dStr] = joinIsoDate.trim().split('-');
  const joinYear = Number(yStr);
  const joinMonth = Number(mStr); // 1..12
  const joinDay = Number(dStr);

  const totalMonths = joinYear * 12 + (joinMonth - 1) + monthsAhead;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1; // 1..12
  const maxDay = getLastDayOfMonth(targetYear, targetMonth);
  const targetDay = Math.min(joinDay, maxDay);

  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
}

/**
 * Resolves exact calendar `[periodStart, periodEnd]` boundaries in UTC for any of the four supported
 * billing cycles (`MONTHLY`, `QUARTERLY`, `HALF_YEARLY`, `ANNUAL`), accurately handling leap years.
 */
export function resolveBillingPeriodBounds(
  cycle: BillingCycle,
  anchorIsoDate: string
): { periodStart: string; periodEnd: string; label: string } {
  const epochDay = parseIsoDateToEpochDay(anchorIsoDate);
  const date = new Date(epochDay * MS_PER_DAY);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1; // 1..12

  switch (cycle) {
    case 'MONTHLY': {
      const lastDay = getLastDayOfMonth(year, month);
      const mm = String(month).padStart(2, '0');
      return {
        periodStart: `${year}-${mm}-01`,
        periodEnd: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
        label: `${year}-${mm}`,
      };
    }
    case 'QUARTERLY': {
      const quarter = Math.floor((month - 1) / 3) + 1;
      const startMonth = (quarter - 1) * 3 + 1;
      const endMonth = startMonth + 2;
      const endDay = getLastDayOfMonth(year, endMonth);
      return {
        periodStart: `${year}-${String(startMonth).padStart(2, '0')}-01`,
        periodEnd: `${year}-${String(endMonth).padStart(2, '0')}-${String(endDay).padStart(2, '0')}`,
        label: `${year}-Q${quarter}`,
      };
    }
    case 'HALF_YEARLY': {
      const half = month <= 6 ? 1 : 2;
      const startMonth = half === 1 ? 1 : 7;
      const endMonth = half === 1 ? 6 : 12;
      const endDay = getLastDayOfMonth(year, endMonth);
      return {
        periodStart: `${year}-${String(startMonth).padStart(2, '0')}-01`,
        periodEnd: `${year}-${String(endMonth).padStart(2, '0')}-${String(endDay).padStart(2, '0')}`,
        label: `${year}-H${half}`,
      };
    }
    case 'ANNUAL': {
      return {
        periodStart: `${year}-01-01`,
        periodEnd: `${year}-12-31`,
        label: `FY-${year}`,
      };
    }
  }
}

/**
 * Computes deterministic integer-paise amount for `daysCharged` out of `daysInPeriod`
 * using exact half-up integer division (`Math.round`).
 */
export function proratePaise(
  periodRatePaise: number,
  daysCharged: number,
  daysInPeriod: number
): number {
  if (!Number.isInteger(periodRatePaise) || periodRatePaise < 0) {
    throw new AppError(
      'INVALID_AMOUNT',
      'Fee rate must be a non-negative integer in minor units (paise).',
      400
    );
  }
  if (daysInPeriod <= 0 || daysCharged <= 0) {
    return 0;
  }
  if (daysCharged >= daysInPeriod) {
    return periodRatePaise;
  }
  return Math.round((periodRatePaise * daysCharged) / daysInPeriod);
}

/**
 * Deterministic pro-rata engine supporting:
 * - ADMISSION (mid-cycle entry)
 * - ROOM_CHANGE / BED_CHANGE / BUILDING_TRANSFER (rate transition splitting `[periodStart..day-1]` + `[effectiveDate..periodEnd]`)
 * - CHECKOUT (mid-cycle exit retaining `[periodStart..effectiveDate]` and crediting unused remainder)
 *
 * Guarantees:
 * - Never charges days outside `[periodStart, periodEnd]` or outside `[residencyStartDate, residencyEndDate]`.
 * - Works consistently across leap years, month lengths, quarter/half-year/annual transitions, and UTC dates.
 */
export function calculateProRata(
  input: ProRataCalculationInput
): ProRataBreakdown {
  const periodStartDay = parseIsoDateToEpochDay(input.periodStart);
  const periodEndDay = parseIsoDateToEpochDay(input.periodEnd);
  const effectiveDay = parseIsoDateToEpochDay(input.effectiveDate);

  if (periodEndDay < periodStartDay) {
    throw new AppError(
      'INVALID_BILLING_PERIOD',
      'Billing period end date must be on or after start date.',
      400
    );
  }
  if (effectiveDay < periodStartDay || effectiveDay > periodEndDay) {
    throw new AppError(
      'EFFECTIVE_DATE_OUT_OF_PERIOD',
      `Effective date (${input.effectiveDate}) must fall within [${input.periodStart}, ${input.periodEnd}].`,
      400
    );
  }

  const daysInPeriod = periodEndDay - periodStartDay + 1;

  const residencyStartDay = input.residencyStartDate
    ? parseIsoDateToEpochDay(input.residencyStartDate)
    : periodStartDay;
  const residencyEndDay = input.residencyEndDate
    ? parseIsoDateToEpochDay(input.residencyEndDate)
    : periodEndDay;

  const boundedStayStart = Math.max(periodStartDay, residencyStartDay);
  const boundedStayEnd = Math.min(periodEndDay, residencyEndDay);

  if (input.eventType === 'ADMISSION') {
    const admissionStart = Math.max(boundedStayStart, effectiveDay);
    const chargedDays =
      boundedStayEnd >= admissionStart
        ? boundedStayEnd - admissionStart + 1
        : 0;
    const newChargePaise = proratePaise(
      input.newRatePaise,
      chargedDays,
      daysInPeriod
    );
    const baseline = input.baselineBilledPaise ?? 0;
    const netAdjustmentPaise = newChargePaise - baseline;

    return {
      eventType: input.eventType,
      billingCycle: input.billingCycle,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      effectiveDate: input.effectiveDate,
      daysInPeriod,
      previousAccommodationLabel: null,
      newAccommodationLabel: input.newAccommodationLabel ?? null,
      previousRatePaise: 0,
      newRatePaise: input.newRatePaise,
      previousDaysCharged: 0,
      newDaysCharged: chargedDays,
      previousChargePaise: 0,
      newChargePaise,
      baselineBilledPaise: baseline,
      recomputedTotalPaise: newChargePaise,
      netAdjustmentPaise,
      adjustmentDirection:
        netAdjustmentPaise > 0
          ? 'DEBIT'
          : netAdjustmentPaise < 0
            ? 'CREDIT'
            : 'ZERO',
      absoluteAdjustmentPaise: Math.abs(netAdjustmentPaise),
      dayCountConvention: 'ACTUAL_DAYS',
    };
  }

  if (input.eventType === 'CHECKOUT') {
    const checkoutEnd = Math.min(boundedStayEnd, effectiveDay);
    const stayedDays =
      checkoutEnd >= boundedStayStart
        ? checkoutEnd - boundedStayStart + 1
        : 0;
    const earnedPaise = proratePaise(
      input.previousRatePaise,
      stayedDays,
      daysInPeriod
    );
    const baseline =
      input.baselineBilledPaise ??
      proratePaise(
        input.previousRatePaise,
        boundedStayEnd >= boundedStayStart
          ? boundedStayEnd - boundedStayStart + 1
          : 0,
        daysInPeriod
      );
    const netAdjustmentPaise = earnedPaise - baseline;

    return {
      eventType: input.eventType,
      billingCycle: input.billingCycle,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      effectiveDate: input.effectiveDate,
      daysInPeriod,
      previousAccommodationLabel: input.previousAccommodationLabel ?? null,
      newAccommodationLabel: null,
      previousRatePaise: input.previousRatePaise,
      newRatePaise: 0,
      previousDaysCharged: stayedDays,
      newDaysCharged: 0,
      previousChargePaise: earnedPaise,
      newChargePaise: 0,
      baselineBilledPaise: baseline,
      recomputedTotalPaise: earnedPaise,
      netAdjustmentPaise,
      adjustmentDirection:
        netAdjustmentPaise > 0
          ? 'DEBIT'
          : netAdjustmentPaise < 0
            ? 'CREDIT'
            : 'ZERO',
      absoluteAdjustmentPaise: Math.abs(netAdjustmentPaise),
      dayCountConvention: 'ACTUAL_DAYS',
    };
  }

  // ROOM_CHANGE | BED_CHANGE | BUILDING_TRANSFER
  const oldSegmentEnd = Math.min(boundedStayEnd, effectiveDay - 1);
  const previousDaysCharged =
    oldSegmentEnd >= boundedStayStart
      ? oldSegmentEnd - boundedStayStart + 1
      : 0;

  const newSegmentStart = Math.max(boundedStayStart, effectiveDay);
  const newDaysCharged =
    boundedStayEnd >= newSegmentStart
      ? boundedStayEnd - newSegmentStart + 1
      : 0;

  const previousChargePaise = proratePaise(
    input.previousRatePaise,
    previousDaysCharged,
    daysInPeriod
  );
  const newChargePaise = proratePaise(
    input.newRatePaise,
    newDaysCharged,
    daysInPeriod
  );
  const recomputedTotalPaise = previousChargePaise + newChargePaise;

  const baseline =
    input.baselineBilledPaise ??
    proratePaise(
      input.previousRatePaise,
      previousDaysCharged + newDaysCharged,
      daysInPeriod
    );

  const netAdjustmentPaise = recomputedTotalPaise - baseline;

  return {
    eventType: input.eventType,
    billingCycle: input.billingCycle,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    effectiveDate: input.effectiveDate,
    daysInPeriod,
    previousAccommodationLabel: input.previousAccommodationLabel ?? null,
    newAccommodationLabel: input.newAccommodationLabel ?? null,
    previousRatePaise: input.previousRatePaise,
    newRatePaise: input.newRatePaise,
    previousDaysCharged,
    newDaysCharged,
    previousChargePaise,
    newChargePaise,
    baselineBilledPaise: baseline,
    recomputedTotalPaise,
    netAdjustmentPaise,
    adjustmentDirection:
      netAdjustmentPaise > 0
        ? 'DEBIT'
        : netAdjustmentPaise < 0
          ? 'CREDIT'
          : 'ZERO',
    absoluteAdjustmentPaise: Math.abs(netAdjustmentPaise),
    dayCountConvention: 'ACTUAL_DAYS',
  };
}
