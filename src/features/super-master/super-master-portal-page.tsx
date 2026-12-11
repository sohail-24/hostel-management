import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PortalShell } from '@/components/layout/portal-shell';
import { PortalPlaceholderPanel } from '@/components/shared/portal-placeholder-panel';
import type { AuthenticatedSessionInfo } from '@/lib/auth-api';
import { getPortalConfig } from '@/lib/portals';
import { CombinedDatabaseDashboard } from './combined-database-dashboard';
import { HostelRegistryDashboard } from './hostel-registry-dashboard';
import { PlanBuilderPage } from './subscription-builder/plan-builder-page';
import { PlanDetailPage } from './subscription-builder/plan-detail-page';
import {
  SubscriptionManagementDashboard,
  type SubscriptionDashboardTab,
} from './subscription-management-dashboard';

interface PortalPageProps {
  session: AuthenticatedSessionInfo;
  onLogout: () => Promise<void>;
  isLoggingOut: boolean;
}

/**
 * Super Master Console protected route (/super-master/*).
 * Supports sidebar module navigation as well as dedicated URL sub-routes
 * for the full-page Subscription Plan Builder and Plan Details workspaces.
 */
export function SuperMasterPortalPage({
  session,
  onLogout,
  isLoggingOut,
}: PortalPageProps) {
  const portal = getPortalConfig('super-master');
  const location = useLocation();
  const navigate = useNavigate();

  const [selectedModuleId, setSelectedModuleId] = useState(
    portal.plannedModules[0].id
  );
  const [planNotice, setPlanNotice] = useState<string | null>(null);

  const subRoutePrefix = '/super-master/subscription-management';
  const isSubscriptionSubRoute = location.pathname.startsWith(subRoutePrefix);
  const activeModuleId = isSubscriptionSubRoute
    ? 'subscriptions'
    : selectedModuleId;

  const handleSelectModule = (moduleId: string) => {
    setPlanNotice(null);
    setSelectedModuleId(moduleId);
    if (moduleId === 'subscriptions') {
      navigate(subRoutePrefix);
    } else if (location.pathname !== '/super-master') {
      navigate('/super-master');
    }
  };

  const renderSubscriptionContent = () => {
    const subPath = location.pathname.slice(subRoutePrefix.length);

    if (subPath === '/plans/new') {
      return (
        <PlanBuilderPage
          csrfToken={session.csrfToken}
          mode="create"
          onBack={() => navigate(`${subRoutePrefix}?tab=plans`)}
          onSaved={(createdPlanId, msg) => {
            setPlanNotice(msg);
            navigate(`${subRoutePrefix}/plans/${createdPlanId}`);
          }}
        />
      );
    }

    const editMatch = /^\/plans\/([^/]+)\/edit$/.exec(subPath);
    if (editMatch?.[1]) {
      const editPlanId = decodeURIComponent(editMatch[1]);
      return (
        <PlanBuilderPage
          csrfToken={session.csrfToken}
          mode="edit"
          planId={editPlanId}
          onBack={() => navigate(`${subRoutePrefix}/plans/${editPlanId}`)}
          onSaved={(updatedPlanId, msg) => {
            setPlanNotice(msg);
            navigate(`${subRoutePrefix}/plans/${updatedPlanId}`);
          }}
        />
      );
    }

    const detailMatch = /^\/plans\/([^/]+)$/.exec(subPath);
    if (detailMatch?.[1]) {
      const viewPlanId = decodeURIComponent(detailMatch[1]);
      return (
        <PlanDetailPage
          csrfToken={session.csrfToken}
          planId={viewPlanId}
          initialNotice={planNotice}
          onBackToPlans={() => {
            setPlanNotice(null);
            navigate(`${subRoutePrefix}?tab=plans`);
          }}
          onEditPlan={(id) => {
            setPlanNotice(null);
            navigate(`${subRoutePrefix}/plans/${id}/edit`);
          }}
          onAssignPlan={(id) => {
            setPlanNotice(null);
            navigate(`${subRoutePrefix}?tab=subscriptions&planId=${id}`);
          }}
        />
      );
    }

    const params = new URLSearchParams(location.search);
    const requestedTab = params.get('tab') as SubscriptionDashboardTab | null;
    const validTabs = new Set<SubscriptionDashboardTab>([
      'overview',
      'plans',
      'subscriptions',
      'requests',
      'payments',
      'expiring',
      'history',
    ]);
    const initialTab =
      requestedTab && validTabs.has(requestedTab) ? requestedTab : 'overview';
    const preselectedPlanId = params.get('planId') ?? undefined;

    return (
      <SubscriptionManagementDashboard
        csrfToken={session.csrfToken}
        initialTab={initialTab}
        preselectedPlanId={preselectedPlanId}
        initialBanner={planNotice}
        onNavigateCreatePlan={() => {
          setPlanNotice(null);
          navigate(`${subRoutePrefix}/plans/new`);
        }}
        onNavigateViewPlan={(id) => {
          setPlanNotice(null);
          navigate(`${subRoutePrefix}/plans/${id}`);
        }}
        onNavigateEditPlan={(id) => {
          setPlanNotice(null);
          navigate(`${subRoutePrefix}/plans/${id}/edit`);
        }}
      />
    );
  };

  return (
    <PortalShell
      portal={portal}
      activeModuleId={activeModuleId}
      onSelectModule={handleSelectModule}
      session={session}
      onLogout={onLogout}
      isLoggingOut={isLoggingOut}
    >
      {activeModuleId === 'overview' ? (
        <CombinedDatabaseDashboard csrfToken={session.csrfToken} />
      ) : activeModuleId === 'hostels' ? (
        <HostelRegistryDashboard csrfToken={session.csrfToken} />
      ) : activeModuleId === 'subscriptions' ? (
        renderSubscriptionContent()
      ) : (
        <PortalPlaceholderPanel
          portal={portal}
          activeModuleId={activeModuleId}
          onSelectModule={handleSelectModule}
          gridColumnsClass="grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
          scopeNote={`Authenticated Control Plane session for ${session.user.email}. Domain routing and integration provisioning modules will be implemented in subsequent stages.`}
        />
      )}
    </PortalShell>
  );
}
