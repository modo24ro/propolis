import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { BrandLogo } from "@/components/shared/BrandLogo";

import { I18nProvider } from "@/i18n";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ErrorBoundary } from "@/components/layout/ErrorBoundary";
import { AppLayout } from "@/components/layout/AppLayout";

import { SetupWizardPage } from "@/pages/SetupWizardPage";
import { LoginPage } from "@/pages/LoginPage";
import { ForgotPasswordPage } from "@/pages/ForgotPasswordPage";
import { ResetPasswordPage } from "@/pages/ResetPasswordPage";
import { ProfilePage } from "@/pages/ProfilePage";
import { DashboardPage } from "@/pages/DashboardPage";
import { SchedulePage } from "@/pages/SchedulePage";
import { RulesPage } from "@/pages/RulesPage";
import { PersonnelListPage } from "@/pages/PersonnelListPage";
import { PersonnelProfilePage } from "@/pages/PersonnelProfilePage";
import { TeamsPage } from "@/pages/TeamsPage";
import { DepartmentsPage } from "@/pages/DepartmentsPage";
import { AvailabilityPage } from "@/pages/AvailabilityPage";
import { ReportsPage } from "@/pages/ReportsPage";
import { NotificationsPage } from "@/pages/NotificationsPage";
import { UsersPage } from "@/pages/UsersPage";
import { RolesPermissionsPage } from "@/pages/RolesPermissionsPage";
import { AuditLogsPage } from "@/pages/AuditLogsPage";
import { SettingsPage } from "@/pages/SettingsPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 20_000,
      refetchOnWindowFocus: false,
    },
  },
});

function FullPageLoader() {
  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-background gap-3">
      <BrandLogo variant="icon" className="h-14 w-14 animate-pulse" />
      <p className="text-xs font-medium text-muted-foreground">Se încarcă ProPolIS...</p>
    </div>
  );
}

function PermissionGuard({
  permission,
  children,
}: {
  permission: string;
  children: React.ReactNode;
}) {
  const { hasPermission } = useAuth();
  if (!hasPermission(permission)) {
    return (
      <div className="flex min-h-[50dvh] flex-col items-center justify-center text-center p-6">
        <h2 className="text-lg font-bold text-[#DC4545]">Acces restricționat (403)</h2>
        <p className="text-xs text-muted-foreground mt-1 max-w-md">
          Nu aveți permisiunea necesară (<code className="font-mono">{permission}</code>) pentru a accesa această secțiune.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}

function AppRoutes() {
  const { loading, isInitialized, user } = useAuth();

  if (loading) return <FullPageLoader />;

  // Force Initial Setup Wizard if no administrator account exists yet
  if (!isInitialized) {
    return (
      <Routes>
        <Route path="/setup" element={<SetupWizardPage />} />
        <Route path="*" element={<Navigate to="/setup" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      {/* Setup route permanently blocked after initialization */}
      <Route path="/setup" element={<Navigate to={user ? "/" : "/login"} replace />} />

      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      {/* Protected Enterprise Application Shell */}
      <Route element={user ? <AppLayout /> : <Navigate to="/login" replace />}>
        <Route path="/" element={<DashboardPage />} />
        <Route
          path="/schedule"
          element={
            <PermissionGuard permission="schedules.view">
              <SchedulePage />
            </PermissionGuard>
          }
        />
        <Route
          path="/rules"
          element={
            <PermissionGuard permission="rules.view">
              <RulesPage />
            </PermissionGuard>
          }
        />
        <Route
          path="/personnel"
          element={
            <PermissionGuard permission="personnel.view">
              <PersonnelListPage />
            </PermissionGuard>
          }
        />
        <Route
          path="/personnel/:id"
          element={
            <PermissionGuard permission="personnel.view">
              <PersonnelProfilePage />
            </PermissionGuard>
          }
        />
        <Route
          path="/teams"
          element={
            <PermissionGuard permission="teams.view">
              <TeamsPage />
            </PermissionGuard>
          }
        />
        <Route
          path="/departments"
          element={
            <PermissionGuard permission="departments.view">
              <DepartmentsPage />
            </PermissionGuard>
          }
        />
        <Route
          path="/availability"
          element={
            <PermissionGuard permission="availability.view">
              <AvailabilityPage />
            </PermissionGuard>
          }
        />
        <Route
          path="/reports"
          element={
            <PermissionGuard permission="reports.view">
              <ReportsPage />
            </PermissionGuard>
          }
        />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route
          path="/users"
          element={
            <PermissionGuard permission="users.view">
              <UsersPage />
            </PermissionGuard>
          }
        />
        <Route
          path="/roles"
          element={
            <PermissionGuard permission="roles.view">
              <RolesPermissionsPage />
            </PermissionGuard>
          }
        />
        <Route
          path="/audit-logs"
          element={
            <PermissionGuard permission="audit.view">
              <AuditLogsPage />
            </PermissionGuard>
          }
        />
        <Route
          path="/settings/*"
          element={
            <PermissionGuard permission="settings.manage">
              <SettingsPage />
            </PermissionGuard>
          }
        />
        <Route path="/profile" element={<ProfilePage />} />
      </Route>

      <Route path="*" element={<Navigate to={user ? "/" : "/login"} replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <I18nProvider>
            <BrowserRouter>
              <AuthProvider>
                <AppRoutes />
                <Toaster position="top-right" richColors closeButton />
              </AuthProvider>
            </BrowserRouter>
          </I18nProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
