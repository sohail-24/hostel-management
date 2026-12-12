import { Route, Routes } from 'react-router-dom';
import { ProtectedPortalRoute } from '@/features/auth/protected-portal-route';
import { HostelTenantEntryPage } from '@/features/entry/hostel-tenant-entry-page';
import { NotFoundPage } from '@/features/entry/not-found-page';
import { PortalLoginPage } from '@/features/entry/portal-login-page';
import { RootEntryPage } from '@/features/entry/root-entry-page';
import { AdminPortalPage } from '@/features/hostel-admin/admin-portal-page';
import { PublicActivationPage } from '@/features/public-admission/public-activation-page';
import { PublicCorrectionPage } from '@/features/public-admission/public-correction-page';
import { PublicRegisterPage } from '@/features/public-admission/public-register-page';
import { StudentPortalPage } from '@/features/student/student-portal-page';
import { SuperMasterPortalPage } from '@/features/super-master/super-master-portal-page';

const DEV_PATH_ROUTING_ENABLED =
  import.meta.env.DEV ||
  import.meta.env.VITE_ENABLE_DEV_TENANT_PATHS === 'true';

/** Centralized client route map enforcing backend session checks on all portal routes. */
export function AppRouter() {
  return (
    <Routes>
      {/* Host-aware root entry: Super Master on control host, Hostel Admin on verified tenant domain */}
      <Route path="/" element={<RootEntryPage />} />

      {/* Public QR Admission, Field-Locked Correction & Account Activation */}
      <Route path="/register/:token" element={<PublicRegisterPage />} />
      <Route path="/correct/:token" element={<PublicCorrectionPage />} />
      <Route path="/activate/:token" element={<PublicActivationPage />} />

      {/* Server-authenticated portal login screens */}
      <Route path="/student/login" element={<PortalLoginPage role="student" />} />
      <Route path="/admin/login" element={<PortalLoginPage role="hostel-admin" />} />
      <Route
        path="/super-master/login"
        element={<PortalLoginPage role="super-master" />}
      />

      {/* Protected portal workspaces verified via backend session cookies */}
      <Route
        path="/student/*"
        element={
          <ProtectedPortalRoute role="student">
            {({ session, onLogout, isLoggingOut, onRefreshSession }) => (
              <StudentPortalPage
                session={session}
                onLogout={onLogout}
                isLoggingOut={isLoggingOut}
                onRefreshSession={onRefreshSession}
              />
            )}
          </ProtectedPortalRoute>
        }
      />
      <Route
        path="/admin/*"
        element={
          <ProtectedPortalRoute role="hostel-admin">
            {({ session, onLogout, isLoggingOut }) => (
              <AdminPortalPage
                session={session}
                onLogout={onLogout}
                isLoggingOut={isLoggingOut}
              />
            )}
          </ProtectedPortalRoute>
        }
      />
      <Route
        path="/super-master/*"
        element={
          <ProtectedPortalRoute role="super-master">
            {({ session, onLogout, isLoggingOut }) => (
              <SuperMasterPortalPage
                session={session}
                onLogout={onLogout}
                isLoggingOut={isLoggingOut}
              />
            )}
          </ProtectedPortalRoute>
        }
      />

      {/* Development-only multi-tenant localhost paths (/hostel/:hostelSlug/...) */}
      {DEV_PATH_ROUTING_ENABLED ? (
        <>
          <Route
            path="/hostel/:hostelSlug"
            element={<HostelTenantEntryPage />}
          />
          <Route
            path="/hostel/:hostelSlug/admin/login"
            element={<PortalLoginPage role="hostel-admin" />}
          />
          <Route
            path="/hostel/:hostelSlug/student/login"
            element={<PortalLoginPage role="student" />}
          />
          <Route
            path="/hostel/:hostelSlug/register/:token"
            element={<PublicRegisterPage />}
          />
          <Route
            path="/hostel/:hostelSlug/correct/:token"
            element={<PublicCorrectionPage />}
          />
          <Route
            path="/hostel/:hostelSlug/activate/:token"
            element={<PublicActivationPage />}
          />
          <Route
            path="/hostel/:hostelSlug/admin/*"
            element={
              <ProtectedPortalRoute role="hostel-admin">
                {({ session, onLogout, isLoggingOut }) => (
                  <AdminPortalPage
                    session={session}
                    onLogout={onLogout}
                    isLoggingOut={isLoggingOut}
                  />
                )}
              </ProtectedPortalRoute>
            }
          />
          <Route
            path="/hostel/:hostelSlug/student/*"
            element={
              <ProtectedPortalRoute role="student">
                {({ session, onLogout, isLoggingOut, onRefreshSession }) => (
                  <StudentPortalPage
                    session={session}
                    onLogout={onLogout}
                    isLoggingOut={isLoggingOut}
                    onRefreshSession={onRefreshSession}
                  />
                )}
              </ProtectedPortalRoute>
            }
          />
        </>
      ) : null}

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
