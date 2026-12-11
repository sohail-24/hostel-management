import { relations } from 'drizzle-orm';
import {
  accommodationPricingRules,
  admissionQrTokens,
  applicationCorrectionRequests,
  applicationDocuments,
  applicationHistory,
  attendanceRecords,
  bedReservations,
  beds,
  billingAdjustments,
  buildings,
  complaints,
  feePlans,
  feeStructures,
  hostelAdminNotifications,
  hostelSessions,
  hostelUsers,
  invoiceLineItems,
  notices,
  paymentAttempts,
  paymentRefunds,
  proRataCalculations,
  rooms,
  studentAdmissions,
  studentApplications,
  studentBedAllocations,
  studentFeeAssignments,
  studentFeeOverrides,
  studentFeeRecords,
  studentInvitations,
  studentPayments,
  studentProfiles,
} from './schema';

export const hostelUsersRelations = relations(hostelUsers, ({ one, many }) => ({
  studentProfile: one(studentProfiles, {
    fields: [hostelUsers.id],
    references: [studentProfiles.userId],
  }),
  sessions: many(hostelSessions),
  reviewedAdmissions: many(studentAdmissions),
  markedAttendances: many(attendanceRecords),
  recordedPayments: many(studentPayments),
  assignedComplaints: many(complaints),
  publishedNotices: many(notices),
}));

export const hostelSessionsRelations = relations(
  hostelSessions,
  ({ one }) => ({
    hostelUser: one(hostelUsers, {
      fields: [hostelSessions.hostelUserId],
      references: [hostelUsers.id],
    }),
  })
);

export const studentProfilesRelations = relations(
  studentProfiles,
  ({ one, many }) => ({
    user: one(hostelUsers, {
      fields: [studentProfiles.userId],
      references: [hostelUsers.id],
    }),
    assignedBed: one(beds, {
      fields: [studentProfiles.id],
      references: [beds.assignedStudentId],
    }),
    admissions: many(studentAdmissions),
    attendanceRecords: many(attendanceRecords),
    feeRecords: many(studentFeeRecords),
    payments: many(studentPayments),
    complaints: many(complaints),
  })
);

export const roomsRelations = relations(rooms, ({ many }) => ({
  beds: many(beds),
  complaints: many(complaints),
}));

export const bedsRelations = relations(beds, ({ one, many }) => ({
  room: one(rooms, {
    fields: [beds.roomId],
    references: [rooms.id],
  }),
  assignedStudent: one(studentProfiles, {
    fields: [beds.assignedStudentId],
    references: [studentProfiles.id],
  }),
  admissions: many(studentAdmissions),
}));

export const studentAdmissionsRelations = relations(
  studentAdmissions,
  ({ one }) => ({
    student: one(studentProfiles, {
      fields: [studentAdmissions.studentId],
      references: [studentProfiles.id],
    }),
    assignedBed: one(beds, {
      fields: [studentAdmissions.assignedBedId],
      references: [beds.id],
    }),
    reviewedBy: one(hostelUsers, {
      fields: [studentAdmissions.reviewedByUserId],
      references: [hostelUsers.id],
    }),
  })
);

export const attendanceRecordsRelations = relations(
  attendanceRecords,
  ({ one }) => ({
    student: one(studentProfiles, {
      fields: [attendanceRecords.studentId],
      references: [studentProfiles.id],
    }),
    markedBy: one(hostelUsers, {
      fields: [attendanceRecords.markedByUserId],
      references: [hostelUsers.id],
    }),
  })
);

export const feeStructuresRelations = relations(
  feeStructures,
  ({ many }) => ({
    studentFeeRecords: many(studentFeeRecords),
  })
);

export const studentFeeRecordsRelations = relations(
  studentFeeRecords,
  ({ one, many }) => ({
    student: one(studentProfiles, {
      fields: [studentFeeRecords.studentId],
      references: [studentProfiles.id],
    }),
    feeStructure: one(feeStructures, {
      fields: [studentFeeRecords.feeStructureId],
      references: [feeStructures.id],
    }),
    payments: many(studentPayments),
  })
);

export const studentPaymentsRelations = relations(
  studentPayments,
  ({ one }) => ({
    feeRecord: one(studentFeeRecords, {
      fields: [studentPayments.feeRecordId],
      references: [studentFeeRecords.id],
    }),
    student: one(studentProfiles, {
      fields: [studentPayments.studentId],
      references: [studentProfiles.id],
    }),
    recordedBy: one(hostelUsers, {
      fields: [studentPayments.recordedByUserId],
      references: [hostelUsers.id],
    }),
  })
);

export const complaintsRelations = relations(complaints, ({ one }) => ({
  student: one(studentProfiles, {
    fields: [complaints.studentId],
    references: [studentProfiles.id],
  }),
  room: one(rooms, {
    fields: [complaints.roomId],
    references: [rooms.id],
  }),
  assignedTo: one(hostelUsers, {
    fields: [complaints.assignedToUserId],
    references: [hostelUsers.id],
  }),
}));

export const noticesRelations = relations(notices, ({ one }) => ({
  publishedBy: one(hostelUsers, {
    fields: [notices.publishedByUserId],
    references: [hostelUsers.id],
  }),
}));

export const buildingsRelations = relations(buildings, ({ many }) => ({
  rooms: many(rooms),
  pricingRules: many(accommodationPricingRules),
  allocations: many(studentBedAllocations),
}));

export const feePlansRelations = relations(feePlans, ({ many }) => ({
  pricingRules: many(accommodationPricingRules),
  assignments: many(studentFeeAssignments),
  feeRecords: many(studentFeeRecords),
}));

export const accommodationPricingRulesRelations = relations(
  accommodationPricingRules,
  ({ one }) => ({
    feePlan: one(feePlans, {
      fields: [accommodationPricingRules.feePlanId],
      references: [feePlans.id],
    }),
    building: one(buildings, {
      fields: [accommodationPricingRules.buildingId],
      references: [buildings.id],
    }),
    room: one(rooms, {
      fields: [accommodationPricingRules.roomId],
      references: [rooms.id],
    }),
    bed: one(beds, {
      fields: [accommodationPricingRules.bedId],
      references: [beds.id],
    }),
  })
);

export const studentBedAllocationsRelations = relations(
  studentBedAllocations,
  ({ one }) => ({
    student: one(studentProfiles, {
      fields: [studentBedAllocations.studentId],
      references: [studentProfiles.id],
    }),
    building: one(buildings, {
      fields: [studentBedAllocations.buildingId],
      references: [buildings.id],
    }),
    room: one(rooms, {
      fields: [studentBedAllocations.roomId],
      references: [rooms.id],
    }),
    bed: one(beds, {
      fields: [studentBedAllocations.bedId],
      references: [beds.id],
    }),
  })
);

export const studentFeeAssignmentsRelations = relations(
  studentFeeAssignments,
  ({ one, many }) => ({
    student: one(studentProfiles, {
      fields: [studentFeeAssignments.studentId],
      references: [studentProfiles.id],
    }),
    feePlan: one(feePlans, {
      fields: [studentFeeAssignments.feePlanId],
      references: [feePlans.id],
    }),
    overrides: many(studentFeeOverrides),
  })
);

export const studentFeeOverridesRelations = relations(
  studentFeeOverrides,
  ({ one }) => ({
    student: one(studentProfiles, {
      fields: [studentFeeOverrides.studentId],
      references: [studentProfiles.id],
    }),
    assignment: one(studentFeeAssignments, {
      fields: [studentFeeOverrides.assignmentId],
      references: [studentFeeAssignments.id],
    }),
  })
);

export const invoiceLineItemsRelations = relations(
  invoiceLineItems,
  ({ one }) => ({
    feeRecord: one(studentFeeRecords, {
      fields: [invoiceLineItems.feeRecordId],
      references: [studentFeeRecords.id],
    }),
  })
);

export const proRataCalculationsRelations = relations(
  proRataCalculations,
  ({ one }) => ({
    student: one(studentProfiles, {
      fields: [proRataCalculations.studentId],
      references: [studentProfiles.id],
    }),
    allocation: one(studentBedAllocations, {
      fields: [proRataCalculations.allocationId],
      references: [studentBedAllocations.id],
    }),
    feeRecord: one(studentFeeRecords, {
      fields: [proRataCalculations.feeRecordId],
      references: [studentFeeRecords.id],
    }),
  })
);

export const billingAdjustmentsRelations = relations(
  billingAdjustments,
  ({ one }) => ({
    student: one(studentProfiles, {
      fields: [billingAdjustments.studentId],
      references: [studentProfiles.id],
    }),
    feeRecord: one(studentFeeRecords, {
      fields: [billingAdjustments.feeRecordId],
      references: [studentFeeRecords.id],
    }),
    proRataCalculation: one(proRataCalculations, {
      fields: [billingAdjustments.proRataCalculationId],
      references: [proRataCalculations.id],
    }),
  })
);

export const paymentAttemptsRelations = relations(
  paymentAttempts,
  ({ one }) => ({
    feeRecord: one(studentFeeRecords, {
      fields: [paymentAttempts.feeRecordId],
      references: [studentFeeRecords.id],
    }),
    student: one(studentProfiles, {
      fields: [paymentAttempts.studentId],
      references: [studentProfiles.id],
    }),
  })
);

export const paymentRefundsRelations = relations(
  paymentRefunds,
  ({ one }) => ({
    payment: one(studentPayments, {
      fields: [paymentRefunds.paymentId],
      references: [studentPayments.id],
    }),
    feeRecord: one(studentFeeRecords, {
      fields: [paymentRefunds.feeRecordId],
      references: [studentFeeRecords.id],
    }),
    student: one(studentProfiles, {
      fields: [paymentRefunds.studentId],
      references: [studentProfiles.id],
    }),
  })
);

export const admissionQrTokensRelations = relations(
  admissionQrTokens,
  ({ many }) => ({
    applications: many(studentApplications),
  })
);

export const studentApplicationsRelations = relations(
  studentApplications,
  ({ one, many }) => ({
    qrToken: one(admissionQrTokens, {
      fields: [studentApplications.qrTokenId],
      references: [admissionQrTokens.id],
    }),
    linkedStudent: one(studentProfiles, {
      fields: [studentApplications.linkedStudentId],
      references: [studentProfiles.id],
    }),
    documents: many(applicationDocuments),
    history: many(applicationHistory),
    correctionRequests: many(applicationCorrectionRequests),
    invitations: many(studentInvitations),
  })
);

export const applicationDocumentsRelations = relations(
  applicationDocuments,
  ({ one }) => ({
    application: one(studentApplications, {
      fields: [applicationDocuments.applicationId],
      references: [studentApplications.id],
    }),
  })
);

export const applicationHistoryRelations = relations(
  applicationHistory,
  ({ one }) => ({
    application: one(studentApplications, {
      fields: [applicationHistory.applicationId],
      references: [studentApplications.id],
    }),
  })
);

export const applicationCorrectionRequestsRelations = relations(
  applicationCorrectionRequests,
  ({ one }) => ({
    application: one(studentApplications, {
      fields: [applicationCorrectionRequests.applicationId],
      references: [studentApplications.id],
    }),
  })
);

export const studentInvitationsRelations = relations(
  studentInvitations,
  ({ one }) => ({
    application: one(studentApplications, {
      fields: [studentInvitations.applicationId],
      references: [studentApplications.id],
    }),
    student: one(studentProfiles, {
      fields: [studentInvitations.studentId],
      references: [studentProfiles.id],
    }),
    user: one(hostelUsers, {
      fields: [studentInvitations.userId],
      references: [hostelUsers.id],
    }),
  })
);

export const bedReservationsRelations = relations(
  bedReservations,
  ({ one }) => ({
    student: one(studentProfiles, {
      fields: [bedReservations.studentId],
      references: [studentProfiles.id],
    }),
    bed: one(beds, {
      fields: [bedReservations.bedId],
      references: [beds.id],
    }),
  })
);

export const hostelAdminNotificationsRelations = relations(
  hostelAdminNotifications,
  () => ({})
);
