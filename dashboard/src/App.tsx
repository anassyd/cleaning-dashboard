import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Toaster } from 'sonner';
import { I18nProvider, useT } from './lib/i18n';
import { useTheme } from './lib/theme';
import { AppLayout } from './components/layout/AppLayout';
import { AuthProvider } from './features/auth/AuthProvider';
import { LoginPage } from './features/auth/LoginPage';
import { RequireAdmin } from './features/auth/RequireAdmin';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { ProofTrailPage } from './features/proof-trail/ProofTrailPage';
import { PrintSheetPage } from './features/rooms/PrintSheetPage';
import { RoomDetailPage } from './features/rooms/RoomDetailPage';
import { RoomsPage } from './features/rooms/RoomsPage';
import { StaffPage } from './features/staff/StaffPage';
import { createQueryClient } from './lib/query-client';
import { NotFoundPage } from './pages/NotFoundPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route element={<RequireAdmin />}>
        <Route path="/rooms/print" element={<PrintSheetPage />} />
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="/rooms" element={<RoomsPage />} />
          <Route path="/rooms/:id" element={<RoomDetailPage />} />
          <Route path="/staff" element={<StaffPage />} />
          <Route path="/proof-trail" element={<ProofTrailPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

function ThemedToaster() {
  const theme = useTheme();
  const { dir } = useT();
  return <Toaster position={dir === 'rtl' ? 'top-left' : 'top-right'} dir={dir} closeButton theme={theme} />;
}

export function App({ queryClient }: { queryClient?: QueryClient }) {
  const [client] = useState(() => queryClient ?? createQueryClient());
  return (
    <I18nProvider>
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </BrowserRouter>
        <ThemedToaster />
      </QueryClientProvider>
    </I18nProvider>
  );
}
