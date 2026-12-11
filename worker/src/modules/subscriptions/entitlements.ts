export type FeatureCategory =
  | 'Hostel Operations'
  | 'Daily Management'
  | 'Finance'
  | 'Communication'
  | 'Advanced Tools';

export type FeatureLevel = 'BASIC' | 'ADVANCED' | 'PREMIUM';

export const FEATURE_LEVEL_VALUES: readonly FeatureLevel[] = [
  'BASIC',
  'ADVANCED',
  'PREMIUM',
] as const;

export const FEATURE_LEVEL_RANK: Record<FeatureLevel, number> = {
  BASIC: 1,
  ADVANCED: 2,
  PREMIUM: 3,
};

export interface FeatureEntitlementDefinition {
  readonly key: FeatureKey;
  readonly label: string;
  readonly category: FeatureCategory;
  readonly description: string;
  readonly dependsOn: readonly FeatureKey[];
  readonly isFutureModule: boolean;
  readonly supportsLevels: boolean;
  readonly defaultLevel?: FeatureLevel;
  readonly levelDescriptions?: Readonly<Record<FeatureLevel, string>>;
}

export const FEATURE_ENTITLEMENTS = [
  // Hostel Operations
  {
    key: 'STUDENT_MANAGEMENT',
    label: 'Student Management',
    category: 'Hostel Operations',
    description:
      'Create, onboard, activate, deactivate, and manage resident student accounts and profiles.',
    dependsOn: [] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'BUILDING_MANAGEMENT',
    label: 'Building Management',
    category: 'Hostel Operations',
    description:
      'Register and organize physical hostel blocks and buildings subject to plan capacity.',
    dependsOn: [] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'ROOMS_AND_BEDS',
    label: 'Rooms & Beds',
    category: 'Hostel Operations',
    description:
      'Manage rooms, floor labels, bed inventory, and capacity inside registered buildings.',
    dependsOn: ['BUILDING_MANAGEMENT'] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'ROOM_ALLOCATION',
    label: 'Room Allocation',
    category: 'Hostel Operations',
    description:
      'Assign students to beds, process room/building transfers, and execute pro-rata checkouts.',
    dependsOn: ['ROOMS_AND_BEDS', 'STUDENT_MANAGEMENT'] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'ADMISSIONS',
    label: 'Admissions',
    category: 'Hostel Operations',
    description:
      'Track applicant intake records before activating full resident portal access.',
    dependsOn: ['STUDENT_MANAGEMENT'] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'HOSTEL_SETTINGS',
    label: 'Hostel Settings',
    category: 'Hostel Operations',
    description:
      'Configure hostel-level operational defaults and resident portal preferences.',
    dependsOn: [] as const,
    isFutureModule: false,
    supportsLevels: false,
  },

  // Daily Management
  {
    key: 'ATTENDANCE',
    label: 'Attendance',
    category: 'Daily Management',
    description: 'Daily student attendance tracking and absence history logs.',
    dependsOn: ['STUDENT_MANAGEMENT'] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'COMPLAINTS_AND_MAINTENANCE',
    label: 'Complaints & Maintenance',
    category: 'Daily Management',
    description:
      'Resident issue tickets, maintenance workflows, and resolution tracking.',
    dependsOn: ['STUDENT_MANAGEMENT'] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'NOTICES',
    label: 'Notices',
    category: 'Daily Management',
    description: 'Publish operational notices and circulars to hostel residents.',
    dependsOn: [] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'LEAVE_REQUESTS',
    label: 'Leave Requests (Future Entitlement)',
    category: 'Daily Management',
    description:
      'Future entitlement reservation for overnight gate-pass and student leave workflows (module not yet enabled in UI).',
    dependsOn: ['STUDENT_MANAGEMENT'] as const,
    isFutureModule: true,
    supportsLevels: false,
  },
  {
    key: 'VISITOR_MANAGEMENT',
    label: 'Visitor Management (Future Entitlement)',
    category: 'Daily Management',
    description:
      'Future entitlement reservation for front-desk visitor sign-in tracking (module not yet enabled in UI).',
    dependsOn: ['BUILDING_MANAGEMENT'] as const,
    isFutureModule: true,
    supportsLevels: false,
  },

  // Finance
  {
    key: 'FEE_MANAGEMENT',
    label: 'Fee Management & Pro-Rata',
    category: 'Finance',
    description:
      'Create recurring fee plans, student overrides, and automated pro-rata fee calculations.',
    dependsOn: [] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'ACCOMMODATION_PRICING',
    label: 'Accommodation Pricing Rules',
    category: 'Finance',
    description:
      'Configure effective-dated pricing by hostel, building, room type, room, or bed.',
    dependsOn: ['FEE_MANAGEMENT', 'ROOMS_AND_BEDS'] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'INVOICES_AND_PAYMENTS',
    label: 'Invoices & Student Payments',
    category: 'Finance',
    description:
      'Generate cycle invoices, accept online Razorpay/offline collections, and issue refunds.',
    dependsOn: ['FEE_MANAGEMENT'] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'FINANCIAL_ADJUSTMENTS',
    label: 'Financial Adjustments',
    category: 'Finance',
    description:
      'Apply audited discounts, late charges, credits, and transfer/checkout adjustments.',
    dependsOn: ['INVOICES_AND_PAYMENTS'] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'FINANCIAL_REPORTS',
    label: 'Financial Reports',
    category: 'Finance',
    description:
      'Cycle collections, overdue aging, adjustment summaries, and ledger audit trails.',
    dependsOn: ['FEE_MANAGEMENT'] as const,
    isFutureModule: false,
    supportsLevels: true,
    defaultLevel: 'BASIC',
    levelDescriptions: {
      BASIC: 'Cycle totals, collected revenue, and overdue invoice counts.',
      ADVANCED:
        'Adds per-fee-plan breakdowns, aging buckets, and financial adjustment totals.',
      PREMIUM:
        'Full cycle ledger diagnostics, pro-rata impact, and refund reconciliation trails.',
    },
  },

  // Communication
  {
    key: 'NOTIFICATIONS',
    label: 'Notifications Engine',
    category: 'Communication',
    description:
      'Customizable due reminders, payment alerts, delivery logs, and reminder sweeps.',
    dependsOn: [] as const,
    isFutureModule: false,
    supportsLevels: true,
    defaultLevel: 'BASIC',
    levelDescriptions: {
      BASIC: 'In-app billing notices and manual due-date reminder sweeps.',
      ADVANCED:
        'Unlocks customizable email templates (Resend) and multi-event alert rules.',
      PREMIUM:
        'Multi-channel priority alerts including WhatsApp notifications when platform provider is active.',
    },
  },
  {
    key: 'IN_APP_NOTIFICATIONS',
    label: 'In-App Notifications',
    category: 'Communication',
    description: 'Portal-native resident and admin notification center feeds.',
    dependsOn: ['NOTIFICATIONS'] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'EMAIL_NOTIFICATIONS',
    label: 'Email Notifications',
    category: 'Communication',
    description:
      'Deliver transactional fee and invoice notices using platform-managed Resend email integration.',
    dependsOn: ['NOTIFICATIONS'] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'SMS_NOTIFICATIONS',
    label: 'SMS Notifications (Future Entitlement)',
    category: 'Communication',
    description:
      'Future entitlement reservation for SMS alerts (carrier provider integration not yet active).',
    dependsOn: ['NOTIFICATIONS'] as const,
    isFutureModule: true,
    supportsLevels: false,
  },
  {
    key: 'WHATSAPP_NOTIFICATIONS',
    label: 'WhatsApp Notifications',
    category: 'Communication',
    description:
      'Send WhatsApp due alerts using platform-configured WhatsApp Business credentials.',
    dependsOn: ['NOTIFICATIONS', 'ADDITIONAL_INTEGRATIONS'] as const,
    isFutureModule: false,
    supportsLevels: false,
  },

  // Advanced Tools
  {
    key: 'ADVANCED_ANALYTICS',
    label: 'Analytics',
    category: 'Advanced Tools',
    description:
      'Occupancy velocity, revenue collection trends, and cross-building utilization insights.',
    dependsOn: ['FINANCIAL_REPORTS'] as const,
    isFutureModule: false,
    supportsLevels: true,
    defaultLevel: 'BASIC',
    levelDescriptions: {
      BASIC: 'Building & bed utilization snapshot with collection rate percentage.',
      ADVANCED:
        'Multi-cycle trend metrics across fee plans and student cohort activity.',
      PREMIUM:
        'Executive multi-block forecasting, pro-rata yield, and risk alerts.',
    },
  },
  {
    key: 'AUTOMATION',
    label: 'Workflow Automation (Future Entitlement)',
    category: 'Advanced Tools',
    description:
      'Future entitlement reservation for scheduled rules and automated escalation triggers.',
    dependsOn: ['NOTIFICATIONS'] as const,
    isFutureModule: true,
    supportsLevels: false,
  },
  {
    key: 'ADDITIONAL_INTEGRATIONS',
    label: 'Additional Integrations',
    category: 'Advanced Tools',
    description:
      'Unlocks platform-owned external channel integrations including WhatsApp dispatch.',
    dependsOn: [] as const,
    isFutureModule: false,
    supportsLevels: false,
  },
] as const;

export type FeatureKey = (typeof FEATURE_ENTITLEMENTS)[number]['key'];

export const ALL_FEATURE_KEYS: readonly FeatureKey[] = FEATURE_ENTITLEMENTS.map(
  (f) => f.key
);

export const FEATURE_DEFINITION_MAP: ReadonlyMap<
  FeatureKey,
  FeatureEntitlementDefinition
> = new Map(
  FEATURE_ENTITLEMENTS.map((f) => [
    f.key,
    f as unknown as FeatureEntitlementDefinition,
  ])
);

const FEATURE_KEY_SET = new Set<string>(ALL_FEATURE_KEYS);
const LEVEL_VALUE_SET = new Set<string>(FEATURE_LEVEL_VALUES);

export type FeatureEntitlementMap = Record<FeatureKey, boolean>;
export type FeatureLevelMap = Partial<Record<FeatureKey, FeatureLevel>>;

export function buildFeatureEntitlementMap(
  overrides: Partial<Record<string, boolean>> = {},
  defaultValue = false
): FeatureEntitlementMap {
  const out = {} as FeatureEntitlementMap;
  for (const key of ALL_FEATURE_KEYS) {
    out[key] =
      typeof overrides[key] === 'boolean' ? overrides[key]! : defaultValue;
  }
  return out;
}

export function normalizeIncomingFeatureMap(
  input: Record<string, unknown> | undefined | null,
  fallback?: Record<string, boolean>
): FeatureEntitlementMap {
  const out = buildFeatureEntitlementMap(fallback ?? {}, false);
  if (!input || typeof input !== 'object') {
    return out;
  }
  for (const [key, val] of Object.entries(input)) {
    const normalizedKey = key.trim().toUpperCase();
    if (FEATURE_KEY_SET.has(normalizedKey) && typeof val === 'boolean') {
      out[normalizedKey as FeatureKey] = val;
    }
  }
  return out;
}

export function normalizeIncomingFeatureLevels(
  input: Record<string, unknown> | undefined | null,
  features: FeatureEntitlementMap,
  fallbackLevels?: Record<string, unknown> | null
): FeatureLevelMap {
  const out: FeatureLevelMap = {};
  for (const def of FEATURE_ENTITLEMENTS) {
    if (!def.supportsLevels) continue;
    if (!features[def.key]) continue;

    const rawInput =
      input && typeof input === 'object' ? input[def.key] : undefined;
    const rawFallback =
      fallbackLevels && typeof fallbackLevels === 'object'
        ? fallbackLevels[def.key]
        : undefined;

    const candidate =
      typeof rawInput === 'string'
        ? rawInput.trim().toUpperCase()
        : typeof rawFallback === 'string'
          ? rawFallback.trim().toUpperCase()
          : (def.defaultLevel ?? 'BASIC');

    out[def.key] = LEVEL_VALUE_SET.has(candidate)
      ? (candidate as FeatureLevel)
      : (def.defaultLevel ?? 'BASIC');
  }
  return out;
}

export interface FeatureDependencyViolation {
  readonly featureKey: FeatureKey;
  readonly featureLabel: string;
  readonly missingParentKeys: readonly FeatureKey[];
  readonly missingParentLabels: readonly string[];
  readonly message: string;
}

export function findFeatureDependencyViolations(
  features: FeatureEntitlementMap,
  explicitLevelsInput?: Record<string, unknown> | null
): FeatureDependencyViolation[] {
  const violations: FeatureDependencyViolation[] = [];

  for (const def of FEATURE_ENTITLEMENTS) {
    if (features[def.key] && def.dependsOn.length > 0) {
      const missingParents = def.dependsOn.filter(
        (parentKey) => !features[parentKey]
      );
      if (missingParents.length > 0) {
        const missingLabels = missingParents.map(
          (pk) => FEATURE_DEFINITION_MAP.get(pk)?.label ?? pk
        );
        violations.push({
          featureKey: def.key,
          featureLabel: def.label,
          missingParentKeys: missingParents,
          missingParentLabels: missingLabels,
          message: `${def.label} requires ${missingLabels.join(' and ')} to be enabled.`,
        });
      }
    }

    if (
      def.supportsLevels &&
      !features[def.key] &&
      explicitLevelsInput &&
      typeof explicitLevelsInput === 'object' &&
      typeof explicitLevelsInput[def.key] === 'string' &&
      explicitLevelsInput[def.key] !== ''
    ) {
      violations.push({
        featureKey: def.key,
        featureLabel: def.label,
        missingParentKeys: [def.key],
        missingParentLabels: [def.label],
        message: `Cannot set capability level for ${def.label} while the feature is disabled.`,
      });
    }
  }

  return violations;
}

export const BASIC_PLAN_DEFAULT_FEATURES: FeatureEntitlementMap =
  buildFeatureEntitlementMap({
    STUDENT_MANAGEMENT: true,
    BUILDING_MANAGEMENT: true,
    ROOMS_AND_BEDS: true,
    ROOM_ALLOCATION: true,
    ADMISSIONS: true,
    HOSTEL_SETTINGS: true,
    ATTENDANCE: true,
    COMPLAINTS_AND_MAINTENANCE: true,
    NOTICES: true,
    LEAVE_REQUESTS: false,
    VISITOR_MANAGEMENT: false,
    FEE_MANAGEMENT: true,
    ACCOMMODATION_PRICING: true,
    INVOICES_AND_PAYMENTS: true,
    FINANCIAL_ADJUSTMENTS: true,
    FINANCIAL_REPORTS: true,
    NOTIFICATIONS: true,
    IN_APP_NOTIFICATIONS: true,
    EMAIL_NOTIFICATIONS: true,
    SMS_NOTIFICATIONS: false,
    WHATSAPP_NOTIFICATIONS: false,
    ADVANCED_ANALYTICS: false,
    AUTOMATION: false,
    ADDITIONAL_INTEGRATIONS: false,
  });

export const BASIC_PLAN_DEFAULT_LEVELS: FeatureLevelMap = {
  FINANCIAL_REPORTS: 'BASIC',
  NOTIFICATIONS: 'BASIC',
};

export const ADVANCED_PLAN_DEFAULT_FEATURES: FeatureEntitlementMap =
  buildFeatureEntitlementMap({
    STUDENT_MANAGEMENT: true,
    BUILDING_MANAGEMENT: true,
    ROOMS_AND_BEDS: true,
    ROOM_ALLOCATION: true,
    ADMISSIONS: true,
    HOSTEL_SETTINGS: true,
    ATTENDANCE: true,
    COMPLAINTS_AND_MAINTENANCE: true,
    NOTICES: true,
    LEAVE_REQUESTS: false,
    VISITOR_MANAGEMENT: false,
    FEE_MANAGEMENT: true,
    ACCOMMODATION_PRICING: true,
    INVOICES_AND_PAYMENTS: true,
    FINANCIAL_ADJUSTMENTS: true,
    FINANCIAL_REPORTS: true,
    NOTIFICATIONS: true,
    IN_APP_NOTIFICATIONS: true,
    EMAIL_NOTIFICATIONS: true,
    SMS_NOTIFICATIONS: false,
    WHATSAPP_NOTIFICATIONS: true,
    ADVANCED_ANALYTICS: true,
    AUTOMATION: false,
    ADDITIONAL_INTEGRATIONS: true,
  });

export const ADVANCED_PLAN_DEFAULT_LEVELS: FeatureLevelMap = {
  FINANCIAL_REPORTS: 'ADVANCED',
  NOTIFICATIONS: 'ADVANCED',
  ADVANCED_ANALYTICS: 'ADVANCED',
};

export type DurationUnit = 'DAYS' | 'MONTHS' | 'YEARS' | 'CUSTOM';
export type PlanLifecycleStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
export type CustomStartPolicy = 'IMMEDIATE' | 'ALLOW_CUSTOM_START';
export type RenewalPolicy = 'MANUAL' | 'AUTO_REMINDER' | 'AUTO_INVOICE';

export interface PlanPolicyConfig {
  readonly customStartPolicy: CustomStartPolicy;
  readonly renewalPolicy: RenewalPolicy;
  readonly upgradeEligible: boolean;
  readonly downgradeEligible: boolean;
  readonly acceptNewSubscriptions: boolean;
  readonly acceptUpgradeRequests: boolean;
}

export const DEFAULT_PLAN_POLICY: PlanPolicyConfig = {
  customStartPolicy: 'IMMEDIATE',
  renewalPolicy: 'AUTO_REMINDER',
  upgradeEligible: true,
  downgradeEligible: true,
  acceptNewSubscriptions: true,
  acceptUpgradeRequests: true,
};

export type SubscriptionStatus =
  | 'TRIALING'
  | 'ACTIVE'
  | 'PAST_DUE'
  | 'GRACE_PERIOD'
  | 'SUSPENDED'
  | 'CANCELLED';
export type SubscriptionRestrictionMode =
  | 'NONE'
  | 'GRACE_LOCK_NEW_CAPACITY'
  | 'RESTRICTED'
  | 'SUSPENDED';
export type SubscriptionRequestType =
  | 'INITIAL'
  | 'UPGRADE'
  | 'DOWNGRADE'
  | 'RENEWAL';
export type SubscriptionRequestStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_VERIFIED'
  | 'ACTIVATED'
  | 'CANCELLED';
export type SubscriptionPaymentStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'FAILED'
  | 'REFUNDED';
export type SubscriptionPaymentVerificationSource =
  | 'RAZORPAY_WEBHOOK'
  | 'SUPER_MASTER_MANUAL';
export type SubscriptionRenewalAction =
  | 'ASSIGNED'
  | 'ACTIVATED'
  | 'RENEWED'
  | 'UPGRADED'
  | 'DOWNGRADED'
  | 'VERSION_MIGRATED'
  | 'EXPIRED'
  | 'GRACE_ENTERED'
  | 'RESTRICTED'
  | 'SUSPENDED'
  | 'RESTORED'
  | 'CANCELLED';

export interface TenantEntitlementSnapshot {
  readonly hostelId: string;
  readonly hasSubscription: boolean;
  readonly subscriptionId: string | null;
  readonly planId: string | null;
  readonly planCode: string | null;
  readonly planName: string | null;
  readonly planVersionId: string | null;
  readonly planVersionNumber: number | null;
  readonly rawStatus: SubscriptionStatus | null;
  readonly effectiveLifecycle:
    | 'ACTIVE'
    | 'GRACE_PERIOD'
    | 'EXPIRED'
    | 'RESTRICTED'
    | 'SUSPENDED'
    | 'NONE';
  readonly restrictionMode: SubscriptionRestrictionMode;
  readonly agreedPricePaise: number;
  readonly currency: string;
  readonly currentPeriodStart: string | null;
  readonly currentPeriodEnd: string | null;
  readonly gracePeriodDays: number;
  readonly graceUntil: string | null;
  readonly daysUntilExpiry: number | null;
  readonly renewalReminderDue: boolean;
  readonly maxBuildings: number;
  readonly maxStudents: number;
  readonly features: FeatureEntitlementMap;
  readonly featureLevels: FeatureLevelMap;
}
