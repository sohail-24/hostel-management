import { relations } from 'drizzle-orm';
import {
  databaseConfigurations,
  databaseHealthChecks,
  hostelDomains,
  hostels,
  hostelSubscriptions,
  integrationConfigurations,
  platformAuditLogs,
  platformSessions,
  platformUsers,
  subscriptionAuditLogs,
  subscriptionPayments,
  subscriptionPlanEntitlements,
  subscriptionPlans,
  subscriptionPlanVersions,
  subscriptionRenewals,
  subscriptionRequests,
} from './schema';

export const platformUsersRelations = relations(platformUsers, ({ many }) => ({
  createdHostels: many(hostels),
  auditLogs: many(platformAuditLogs),
  sessions: many(platformSessions),
}));

export const platformSessionsRelations = relations(
  platformSessions,
  ({ one }) => ({
    platformUser: one(platformUsers, {
      fields: [platformSessions.platformUserId],
      references: [platformUsers.id],
    }),
  })
);

export const hostelsRelations = relations(hostels, ({ one, many }) => ({
  createdBy: one(platformUsers, {
    fields: [hostels.createdByPlatformUserId],
    references: [platformUsers.id],
  }),
  domains: many(hostelDomains),
  databaseConfiguration: one(databaseConfigurations, {
    fields: [hostels.id],
    references: [databaseConfigurations.hostelId],
  }),
  integrationConfigurations: many(integrationConfigurations),
  subscriptions: many(hostelSubscriptions),
  subscriptionRequests: many(subscriptionRequests),
  subscriptionPayments: many(subscriptionPayments),
  subscriptionRenewals: many(subscriptionRenewals),
  subscriptionAuditLogs: many(subscriptionAuditLogs),
  auditLogs: many(platformAuditLogs),
  healthChecks: many(databaseHealthChecks),
}));

export const hostelDomainsRelations = relations(hostelDomains, ({ one }) => ({
  hostel: one(hostels, {
    fields: [hostelDomains.hostelId],
    references: [hostels.id],
  }),
}));

export const databaseConfigurationsRelations = relations(
  databaseConfigurations,
  ({ one, many }) => ({
    hostel: one(hostels, {
      fields: [databaseConfigurations.hostelId],
      references: [hostels.id],
    }),
    healthChecks: many(databaseHealthChecks),
  })
);

export const databaseHealthChecksRelations = relations(
  databaseHealthChecks,
  ({ one }) => ({
    hostel: one(hostels, {
      fields: [databaseHealthChecks.hostelId],
      references: [hostels.id],
    }),
    databaseConfiguration: one(databaseConfigurations, {
      fields: [databaseHealthChecks.databaseConfigId],
      references: [databaseConfigurations.id],
    }),
    checkedBy: one(platformUsers, {
      fields: [databaseHealthChecks.checkedByPlatformUserId],
      references: [platformUsers.id],
    }),
  })
);

export const integrationConfigurationsRelations = relations(
  integrationConfigurations,
  ({ one }) => ({
    hostel: one(hostels, {
      fields: [integrationConfigurations.hostelId],
      references: [hostels.id],
    }),
  })
);

export const subscriptionPlansRelations = relations(
  subscriptionPlans,
  ({ many }) => ({
    versions: many(subscriptionPlanVersions),
    subscriptions: many(hostelSubscriptions),
  })
);

export const subscriptionPlanVersionsRelations = relations(
  subscriptionPlanVersions,
  ({ one, many }) => ({
    plan: one(subscriptionPlans, {
      fields: [subscriptionPlanVersions.planId],
      references: [subscriptionPlans.id],
    }),
    entitlements: many(subscriptionPlanEntitlements),
    subscriptions: many(hostelSubscriptions),
  })
);

export const subscriptionPlanEntitlementsRelations = relations(
  subscriptionPlanEntitlements,
  ({ one }) => ({
    planVersion: one(subscriptionPlanVersions, {
      fields: [subscriptionPlanEntitlements.planVersionId],
      references: [subscriptionPlanVersions.id],
    }),
  })
);

export const hostelSubscriptionsRelations = relations(
  hostelSubscriptions,
  ({ one, many }) => ({
    hostel: one(hostels, {
      fields: [hostelSubscriptions.hostelId],
      references: [hostels.id],
    }),
    plan: one(subscriptionPlans, {
      fields: [hostelSubscriptions.planId],
      references: [subscriptionPlans.id],
    }),
    planVersion: one(subscriptionPlanVersions, {
      fields: [hostelSubscriptions.planVersionId],
      references: [subscriptionPlanVersions.id],
    }),
    requests: many(subscriptionRequests),
    payments: many(subscriptionPayments),
    renewals: many(subscriptionRenewals),
  })
);

export const subscriptionRequestsRelations = relations(
  subscriptionRequests,
  ({ one, many }) => ({
    hostel: one(hostels, {
      fields: [subscriptionRequests.hostelId],
      references: [hostels.id],
    }),
    currentSubscription: one(hostelSubscriptions, {
      fields: [subscriptionRequests.currentSubscriptionId],
      references: [hostelSubscriptions.id],
    }),
    requestedPlan: one(subscriptionPlans, {
      fields: [subscriptionRequests.requestedPlanId],
      references: [subscriptionPlans.id],
    }),
    requestedPlanVersion: one(subscriptionPlanVersions, {
      fields: [subscriptionRequests.requestedPlanVersionId],
      references: [subscriptionPlanVersions.id],
    }),
    payments: many(subscriptionPayments),
  })
);

export const subscriptionPaymentsRelations = relations(
  subscriptionPayments,
  ({ one }) => ({
    hostel: one(hostels, {
      fields: [subscriptionPayments.hostelId],
      references: [hostels.id],
    }),
    subscription: one(hostelSubscriptions, {
      fields: [subscriptionPayments.subscriptionId],
      references: [hostelSubscriptions.id],
    }),
    request: one(subscriptionRequests, {
      fields: [subscriptionPayments.requestId],
      references: [subscriptionRequests.id],
    }),
  })
);

export const subscriptionRenewalsRelations = relations(
  subscriptionRenewals,
  ({ one }) => ({
    hostel: one(hostels, {
      fields: [subscriptionRenewals.hostelId],
      references: [hostels.id],
    }),
    subscription: one(hostelSubscriptions, {
      fields: [subscriptionRenewals.subscriptionId],
      references: [hostelSubscriptions.id],
    }),
    plan: one(subscriptionPlans, {
      fields: [subscriptionRenewals.planId],
      references: [subscriptionPlans.id],
    }),
    planVersion: one(subscriptionPlanVersions, {
      fields: [subscriptionRenewals.planVersionId],
      references: [subscriptionPlanVersions.id],
    }),
  })
);

export const platformAuditLogsRelations = relations(
  platformAuditLogs,
  ({ one }) => ({
    actor: one(platformUsers, {
      fields: [platformAuditLogs.actorPlatformUserId],
      references: [platformUsers.id],
    }),
    hostel: one(hostels, {
      fields: [platformAuditLogs.hostelId],
      references: [hostels.id],
    }),
  })
);
