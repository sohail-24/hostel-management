import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import * as controlSchema from '@worker/database/control/schema';
import * as hostelSchema from '@worker/database/hostel/schema';

describe('Database Schema Separation & Constraints', () => {
  it('defines the exact 11 Platform Control tables without operational student tables', () => {
    const controlTableNames = [
      getTableConfig(controlSchema.platformUsers).name,
      getTableConfig(controlSchema.hostels).name,
      getTableConfig(controlSchema.hostelDomains).name,
      getTableConfig(controlSchema.databaseConfigurations).name,
      getTableConfig(controlSchema.integrationConfigurations).name,
      getTableConfig(controlSchema.subscriptionPlans).name,
      getTableConfig(controlSchema.hostelSubscriptions).name,
      getTableConfig(controlSchema.platformAuditLogs).name,
      getTableConfig(controlSchema.platformSessions).name,
      getTableConfig(controlSchema.authRateLimits).name,
      getTableConfig(controlSchema.databaseHealthChecks).name,
    ];

    expect(controlTableNames).toEqual([
      'platform_users',
      'hostels',
      'hostel_domains',
      'database_configurations',
      'integration_configurations',
      'subscription_plans',
      'hostel_subscriptions',
      'platform_audit_logs',
      'platform_sessions',
      'auth_rate_limits',
      'database_health_checks',
    ]);

    expect(controlTableNames).not.toContain('student_profiles');
    expect(controlTableNames).not.toContain('rooms');
    expect(controlTableNames).not.toContain('student_payments');
  });

  it('defines the exact 14 reusable Individual Hostel tables without control-plane tables', () => {
    const hostelTableNames = [
      getTableConfig(hostelSchema.hostelSettings).name,
      getTableConfig(hostelSchema.hostelUsers).name,
      getTableConfig(hostelSchema.studentProfiles).name,
      getTableConfig(hostelSchema.rooms).name,
      getTableConfig(hostelSchema.beds).name,
      getTableConfig(hostelSchema.studentAdmissions).name,
      getTableConfig(hostelSchema.attendanceRecords).name,
      getTableConfig(hostelSchema.feeStructures).name,
      getTableConfig(hostelSchema.studentFeeRecords).name,
      getTableConfig(hostelSchema.studentPayments).name,
      getTableConfig(hostelSchema.complaints).name,
      getTableConfig(hostelSchema.notices).name,
      getTableConfig(hostelSchema.hostelSessions).name,
      getTableConfig(hostelSchema.hostelAuthRateLimits).name,
    ];

    expect(hostelTableNames).toEqual([
      'hostel_settings',
      'hostel_users',
      'student_profiles',
      'rooms',
      'beds',
      'student_admissions',
      'attendance_records',
      'fee_structures',
      'student_fee_records',
      'student_payments',
      'complaints',
      'notices',
      'hostel_sessions',
      'hostel_auth_rate_limits',
    ]);

    expect(hostelTableNames).not.toContain('hostels');
    expect(hostelTableNames).not.toContain('hostel_domains');
    expect(hostelTableNames).not.toContain('platform_users');
  });

  it('enforces key security & integrity constraints on Control and Hostel tables', () => {
    const integrationConfig = getTableConfig(
      controlSchema.integrationConfigurations
    );
    expect(
      integrationConfig.checks.some(
        (c) => c.name === 'integration_configs_scope_hostel_chk'
      )
    ).toBe(true);

    const dbConfigs = getTableConfig(controlSchema.databaseConfigurations);
    expect(
      dbConfigs.columns.some((col) => col.name === 'secret_reference')
    ).toBe(true);
    expect(
      dbConfigs.columns.some((col) => col.name === 'connection_url')
    ).toBe(false);

    const studentProfilesConfig = getTableConfig(hostelSchema.studentProfiles);
    expect(
      studentProfilesConfig.checks.some(
        (c) => c.name === 'student_profiles_role_student_chk'
      )
    ).toBe(true);
    expect(
      studentProfilesConfig.foreignKeys.some(
        (fk) => fk.getName() === 'student_profiles_user_student_fk'
      )
    ).toBe(true);

    const bedsConfig = getTableConfig(hostelSchema.beds);
    expect(
      bedsConfig.indexes.some(
        (idx) =>
          idx.config.name === 'beds_assigned_student_idx' && !idx.config.unique
      )
    ).toBe(true);

    const attendanceConfig = getTableConfig(hostelSchema.attendanceRecords);
    expect(
      attendanceConfig.indexes.some(
        (idx) =>
          idx.config.name === 'attendance_records_student_date_uq' &&
          idx.config.unique
      )
    ).toBe(true);
  });
});
