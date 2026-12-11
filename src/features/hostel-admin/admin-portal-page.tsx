import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { PortalShell } from '@/components/layout/portal-shell';
import type { AuthenticatedSessionInfo } from '@/lib/auth-api';
import {
  createHostelBillingApi,
  type BedDto,
  type BillingAdjustmentDto,
  type BuildingDto,
  type CapturedPaymentDto,
  type FeeAssignmentDto,
  type FeeOverrideDto,
  type FeePlanDto,
  type FinancialAuditDto,
  type FinancialOverviewDto,
  type InvoiceDto,
  type NotificationLogDto,
  type NotificationTemplateDto,
  type PaymentRefundDto,
  type PricingRuleDto,
  type ProRataCalculationDto,
  type RoomDto,
  type StudentDto,
} from '@/lib/hostel-billing-api';
import {
  createHostelAdmissionsApi,
  type AdminAlertDto,
  type BedReservationDto,
} from '@/lib/admissions-api';
import {
  createHostelAdminSubscriptionApi,
  type TenantSubscriptionOverviewDto,
} from '@/lib/subscription-api';
import { getPortalConfig } from '@/lib/portals';
import { AccommodationsPricingPanel } from './accommodations-pricing-panel';
import { AdmissionsQrPanel } from './admissions-qr-panel';
import { BedAllocationPanel } from './bed-allocation-panel';
import { NotificationsConfigPanel } from './gateways-notifications-panel';
import { InvoicesAuditPanel } from './invoices-audit-panel';
import { OverviewReportsPanel } from './overview-reports-panel';
import { StudentsTransitionsPanel } from './students-transitions-panel';
import { HostelAdminSubscriptionPanel } from './subscription-panel';

interface PortalPageProps {
  session: AuthenticatedSessionInfo;
  onLogout: () => Promise<void>;
  isLoggingOut: boolean;
}

/**
 * Hostel Admin Portal protected workspace (/admin or /hostel/:hostelSlug/admin).
 * Accessible only with a verified HOSTEL_ADMIN tenant-bound session.
 */
export function AdminPortalPage({
  session,
  onLogout,
  isLoggingOut,
}: PortalPageProps) {
  const portal = getPortalConfig('hostel-admin');
  const { hostelSlug } = useParams<{ hostelSlug?: string }>();
  const resolvedSlug = hostelSlug ?? session.tenant?.tenantSlug;

  const api = useMemo(
    () => createHostelBillingApi(resolvedSlug, session.csrfToken),
    [resolvedSlug, session.csrfToken]
  );
  const admissionsApi = useMemo(
    () => createHostelAdmissionsApi(resolvedSlug, session.csrfToken),
    [resolvedSlug, session.csrfToken]
  );
  const subApi = useMemo(
    () => createHostelAdminSubscriptionApi(resolvedSlug, session.csrfToken),
    [resolvedSlug, session.csrfToken]
  );

  const [activeModuleId, setActiveModuleId] = useState(
    portal.plannedModules[0].id
  );
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [overview, setOverview] = useState<FinancialOverviewDto | null>(null);
  const [buildings, setBuildings] = useState<BuildingDto[]>([]);
  const [rooms, setRooms] = useState<RoomDto[]>([]);
  const [beds, setBeds] = useState<BedDto[]>([]);
  const [students, setStudents] = useState<StudentDto[]>([]);
  const [assignments, setAssignments] = useState<FeeAssignmentDto[]>([]);
  const [overrides, setOverrides] = useState<FeeOverrideDto[]>([]);
  const [feePlans, setFeePlans] = useState<FeePlanDto[]>([]);
  const [pricingRules, setPricingRules] = useState<PricingRuleDto[]>([]);
  const [invoices, setInvoices] = useState<InvoiceDto[]>([]);
  const [adjustments, setAdjustments] = useState<BillingAdjustmentDto[]>([]);
  const [proRataCalculations, setProRataCalculations] = useState<
    ProRataCalculationDto[]
  >([]);
  const [payments, setPayments] = useState<CapturedPaymentDto[]>([]);
  const [refunds, setRefunds] = useState<PaymentRefundDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<FinancialAuditDto[]>([]);
  const [subscriptionData, setSubscriptionData] =
    useState<TenantSubscriptionOverviewDto | null>(null);
  const [reservations, setReservations] = useState<BedReservationDto[]>([]);
  const [adminAlerts, setAdminAlerts] = useState<AdminAlertDto[]>([]);
  const [templates, setTemplates] = useState<NotificationTemplateDto[]>([]);
  const [notificationLogs, setNotificationLogs] = useState<
    NotificationLogDto[]
  >([]);

  const loadWorkspaceData = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const [
        ovRes,
        accRes,
        stRes,
        fpRes,
        invRes,
        ntRes,
        subRes,
        resListRes,
        alertsRes,
      ] = await Promise.allSettled([
        api.getOverview(),
        api.getAccommodations(),
        api.getStudentsData(),
        api.getFeePlansAndRules(),
        api.getInvoicesLedger(),
        api.getNotifications(),
        subApi.getOverview(),
        admissionsApi.listReservations(),
        admissionsApi.listAdminAlerts(),
      ]);

      const errors: string[] = [];
      if (ovRes.status === 'fulfilled') setOverview(ovRes.value.overview);
      else errors.push(ovRes.reason instanceof Error ? ovRes.reason.message : 'Failed to load financial overview.');

      if (accRes.status === 'fulfilled') {
        setBuildings(accRes.value.buildings);
        setRooms(accRes.value.rooms);
        setBeds(accRes.value.beds);
      } else {
        errors.push(accRes.reason instanceof Error ? accRes.reason.message : 'Failed to load accommodations.');
      }

      if (stRes.status === 'fulfilled') {
        setStudents(stRes.value.students);
        setAssignments(stRes.value.assignments);
        setOverrides(stRes.value.overrides);
      } else {
        errors.push(stRes.reason instanceof Error ? stRes.reason.message : 'Failed to load students.');
      }

      if (fpRes.status === 'fulfilled') {
        setFeePlans(fpRes.value.feePlans);
        setPricingRules(fpRes.value.pricingRules);
      } else {
        errors.push(fpRes.reason instanceof Error ? fpRes.reason.message : 'Failed to load fee plans.');
      }

      if (invRes.status === 'fulfilled') {
        setInvoices(invRes.value.invoices);
        setAdjustments(invRes.value.adjustments);
        setProRataCalculations(invRes.value.proRataCalculations);
        setPayments(invRes.value.payments);
        setRefunds(invRes.value.refunds);
        setAuditLogs(invRes.value.auditLogs);
      } else {
        errors.push(invRes.reason instanceof Error ? invRes.reason.message : 'Failed to load invoices.');
      }

      if (ntRes.status === 'fulfilled') {
        setTemplates(ntRes.value.templates);
        setNotificationLogs(ntRes.value.logs);
      }

      if (subRes.status === 'fulfilled') setSubscriptionData(subRes.value);
      else setSubscriptionData(null);

      if (resListRes.status === 'fulfilled') setReservations(resListRes.value.reservations);
      if (alertsRes.status === 'fulfilled') setAdminAlerts(alertsRes.value.alerts);

      if (errors.length > 0) {
        setErrorMessage(errors[0]!);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to load Hostel Admin billing workspace.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [api, subApi, admissionsApi]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const handleError = (msg: string) => {
    setSuccessMessage(null);
    setErrorMessage(msg);
  };

  const handleSuccess = (msg: string) => {
    setErrorMessage(null);
    setSuccessMessage(msg);
  };

  return (
    <PortalShell
      portal={portal}
      activeModuleId={activeModuleId}
      onSelectModule={setActiveModuleId}
      session={session}
      onLogout={onLogout}
      isLoggingOut={isLoggingOut}
    >
      <div className="space-y-4">
        {errorMessage ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            {errorMessage}
          </div>
        ) : null}

        {successMessage ? (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            {successMessage}
          </div>
        ) : null}

        {activeModuleId === 'overview' ? (
          <OverviewReportsPanel
            overview={overview}
            isLoading={isLoading}
            onRefresh={() => void loadWorkspaceData()}
            onNavigateModule={setActiveModuleId}
          />
        ) : null}

        {activeModuleId === 'rooms' ? (
          <AccommodationsPricingPanel
            api={api}
            buildings={buildings}
            rooms={rooms}
            beds={beds}
            feePlans={feePlans}
            pricingRules={pricingRules}
            students={students}
            reservations={reservations}
            subscriptionData={subscriptionData}
            onNavigateModule={(moduleId) => setActiveModuleId(moduleId)}
            onChanged={loadWorkspaceData}
            onError={handleError}
            onSuccess={handleSuccess}
          />
        ) : null}

        {activeModuleId === 'admissions' ? (
          <AdmissionsQrPanel
            hostelSlug={resolvedSlug}
            admissionsApi={admissionsApi}
            alerts={adminAlerts}
            onRefreshWorkspace={loadWorkspaceData}
            onError={handleError}
            onSuccess={handleSuccess}
          />
        ) : null}

        {activeModuleId === 'allocations' ? (
          <BedAllocationPanel
            admissionsApi={admissionsApi}
            buildings={buildings}
            rooms={rooms}
            beds={beds}
            students={students}
            feePlans={feePlans}
            reservations={reservations}
            onRefresh={loadWorkspaceData}
            onError={handleError}
            onSuccess={handleSuccess}
          />
        ) : null}

        {activeModuleId === 'students' ? (
          <StudentsTransitionsPanel
            api={api}
            students={students}
            rooms={rooms}
            beds={beds}
            feePlans={feePlans}
            assignments={assignments}
            overrides={overrides}
            invoices={invoices}
            onChanged={loadWorkspaceData}
            onError={handleError}
            onSuccess={handleSuccess}
          />
        ) : null}

        {activeModuleId === 'fees' ? (
          <InvoicesAuditPanel
            api={api}
            students={students}
            invoices={invoices}
            adjustments={adjustments}
            proRataCalculations={proRataCalculations}
            payments={payments}
            refunds={refunds}
            auditLogs={auditLogs}
            onChanged={loadWorkspaceData}
            onError={handleError}
            onSuccess={handleSuccess}
          />
        ) : null}

        {activeModuleId === 'notifications' ? (
          <NotificationsConfigPanel
            api={api}
            templates={templates}
            logs={notificationLogs}
            onChanged={loadWorkspaceData}
            onError={handleError}
            onSuccess={handleSuccess}
          />
        ) : null}

        {activeModuleId === 'subscription' ? (
          <HostelAdminSubscriptionPanel
            api={subApi}
            data={subscriptionData}
            onChanged={loadWorkspaceData}
            onError={handleError}
            onSuccess={handleSuccess}
          />
        ) : null}
      </div>
    </PortalShell>
  );
}
