import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * INDIVIDUAL HOSTEL DATABASE SCHEMA (Reusable Per-Tenant Neon Project)
 * -------------------------------------------------------------------------
 * Option B Isolation:
 * - Deployed independently to every hostel's dedicated Neon PostgreSQL project.
 * - Never combined with `database/control/schema.ts`.
 * - Contains zero cross-tenant identifiers because physical database isolation
 *   guarantees single-hostel ownership of the entire Neon project.
 */

export const hostelUserRoleEnum = pgEnum('hostel_user_role', [
  'HOSTEL_ADMIN',
  'STUDENT',
]);

export const hostelUserStatusEnum = pgEnum('hostel_user_status', [
  'INVITED',
  'ACTIVE',
  'SUSPENDED',
  'ARCHIVED',
]);

export const studentResidencyStatusEnum = pgEnum('student_residency_status', [
  'APPLICANT',
  'ACTIVE',
  'CHECKED_OUT',
  'SUSPENDED',
]);

export const roomStatusEnum = pgEnum('room_status', [
  'AVAILABLE',
  'FULL',
  'MAINTENANCE',
  'INACTIVE',
]);

export const bedStatusEnum = pgEnum('bed_status', [
  'VACANT',
  'OCCUPIED',
  'RESERVED',
  'MAINTENANCE',
]);

export const admissionStatusEnum = pgEnum('admission_status', [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
]);

export const attendanceStatusEnum = pgEnum('attendance_status', [
  'PRESENT',
  'ABSENT',
  'ON_LEAVE',
  'LATE',
]);

export const feeFrequencyEnum = pgEnum('fee_frequency', [
  'MONTHLY',
  'QUARTERLY',
  'SEMESTER',
  'ANNUAL',
  'ONE_TIME',
]);

export const feeRecordStatusEnum = pgEnum('fee_record_status', [
  'PENDING',
  'PARTIAL',
  'PAID',
  'OVERDUE',
  'WAIVED',
]);

export const paymentMethodEnum = pgEnum('payment_method', [
  'RAZORPAY',
  'UPI_MANUAL',
  'BANK_TRANSFER',
  'CASH',
]);

export const paymentStatusEnum = pgEnum('payment_status', [
  'INITIATED',
  'CAPTURED',
  'FAILED',
  'REFUNDED',
]);

export const complaintPriorityEnum = pgEnum('complaint_priority', [
  'LOW',
  'MEDIUM',
  'HIGH',
  'URGENT',
]);

export const complaintStatusEnum = pgEnum('complaint_status', [
  'OPEN',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED',
]);

export const noticeAudienceEnum = pgEnum('notice_audience', [
  'ALL',
  'STUDENTS',
  'ADMINS',
]);

export const noticeStatusEnum = pgEnum('notice_status', [
  'DRAFT',
  'PUBLISHED',
  'ARCHIVED',
]);

export const billingCycleEnum = pgEnum('billing_cycle', [
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'ANNUAL',
]);

export const pricingScopeEnum = pgEnum('pricing_scope', [
  'HOSTEL_DEFAULT',
  'BUILDING',
  'ROOM_TYPE',
  'ROOM',
  'BED',
]);

export const pricingBasisEnum = pgEnum('pricing_basis', [
  'PER_BED',
  'PER_ROOM',
]);

export const allocationEventTypeEnum = pgEnum('allocation_event_type', [
  'ADMISSION',
  'ROOM_CHANGE',
  'BED_CHANGE',
  'BUILDING_TRANSFER',
  'CHECKOUT',
]);

export const invoiceLineKindEnum = pgEnum('invoice_line_kind', [
  'BASE_FEE',
  'PRO_RATA_CHARGE',
  'PRO_RATA_CREDIT',
  'MANUAL_CHARGE',
  'DISCOUNT',
  'LATE_FEE',
  'CREDIT_ADJUSTMENT',
  'CORRECTION',
]);

export const ledgerDirectionEnum = pgEnum('ledger_direction', [
  'DEBIT',
  'CREDIT',
]);

export const adjustmentTypeEnum = pgEnum('adjustment_type', [
  'ADDITIONAL_CHARGE',
  'DISCOUNT',
  'CREDIT_ADJUSTMENT',
  'BILLING_CORRECTION',
  'TRANSFER_CHECKOUT_ADJUSTMENT',
]);

export const adjustmentModeEnum = pgEnum('adjustment_mode', [
  'AUTOMATIC',
  'MANUAL',
]);

export const proRataStatusEnum = pgEnum('pro_rata_status', [
  'PREVIEWED',
  'POSTED',
  'CANCELLED',
]);

export const paymentGatewayProviderEnum = pgEnum('payment_gateway_provider', [
  'RAZORPAY',
  'STRIPE',
  'MANUAL_OFFLINE',
]);

export const paymentGatewayModeEnum = pgEnum('payment_gateway_mode', [
  'TEST',
  'LIVE',
]);

export const paymentAttemptStatusEnum = pgEnum('payment_attempt_status', [
  'CREATED',
  'PENDING_WEBHOOK',
  'SUCCEEDED',
  'FAILED',
  'EXPIRED',
]);

export const refundStatusEnum = pgEnum('refund_status', [
  'INITIATED',
  'PROCESSED',
  'FAILED',
]);

export const notificationEventTypeEnum = pgEnum('notification_event_type', [
  'INVOICE_GENERATED',
  'UPCOMING_DUE_DATE',
  'OVERDUE_PAYMENT',
  'PAYMENT_SUCCEEDED',
  'PAYMENT_FAILED',
  'REFUND_OR_CREDIT',
]);

export const notificationChannelEnum = pgEnum('notification_channel', [
  'EMAIL',
  'IN_APP',
  'SMS',
  'WHATSAPP',
]);

export const notificationDeliveryStatusEnum = pgEnum(
  'notification_delivery_status',
  ['PENDING', 'SENT', 'SKIPPED', 'FAILED']
);

export const qrTokenTypeEnum = pgEnum('qr_token_type', [
  'PERMANENT',
  'CAMPAIGN',
]);

export const qrTokenStatusEnum = pgEnum('qr_token_status', [
  'ACTIVE',
  'PAUSED',
  'REVOKED',
]);

export const studentApplicationStatusEnum = pgEnum(
  'student_application_status',
  [
    'PENDING_REVIEW',
    'UNDER_REVIEW',
    'CORRECTION_REQUESTED',
    'APPROVED',
    'REJECTED',
  ]
);

export const applicationDocKindEnum = pgEnum('application_doc_kind', [
  'PHOTO',
  'IDENTITY_DOCUMENT',
  'SUPPORTING_DOCUMENT',
]);

export const invitationDeliveryStatusEnum = pgEnum(
  'invitation_delivery_status',
  ['PENDING', 'SENT', 'LOGGED_OUTBOX', 'FAILED']
);

export const bedReservationStatusEnum = pgEnum('bed_reservation_status', [
  'ACTIVE',
  'CONFIRMED',
  'RELEASED',
  'EXPIRED',
]);

/**
 * 1. hostel_settings
 * Operational configuration and contact profile for this individual hostel.
 */
export const hostelSettings = pgTable('hostel_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  hostelName: varchar('hostel_name', { length: 180 }).notNull(),
  tagline: varchar('tagline', { length: 240 }),
  contactEmail: varchar('contact_email', { length: 320 }),
  contactPhone: varchar('contact_phone', { length: 32 }),
  addressLine1: varchar('address_line1', { length: 240 }),
  city: varchar('city', { length: 120 }),
  state: varchar('state', { length: 120 }),
  postalCode: varchar('postal_code', { length: 24 }),
  country: varchar('country', { length: 80 }).notNull().default('IN'),
  logoObjectKey: varchar('logo_object_key', { length: 512 }),
  currency: varchar('currency', { length: 8 }).notNull().default('INR'),
  timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Kolkata'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * 2. hostel_users
 * Tenant-scoped accounts separating HOSTEL_ADMIN and STUDENT roles.
 * Never stores plaintext passwords.
 */
export const hostelUsers = pgTable(
  'hostel_users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: varchar('email', { length: 320 }).notNull(),
    phone: varchar('phone', { length: 32 }),
    fullName: varchar('full_name', { length: 160 }).notNull(),
    role: hostelUserRoleEnum('role').notNull(),
    passwordHash: text('password_hash'),
    passwordAlgo: varchar('password_algo', { length: 32 }),
    mustResetPassword: boolean('must_reset_password').notNull().default(false),
    status: hostelUserStatusEnum('status').notNull().default('INVITED'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('hostel_users_email_uq').on(table.email),
    uniqueIndex('hostel_users_id_role_uq').on(table.id, table.role),
    index('hostel_users_role_status_idx').on(table.role, table.status),
  ]
);

/**
 * 3. student_profiles
 * 1:1 profile linked exclusively to hostel_users where role = 'STUDENT'.
 * Enforced at the PostgreSQL layer via composite FK (user_id, expected_role).
 * Service-layer transactions ensure every STUDENT account is created with a profile.
 */
export const studentProfiles = pgTable(
  'student_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').notNull(),
    expectedRole: hostelUserRoleEnum('expected_role')
      .notNull()
      .default('STUDENT'),
    studentCode: varchar('student_code', { length: 64 }).notNull(),
    dateOfBirth: date('date_of_birth'),
    gender: varchar('gender', { length: 32 }),
    guardianName: varchar('guardian_name', { length: 160 }),
    guardianPhone: varchar('guardian_phone', { length: 32 }),
    emergencyContact: varchar('emergency_contact', { length: 32 }),
    photoObjectKey: varchar('photo_object_key', { length: 512 }),
    residentialAddress: text('residential_address'),
    identityDocType: varchar('identity_doc_type', { length: 48 }),
    identityDocNumberMasked: varchar('identity_doc_number_masked', {
      length: 64,
    }),
    residencyStatus: studentResidencyStatusEnum('residency_status')
      .notNull()
      .default('APPLICANT'),
    checkInDate: date('check_in_date'),
    checkOutDate: date('check_out_date'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('student_profiles_user_id_uq').on(table.userId),
    uniqueIndex('student_profiles_student_code_uq').on(table.studentCode),
    index('student_profiles_residency_status_idx').on(table.residencyStatus),
    check(
      'student_profiles_role_student_chk',
      sql`${table.expectedRole} = 'STUDENT'`
    ),
    foreignKey({
      name: 'student_profiles_user_student_fk',
      columns: [table.userId, table.expectedRole],
      foreignColumns: [hostelUsers.id, hostelUsers.role],
    }).onDelete('cascade'),
  ]
);

/**
 * 3b. buildings
 * Physical hostel buildings/blocks decoupled from room capacity & pricing.
 */
export const buildings = pgTable(
  'buildings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 32 }).notNull(),
    name: varchar('name', { length: 140 }).notNull(),
    description: text('description'),
    totalFloors: integer('total_floors').notNull().default(1),
    addressNotes: text('address_notes'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [uniqueIndex('buildings_code_uq').on(table.code)]
);

/**
 * 4. rooms
 * Physical room inventory inside this hostel. Capacity/occupancy policy is strictly decoupled from pricing.
 */
export const rooms = pgTable(
  'rooms',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    buildingId: uuid('building_id').references(() => buildings.id, {
      onDelete: 'set null',
    }),
    roomNumber: varchar('room_number', { length: 32 }).notNull(),
    blockName: varchar('block_name', { length: 64 }).notNull().default('MAIN'),
    floorLabel: varchar('floor_label', { length: 32 }),
    capacity: integer('capacity').notNull(),
    roomType: varchar('room_type', { length: 64 }).notNull().default('SHARED'),
    pricingBasis: pricingBasisEnum('pricing_basis')
      .notNull()
      .default('PER_BED'),
    occupancyPolicy: varchar('occupancy_policy', { length: 48 })
      .notNull()
      .default('SINGLE_GENDER'),
    genderRestriction: varchar('gender_restriction', { length: 32 }),
    notes: text('notes'),
    status: roomStatusEnum('status').notNull().default('AVAILABLE'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('rooms_block_room_number_uq').on(
      table.blockName,
      table.roomNumber
    ),
    index('rooms_status_idx').on(table.status),
    check('rooms_capacity_positive_chk', sql`${table.capacity} > 0`),
  ]
);

/**
 * 5. beds
 * Individual bed units within rooms, optionally assigned to one active student profile.
 */
export const beds = pgTable(
  'beds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    bedCode: varchar('bed_code', { length: 32 }).notNull(),
    assignedStudentId: uuid('assigned_student_id').references(
      () => studentProfiles.id,
      { onDelete: 'set null' }
    ),
    notes: text('notes'),
    status: bedStatusEnum('status').notNull().default('VACANT'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('beds_room_bed_code_uq').on(table.roomId, table.bedCode),
    index('beds_assigned_student_idx').on(table.assignedStudentId),
    index('beds_status_idx').on(table.status),
  ]
);

/**
 * 6. student_admissions
 * Admission applications, document key references (R2), and approval audit fields.
 */
export const studentAdmissions = pgTable(
  'student_admissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    academicTerm: varchar('academic_term', { length: 64 }),
    requestedRoomType: varchar('requested_room_type', { length: 64 }),
    assignedBedId: uuid('assigned_bed_id').references(() => beds.id, {
      onDelete: 'set null',
    }),
    documentObjectKey: varchar('document_object_key', { length: 512 }),
    status: admissionStatusEnum('status').notNull().default('DRAFT'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('student_admissions_student_status_idx').on(
      table.studentId,
      table.status
    ),
    index('student_admissions_status_idx').on(table.status),
  ]
);

/**
 * 7. attendance_records
 * Daily student attendance records (one entry per student per calendar date).
 */
export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    attendanceDate: date('attendance_date').notNull(),
    status: attendanceStatusEnum('status').notNull(),
    markedByUserId: uuid('marked_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    markedAt: timestamp('marked_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('attendance_records_student_date_uq').on(
      table.studentId,
      table.attendanceDate
    ),
    index('attendance_records_date_idx').on(table.attendanceDate),
  ]
);

/**
 * 8. fee_structures
 * Reusable hostel fee templates (amounts stored in integer paise/minor units).
 */
export const feeStructures = pgTable(
  'fee_structures',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 140 }).notNull(),
    description: text('description'),
    frequency: feeFrequencyEnum('frequency').notNull().default('MONTHLY'),
    amountPaise: integer('amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('fee_structures_active_idx').on(table.isActive),
    check('fee_structures_amount_nonneg_chk', sql`${table.amountPaise} >= 0`),
  ]
);

/**
 * 8b. fee_plans
 * Billing cycle plans supporting Monthly, Quarterly, Half-Yearly, and Annual cycles
 * plus optional discount/late-fee defaults.
 */
export const feePlans = pgTable(
  'fee_plans',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 140 }).notNull(),
    description: text('description'),
    billingCycle: billingCycleEnum('billing_cycle')
      .notNull()
      .default('MONTHLY'),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    defaultAmountPaise: integer('default_amount_paise').notNull(),
    defaultDiscountPaise: integer('default_discount_paise').notNull().default(0),
    lateFeePaise: integer('late_fee_paise').notNull().default(0),
    gracePeriodDays: integer('grace_period_days').notNull().default(5),
    prorationConvention: varchar('proration_convention', { length: 32 })
      .notNull()
      .default('ACTUAL_DAYS'),
    isActive: boolean('is_active').notNull().default(true),
    createdByUserId: uuid('created_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('fee_plans_active_cycle_idx').on(table.isActive, table.billingCycle),
    check('fee_plans_default_nonneg_chk', sql`${table.defaultAmountPaise} >= 0`),
    check(
      'fee_plans_discount_nonneg_chk',
      sql`${table.defaultDiscountPaise} >= 0`
    ),
    check('fee_plans_late_fee_nonneg_chk', sql`${table.lateFeePaise} >= 0`),
  ]
);

/**
 * 8c. accommodation_pricing_rules
 * Effective-dated pricing decoupled from physical room capacity/occupancy limits.
 */
export const accommodationPricingRules = pgTable(
  'accommodation_pricing_rules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    feePlanId: uuid('fee_plan_id').references(() => feePlans.id, {
      onDelete: 'set null',
    }),
    scope: pricingScopeEnum('scope').notNull(),
    buildingId: uuid('building_id').references(() => buildings.id, {
      onDelete: 'cascade',
    }),
    roomType: varchar('room_type', { length: 64 }),
    roomId: uuid('room_id').references(() => rooms.id, {
      onDelete: 'cascade',
    }),
    bedId: uuid('bed_id').references(() => beds.id, { onDelete: 'cascade' }),
    billingCycle: billingCycleEnum('billing_cycle').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    notes: text('notes'),
    isActive: boolean('is_active').notNull().default(true),
    createdByUserId: uuid('created_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('acc_pricing_scope_cycle_eff_idx').on(
      table.scope,
      table.billingCycle,
      table.effectiveFrom
    ),
    index('acc_pricing_room_bed_idx').on(table.roomId, table.bedId),
    check('acc_pricing_amount_nonneg_chk', sql`${table.amountPaise} >= 0`),
  ]
);

/**
 * 9. student_fee_records
 * Individual student fee invoices/dues generated from fee plans, room/bed pricing, or adjustments.
 */
export const studentFeeRecords = pgTable(
  'student_fee_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    feeStructureId: uuid('fee_structure_id').references(
      () => feeStructures.id,
      { onDelete: 'set null' }
    ),
    feePlanId: uuid('fee_plan_id').references(() => feePlans.id, {
      onDelete: 'set null',
    }),
    invoiceNumber: varchar('invoice_number', { length: 64 }),
    billingCycle: billingCycleEnum('billing_cycle'),
    periodStart: date('period_start'),
    periodEnd: date('period_end'),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    billingPeriodLabel: varchar('billing_period_label', {
      length: 64,
    }).notNull(),
    subtotalPaise: integer('subtotal_paise').notNull().default(0),
    discountPaise: integer('discount_paise').notNull().default(0),
    lateFeePaise: integer('late_fee_paise').notNull().default(0),
    creditPaise: integer('credit_paise').notNull().default(0),
    amountDuePaise: integer('amount_due_paise').notNull(),
    amountPaidPaise: integer('amount_paid_paise').notNull().default(0),
    dueDate: date('due_date').notNull(),
    status: feeRecordStatusEnum('status').notNull().default('PENDING'),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    createdByUserId: uuid('created_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('student_fee_records_idempotency_uq').on(table.idempotencyKey),
    uniqueIndex('student_fee_records_invoice_number_uq').on(
      table.invoiceNumber
    ),
    index('student_fee_records_student_status_idx').on(
      table.studentId,
      table.status
    ),
    index('student_fee_records_due_date_idx').on(table.dueDate),
    check(
      'student_fee_records_due_nonneg_chk',
      sql`${table.amountDuePaise} >= 0`
    ),
    check(
      'student_fee_records_paid_nonneg_chk',
      sql`${table.amountPaidPaise} >= 0`
    ),
  ]
);

/**
 * 10. student_payments
 * B2C student fee payments to this hostel (logically separate from B2B platform billing).
 */
export const studentPayments = pgTable(
  'student_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    feeRecordId: uuid('fee_record_id')
      .notNull()
      .references(() => studentFeeRecords.id, { onDelete: 'restrict' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'restrict' }),
    amountPaise: integer('amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    paymentMethod: paymentMethodEnum('payment_method').notNull(),
    gatewayOrderId: varchar('gateway_order_id', { length: 128 }),
    gatewayPaymentId: varchar('gateway_payment_id', { length: 128 }),
    receiptObjectKey: varchar('receipt_object_key', { length: 512 }),
    status: paymentStatusEnum('status').notNull().default('INITIATED'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    recordedByUserId: uuid('recorded_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('student_payments_gateway_payment_uq').on(
      table.gatewayPaymentId
    ),
    index('student_payments_student_status_idx').on(
      table.studentId,
      table.status
    ),
    index('student_payments_fee_record_idx').on(table.feeRecordId),
    check('student_payments_amount_positive_chk', sql`${table.amountPaise} > 0`),
  ]
);

/**
 * 11. complaints
 * Maintenance and resident support tickets submitted by students.
 */
export const complaints = pgTable(
  'complaints',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    roomId: uuid('room_id').references(() => rooms.id, {
      onDelete: 'set null',
    }),
    category: varchar('category', { length: 64 }).notNull(),
    title: varchar('title', { length: 180 }).notNull(),
    description: text('description').notNull(),
    priority: complaintPriorityEnum('priority').notNull().default('MEDIUM'),
    status: complaintStatusEnum('status').notNull().default('OPEN'),
    assignedToUserId: uuid('assigned_to_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('complaints_student_status_idx').on(table.studentId, table.status),
    index('complaints_status_priority_idx').on(table.status, table.priority),
  ]
);

/**
 * 12. notices
 * Hostel announcements and circulars authored by hostel administrators.
 */
export const notices = pgTable(
  'notices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: varchar('title', { length: 180 }).notNull(),
    body: text('body').notNull(),
    audience: noticeAudienceEnum('audience').notNull().default('ALL'),
    isPinned: boolean('is_pinned').notNull().default(false),
    publishedByUserId: uuid('published_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    status: noticeStatusEnum('status').notNull().default('DRAFT'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('notices_status_published_idx').on(table.status, table.publishedAt),
    index('notices_pinned_idx').on(table.isPinned),
  ]
);

/**
 * 13. hostel_sessions
 * Server-side tenant sessions for HOSTEL_ADMIN and STUDENT users.
 * Bound strictly to `bound_domain` and `role`, storing SHA-256 token hashes only.
 */
export const hostelSessions = pgTable(
  'hostel_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    hostelUserId: uuid('hostel_user_id')
      .notNull()
      .references(() => hostelUsers.id, { onDelete: 'cascade' }),
    role: hostelUserRoleEnum('role').notNull(),
    tokenHash: varchar('token_hash', { length: 128 }).notNull(),
    csrfTokenHash: varchar('csrf_token_hash', { length: 128 }).notNull(),
    boundDomain: varchar('bound_domain', { length: 253 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('hostel_sessions_token_hash_uq').on(table.tokenHash),
    index('hostel_sessions_user_idx').on(table.hostelUserId),
    index('hostel_sessions_domain_idx').on(table.boundDomain),
    index('hostel_sessions_expires_idx').on(table.expiresAt),
  ]
);

/**
 * 14. hostel_auth_rate_limits
 * Per-hostel sliding-window login throttling and temporary cooldown state.
 */
export const hostelAuthRateLimits = pgTable(
  'hostel_auth_rate_limits',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bucketKey: varchar('bucket_key', { length: 255 }).notNull(),
    failureCount: integer('failure_count').notNull().default(0),
    firstFailedAt: timestamp('first_failed_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    lastFailedAt: timestamp('last_failed_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('hostel_auth_rate_limits_bucket_key_uq').on(table.bucketKey),
    index('hostel_auth_rate_limits_locked_until_idx').on(table.lockedUntil),
    check(
      'hostel_auth_rate_limits_failure_count_nonneg_chk',
      sql`${table.failureCount} >= 0`
    ),
  ]
);

/**
 * 15. student_bed_allocations
 * Immutable/effective-dated accommodation history supporting mid-cycle admissions,
 * room/bed changes, building transfers, and checkouts for pro-rata billing.
 */
export const studentBedAllocations = pgTable(
  'student_bed_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    buildingId: uuid('building_id').references(() => buildings.id, {
      onDelete: 'set null',
    }),
    roomId: uuid('room_id').references(() => rooms.id, {
      onDelete: 'set null',
    }),
    bedId: uuid('bed_id').references(() => beds.id, { onDelete: 'set null' }),
    eventType: allocationEventTypeEnum('event_type').notNull(),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    previousAllocationId: uuid('previous_allocation_id'),
    notes: text('notes'),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    createdByUserId: uuid('created_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('student_bed_allocations_idempotency_uq').on(
      table.idempotencyKey
    ),
    index('student_bed_allocations_student_eff_idx').on(
      table.studentId,
      table.effectiveFrom
    ),
  ]
);

/**
 * 16. student_fee_assignments
 * Binds a student to a fee plan, billing cycle, and standard accommodation rate snapshot.
 */
export const studentFeeAssignments = pgTable(
  'student_fee_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    feePlanId: uuid('fee_plan_id').references(() => feePlans.id, {
      onDelete: 'set null',
    }),
    billingCycle: billingCycleEnum('billing_cycle').notNull(),
    standardAmountPaise: integer('standard_amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    isActive: boolean('is_active').notNull().default(true),
    assignedByUserId: uuid('assigned_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('student_fee_assignments_student_active_idx').on(
      table.studentId,
      table.isActive
    ),
    check(
      'student_fee_assignments_amount_nonneg_chk',
      sql`${table.standardAmountPaise} >= 0`
    ),
  ]
);

/**
 * 17. student_fee_overrides
 * Individual student fee overrides preserving original fee, adjusted fee, reason,
 * start/expiry dates, responsible Admin, and full previous override chain.
 */
export const studentFeeOverrides = pgTable(
  'student_fee_overrides',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    assignmentId: uuid('assignment_id').references(
      () => studentFeeAssignments.id,
      { onDelete: 'set null' }
    ),
    originalStandardAmountPaise: integer(
      'original_standard_amount_paise'
    ).notNull(),
    adjustedAmountPaise: integer('adjusted_amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    reason: text('reason').notNull(),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    previousOverrideId: uuid('previous_override_id'),
    isActive: boolean('is_active').notNull().default(true),
    adjustedByUserId: uuid('adjusted_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('student_fee_overrides_student_active_idx').on(
      table.studentId,
      table.isActive,
      table.effectiveFrom
    ),
    check(
      'student_fee_overrides_orig_nonneg_chk',
      sql`${table.originalStandardAmountPaise} >= 0`
    ),
    check(
      'student_fee_overrides_adj_nonneg_chk',
      sql`${table.adjustedAmountPaise} >= 0`
    ),
  ]
);

/**
 * 18. invoice_line_items
 * Immutable line-level breakdown for each invoice in `student_fee_records`.
 */
export const invoiceLineItems = pgTable(
  'invoice_line_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    feeRecordId: uuid('fee_record_id')
      .notNull()
      .references(() => studentFeeRecords.id, { onDelete: 'cascade' }),
    kind: invoiceLineKindEnum('kind').notNull(),
    direction: ledgerDirectionEnum('direction').notNull(),
    description: varchar('description', { length: 240 }).notNull(),
    quantityDays: integer('quantity_days'),
    totalPeriodDays: integer('total_period_days'),
    unitRatePaise: integer('unit_rate_paise'),
    amountPaise: integer('amount_paise').notNull(),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('invoice_line_items_fee_record_idx').on(table.feeRecordId),
    check(
      'invoice_line_items_amount_nonneg_chk',
      sql`${table.amountPaise} >= 0`
    ),
  ]
);

/**
 * 19. pro_rata_calculations
 * Deterministic pro-rata breakdown records preventing duplicate event billing.
 */
export const proRataCalculations = pgTable(
  'pro_rata_calculations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    allocationId: uuid('allocation_id').references(
      () => studentBedAllocations.id,
      { onDelete: 'set null' }
    ),
    feeRecordId: uuid('fee_record_id').references(() => studentFeeRecords.id, {
      onDelete: 'set null',
    }),
    eventType: allocationEventTypeEnum('event_type').notNull(),
    billingCycle: billingCycleEnum('billing_cycle').notNull(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    effectiveDate: date('effective_date').notNull(),
    previousAccommodationLabel: varchar('previous_accommodation_label', {
      length: 160,
    }),
    previousRatePaise: integer('previous_rate_paise'),
    newAccommodationLabel: varchar('new_accommodation_label', { length: 160 }),
    newRatePaise: integer('new_rate_paise'),
    daysInPeriod: integer('days_in_period').notNull(),
    previousDaysCharged: integer('previous_days_charged').notNull().default(0),
    newDaysCharged: integer('new_days_charged').notNull().default(0),
    previousChargePaise: integer('previous_charge_paise').notNull().default(0),
    newChargePaise: integer('new_charge_paise').notNull().default(0),
    netAdjustmentPaise: integer('net_adjustment_paise').notNull(),
    dayCountConvention: varchar('day_count_convention', { length: 32 })
      .notNull()
      .default('ACTUAL_DAYS'),
    mode: adjustmentModeEnum('mode').notNull().default('AUTOMATIC'),
    status: proRataStatusEnum('status').notNull().default('PREVIEWED'),
    breakdownJson: jsonb('breakdown_json')
      .$type<Record<string, unknown>>()
      .notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 160 }).notNull(),
    postedByUserId: uuid('posted_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('pro_rata_calculations_idempotency_uq').on(
      table.idempotencyKey
    ),
    index('pro_rata_calculations_student_idx').on(
      table.studentId,
      table.effectiveDate
    ),
  ]
);

/**
 * 20. billing_adjustments
 * Separate credit/debit adjustment ledger preserving original invoice & payment history.
 */
export const billingAdjustments = pgTable(
  'billing_adjustments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    feeRecordId: uuid('fee_record_id').references(() => studentFeeRecords.id, {
      onDelete: 'set null',
    }),
    proRataCalculationId: uuid('pro_rata_calculation_id').references(
      () => proRataCalculations.id,
      { onDelete: 'set null' }
    ),
    adjustmentType: adjustmentTypeEnum('adjustment_type').notNull(),
    mode: adjustmentModeEnum('mode').notNull(),
    direction: ledgerDirectionEnum('direction').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    reason: text('reason').notNull(),
    previousOutstandingPaise: integer('previous_outstanding_paise').notNull(),
    newOutstandingPaise: integer('new_outstanding_paise').notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    performedByUserId: uuid('performed_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('billing_adjustments_idempotency_uq').on(table.idempotencyKey),
    index('billing_adjustments_student_idx').on(table.studentId, table.createdAt),
    check('billing_adjustments_amount_pos_chk', sql`${table.amountPaise} > 0`),
  ]
);

/**
 * 21. hostel_payment_gateways
 * Hostel-Admin-managed gateway credentials encrypted at rest via AES-256-GCM envelope.
 */
export const hostelPaymentGateways = pgTable(
  'hostel_payment_gateways',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    provider: paymentGatewayProviderEnum('provider').notNull(),
    mode: paymentGatewayModeEnum('mode').notNull().default('TEST'),
    displayName: varchar('display_name', { length: 120 }).notNull(),
    keyIdMasked: varchar('key_id_masked', { length: 64 }).notNull(),
    encryptedCredentialsEnvelope: text(
      'encrypted_credentials_envelope'
    ).notNull(),
    keyVersion: varchar('key_version', { length: 32 }).notNull(),
    hasWebhookSecret: boolean('has_webhook_secret').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    configuredByUserId: uuid('configured_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('hostel_payment_gateways_provider_mode_uq').on(
      table.provider,
      table.mode
    ),
  ]
);

/**
 * 22. payment_attempts
 * Tracks payment checkout orders prior to verified server-side webhook capture.
 */
export const paymentAttempts = pgTable(
  'payment_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    feeRecordId: uuid('fee_record_id')
      .notNull()
      .references(() => studentFeeRecords.id, { onDelete: 'restrict' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'restrict' }),
    gatewayId: uuid('gateway_id').references(() => hostelPaymentGateways.id, {
      onDelete: 'set null',
    }),
    provider: paymentGatewayProviderEnum('provider').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    gatewayOrderId: varchar('gateway_order_id', { length: 128 }).notNull(),
    status: paymentAttemptStatusEnum('status').notNull().default('CREATED'),
    failureReason: text('failure_reason'),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    initiatedByUserId: uuid('initiated_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('payment_attempts_gateway_order_uq').on(table.gatewayOrderId),
    uniqueIndex('payment_attempts_idempotency_uq').on(table.idempotencyKey),
    index('payment_attempts_fee_record_idx').on(table.feeRecordId),
    check('payment_attempts_amount_pos_chk', sql`${table.amountPaise} > 0`),
  ]
);

/**
 * 23. payment_refunds
 * Separate refund records linked to captured `student_payments`.
 */
export const paymentRefunds = pgTable(
  'payment_refunds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => studentPayments.id, { onDelete: 'restrict' }),
    feeRecordId: uuid('fee_record_id')
      .notNull()
      .references(() => studentFeeRecords.id, { onDelete: 'restrict' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'restrict' }),
    amountPaise: integer('amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    reason: text('reason').notNull(),
    gatewayRefundId: varchar('gateway_refund_id', { length: 128 }),
    status: refundStatusEnum('status').notNull().default('INITIATED'),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    processedByUserId: uuid('processed_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('payment_refunds_idempotency_uq').on(table.idempotencyKey),
    index('payment_refunds_payment_idx').on(table.paymentId),
    check('payment_refunds_amount_pos_chk', sql`${table.amountPaise} > 0`),
  ]
);

/**
 * 24. payment_webhook_events
 * Deduplicated ledger of verified server-side gateway webhooks.
 */
export const paymentWebhookEvents = pgTable(
  'payment_webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    provider: paymentGatewayProviderEnum('provider').notNull(),
    eventId: varchar('event_id', { length: 160 }).notNull(),
    eventType: varchar('event_type', { length: 100 }).notNull(),
    signatureVerified: boolean('signature_verified').notNull(),
    payloadSha256: varchar('payload_sha256', { length: 64 }).notNull(),
    resultStatus: varchar('result_status', { length: 40 }).notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('payment_webhook_events_provider_event_uq').on(
      table.provider,
      table.eventId
    ),
  ]
);

/**
 * 25. hostel_notification_templates
 * Per-hostel customizable templates & channel preferences for financial events.
 */
export const hostelNotificationTemplates = pgTable(
  'hostel_notification_templates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    eventType: notificationEventTypeEnum('event_type').notNull(),
    emailEnabled: boolean('email_enabled').notNull().default(true),
    inAppEnabled: boolean('in_app_enabled').notNull().default(true),
    smsEnabled: boolean('sms_enabled').notNull().default(false),
    whatsappEnabled: boolean('whatsapp_enabled').notNull().default(false),
    subjectTemplate: varchar('subject_template', { length: 240 }).notNull(),
    bodyTemplate: text('body_template').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    updatedByUserId: uuid('updated_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('hostel_notification_templates_event_uq').on(table.eventType),
  ]
);

/**
 * 26. hostel_notification_logs
 * Tenant-specific idempotent financial notification delivery log.
 */
export const hostelNotificationLogs = pgTable(
  'hostel_notification_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id').references(() => studentProfiles.id, {
      onDelete: 'set null',
    }),
    eventType: notificationEventTypeEnum('event_type').notNull(),
    channel: notificationChannelEnum('channel').notNull(),
    recipient: varchar('recipient', { length: 320 }).notNull(),
    subject: varchar('subject', { length: 240 }).notNull(),
    bodyRendered: text('body_rendered').notNull(),
    status: notificationDeliveryStatusEnum('status')
      .notNull()
      .default('PENDING'),
    idempotencyKey: varchar('idempotency_key', { length: 180 }).notNull(),
    errorMessageSafe: text('error_message_safe'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('hostel_notification_logs_idempotency_uq').on(
      table.idempotencyKey
    ),
    index('hostel_notification_logs_event_created_idx').on(
      table.eventType,
      table.createdAt
    ),
  ]
);

/**
 * 27. financial_audit_logs
 * Immutable audit history for pricing changes, overrides, adjustments, refunds, and gateway config.
 */
export const financialAuditLogs = pgTable(
  'financial_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => hostelUsers.id, {
      onDelete: 'set null',
    }),
    action: varchar('action', { length: 96 }).notNull(),
    entityType: varchar('entity_type', { length: 64 }).notNull(),
    entityId: uuid('entity_id'),
    previousValueJson: jsonb('previous_value_json').$type<
      Record<string, unknown>
    >(),
    newValueJson: jsonb('new_value_json').$type<Record<string, unknown>>(),
    reason: text('reason'),
    requestId: varchar('request_id', { length: 96 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('financial_audit_logs_entity_created_idx').on(
      table.entityType,
      table.createdAt
    ),
  ]
);

/**
 * 28. admission_qr_tokens
 * Stores permanent registration QR (max 1 ACTIVE per hostel) and expiring campaign QRs.
 */
export const admissionQrTokens = pgTable(
  'admission_qr_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tokenType: qrTokenTypeEnum('token_type').notNull(),
    publicToken: varchar('public_token', { length: 96 }).notNull(),
    tokenHash: varchar('token_hash', { length: 128 }).notNull(),
    campaignName: varchar('campaign_name', { length: 140 }).notNull(),
    description: text('description'),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    status: qrTokenStatusEnum('status').notNull().default('ACTIVE'),
    internalNotes: text('internal_notes'),
    submissionCount: integer('submission_count').notNull().default(0),
    lastSubmittedAt: timestamp('last_submitted_at', { withTimezone: true }),
    createdByUserId: uuid('created_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('admission_qr_tokens_public_token_uq').on(table.publicToken),
    uniqueIndex('admission_qr_tokens_token_hash_uq').on(table.tokenHash),
    uniqueIndex('admission_qr_tokens_one_active_perm_uq')
      .on(table.tokenType)
      .where(
        sql`${table.tokenType} = 'PERMANENT' AND ${table.status} = 'ACTIVE'`
      ),
    index('admission_qr_tokens_type_status_idx').on(
      table.tokenType,
      table.status
    ),
  ]
);

/**
 * 29. student_applications
 * Public QR admissions before student account creation & bed allocation.
 */
export const studentApplications = pgTable(
  'student_applications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicationRef: varchar('application_ref', { length: 48 }).notNull(),
    qrTokenId: uuid('qr_token_id').references(() => admissionQrTokens.id, {
      onDelete: 'set null',
    }),
    sourceType: varchar('source_type', { length: 32 }).notNull(),
    campaignNameSnapshot: varchar('campaign_name_snapshot', { length: 140 }),
    status: studentApplicationStatusEnum('status')
      .notNull()
      .default('PENDING_REVIEW'),
    fullName: varchar('full_name', { length: 160 }).notNull(),
    dateOfBirth: date('date_of_birth').notNull(),
    gender: varchar('gender', { length: 32 }).notNull(),
    mobile: varchar('mobile', { length: 32 }).notNull(),
    email: varchar('email', { length: 320 }).notNull(),
    residentialAddress: text('residential_address').notNull(),
    identityDocType: varchar('identity_doc_type', { length: 48 }).notNull(),
    identityDocNumberMasked: varchar('identity_doc_number_masked', {
      length: 64,
    }).notNull(),
    duplicateWarningJson: jsonb('duplicate_warning_json').$type<{
      matchingPhone: boolean;
      matchingEmail: boolean;
      matchedApplicationIds: string[];
      matchedStudentIds: string[];
    }>(),
    submissionIdempotencyKey: varchar('submission_idempotency_key', {
      length: 160,
    }),
    versionNumber: integer('version_number').notNull().default(1),
    reviewedByUserId: uuid('reviewed_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    approvedByUserId: uuid('approved_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    rejectedByUserId: uuid('rejected_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    rejectedAt: timestamp('rejected_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    linkedStudentId: uuid('linked_student_id').references(
      () => studentProfiles.id,
      { onDelete: 'set null' }
    ),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedByUserId: uuid('deleted_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    deletionReason: text('deletion_reason'),
    requestedAdvancePaise: integer('requested_advance_paise').notNull().default(0),
    submittedAt: timestamp('submitted_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('student_applications_ref_uq').on(table.applicationRef),
    uniqueIndex('student_applications_idemp_uq').on(
      table.submissionIdempotencyKey
    ),
    index('student_applications_status_idx').on(table.status, table.submittedAt),
    index('student_applications_mobile_email_idx').on(table.mobile, table.email),
    index('student_applications_deleted_at_idx').on(table.deletedAt),
  ]
);

/**
 * 30. application_documents
 * Private identity documents, student photographs, and supporting uploads (never public URLs).
 */
export const applicationDocuments = pgTable(
  'application_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => studentApplications.id, { onDelete: 'cascade' }),
    docKind: applicationDocKindEnum('doc_kind').notNull(),
    fileName: varchar('file_name', { length: 180 }).notNull(),
    mimeType: varchar('mime_type', { length: 96 }).notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    sha256Hex: varchar('sha256_hex', { length: 128 }).notNull(),
    storageBackend: varchar('storage_backend', { length: 32 })
      .notNull()
      .default('TENANT_DB_PRIVATE'),
    objectKey: varchar('object_key', { length: 512 }).notNull(),
    privateBlobBase64: text('private_blob_base64'),
    retentionUntil: timestamp('retention_until', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('application_documents_app_kind_idx').on(
      table.applicationId,
      table.docKind
    ),
  ]
);

/**
 * 31. application_history
 * Immutable submission, correction, approval, and rejection version timeline.
 */
export const applicationHistory = pgTable(
  'application_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => studentApplications.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    actorType: varchar('actor_type', { length: 32 }).notNull(),
    actorUserId: uuid('actor_user_id').references(() => hostelUsers.id, {
      onDelete: 'set null',
    }),
    previousValuesJson: jsonb('previous_values_json').$type<
      Record<string, unknown>
    >(),
    newValuesJson: jsonb('new_values_json').$type<Record<string, unknown>>(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('application_history_app_created_idx').on(
      table.applicationId,
      table.createdAt
    ),
  ]
);

/**
 * 32. application_correction_requests
 * Single-use field-restricted correction tokens (SHA-256 hash only) for pending applicants.
 */
export const applicationCorrectionRequests = pgTable(
  'application_correction_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => studentApplications.id, { onDelete: 'cascade' }),
    requestedFieldsJson: jsonb('requested_fields_json')
      .$type<string[]>()
      .notNull(),
    reason: text('reason').notNull(),
    tokenHash: varchar('token_hash', { length: 128 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    requestedByUserId: uuid('requested_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('application_correction_requests_token_hash_uq').on(
      table.tokenHash
    ),
    index('application_correction_requests_app_idx').on(table.applicationId),
  ]
);

/**
 * 33. student_invitations
 * Cryptographically hashed single-use time-limited activation invitations created after admission approval.
 */
export const studentInvitations = pgTable(
  'student_invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicationId: uuid('application_id').references(
      () => studentApplications.id,
      { onDelete: 'set null' }
    ),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => hostelUsers.id, { onDelete: 'cascade' }),
    email: varchar('email', { length: 320 }).notNull(),
    tokenHash: varchar('token_hash', { length: 128 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    deliveryStatus: invitationDeliveryStatusEnum('delivery_status')
      .notNull()
      .default('PENDING'),
    deliveryErrorSafe: text('delivery_error_safe'),
    attemptCount: integer('attempt_count').notNull().default(1),
    invitedByUserId: uuid('invited_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('student_invitations_token_hash_uq').on(table.tokenHash),
    index('student_invitations_student_idx').on(table.studentId),
  ]
);

/**
 * 34. bed_reservations
 * Temporary bed holds (default 24h). A bed may have at most 1 ACTIVE reservation at any time.
 */
export const bedReservations = pgTable(
  'bed_reservations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'cascade' }),
    bedId: uuid('bed_id')
      .notNull()
      .references(() => beds.id, { onDelete: 'cascade' }),
    reservedByUserId: uuid('reserved_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    status: bedReservationStatusEnum('status').notNull().default('ACTIVE'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('bed_reservations_active_bed_uq')
      .on(table.bedId)
      .where(sql`${table.status} = 'ACTIVE'`),
    index('bed_reservations_student_status_idx').on(
      table.studentId,
      table.status
    ),
  ]
);

/**
 * 35. hostel_admin_notifications
 * In-app admin alerts for QR admissions and correction resubmissions.
 */
export const hostelAdminNotifications = pgTable(
  'hostel_admin_notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    title: varchar('title', { length: 180 }).notNull(),
    message: text('message').notNull(),
    entityType: varchar('entity_type', { length: 64 }),
    entityId: uuid('entity_id'),
    isRead: boolean('is_read').notNull().default(false),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('hostel_admin_notifications_idemp_uq').on(table.idempotencyKey),
    index('hostel_admin_notifications_unread_idx').on(
      table.isRead,
      table.createdAt
    ),
  ]
);

/**
 * 36. financial_accounts
 * Cash, Bank, and UPI accounts for hostel-level treasury and expense management.
 */
export const financialAccounts = pgTable(
  'financial_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 120 }).notNull(),
    accountType: varchar('account_type', { length: 16 }).notNull(),
    openingBalancePaise: bigint('opening_balance_paise', { mode: 'number' })
      .notNull()
      .default(0),
    openingBalanceDate: date('opening_balance_date').notNull(),
    maskedReference: varchar('masked_reference', { length: 80 }),
    isActive: boolean('is_active').notNull().default(true),
    notes: text('notes'),
    createdByUserId: uuid('created_by_user_id').references(() => hostelUsers.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('financial_accounts_name_uq').on(table.name),
    index('financial_accounts_type_active_idx').on(
      table.accountType,
      table.isActive
    ),
  ]
);

/**
 * 37. account_transactions
 * Immutable ledger of every posted credit/debit movement across financial accounts.
 */
export const accountTransactions = pgTable(
  'account_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => financialAccounts.id, { onDelete: 'restrict' }),
    direction: varchar('direction', { length: 12 }).notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    transactionDate: date('transaction_date').notNull(),
    sourceType: varchar('source_type', { length: 40 }).notNull(),
    sourceId: uuid('source_id'),
    transferGroupId: uuid('transfer_group_id'),
    counterparty: varchar('counterparty', { length: 160 }),
    description: text('description').notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    createdByUserId: uuid('created_by_user_id').references(() => hostelUsers.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('account_transactions_idemp_uq').on(table.idempotencyKey),
    index('account_transactions_account_date_idx').on(
      table.accountId,
      table.transactionDate
    ),
    index('account_transactions_source_idx').on(
      table.sourceType,
      table.sourceId
    ),
  ]
);

/**
 * 38. expense_categories
 * Predefined and configurable operating expense categories (excluding food inventory).
 */
export const expenseCategories = pgTable(
  'expense_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 48 }).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    isSystem: boolean('is_system').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [uniqueIndex('expense_categories_code_uq').on(table.code)]
);

/**
 * 39. recurring_expense_schedules
 * Schedules for recurring hostel operating costs (rent, salaries, utilities, etc.).
 */
export const recurringExpenseSchedules = pgTable(
  'recurring_expense_schedules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    scheduleName: varchar('schedule_name', { length: 140 }).notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => expenseCategories.id, { onDelete: 'restrict' }),
    expectedAmountPaise: bigint('expected_amount_paise', {
      mode: 'number',
    }).notNull(),
    frequency: varchar('frequency', { length: 24 }).notNull(),
    intervalCount: integer('interval_count').notNull().default(1),
    dayOfWeek: integer('day_of_week'),
    dayOfMonth: integer('day_of_month'),
    yearlyMonth: integer('yearly_month'),
    yearlyDay: integer('yearly_day'),
    startDate: date('start_date').notNull(),
    endDate: date('end_date'),
    nextExpectedDate: date('next_expected_date').notNull(),
    lastConfirmedDate: date('last_confirmed_date'),
    vendorName: varchar('vendor_name', { length: 140 }),
    defaultAccountId: uuid('default_account_id').references(
      () => financialAccounts.id,
      { onDelete: 'set null' }
    ),
    status: varchar('status', { length: 16 }).notNull().default('ACTIVE'),
    notes: text('notes'),
    createdByUserId: uuid('created_by_user_id').references(() => hostelUsers.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('recurring_expense_schedules_status_next_idx').on(
      table.status,
      table.nextExpectedDate
    ),
  ]
);

/**
 * 40. hostel_expenses
 * Recorded operating expenses (manual or generated from a recurring schedule).
 */
export const hostelExpenses = pgTable(
  'hostel_expenses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    expenseNumber: varchar('expense_number', { length: 48 }).notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => expenseCategories.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    paidPaise: bigint('paid_paise', { mode: 'number' }).notNull().default(0),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    expenseDate: date('expense_date').notNull(),
    dueDate: date('due_date'),
    vendorName: varchar('vendor_name', { length: 140 }),
    paymentStatus: varchar('payment_status', { length: 16 })
      .notNull()
      .default('UNPAID'),
    recurringScheduleId: uuid('recurring_schedule_id').references(
      () => recurringExpenseSchedules.id,
      { onDelete: 'set null' }
    ),
    schedulePeriodKey: varchar('schedule_period_key', { length: 48 }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversalReason: text('reversal_reason'),
    notes: text('notes'),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    createdByUserId: uuid('created_by_user_id').references(() => hostelUsers.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('hostel_expenses_number_uq').on(table.expenseNumber),
    uniqueIndex('hostel_expenses_idemp_uq').on(table.idempotencyKey),
    uniqueIndex('hostel_expenses_schedule_period_uq').on(
      table.recurringScheduleId,
      table.schedulePeriodKey
    ),
    index('hostel_expenses_date_status_idx').on(
      table.expenseDate,
      table.paymentStatus
    ),
  ]
);

/**
 * 41. expense_payments
 * Individual payments (full, partial, or reversal) posted against hostel_expenses.
 */
export const expensePayments = pgTable(
  'expense_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    expenseId: uuid('expense_id')
      .notNull()
      .references(() => hostelExpenses.id, { onDelete: 'restrict' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => financialAccounts.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    paymentDate: date('payment_date').notNull(),
    paymentMethod: varchar('payment_method', { length: 24 }).notNull(),
    referenceNumber: varchar('reference_number', { length: 120 }),
    notes: text('notes'),
    isReversal: boolean('is_reversal').notNull().default(false),
    reversedPaymentId: uuid('reversed_payment_id'),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    createdByUserId: uuid('created_by_user_id').references(() => hostelUsers.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('expense_payments_idemp_uq').on(table.idempotencyKey),
    index('expense_payments_expense_idx').on(
      table.expenseId,
      table.paymentDate
    ),
  ]
);

/**
 * 42. expense_attachments
 * Metadata for private bill/receipt attachments stored in tenant-scoped Cloudflare R2.
 */
export const expenseAttachments = pgTable(
  'expense_attachments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    expenseId: uuid('expense_id')
      .notNull()
      .references(() => hostelExpenses.id, { onDelete: 'cascade' }),
    fileName: varchar('file_name', { length: 180 }).notNull(),
    mimeType: varchar('mime_type', { length: 80 }).notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    sha256Hex: varchar('sha256_hex', { length: 64 }).notNull(),
    storageBackend: varchar('storage_backend', { length: 24 })
      .notNull()
      .default('R2'),
    objectKey: varchar('object_key', { length: 255 }).notNull(),
    uploadedByUserId: uuid('uploaded_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [index('expense_attachments_expense_idx').on(table.expenseId)]
);

/**
 * 43. recurring_expense_occurrences
 * Pending, confirmed, postponed, or dismissed due occurrences for recurring schedules.
 * Pending occurrences NEVER count as actual expenses or reduce account balances until confirmed.
 */
export const recurringExpenseOccurrences = pgTable(
  'recurring_expense_occurrences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    scheduleId: uuid('schedule_id')
      .notNull()
      .references(() => recurringExpenseSchedules.id, { onDelete: 'cascade' }),
    occurrenceDate: date('occurrence_date').notNull(),
    periodKey: varchar('period_key', { length: 48 }).notNull(),
    expectedAmountPaise: bigint('expected_amount_paise', {
      mode: 'number',
    }).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('PENDING'),
    postponedToDate: date('postponed_to_date'),
    confirmedExpenseId: uuid('confirmed_expense_id').references(
      () => hostelExpenses.id,
      { onDelete: 'set null' }
    ),
    decisionReason: text('decision_reason'),
    decidedByUserId: uuid('decided_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('recurring_expense_occurrences_sched_date_uq').on(
      table.scheduleId,
      table.occurrenceDate
    ),
    index('recurring_expense_occurrences_status_date_idx').on(
      table.status,
      table.occurrenceDate
    ),
  ]
);

/**
 * 44. application_advance_payments
 * Tracks advance payment transactions recorded against admission applications.
 */
export const applicationAdvancePayments = pgTable(
  'application_advance_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => studentApplications.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id').references(() => studentProfiles.id, {
      onDelete: 'set null',
    }),
    amountPaise: integer('amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    paymentDate: date('payment_date').notNull(),
    paymentMethod: varchar('payment_method', { length: 24 }).notNull(),
    referenceNumber: varchar('reference_number', { length: 120 }),
    remarks: text('remarks'),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    recordedByUserId: uuid('recorded_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('application_advance_payments_idemp_uq').on(
      table.applicationId,
      table.idempotencyKey
    ),
    index('application_advance_payments_app_date_idx').on(
      table.applicationId,
      table.paymentDate
    ),
    index('application_advance_payments_student_idx').on(table.studentId),
    check(
      'application_advance_payments_amount_pos_chk',
      sql`${table.amountPaise} > 0`
    ),
  ]
);

/**
 * 45. student_cash_payment_requests
 * Tracks student-submitted physical cash payment verification requests pending Hostel Admin approval.
 */
export const studentCashPaymentRequests = pgTable(
  'student_cash_payment_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    feeRecordId: uuid('fee_record_id')
      .notNull()
      .references(() => studentFeeRecords.id, { onDelete: 'restrict' }),
    studentId: uuid('student_id')
      .notNull()
      .references(() => studentProfiles.id, { onDelete: 'restrict' }),
    amountPaise: integer('amount_paise').notNull(),
    currency: varchar('currency', { length: 8 }).notNull().default('INR'),
    paymentDate: date('payment_date').notNull(),
    notes: text('notes'),
    status: varchar('status', { length: 32 })
      .notNull()
      .default('PENDING_VERIFICATION'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(
      () => hostelUsers.id,
      { onDelete: 'set null' }
    ),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    resultingPaymentId: uuid('resulting_payment_id').references(
      () => studentPayments.id,
      { onDelete: 'set null' }
    ),
    idempotencyKey: varchar('idempotency_key', { length: 160 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('student_cash_requests_idemp_uq').on(
      table.studentId,
      table.idempotencyKey
    ),
    index('student_cash_requests_student_status_idx').on(
      table.studentId,
      table.status
    ),
    index('student_cash_requests_fee_record_idx').on(table.feeRecordId),
    check(
      'student_cash_payment_requests_amount_pos_chk',
      sql`${table.amountPaise} > 0`
    ),
  ]
);
