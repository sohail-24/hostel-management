import { getTenantApiPrefix } from './hostel-billing-api';

export type FeatureCategory =
  | 'Hostel Operations'
  | 'Daily Management'
  | 'Finance'
  | 'Communication'
  | 'Advanced Tools';

export type FeatureLevel = 'BASIC' | 'ADVANCED' | 'PREMIUM';

export type DurationUnit = 'DAYS' | 'MONTHS' | 'YEARS' | 'CUSTOM';
export type PlanLifecycleStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
export type CustomStartPolicy = 'IMMEDIATE' | 'ALLOW_CUSTOM_START';
export type RenewalPolicy = 'MANUAL' | 'AUTO_REMINDER' | 'AUTO_INVOICE';

export interface PlanPolicyConfigDto {
  customStartPolicy: CustomStartPolicy;
  renewalPolicy: RenewalPolicy;
  upgradeEligible: boolean;
  downgradeEligible: boolean;
  acceptNewSubscriptions: boolean;
  acceptUpgradeRequests: boolean;
}

export interface FeatureCatalogItemDto {
  key: string;
  label: string;
  category: FeatureCategory;
  description: string;
  dependsOn: readonly string[];
  isFutureModule: boolean;
  supportsLevels: boolean;
  defaultLevel?: FeatureLevel;
  levelDescriptions?: Readonly<Record<FeatureLevel, string>>;
}

export const DEFAULT_FEATURE_CATALOG: readonly FeatureCatalogItemDto[] = [
  {
    key: 'STUDENT_MANAGEMENT',
    label: 'Student Management',
    category: 'Hostel Operations',
    description:
      'Create, onboard, activate, deactivate, and manage resident student accounts and profiles.',
    dependsOn: [],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'BUILDING_MANAGEMENT',
    label: 'Building Management',
    category: 'Hostel Operations',
    description:
      'Register and organize physical hostel blocks and buildings subject to plan capacity.',
    dependsOn: [],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'ROOMS_AND_BEDS',
    label: 'Rooms & Beds',
    category: 'Hostel Operations',
    description:
      'Manage rooms, floor labels, bed inventory, and capacity inside registered buildings.',
    dependsOn: ['BUILDING_MANAGEMENT'],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'ROOM_ALLOCATION',
    label: 'Room Allocation',
    category: 'Hostel Operations',
    description:
      'Assign students to beds, process room/building transfers, and execute pro-rata checkouts.',
    dependsOn: ['ROOMS_AND_BEDS', 'STUDENT_MANAGEMENT'],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'ADMISSIONS',
    label: 'Admissions',
    category: 'Hostel Operations',
    description:
      'Track applicant intake records before activating full resident portal access.',
    dependsOn: ['STUDENT_MANAGEMENT'],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'HOSTEL_SETTINGS',
    label: 'Hostel Settings',
    category: 'Hostel Operations',
    description:
      'Configure hostel-level operational defaults and resident portal preferences.',
    dependsOn: [],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'ATTENDANCE',
    label: 'Attendance',
    category: 'Daily Management',
    description: 'Daily student attendance tracking and absence history logs.',
    dependsOn: ['STUDENT_MANAGEMENT'],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'COMPLAINTS_AND_MAINTENANCE',
    label: 'Complaints & Maintenance',
    category: 'Daily Management',
    description:
      'Resident issue tickets, maintenance workflows, and resolution tracking.',
    dependsOn: ['STUDENT_MANAGEMENT'],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'NOTICES',
    label: 'Notices',
    category: 'Daily Management',
    description: 'Publish operational notices and circulars to hostel residents.',
    dependsOn: [],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'LEAVE_REQUESTS',
    label: 'Leave Requests (Future Entitlement)',
    category: 'Daily Management',
    description:
      'Future entitlement reservation for overnight gate-pass and student leave workflows (module not yet enabled in UI).',
    dependsOn: ['STUDENT_MANAGEMENT'],
    isFutureModule: true,
    supportsLevels: false,
  },
  {
    key: 'VISITOR_MANAGEMENT',
    label: 'Visitor Management (Future Entitlement)',
    category: 'Daily Management',
    description:
      'Future entitlement reservation for front-desk visitor sign-in tracking (module not yet enabled in UI).',
    dependsOn: ['BUILDING_MANAGEMENT'],
    isFutureModule: true,
    supportsLevels: false,
  },
  {
    key: 'FEE_MANAGEMENT',
    label: 'Fee Management & Pro-Rata',
    category: 'Finance',
    description:
      'Create recurring fee plans, student overrides, and automated pro-rata fee calculations.',
    dependsOn: [],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'ACCOMMODATION_PRICING',
    label: 'Accommodation Pricing Rules',
    category: 'Finance',
    description:
      'Configure effective-dated pricing by hostel, building, room type, room, or bed.',
    dependsOn: ['FEE_MANAGEMENT', 'ROOMS_AND_BEDS'],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'INVOICES_AND_PAYMENTS',
    label: 'Invoices & Student Payments',
    category: 'Finance',
    description:
      'Generate cycle invoices, accept online Razorpay/offline collections, and issue refunds.',
    dependsOn: ['FEE_MANAGEMENT'],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'FINANCIAL_ADJUSTMENTS',
    label: 'Financial Adjustments',
    category: 'Finance',
    description:
      'Apply audited discounts, late charges, credits, and transfer/checkout adjustments.',
    dependsOn: ['INVOICES_AND_PAYMENTS'],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'FINANCIAL_REPORTS',
    label: 'Financial Reports',
    category: 'Finance',
    description:
      'Cycle collections, overdue aging, adjustment summaries, and ledger audit trails.',
    dependsOn: ['FEE_MANAGEMENT'],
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
  {
    key: 'NOTIFICATIONS',
    label: 'Notifications Engine',
    category: 'Communication',
    description:
      'Customizable due reminders, payment alerts, delivery logs, and reminder sweeps.',
    dependsOn: [],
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
    dependsOn: ['NOTIFICATIONS'],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'EMAIL_NOTIFICATIONS',
    label: 'Email Notifications',
    category: 'Communication',
    description:
      'Deliver transactional fee and invoice notices using platform-managed Resend email integration.',
    dependsOn: ['NOTIFICATIONS'],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'SMS_NOTIFICATIONS',
    label: 'SMS Notifications (Future Entitlement)',
    category: 'Communication',
    description:
      'Future entitlement reservation for SMS alerts (carrier provider integration not yet active).',
    dependsOn: ['NOTIFICATIONS'],
    isFutureModule: true,
    supportsLevels: false,
  },
  {
    key: 'WHATSAPP_NOTIFICATIONS',
    label: 'WhatsApp Notifications',
    category: 'Communication',
    description:
      'Send WhatsApp due alerts using platform-configured WhatsApp Business credentials.',
    dependsOn: ['NOTIFICATIONS', 'ADDITIONAL_INTEGRATIONS'],
    isFutureModule: false,
    supportsLevels: false,
  },
  {
    key: 'ADVANCED_ANALYTICS',
    label: 'Analytics',
    category: 'Advanced Tools',
    description:
      'Occupancy velocity, revenue collection trends, and cross-building utilization insights.',
    dependsOn: ['FINANCIAL_REPORTS'],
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
    dependsOn: ['NOTIFICATIONS'],
    isFutureModule: true,
    supportsLevels: false,
  },
  {
    key: 'ADDITIONAL_INTEGRATIONS',
    label: 'Additional Integrations',
    category: 'Advanced Tools',
    description:
      'Unlocks platform-owned external channel integrations including WhatsApp dispatch.',
    dependsOn: [],
    isFutureModule: false,
    supportsLevels: false,
  },
] as const;

export const FEATURE_CATALOG = DEFAULT_FEATURE_CATALOG;

export const FEATURE_CATEGORY_ORDER: readonly FeatureCategory[] = [
  'Hostel Operations',
  'Daily Management',
  'Finance',
  'Communication',
  'Advanced Tools',
];

export function resolveMissingParents(
  feature: FeatureCatalogItemDto,
  features: Record<string, boolean>,
  catalog: readonly FeatureCatalogItemDto[] = DEFAULT_FEATURE_CATALOG
): FeatureCatalogItemDto[] {
  return feature.dependsOn
    .filter((parentKey) => !features[parentKey])
    .map(
      (parentKey) =>
        catalog.find((item) => item.key === parentKey) ?? {
          key: parentKey,
          label: parentKey,
          category: 'Hostel Operations',
          description: '',
          dependsOn: [],
          isFutureModule: false,
          supportsLevels: false,
        }
    );
}

/**
 * Recursively turns off any dependent child features when a parent is disabled,
 * and ensures disabled hybrid features carry no active level override.
 */
export function cascadeDisableDependentFeatures(
  features: Record<string, boolean>,
  levels: Record<string, FeatureLevel>,
  catalog: readonly FeatureCatalogItemDto[] = DEFAULT_FEATURE_CATALOG
): {
  features: Record<string, boolean>;
  levels: Record<string, FeatureLevel>;
  autoDisabledLabels: string[];
} {
  const nextFeatures = { ...features };
  const nextLevels = { ...levels };
  const autoDisabledLabels: string[] = [];

  let changed = true;
  while (changed) {
    changed = false;
    for (const def of catalog) {
      if (
        nextFeatures[def.key] &&
        def.dependsOn.some((parentKey) => !nextFeatures[parentKey])
      ) {
        nextFeatures[def.key] = false;
        autoDisabledLabels.push(def.label);
        changed = true;
      }
    }
  }

  for (const def of catalog) {
    if (!nextFeatures[def.key]) {
      delete nextLevels[def.key];
    } else if (def.supportsLevels && !nextLevels[def.key]) {
      nextLevels[def.key] = def.defaultLevel ?? 'BASIC';
    }
  }

  return {
    features: nextFeatures,
    levels: nextLevels,
    autoDisabledLabels,
  };
}

export interface SubscriptionPlanVersionDto {
  id: string;
  planId: string;
  versionNumber: number;
  name: string;
  subtitle: string | null;
  description: string | null;
  recommendedLabel: string | null;
  pricePaise: number;
  currency: string;
  durationValue: number;
  durationUnit: DurationUnit;
  maxBuildings: number;
  maxStudents: number;
  gracePeriodDays: number;
  featureEntitlementsJson: Record<string, boolean>;
  featureLevelsJson: Record<string, FeatureLevel>;
  policyConfigJson: Partial<PlanPolicyConfigDto> | null;
  createdByPlatformUserId: string | null;
  createdAt: string;
}

export interface SubscriptionPlanDto {
  id: string;
  code: string;
  name: string;
  subtitle: string | null;
  description: string | null;
  recommendedLabel: string | null;
  isRecommended: boolean;
  pricePaise: number;
  currency: string;
  durationValue: number;
  durationUnit: DurationUnit;
  maxBuildings: number;
  maxStudents: number | null;
  defaultGracePeriodDays: number;
  customStartPolicy: CustomStartPolicy;
  renewalPolicy: RenewalPolicy;
  upgradeEligible: boolean;
  downgradeEligible: boolean;
  acceptNewSubscriptions: boolean;
  acceptUpgradeRequests: boolean;
  displayOrder: number;
  lifecycleStatus: PlanLifecycleStatus;
  currentVersionNumber: number;
  isActive: boolean;
  createdByPlatformUserId: string | null;
  createdAt: string;
  updatedAt: string;
  versions: SubscriptionPlanVersionDto[];
}

export interface HostelSubscriptionDto {
  id: string;
  hostelId: string;
  hostelSlug?: string;
  hostelName?: string;
  planId: string;
  planCode?: string;
  planName?: string;
  planVersionId: string | null;
  planVersionNumber: number;
  status: string;
  restrictionMode: string;
  agreedPricePaise: number;
  currency: string;
  customDurationValue: number | null;
  customDurationUnit: DurationUnit | null;
  gracePeriodDays: number;
  maxBuildingsSnapshot: number;
  maxStudentsSnapshot: number;
  featureEntitlementsSnapshot: Record<string, boolean> | null;
  featureLevelsSnapshot: Record<string, FeatureLevel> | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  graceUntil: string | null;
  renewalCount: number;
  notes: string | null;
  usage?: {
    buildingsCount: number;
    activeStudentAccountsCount: number;
    checkedOutWithActiveAccountCount: number;
    pendingApplicantAccountsCount: number;
  } | null;
}

export interface SubscriptionRequestDto {
  id: string;
  hostelId: string;
  hostelSlug?: string;
  hostelName?: string;
  requestedPlanId: string;
  requestedPlanCode: string;
  requestedPlanName: string;
  requestedVersionNumber: number;
  requestedByEmail: string;
  requestType: 'INITIAL' | 'UPGRADE' | 'DOWNGRADE' | 'RENEWAL';
  status:
    | 'PENDING'
    | 'APPROVED'
    | 'REJECTED'
    | 'PAYMENT_PENDING'
    | 'PAYMENT_VERIFIED'
    | 'ACTIVATED'
    | 'CANCELLED';
  proposedPricePaise: number;
  confirmedPricePaise: number | null;
  currency: string;
  durationValue: number;
  durationUnit: DurationUnit;
  customStartDate: string | null;
  customEndDate: string | null;
  requestNotes: string | null;
  reviewNotes: string | null;
  rejectionReason: string | null;
  paymentVerifiedAt: string | null;
  activatedAt: string | null;
  createdAt: string;
}

export interface SubscriptionPaymentDto {
  id: string;
  hostelId: string;
  hostelSlug?: string;
  hostelName?: string;
  subscriptionId: string | null;
  requestId: string | null;
  paymentReference: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  amountPaise: number;
  currency: string;
  status: 'PENDING' | 'VERIFIED' | 'FAILED' | 'REFUNDED';
  verificationSource: 'RAZORPAY_WEBHOOK' | 'SUPER_MASTER_MANUAL' | null;
  verifiedByReason: string | null;
  paidAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

export interface SubscriptionRenewalDto {
  id: string;
  hostelId: string;
  hostelSlug?: string;
  hostelName?: string;
  planCode: string;
  planVersionNumber: number;
  actionType: string;
  agreedPricePaise: number;
  currency: string;
  periodStart: string;
  periodEnd: string;
  maxBuildingsSnapshot: number;
  maxStudentsSnapshot: number;
  reason: string | null;
  createdAt: string;
}

export interface SubscriptionAuditDto {
  id: string;
  hostelId: string | null;
  actorType: string;
  action: string;
  reason: string | null;
  createdAt: string;
}

export interface SuperMasterSubscriptionDashboardDto {
  metrics: {
    totalActiveSubscriptions: number;
    availablePlansCount: number;
    totalPlansCount: number;
    basicSubscribers: number;
    advancedSubscribers: number;
    otherPlanSubscribers: number;
    pendingUpgradeRequests: number;
    paymentsAwaitingVerification: number;
    expiringSubscriptionsCount: number;
    expiredOrGraceCount: number;
    suspendedSubscriptionsCount: number;
  };
  featureCatalog?: readonly FeatureCatalogItemDto[];
  hostels: Array<{
    hostelId: string;
    hostelSlug: string;
    hostelName: string;
    status: string;
  }>;
  plans: SubscriptionPlanDto[];
  subscriptions: HostelSubscriptionDto[];
  requests: SubscriptionRequestDto[];
  payments: SubscriptionPaymentDto[];
  renewals: SubscriptionRenewalDto[];
  auditLogs: SubscriptionAuditDto[];
}

export interface TenantEntitlementSnapshotDto {
  hostelId: string;
  hasSubscription: boolean;
  subscriptionId: string | null;
  planId: string | null;
  planCode: string | null;
  planName: string | null;
  planVersionId: string | null;
  planVersionNumber: number | null;
  rawStatus: string | null;
  effectiveLifecycle:
    | 'ACTIVE'
    | 'GRACE_PERIOD'
    | 'EXPIRED'
    | 'RESTRICTED'
    | 'SUSPENDED'
    | 'NONE';
  restrictionMode: string;
  agreedPricePaise: number;
  currency: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  gracePeriodDays: number;
  graceUntil: string | null;
  daysUntilExpiry: number | null;
  renewalReminderDue: boolean;
  maxBuildings: number;
  maxStudents: number;
  features: Record<string, boolean>;
  featureLevels: Record<string, FeatureLevel>;
}

export interface TenantSubscriptionOverviewDto {
  subscription: TenantEntitlementSnapshotDto | null;
  usage: {
    buildingsCount: number;
    activeStudentAccountsCount: number;
    checkedOutWithActiveAccountCount: number;
    pendingApplicantAccountsCount: number;
  };
  availablePlans: Array<{
    id: string;
    code: string;
    name: string;
    subtitle: string | null;
    description: string | null;
    recommendedLabel: string | null;
    isRecommended: boolean;
    pricePaise: number;
    currency: string;
    durationValue: number;
    durationUnit: DurationUnit;
    maxBuildings: number;
    maxStudents: number;
    defaultGracePeriodDays: number;
    upgradeEligible: boolean;
    downgradeEligible: boolean;
    acceptNewSubscriptions: boolean;
    acceptUpgradeRequests: boolean;
    currentVersionNumber: number;
    features: Record<string, boolean>;
    featureLevels: Record<string, FeatureLevel>;
  }>;
  featureCatalog?: readonly FeatureCatalogItemDto[];
  requests: SubscriptionRequestDto[];
  renewals: SubscriptionRenewalDto[];
  integrationStatus: {
    razorpay?: {
      configured: boolean;
      status: string;
      activeMode: string;
      testKeyIdMasked?: string | null;
      liveKeyIdMasked?: string | null;
    };
    resend?: {
      configured: boolean;
      status: string;
      senderEmail?: string | null;
    };
    whatsapp?: { configured: boolean; status: string };
  } | null;
}

export interface CreatePlanPayload {
  code: string;
  name: string;
  subtitle?: string | null;
  description?: string | null;
  recommendedLabel?: string | null;
  isRecommended?: boolean;
  durationValue: number;
  durationUnit: DurationUnit;
  pricePaise: number;
  currency?: string;
  maxBuildings: number;
  maxStudents: number;
  defaultGracePeriodDays: number;
  displayOrder?: number;
  policy?: Partial<PlanPolicyConfigDto>;
  features: Record<string, boolean>;
  featureLevels: Record<string, FeatureLevel>;
}

export interface UpdatePlanVersionPayload {
  name?: string;
  subtitle?: string | null;
  description?: string | null;
  recommendedLabel?: string | null;
  isRecommended?: boolean;
  durationValue?: number;
  durationUnit?: DurationUnit;
  pricePaise?: number;
  currency?: string;
  maxBuildings?: number;
  maxStudents?: number;
  defaultGracePeriodDays?: number;
  displayOrder?: number;
  policy?: Partial<PlanPolicyConfigDto>;
  features?: Record<string, boolean>;
  featureLevels?: Record<string, FeatureLevel>;
  reason?: string;
}

async function subRequestJson<T>(
  url: string,
  options: { method?: string; csrfToken?: string; body?: unknown } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.csrfToken) {
    headers['X-CSRF-Token'] = options.csrfToken;
  }

  const res = await fetch(url, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await res.json().catch(() => null)) as {
    error?: { message?: string };
  } | null;
  if (!res.ok) {
    throw new Error(
      payload?.error?.message ?? `Subscription request failed (${res.status}).`
    );
  }
  return payload as T;
}

export function createSuperMasterSubscriptionApi(csrfToken: string) {
  const base = '/api/platform/subscriptions';
  return {
    getOverview: () =>
      subRequestJson<SuperMasterSubscriptionDashboardDto>(`${base}/overview`),

    getPlanDetails: (planId: string) =>
      subRequestJson<{ plan: SubscriptionPlanDto; assignedHostelsCount: number }>(
        `${base}/plans/${planId}`
      ),

    createPlan: (body: CreatePlanPayload) =>
      subRequestJson<{ plan: SubscriptionPlanDto }>(`${base}/plans`, {
        method: 'POST',
        csrfToken,
        body,
      }),

    updatePlanVersion: (planId: string, body: UpdatePlanVersionPayload) =>
      subRequestJson<{ plan: SubscriptionPlanDto }>(`${base}/plans/${planId}`, {
        method: 'PUT',
        csrfToken,
        body,
      }),

    setPlanLifecycle: (
      planId: string,
      lifecycleStatus: PlanLifecycleStatus,
      reason?: string
    ) =>
      subRequestJson<{ plan: SubscriptionPlanDto }>(
        `${base}/plans/${planId}/lifecycle`,
        { method: 'POST', csrfToken, body: { lifecycleStatus, reason } }
      ),

    assignSubscription: (body: {
      hostelId: string;
      planId: string;
      durationValue?: number;
      durationUnit?: DurationUnit;
      customStartDate?: string | null;
      customEndDate?: string | null;
      agreedPricePaise?: number;
      gracePeriodDays?: number;
      paymentReference?: string;
      verificationReason?: string;
      actionType?:
        | 'ASSIGNED'
        | 'UPGRADED'
        | 'DOWNGRADED'
        | 'RENEWED'
        | 'VERSION_MIGRATED';
      notes?: string;
    }) =>
      subRequestJson<{ subscription: HostelSubscriptionDto }>(`${base}/assign`, {
        method: 'POST',
        csrfToken,
        body,
      }),

    suspendSubscription: (subscriptionId: string, reason: string) =>
      subRequestJson<{ subscription: HostelSubscriptionDto }>(
        `${base}/${subscriptionId}/suspend`,
        { method: 'POST', csrfToken, body: { reason } }
      ),

    restoreSubscription: (subscriptionId: string, reason: string) =>
      subRequestJson<{ subscription: HostelSubscriptionDto }>(
        `${base}/${subscriptionId}/restore`,
        { method: 'POST', csrfToken, body: { reason } }
      ),

    reviewRequest: (
      requestId: string,
      body: {
        decision: 'APPROVE' | 'REJECT';
        confirmedPricePaise?: number;
        durationValue?: number;
        durationUnit?: DurationUnit;
        reviewNotes?: string;
        rejectionReason?: string;
      }
    ) =>
      subRequestJson<{ request: SubscriptionRequestDto }>(
        `${base}/requests/${requestId}/review`,
        { method: 'POST', csrfToken, body }
      ),

    createPaymentOrder: (requestId: string) =>
      subRequestJson<{ payment: SubscriptionPaymentDto }>(
        `${base}/requests/${requestId}/payment-order`,
        { method: 'POST', csrfToken, body: {} }
      ),

    verifyManualPayment: (
      requestId: string,
      body: { paymentReference: string; reason: string; amountPaise?: number }
    ) =>
      subRequestJson<{
        request: SubscriptionRequestDto;
        payment: SubscriptionPaymentDto;
      }>(`${base}/requests/${requestId}/verify-manual-payment`, {
        method: 'POST',
        csrfToken,
        body,
      }),

    activateRequest: (requestId: string, notes?: string) =>
      subRequestJson<{
        request: SubscriptionRequestDto;
        subscription: HostelSubscriptionDto;
      }>(`${base}/requests/${requestId}/activate`, {
        method: 'POST',
        csrfToken,
        body: { notes },
      }),
  };
}

export function createHostelAdminSubscriptionApi(
  hostelSlug?: string,
  csrfToken?: string
) {
  const prefix = getTenantApiPrefix(hostelSlug);
  return {
    getOverview: () =>
      subRequestJson<TenantSubscriptionOverviewDto>(
        `${prefix}/admin/subscription`
      ),

    submitUpgradeRequest: (body: {
      requestedPlanId: string;
      durationValue?: number;
      durationUnit?: DurationUnit;
      requestNotes?: string;
    }) =>
      subRequestJson<{ request: SubscriptionRequestDto }>(
        `${prefix}/admin/subscription/requests`,
        { method: 'POST', csrfToken, body }
      ),

    cancelUpgradeRequest: (requestId: string) =>
      subRequestJson<{ request: SubscriptionRequestDto }>(
        `${prefix}/admin/subscription/requests/${requestId}/cancel`,
        { method: 'POST', csrfToken, body: {} }
      ),
  };
}
