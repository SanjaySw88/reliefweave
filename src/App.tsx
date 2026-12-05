import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoleRoute } from './components/navigation/ProtectedRoleRoute';
import { AuthProvider } from './hooks/useAuth';
import { ThemeProvider } from './hooks/useTheme';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AccessDeniedPage } from './pages/auth/AccessDeniedPage';
import { AuthCallbackPage } from './pages/auth/AuthCallbackPage';
import { CompleteProfilePage } from './pages/auth/CompleteProfilePage';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { SupabaseSetupPage } from './pages/auth/SupabaseSetupPage';
import { SuspendedAccountPage } from './pages/auth/SuspendedAccountPage';
import { BeneficiaryDashboardPage } from './pages/beneficiary/BeneficiaryDashboardPage';
import { ProviderDashboardPage } from './pages/provider/ProviderDashboardPage';
import { validateClientEnv } from './utils/env';
import { shouldUseHashRouter } from './utils/hosting';

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LoginPage />} />
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/auth/complete-profile" element={<CompleteProfilePage />} />
      <Route path="/access-denied" element={<AccessDeniedPage />} />
      <Route path="/account-suspended" element={<SuspendedAccountPage />} />

      <Route
        path="/admin/*"
        element={
          <ProtectedRoleRoute requiredRole="admin">
            <AdminDashboardPage />
          </ProtectedRoleRoute>
        }
      />

      <Route
        path="/provider/*"
        element={
          <ProtectedRoleRoute requiredRole="provider">
            <ProviderDashboardPage />
          </ProtectedRoleRoute>
        }
      />

      <Route
        path="/beneficiary/*"
        element={
          <ProtectedRoleRoute requiredRole="beneficiary">
            <BeneficiaryDashboardPage />
          </ProtectedRoleRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  const envValidation = validateClientEnv();
  const Router = shouldUseHashRouter() ? HashRouter : BrowserRouter;

  return (
    <ThemeProvider>
      {!envValidation.isConfigured ? (
        <SupabaseSetupPage validation={envValidation} />
      ) : (
        <AuthProvider>
          <Router>
            <AppRoutes />
          </Router>
        </AuthProvider>
      )}
    </ThemeProvider>
  );
}
