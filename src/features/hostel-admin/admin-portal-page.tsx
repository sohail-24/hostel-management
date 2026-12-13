import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import type { AuthenticatedSessionInfo } from '@/lib/auth-api';
import { NotFoundPage } from '@/features/entry/not-found-page';
import { AdminLayout } from './components/admin-layout';
import {
  createHostelBillingApi,
  type AccommodationSummaryDto,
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
import { getPortalConfig, resolvePortalPaths } from '@/lib/portals';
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

const ADMIN_PATH_ALIASES: Record<string, string> = {
  dashboard: 'overview',
  finance: 'fees',
};

export function resolveAdminModuleFromPath(
  pathname: string,
  workspaceBasePath: string,
  validModuleIds: readonly string[]
): string | null {
  const normalizedBase = workspaceBasePath.replace(/\/+$/, '');
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  if (normalizedPath === normalizedBase) {
    return validModuleIds[0] ?? 'overview';
  }
  if (!normalizedPath.startsWith(`${normalizedBase}/`)) {
    return validModuleIds[0] ?? 'overview';
  }
  const suffix = normalizedPath.slice(normalizedBase.length + 1);
  const segment = (suffix.split('/')[0] ?? '').toLowerCase();
  if (!segment) {
    return validModuleIds[0] ?? 'overview';
  }
  const mapped = ADMIN_PATH_ALIASES[segment] ?? segment;
  if (validModuleIds.includes(mapped)) {
    return mapped;
  }
  return null;
}

export function buildAdminModulePath(
  workspaceBasePath: string,
  moduleId: string
): string {
  const normalizedBase = workspaceBasePath.replace(/\/+$/, '');
  if (moduleId === 'overview') return normalizedBase;
  if (moduleId === 'fees') return `${normalizedBase}/finance`;
  return `${normalizedBase}/${encodeURIComponent(moduleId)}`;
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
  const location = useLocation();
  const navigate = useNavigate();

  const workspaceBasePath = useMemo(
    () => resolvePortalPaths('hostel-admin', hostelSlug).workspacePath,
    [hostelSlug]
  );

  const api = useMemo(
    () => createHostelBillingApi(hostelSlug, session.csrfToken),
    [hostelSlug, session.csrfToken]
  );
  const admissionsApi = useMemo(
    () => createHostelAdmissionsApi(hostelSlug, session.csrfToken),
    [hostelSlug, session.csrfToken]
  );
  const subApi = useMemo(
    () => createHostelAdminSubscriptionApi(hostelSlug, session.csrfToken),
    [hostelSlug, session.csrfToken]
  );

  const validModuleIds = useMemo(
    () => portal.plannedModules.map((m) => m.id),
    [portal.plannedModules]
  );
  const resolvedModuleId = resolveAdminModuleFromPath(
    location.pathname,
    workspaceBasePath,
    validModuleIds
  );
  const activeModuleId = resolvedModuleId ?? (validModuleIds[0] ?? 'overview');
  const setActiveModuleId = useCallback(
    (moduleId: string) => {
      const targetPath = buildAdminModulePath(workspaceBasePath, moduleId);
      if (location.pathname !== targetPath) {
        navigate(targetPath);
      }
    },
    [location.pathname, navigate, workspaceBasePath]
  );
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [overview, setOverview] = useState<FinancialOverviewDto | null>(null);
  const [buildings, setBuildings] = useState<BuildingDto[]>([]);
  const [rooms, setRooms] = useState<RoomDto[]>([]);
  const [beds, setBeds] = useState<BedDto[]>([]);
  const [accommodationSummary, setAccommodationSummary] =
    useState<AccommodationSummaryDto | null>(null);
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
        setAccommodationSummary(accRes.value.summary ?? null);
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

  const unreadAlertsCount = adminAlerts.filter((a) => !a.isRead).length;

  if (resolvedModuleId === null) {
    return <NotFoundPage />;
  }

  return (
    <AdminLayout
      portal={portal}
      activeModuleId={activeModuleId}
      onSelectModule={setActiveModuleId}
      session={session}
      unreadAlertsCount={unreadAlertsCount}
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
            adminName={session.user.fullName}
            hostelName={session.tenant?.displayName}
            buildings={buildings}
            rooms={rooms}
            beds={beds}
            payments={payments}
            auditLogs={auditLogs}
            adminAlerts={adminAlerts}
            reservations={reservations}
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
            accommodationSummary={accommodationSummary}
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
            hostelSlug={hostelSlug}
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
    </AdminLayout>
  );
}
